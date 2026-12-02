<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\PlatformNotificationMail;
use App\Models\Company;
use App\Models\Role;
use App\Models\SubscriptionPlan;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\CodeGeneratorService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;

class AuthController extends Controller
{
    public function login(Request $request): JsonResponse
    {
        $credentials = $request->validate([
            'email' => ['required', 'email'],
            'password' => ['required', 'string'],
            'remember' => ['sometimes', 'boolean'],
        ]);

        $user = User::with(['role', 'company'])->where('email', $credentials['email'])->first();

        if (! $user || ! Hash::check($credentials['password'], $user->password)) {
            AuditLogService::record('auth.login_failed', "Failed login attempt for {$credentials['email']}.", null, null, User::class, null, ['email' => $credentials['email']], $request);
            return response()->json([
                'message' => 'Invalid email address or password.',
            ], 422);
        }

        if ($user->status !== 'active') {
            return response()->json([
                'message' => 'Your account is currently ' . $user->status . '. Contact your company administrator.',
            ], 403);
        }

        $user->update(['last_login_at' => now()]);
        if (! $user->user_code) {
            $prefix = $user->company?->company_type === 'owner' ? 'PCS' : ($user->company?->vendor_code ?? 'VND');
            $user->update(['user_code' => CodeGeneratorService::userCode($prefix)]);
        }

        $tokenName = ($credentials['remember'] ?? false) ? 'pcs-learnsphere-remember' : 'pcs-learnsphere-session';
        $token = $user->createToken($tokenName)->plainTextToken;

        AuditLogService::record('auth.login', "User {$user->email} signed in.", $user->id, $user->company_id, User::class, $user->id, [], $request);

        return response()->json([
            'message' => 'Login successful.',
            'token' => $token,
            'user' => $this->formatUser($user->fresh(['role', 'company'])),
            'redirect_to' => $this->resolveRedirect($user),
        ]);
    }

    public function registerVendor(Request $request): JsonResponse
    {
        $data = $request->validate([
            'company_name' => ['required', 'string', 'max:255'],
            'company_email' => ['required', 'email', 'max:255', 'unique:companies,company_email', 'unique:users,email'],
            'contact_person' => ['required', 'string', 'max:255'],
            'phone' => ['required', 'string', 'max:40'],
            'address' => ['required', 'string', 'max:500'],
            'registration_number' => ['nullable', 'string', 'max:100'],
            'gst_number' => ['nullable', 'string', 'max:50'],
            'password' => ['required', 'confirmed', Password::min(8)],
        ]);

        $vendorRole = Role::where('name', Role::VENDOR)->firstOrFail();

        [$company, $user] = DB::transaction(function () use ($data, $vendorRole) {
            $vendorCode = CodeGeneratorService::vendorCode();
            $company = Company::create([
                'vendor_code' => $vendorCode,
                'company_name' => $data['company_name'],
                'company_email' => $data['company_email'],
                'company_type' => 'vendor',
                'subscription_status' => 'pending',
                'status' => 'pending',
                'contact_person' => $data['contact_person'],
                'phone' => $data['phone'],
                'address' => $data['address'],
                'registration_number' => $data['registration_number'] ?? null,
                'gst_number' => $data['gst_number'] ?? null,
                'brand_color' => '#2638A8',
            ]);

            $user = User::create([
                'user_code' => CodeGeneratorService::userCode($vendorCode),
                'company_id' => $company->id,
                'role_id' => $vendorRole->id,
                'name' => $data['contact_person'],
                'email' => $data['company_email'],
                'phone' => $data['phone'],
                'job_title' => 'Company Administrator',
                'password' => Hash::make($data['password']),
                'status' => 'active',
                'email_verified_at' => now(),
            ]);

            return [$company, $user];
        });

        TenantAccessService::notifySuperAdmins(
            'New Vendor Registration',
            "{$company->company_name} ({$company->vendor_code}) has registered and is awaiting approval.",
            'warning',
            '/super-admin/companies'
        );

        TenantAccessService::sendMailSafe(
            $user->email,
            new PlatformNotificationMail(
                mailSubject: 'PCS LearnSphere — Vendor Registration Received',
                recipientName: $user->name,
                heading: 'Vendor Application Received',
                lines: [
                    "Your organization {$company->company_name} has been registered on PCS LearnSphere with Vendor ID {$company->vendor_code}.",
                    'Our PCS Super Admin team will review your registration shortly.',
                ],
                actionLabel: 'Check Status',
                actionUrl: rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/') . '/vendor/pending-approval'
            )
        );

        AuditLogService::record('vendor.registered', "Vendor {$company->company_name} registered.", $user->id, $company->id, Company::class, $company->id, [], $request);

        $user->load(['role', 'company']);
        $token = $user->createToken('pcs-learnsphere-vendor-onboarding')->plainTextToken;

        return response()->json([
            'message' => 'Vendor registration submitted. Your account is pending Super Admin approval.',
            'token' => $token,
            'user' => $this->formatUser($user),
            'redirect_to' => '/vendor/pending-approval',
        ], 201);
    }

    public function registerStudent(Request $request): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'email', 'max:255', 'unique:users,email'],
            'phone' => ['nullable', 'string', 'max:40'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'password' => ['required', 'confirmed', Password::min(8)],
        ]);

        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();

        if (! empty($data['company_id'])) {
            $company = Company::where('id', $data['company_id'])
                ->where('status', 'active')
                ->first();

            if (! $company) {
                return response()->json([
                    'message' => 'Selected company is not active for student registration.',
                ], 422);
            }

            if ($quotaError = TenantAccessService::checkVendorQuota($company, 'student')) {
                return response()->json(['message' => $quotaError], 422);
            }
        } else {
            $company = Company::where('company_type', 'owner')->firstOrFail();
        }

        $prefix = $company->company_type === 'owner' ? 'PCS' : ($company->vendor_code ?? 'VND');

        $user = User::create([
            'user_code' => CodeGeneratorService::userCode($prefix),
            'company_id' => $company->id,
            'role_id' => $studentRole->id,
            'name' => $data['name'],
            'email' => $data['email'],
            'phone' => $data['phone'] ?? null,
            'job_title' => 'Learner',
            'password' => Hash::make($data['password']),
            'status' => 'active',
            'email_verified_at' => now(),
        ]);

        $user->load(['role', 'company']);
        $token = $user->createToken('pcs-learnsphere-student')->plainTextToken;

        TenantAccessService::notify(
            $user->id,
            'Welcome to PCS LearnSphere',
            "Your learner account ({$user->user_code}) under {$company->company_name} is ready. Explore courses to begin!",
            'success',
            '/student/catalog',
            $company->id,
            true
        );

        AuditLogService::record('student.registered', "Student {$user->email} registered under {$company->company_name}.", $user->id, $company->id, User::class, $user->id, [], $request);

        return response()->json([
            'message' => 'Student registration successful.',
            'token' => $token,
            'user' => $this->formatUser($user),
            'redirect_to' => '/student/dashboard',
        ], 201);
    }

    public function forgotPassword(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'email'],
        ]);

        $user = User::where('email', $data['email'])->first();
        if ($user) {
            $plainToken = Str::random(48);
            DB::table('password_reset_tokens')->updateOrInsert(
                ['email' => $user->email],
                ['token' => Hash::make($plainToken), 'created_at' => now()]
            );

            TenantAccessService::sendMailSafe(
                $user->email,
                new PlatformNotificationMail(
                    mailSubject: 'PCS LearnSphere — Password Reset Verification Token',
                    recipientName: $user->name,
                    heading: 'Password Reset Requested',
                    lines: [
                        'We received a request to reset your PCS LearnSphere password. This verification token expires in 60 minutes.',
                        'If you did not request this reset, you may safely ignore this email.',
                    ],
                    actionLabel: 'Reset Password',
                    actionUrl: rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/') . '/forgot-password',
                    highlightBox: "Verification Token:\n{$plainToken}"
                )
            );

            AuditLogService::record('auth.password_reset_requested', "Password reset requested for {$user->email}.", $user->id, $user->company_id, User::class, $user->id, [], $request);

            return response()->json([
                'message' => 'Password reset instructions have been sent to your registered email address.',
                'reset_token_preview' => app()->environment('local', 'testing') ? $plainToken : null,
            ]);
        }

        return response()->json([
            'message' => 'If an account with that email exists, password reset instructions have been issued.',
        ]);
    }

    public function resetPassword(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'email'],
            'token' => ['required', 'string'],
            'password' => ['required', 'confirmed', Password::min(8)],
        ]);

        $record = DB::table('password_reset_tokens')->where('email', $data['email'])->first();
        if (! $record || ! Hash::check($data['token'], $record->token)) {
            return response()->json(['message' => 'Invalid or expired password reset token.'], 422);
        }

        if ($record->created_at && Carbon::parse($record->created_at)->addMinutes(60)->isPast()) {
            DB::table('password_reset_tokens')->where('email', $data['email'])->delete();
            return response()->json(['message' => 'Password reset token has expired. Please request a new one.'], 422);
        }

        $user = User::where('email', $data['email'])->firstOrFail();
        $user->update([
            'password' => Hash::make($data['password']),
            'must_change_password' => false,
        ]);
        DB::table('password_reset_tokens')->where('email', $data['email'])->delete();

        AuditLogService::record('auth.password_reset', "Password reset completed for {$user->email}.", $user->id, $user->company_id, User::class, $user->id, [], $request);

        return response()->json(['message' => 'Your password has been updated. You can now sign in.']);
    }

    public function me(Request $request): JsonResponse
    {
        $user = $request->user()->load(['role', 'company']);
        $unreadCount = $user->appNotifications()->where('is_read', false)->count();

        return response()->json([
            'user' => $this->formatUser($user),
            'unread_notifications' => $unreadCount,
            'redirect_to' => $this->resolveRedirect($user),
        ]);
    }

    public function updateProfile(Request $request): JsonResponse
    {
        $user = $request->user();

        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'phone' => ['nullable', 'string', 'max:40'],
            'job_title' => ['nullable', 'string', 'max:120'],
            'bio' => ['nullable', 'string', 'max:1000'],
            'expertise' => ['nullable', 'string', 'max:255'],
            'avatar' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp', 'max:2048'],
            'notification_preferences' => ['nullable', 'array'],
        ]);

        if ($request->hasFile('avatar')) {
            $data['avatar'] = $request->file('avatar')->store('avatars', 'public');
        }

        $user->update([
            'name' => $data['name'],
            'phone' => $data['phone'] ?? $user->phone,
            'job_title' => $data['job_title'] ?? $user->job_title,
            'bio' => $data['bio'] ?? $user->bio,
            'expertise' => $data['expertise'] ?? $user->expertise,
            'avatar' => $data['avatar'] ?? $user->avatar,
            'notification_preferences' => $data['notification_preferences'] ?? $user->notification_preferences,
        ]);

        $user->load(['role', 'company']);

        return response()->json([
            'message' => 'Profile updated successfully.',
            'user' => $this->formatUser($user),
        ]);
    }

    public function updatePassword(Request $request): JsonResponse
    {
        $data = $request->validate([
            'current_password' => ['required', 'string'],
            'password' => ['required', 'confirmed', Password::min(8)],
        ]);

        $user = $request->user();
        if (! Hash::check($data['current_password'], $user->password)) {
            return response()->json(['message' => 'Current password does not match.'], 422);
        }

        $user->update([
            'password' => Hash::make($data['password']),
            'must_change_password' => false,
        ]);

        AuditLogService::record('auth.password_changed', "Password updated by {$user->email}.", $user->id, $user->company_id, User::class, $user->id, [], $request);

        return response()->json(['message' => 'Password changed successfully.']);
    }

    public function logout(Request $request): JsonResponse
    {
        $user = $request->user();
        AuditLogService::record('auth.logout', "User {$user?->email} signed out.", $user?->id, $user?->company_id, User::class, $user?->id, [], $request);
        $user?->currentAccessToken()?->delete();

        return response()->json(['message' => 'Logged out successfully.']);
    }

    public function publicCompanies(): JsonResponse
    {
        $companies = Company::where('status', 'active')
            ->orderByRaw("CASE WHEN company_type = 'owner' THEN 0 ELSE 1 END")
            ->orderBy('company_name')
            ->get(['id', 'vendor_code', 'company_name', 'company_type', 'company_logo']);

        return response()->json(['companies' => $companies]);
    }

    public function publicPlans(): JsonResponse
    {
        $plans = SubscriptionPlan::where('is_active', true)->orderBy('price')->get();
        return response()->json(['plans' => $plans]);
    }

    private function formatUser(User $user): array
    {
        return [
            'id' => $user->id,
            'user_code' => $user->user_code,
            'name' => $user->name,
            'email' => $user->email,
            'phone' => $user->phone,
            'avatar' => $user->avatar,
            'avatar_url' => $user->avatar ? url('/api/storage/' . ltrim($user->avatar, '/')) : null,
            'job_title' => $user->job_title,
            'bio' => $user->bio,
            'expertise' => $user->expertise,
            'status' => $user->status,
            'must_change_password' => (bool) $user->must_change_password,
            'last_login_at' => $user->last_login_at,
            'notification_preferences' => $user->notification_preferences ?? ['email' => true, 'in_app' => true],
            'role_id' => $user->role_id,
            'role' => $user->role?->name,
            'role_display_name' => $user->role?->display_name,
            'company_id' => $user->company_id,
            'company' => $user->company ? [
                'id' => $user->company->id,
                'vendor_code' => $user->company->vendor_code,
                'company_name' => $user->company->company_name,
                'company_email' => $user->company->company_email,
                'company_logo' => $user->company->company_logo,
                'company_logo_url' => $user->company->company_logo ? url('/api/storage/' . ltrim($user->company->company_logo, '/')) : null,
                'company_type' => $user->company->company_type,
                'status' => $user->company->status,
                'subscription_status' => $user->company->subscription_status,
                'subscription_expiry' => $user->company->subscription_expiry,
                'brand_color' => $user->company->brand_color,
            ] : null,
        ];
    }

    private function resolveRedirect(User $user): string
    {
        $role = $user->role?->name;

        if ($role === Role::SUPER_ADMIN) {
            return '/super-admin/dashboard';
        }

        if ($role === Role::VENDOR) {
            if (in_array($user->company?->status, ['pending', 'rejected', 'suspended'], true)) {
                return '/vendor/pending-approval';
            }
            if ($user->company?->subscription_status !== 'active') {
                return '/vendor/subscription';
            }
            return '/vendor/dashboard';
        }

        if ($role === Role::TRAINER) {
            return '/trainer/dashboard';
        }

        return '/student/dashboard';
    }
}
