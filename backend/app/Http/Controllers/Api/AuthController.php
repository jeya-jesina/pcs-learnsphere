<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\PlatformNotificationMail;
use App\Models\Company;
use App\Models\Role;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\CodeGeneratorService;
use App\Services\TenantAccessService;
use App\Services\TimezoneService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

class AuthController extends Controller
{
    /**
     * Unified portal login for all roles (Administration, Organization, Trainer, and Student).
     * Roles are resolved strictly from the authenticated database account; any client-supplied role is ignored.
     */
    public function login(Request $request): JsonResponse
    {
        $credentials = $request->validate([
            'identifier' => ['nullable', 'string', 'max:255'],
            'login_id' => ['nullable', 'string', 'max:255'],
            'password' => ['required', 'string'],
            'remember' => ['sometimes', 'boolean'],
        ]);

        $rawIdentifier = trim((string) ($credentials['login_id'] ?? $credentials['identifier'] ?? ''));
        if ($rawIdentifier === '') {
            return response()->json([
                'message' => 'Please enter your Login ID and password.',
            ], 422);
        }

        $isEmail = filter_var($rawIdentifier, FILTER_VALIDATE_EMAIL) !== false;
        $user = null;

        if ($isEmail) {
            // Allow Administration accounts to authenticate via registered email or Login ID;
            // non-admin accounts authenticate strictly via their assigned Login ID.
            $candidate = User::with(['role', 'company'])
                ->whereRaw('LOWER(email) = ?', [strtolower($rawIdentifier)])
                ->first();

            if ($candidate && $candidate->isSuperAdmin()) {
                $user = $candidate;
            }
        } else {
            $normalizedId = strtoupper($rawIdentifier);

            $user = User::with(['role', 'company'])
                ->whereRaw('UPPER(user_code) = ?', [$normalizedId])
                ->first();

            // Allow Organization accounts to sign in directly with Organization ID (or legacy vendor_code)
            if (! $user) {
                $company = Company::where('company_type', 'organization')
                    ->where(function ($q) use ($normalizedId) {
                        $q->whereRaw('UPPER(organization_code) = ?', [$normalizedId])
                            ->orWhereRaw('UPPER(vendor_code) = ?', [$normalizedId]);
                    })
                    ->first();
                if ($company) {
                    $user = User::with(['role', 'company'])
                        ->where('company_id', $company->id)
                        ->whereHas('role', fn ($q) => $q->where('name', Role::ORGANIZATION))
                        ->orderBy('id')
                        ->first();
                }
            }
        }

        if (! $user || ! Hash::check($credentials['password'], $user->password)) {
            AuditLogService::record('auth.login_failed', "Failed portal login attempt for {$rawIdentifier}.", null, null, User::class, null, ['identifier' => $rawIdentifier], $request);
            return response()->json([
                'message' => $isEmail
                    ? 'Invalid Login ID or password. Please use your assigned Login ID.'
                    : 'Invalid Login ID or password.',
            ], 422);
        }

        if ($user->status !== 'active') {
            return response()->json([
                'message' => 'Your account is currently ' . $user->status . '. Contact your administrator.',
            ], 403);
        }

        if (! $user->company || $user->company->status !== 'active') {
            return response()->json([
                'message' => 'Your organization account is ' . ($user->company?->status ?? 'inactive') . '. Pending verification or suspended accounts cannot access the portal.',
            ], 403);
        }

        $user->update(['last_login_at' => now()]);
        if (! $user->user_code) {
            $prefix = $user->company?->company_type === 'owner'
                ? 'PCS'
                : ($user->company?->organization_code ?? $user->company?->vendor_code ?? 'ORG');
            $user->update(['user_code' => CodeGeneratorService::userCode($prefix, $user->role?->name)]);
        }

        $tokenName = ($credentials['remember'] ?? false) ? 'pcs-learnsphere-remember' : 'pcs-learnsphere-session';
        $token = $user->createToken($tokenName)->plainTextToken;

        AuditLogService::record('auth.login', "User {$user->user_code} ({$user->role?->name}) signed in.", $user->id, $user->company_id, User::class, $user->id, [], $request);

        return response()->json([
            'message' => 'Login successful.',
            'token' => $token,
            'user' => $this->formatUser($user->fresh(['role', 'company'])),
            'redirect_to' => $this->requiresFirstPasswordSetup($user) ? '/setup-password' : $this->resolveRedirect($user),
        ]);
    }

    /**
     * Dedicated Super Admin login endpoint (separate from ordinary user login).
     */
    public function adminLogin(Request $request): JsonResponse
    {
        $credentials = $request->validate([
            'email' => ['required', 'email', 'max:255'],
            'password' => ['required', 'string'],
            'remember' => ['sometimes', 'boolean'],
        ]);

        $email = strtolower(trim($credentials['email']));
        $user = User::with(['role', 'company'])
            ->whereRaw('LOWER(email) = ?', [$email])
            ->first();

        if (! $user || ! $user->isSuperAdmin() || ! Hash::check($credentials['password'], $user->password)) {
            AuditLogService::record('auth.admin_login_failed', "Failed admin login attempt for {$email}.", null, null, User::class, null, ['email' => $email], $request);
            return response()->json([
                'message' => 'Invalid administrator credentials.',
            ], 422);
        }

        if ($user->status !== 'active') {
            return response()->json([
                'message' => 'Administrator account is inactive.',
            ], 403);
        }

        $user->update(['last_login_at' => now()]);
        $tokenName = ($credentials['remember'] ?? false) ? 'pcs-admin-remember' : 'pcs-admin-session';
        $token = $user->createToken($tokenName)->plainTextToken;

        AuditLogService::record('auth.admin_login', "Super Admin {$user->email} signed in.", $user->id, $user->company_id, User::class, $user->id, [], $request);

        return response()->json([
            'message' => 'Administrator login successful.',
            'token' => $token,
            'user' => $this->formatUser($user->fresh(['role', 'company'])),
            'redirect_to' => '/super-admin/dashboard',
        ]);
    }

    /**
     * External Organization / College / Company Registration.
     * Saves application as Pending Verification; does NOT activate or issue tokens until Super Admin approves.
     */
    public function registerOrganization(Request $request): JsonResponse
    {
        $data = $request->validate([
            'company_name' => ['required', 'string', 'max:255'],
            'organization_type' => ['required', Rule::in(['College', 'College Management', 'University', 'Company', 'Institution', 'Training Partner', 'Other'])],
            'contact_person' => ['required', 'string', 'max:255'],
            'designation' => ['required', Rule::in(['Professor', 'HOD', 'Manager', 'Other'])],
            'company_email' => ['required', 'email', 'max:255', 'unique:companies,company_email', 'unique:users,email'],
            'phone' => ['required', 'string', 'max:40', 'regex:/^(?=(?:.*\d){10,15})[0-9+\-\s()]+$/'],
            'address' => ['required', 'string', 'max:500'],
            'state' => ['required', 'string', 'max:100'],
            'district' => ['required', 'string', 'max:100'],
            'timezone' => ['nullable', 'string', 'max:64', 'timezone'],
            'website' => ['nullable', 'url', 'max:255'],
            'registration_number' => ['required', 'string', 'max:100'],
            'proof_document' => ['required', 'file', 'mimes:pdf,png,jpg,jpeg,doc,docx', 'max:10240'],
            'additional_info' => ['nullable', 'string', 'max:2000'],
        ], [
            'phone.regex' => 'Please enter a valid contact number containing 10 to 15 digits.',
            'proof_document.required' => 'Please upload a supporting organization proof document (PDF, JPG, PNG, DOC, or DOCX).',
        ]);

        $file = $request->file('proof_document');
        $proofPath = $file->store('organization_proofs', 'local');
        $proofName = $file->getClientOriginalName();

        $company = Company::create([
            'vendor_code' => null,
            'organization_number' => null,
            'organization_code' => null,
            'company_name' => trim($data['company_name']),
            'company_email' => strtolower(trim($data['company_email'])),
            'company_type' => 'organization',
            'organization_type' => $data['organization_type'],
            'subscription_status' => 'pending',
            'status' => 'pending',
            'contact_person' => trim($data['contact_person']),
            'designation' => $data['designation'],
            'phone' => trim($data['phone']),
            'address' => trim($data['address']),
            'state' => trim($data['state']),
            'district' => trim($data['district']),
            'timezone' => ! empty($data['timezone'])
                ? $data['timezone']
                : TimezoneService::inferFromLocation($data['state'], $data['district'], $data['address']),
            'website' => $data['website'] ?? null,
            'registration_number' => trim($data['registration_number']),
            'proof_document_path' => $proofPath,
            'proof_document_name' => $proofName,
            'additional_info' => $data['additional_info'] ?? null,
            'brand_color' => '#2638A8',
        ]);

        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');

        TenantAccessService::notifySuperAdmins(
            'New Organization Verification Request',
            "{$company->company_name} ({$company->organization_type}) submitted an organization application for verification.",
            'warning',
            '/super-admin/institutions'
        );

        $superAdmins = User::whereHas('role', fn ($q) => $q->where('name', Role::SUPER_ADMIN))
            ->where('status', 'active')
            ->get();
        foreach ($superAdmins as $admin) {
            TenantAccessService::sendMailSafe(
                $admin->email,
                new PlatformNotificationMail(
                    mailSubject: "PCS LearnSphere — New Organization Application: {$company->company_name}",
                    recipientName: $admin->name,
                    heading: 'Organization Verification Required',
                    lines: [
                        "{$company->company_name} ({$company->organization_type}) has submitted an organization registration application.",
                        "Contact: {$company->contact_person} ({$company->designation}) · {$company->company_email} · {$company->phone}",
                        "Location: {$company->district}, {$company->state} · Registration ID: {$company->registration_number}",
                    ],
                    actionLabel: 'Review Organization Application',
                    actionUrl: "{$frontendUrl}/super-admin/companies",
                    highlightBox: "Organization: {$company->company_name}\nType: {$company->organization_type}\nStatus: Pending Verification"
                ),
                'organization_registration_submitted',
                ['company_id' => $company->id, 'recipient_user_id' => $admin->id, 'related_type' => Company::class, 'related_id' => $company->id]
            );
        }

        $applicantMail = TenantAccessService::sendMailSafe(
            $company->company_email,
            new PlatformNotificationMail(
                mailSubject: 'PCS LearnSphere — Organization Application Received (Pending Verification)',
                recipientName: $company->contact_person,
                heading: 'Application Submitted Successfully',
                lines: [
                    "Thank you for registering {$company->company_name} on PCS LearnSphere.",
                    'Your application and supporting organization proof document are currently Pending Verification by PCS Super Admin.',
                    'Once approved, you will receive your unique Organization ID and secure login setup credentials via email.',
                ],
                highlightBox: "Organization: {$company->company_name}\nStatus: Pending Verification\nRegistration Number: {$company->registration_number}"
            ),
            'organization_application_acknowledgement',
            ['company_id' => $company->id, 'related_type' => Company::class, 'related_id' => $company->id]
        );

        AuditLogService::record('organization.application_submitted', "Organization application submitted by {$company->company_name} ({$company->company_email}).", null, $company->id, Company::class, $company->id, [], $request);

        return response()->json([
            'message' => 'Your organization registration has been submitted and is pending Super Admin verification. You will receive your Organization ID and login instructions by email once approved.',
            'application' => [
                'id' => $company->id,
                'company_name' => $company->company_name,
                'organization_type' => $company->organization_type,
                'status' => $company->status,
            ],
            'email_delivery' => $applicantMail,
        ], 201);
    }

    /**
     * Non-enumerating Forgot Password request for all roles.
     * Issues a single-use, expiring (60 min) token via email.
     */
    public function forgotPassword(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'email'],
        ]);

        $email = strtolower(trim($data['email']));
        $user = User::with(['role', 'company'])
            ->whereRaw('LOWER(email) = ?', [$email])
            ->first();

        if ($user && $user->status === 'active') {
            $plainToken = Str::random(48);
            DB::table('password_reset_tokens')->updateOrInsert(
                ['email' => $user->email],
                ['token' => Hash::make($plainToken), 'created_at' => now()]
            );

            $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
            $resetLink = "{$frontendUrl}/forgot-password?email=" . urlencode($user->email) . '&token=' . urlencode($plainToken);

            TenantAccessService::sendMailSafe(
                $user->email,
                new PlatformNotificationMail(
                    mailSubject: 'PCS LearnSphere — Password Reset Verification',
                    recipientName: $user->name,
                    heading: 'Password Reset Requested',
                    lines: [
                        'We received a request to reset your PCS LearnSphere password. This single-use verification token expires in 60 minutes.',
                        'Use the reset link or copy the verification token below on the Forgot Password page.',
                    ],
                    actionLabel: 'Reset Password',
                    actionUrl: $resetLink,
                    highlightBox: "Verification Token:\n{$plainToken}"
                ),
                'password_reset',
                [
                    'company_id' => $user->company_id,
                    'recipient_user_id' => $user->id,
                    'related_type' => User::class,
                    'related_id' => $user->id,
                ]
            );

            AuditLogService::record('auth.password_reset_requested', "Password reset requested for {$user->email}.", $user->id, $user->company_id, User::class, $user->id, [], $request);
        }

        // Always return identical non-enumerating response
        return response()->json([
            'message' => 'If an account with that email exists, password reset instructions have been sent.',
        ]);
    }

    public function resetPassword(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'email'],
            'token' => ['required', 'string'],
            'password' => ['required', 'confirmed', Password::min(8)],
        ]);

        $email = strtolower(trim($data['email']));
        $record = DB::table('password_reset_tokens')
            ->whereRaw('LOWER(email) = ?', [$email])
            ->first();

        if (! $record || ! Hash::check($data['token'], $record->token)) {
            return response()->json(['message' => 'Invalid or expired password reset token.'], 422);
        }

        if ($record->created_at && Carbon::parse($record->created_at)->addMinutes(60)->isPast()) {
            DB::table('password_reset_tokens')->whereRaw('LOWER(email) = ?', [$email])->delete();
            return response()->json(['message' => 'Password reset token has expired. Please request a new one.'], 422);
        }

        $user = User::whereRaw('LOWER(email) = ?', [$email])->firstOrFail();
        $user->update([
            'password' => Hash::make($data['password']),
            'must_change_password' => false,
        ]);

        // Single-use token cleanup and revoke old sessions
        DB::table('password_reset_tokens')->whereRaw('LOWER(email) = ?', [$email])->delete();
        $user->tokens()->delete();

        AuditLogService::record('auth.password_reset', "Password reset completed for {$user->email}.", $user->id, $user->company_id, User::class, $user->id, [], $request);

        return response()->json(['message' => 'Your password has been updated. You can now sign in.']);
    }

    /**
     * Mandatory first-login password setup when an account was provisioned with temporary credentials.
     */
    public function setupFirstPassword(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $this->requiresFirstPasswordSetup($user)) {
            return response()->json([
                'message' => 'Password setup is only available on first login with temporary credentials. Use Forgot Password to reset your password.',
            ], 403);
        }

        $data = $request->validate([
            'password' => ['required', 'confirmed', Password::min(8)],
        ]);

        if (Hash::check($data['password'], $user->password)) {
            return response()->json([
                'message' => 'Please choose a new password different from your temporary password.',
            ], 422);
        }

        $user->update([
            'password' => Hash::make($data['password']),
            'must_change_password' => false,
        ]);

        AuditLogService::record('auth.first_password_setup', "First-login password set for {$user->user_code}.", $user->id, $user->company_id, User::class, $user->id, [], $request);

        return response()->json([
            'message' => 'Password setup completed. Welcome to PCS LearnSphere!',
            'user' => $this->formatUser($user->fresh(['role', 'company'])),
            'redirect_to' => $this->resolveRedirect($user),
        ]);
    }

    public function me(Request $request): JsonResponse
    {
        $user = $request->user()->load(['role', 'company']);
        $unreadCount = $user->appNotifications()->where('is_read', false)->count();

        return response()->json([
            'user' => $this->formatUser($user),
            'unread_notifications' => $unreadCount,
            'redirect_to' => $this->requiresFirstPasswordSetup($user) ? '/setup-password' : $this->resolveRedirect($user),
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
            'timezone' => ['nullable', 'string', 'max:64', 'timezone'],
            'company_timezone' => ['nullable', 'string', 'max:64', 'timezone'],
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
            'timezone' => array_key_exists('timezone', $data) ? ($data['timezone'] ?: null) : $user->timezone,
            'avatar' => $data['avatar'] ?? $user->avatar,
            'notification_preferences' => $data['notification_preferences'] ?? $user->notification_preferences,
        ]);

        if ($user->isOrganization() && array_key_exists('company_timezone', $data) && $user->company) {
            $user->company->update([
                'timezone' => $data['company_timezone'] ?: null,
            ]);
        }

        $user->load(['role', 'company']);

        return response()->json([
            'message' => 'Profile updated successfully.',
            'user' => $this->formatUser($user),
        ]);
    }

    public function updatePassword(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json([
                'message' => 'Password changes in profile are disabled. Please use the Forgot Password flow.',
            ], 403);
        }

        $data = $request->validate([
            'current_password' => ['required', 'string'],
            'password' => ['required', 'confirmed', Password::min(8)],
        ]);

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
            ->get(['id', 'organization_number', 'organization_code', 'company_name', 'company_type', 'organization_type', 'company_logo']);

        return response()->json(['companies' => $companies]);
    }

    private function formatUser(User $user): array
    {
        $user->loadMissing([
            'institution:id,institution_code,name,institution_type',
            'course:id,title,course_code',
        ]);

        return [
            'id' => $user->id,
            'user_code' => $user->user_code,
            'name' => $user->name,
            'email' => $user->email,
            'phone' => $user->phone,
            'college_name' => $user->college_name,
            'degree' => $user->degree,
            'purpose_of_joining' => $user->purpose_of_joining,
            'course_id' => $user->course_id,
            'course' => $user->course,
            'avatar' => $user->avatar,
            'avatar_url' => $user->avatar ? url('/api/storage/' . ltrim($user->avatar, '/')) : null,
            'job_title' => $user->job_title,
            'bio' => $user->bio,
            'expertise' => $user->expertise,
            'availability_notes' => $user->availability_notes,
            'timezone' => $user->timezone,
            'effective_timezone' => TimezoneService::resolveForUser($user),
            'management_type' => $user->management_type ?? 'organization',
            'institution_id' => $user->institution_id,
            'institution' => $user->institution,
            'status' => $user->status,
            'must_change_password' => $this->requiresFirstPasswordSetup($user),
            'last_login_at' => $user->last_login_at,
            'notification_preferences' => $user->notification_preferences ?? ['email' => true, 'in_app' => true],
            'role_id' => $user->role_id,
            'role' => $user->role?->name,
            'role_display_name' => $user->role?->display_name,
            'company_id' => $user->company_id,
            'company' => $user->company ? [
                'id' => $user->company->id,
                'organization_number' => $user->company->organization_number,
                'organization_code' => $user->company->organization_code,
                'organization_label' => $user->company->organization_label,
                'company_name' => $user->company->company_name,
                'company_email' => $user->company->company_email,
                'company_logo' => $user->company->company_logo,
                'company_logo_url' => $user->company->company_logo ? url('/api/storage/' . ltrim($user->company->company_logo, '/')) : null,
                'company_type' => $user->company->company_type,
                'organization_type' => $user->company->organization_type,
                'status' => $user->company->status,
                'brand_color' => $user->company->brand_color,
                'address' => $user->company->address,
                'state' => $user->company->state,
                'district' => $user->company->district,
                'timezone' => $user->company->timezone,
                'effective_timezone' => TimezoneService::resolveForCompany($user->company),
            ] : null,
        ];
    }

    private function requiresFirstPasswordSetup(User $user): bool
    {
        $user->loadMissing('role');

        return (bool) $user->must_change_password
            && ! in_array($user->role?->name, [Role::TRAINER, Role::STUDENT], true);
    }

    private function resolveRedirect(User $user): string
    {
        $role = $user->role?->name;

        if ($role === Role::SUPER_ADMIN) {
            return '/super-admin/dashboard';
        }

        if ($role === Role::ORGANIZATION) {
            return '/organization/dashboard';
        }

        if ($role === Role::TRAINER) {
            return '/trainer/dashboard';
        }

        return '/student/dashboard';
    }
}
