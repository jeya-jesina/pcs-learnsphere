<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\PlatformNotificationMail;
use App\Models\Assignment;
use App\Models\AssignmentSubmission;
use App\Models\Attendance;
use App\Models\AuditLog;
use App\Models\Batch;
use App\Models\Certificate;
use App\Models\Company;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\Enrollment;
use App\Models\Payment;
use App\Models\PlatformSetting;
use App\Models\Quiz;
use App\Models\QuizAttempt;
use App\Models\Role;
use App\Models\SubscriptionPlan;
use App\Models\TrainerAssignment;
use App\Models\User;
use App\Models\VendorSubscription;
use App\Services\AuditLogService;
use App\Services\CodeGeneratorService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;
use Symfony\Component\HttpFoundation\StreamedResponse;

class SuperAdminController extends Controller
{
    public function companies(Request $request): JsonResponse
    {
        $status = $request->string('status')->toString();
        $search = $request->string('search')->toString();

        $companies = Company::query()
            ->withCount([
                'users as trainers_count' => fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', Role::TRAINER)),
                'users as students_count' => fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', Role::STUDENT)),
                'courses',
                'batches',
            ])
            ->when($status, fn ($q) => $q->where('status', $status))
            ->when($search, fn ($q) => $q->where(function ($sub) use ($search) {
                $sub->where('company_name', 'like', "%{$search}%")
                    ->orWhere('company_email', 'like', "%{$search}%")
                    ->orWhere('vendor_code', 'like', "%{$search}%");
            }))
            ->orderByRaw("CASE WHEN company_type = 'owner' THEN 0 ELSE 1 END")
            ->latest()
            ->get()
            ->map(function (Company $c) {
                return [
                    ...$c->toArray(),
                    'company_logo_url' => $c->company_logo ? url('/api/storage/' . ltrim($c->company_logo, '/')) : null,
                ];
            });

        return response()->json(['companies' => $companies]);
    }

    public function storeCompany(Request $request): JsonResponse
    {
        $data = $request->validate([
            'company_name' => ['required', 'string', 'max:255'],
            'company_email' => ['required', 'email', 'max:255', 'unique:companies,company_email', 'unique:users,email'],
            'contact_person' => ['required', 'string', 'max:255'],
            'phone' => ['required', 'string', 'max:40'],
            'address' => ['required', 'string', 'max:500'],
            'registration_number' => ['nullable', 'string', 'max:100'],
            'gst_number' => ['nullable', 'string', 'max:50'],
            'subscription_plan_id' => ['nullable', 'integer', 'exists:subscription_plans,id'],
            'subscription_expiry' => ['nullable', 'date'],
            'status' => ['sometimes', Rule::in(['active', 'pending', 'suspended'])],
            'brand_color' => ['nullable', 'string', 'max:20'],
            'company_logo' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp,svg', 'max:2048'],
        ]);

        $vendorRole = Role::where('name', Role::VENDOR)->firstOrFail();
        $logoPath = $request->hasFile('company_logo')
            ? $request->file('company_logo')->store('company_logos', 'public')
            : null;

        $tempPassword = Str::random(10) . '@9A';
        $plan = ! empty($data['subscription_plan_id'])
            ? SubscriptionPlan::find($data['subscription_plan_id'])
            : null;

        [$company, $vendorAdmin] = DB::transaction(function () use ($data, $vendorRole, $logoPath, $tempPassword, $plan) {
            $vendorCode = CodeGeneratorService::vendorCode();
            $expiry = ! empty($data['subscription_expiry'])
                ? \Illuminate\Support\Carbon::parse($data['subscription_expiry'])
                : ($plan ? now()->addDays($plan->duration_days) : null);

            $company = Company::create([
                'vendor_code' => $vendorCode,
                'company_name' => $data['company_name'],
                'company_email' => $data['company_email'],
                'company_logo' => $logoPath,
                'company_type' => 'vendor',
                'subscription_status' => $plan ? 'active' : 'pending',
                'subscription_expiry' => $expiry,
                'status' => $data['status'] ?? 'active',
                'contact_person' => $data['contact_person'],
                'phone' => $data['phone'],
                'address' => $data['address'],
                'registration_number' => $data['registration_number'] ?? null,
                'gst_number' => $data['gst_number'] ?? null,
                'brand_color' => $data['brand_color'] ?? '#2638A8',
            ]);

            $vendorAdmin = User::create([
                'user_code' => CodeGeneratorService::userCode($vendorCode),
                'company_id' => $company->id,
                'role_id' => $vendorRole->id,
                'name' => $data['contact_person'],
                'email' => $data['company_email'],
                'phone' => $data['phone'],
                'job_title' => 'Company Administrator',
                'password' => Hash::make($tempPassword),
                'status' => 'active',
                'must_change_password' => true,
                'email_verified_at' => now(),
            ]);

            if ($plan) {
                $txRef = 'ADM_SUB_' . strtoupper(Str::random(10));
                $subscription = VendorSubscription::create([
                    'company_id' => $company->id,
                    'subscription_plan_id' => $plan->id,
                    'amount' => $plan->price,
                    'status' => 'active',
                    'starts_at' => now(),
                    'ends_at' => $expiry,
                    'payment_reference' => $txRef,
                ]);

                Payment::create([
                    'company_id' => $company->id,
                    'user_id' => $vendorAdmin->id,
                    'subscription_id' => $subscription->id,
                    'payment_type' => 'vendor_subscription',
                    'gateway' => 'super_admin_provisioned',
                    'transaction_reference' => $txRef,
                    'amount' => $plan->price,
                    'currency' => 'INR',
                    'status' => 'completed',
                    'paid_at' => now(),
                ]);
            }

            return [$company, $vendorAdmin];
        });

        TenantAccessService::sendMailSafe(
            $vendorAdmin->email,
            new PlatformNotificationMail(
                mailSubject: 'PCS LearnSphere — Your Vendor Portal Credentials',
                recipientName: $vendorAdmin->name,
                heading: 'Welcome to PCS LearnSphere',
                lines: [
                    "Your organization {$company->company_name} (Vendor ID: {$company->vendor_code}) has been provisioned by PCS Super Admin.",
                    'Sign in with the credentials below and change your temporary password on first login.',
                ],
                actionLabel: 'Sign In to Vendor Portal',
                actionUrl: rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/') . '/login',
                highlightBox: "Vendor ID: {$company->vendor_code}\nUser ID: {$vendorAdmin->user_code}\nEmail: {$vendorAdmin->email}\nTemporary Password: {$tempPassword}"
            )
        );

        AuditLogService::record(
            'company.created',
            "Super Admin provisioned vendor {$company->company_name} ({$company->vendor_code}).",
            $request->user()->id,
            $company->id,
            Company::class,
            $company->id,
            ['vendor_code' => $company->vendor_code, 'plan_id' => $plan?->id],
            $request
        );

        return response()->json([
            'message' => 'Vendor company created and credentials emailed.',
            'company' => $company->fresh(),
            'vendor_admin' => $vendorAdmin->load('role'),
        ], 201);
    }

    public function updateCompanyStatus(Request $request, Company $company): JsonResponse
    {
        if ($company->isOwner()) {
            return response()->json(['message' => 'Cannot alter PCS platform owner status.'], 422);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['active', 'pending', 'rejected', 'suspended'])],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        $oldStatus = $company->status;
        $company->update(['status' => $data['status']]);

        $vendorAdmin = User::where('company_id', $company->id)
            ->whereHas('role', fn ($q) => $q->where('name', Role::VENDOR))
            ->first();

        if ($vendorAdmin) {
            $msg = $data['status'] === 'active'
                ? 'Your vendor account has been approved! Please select a subscription plan to activate full access.'
                : "Your vendor company status was updated to {$data['status']}." . (! empty($data['notes']) ? " Note: {$data['notes']}" : '');

            TenantAccessService::notify(
                $vendorAdmin->id,
                'Company Status Updated',
                $msg,
                $data['status'] === 'active' ? 'success' : 'warning',
                $data['status'] === 'active' ? '/vendor/subscription' : '/vendor/pending-approval',
                $company->id,
                true
            );
        }

        AuditLogService::record(
            'company.status_updated',
            "Company {$company->company_name} status changed from {$oldStatus} to {$data['status']}.",
            $request->user()->id,
            $company->id,
            Company::class,
            $company->id,
            ['old_status' => $oldStatus, 'new_status' => $data['status']],
            $request
        );

        return response()->json([
            'message' => "Company status updated to {$data['status']}.",
            'company' => $company->fresh(),
        ]);
    }

    public function users(Request $request): JsonResponse
    {
        $role = $request->string('role')->toString();
        $companyId = $request->integer('company_id') ?: null;
        $search = $request->string('search')->toString();

        $users = User::with(['role:id,name,display_name', 'company:id,vendor_code,company_name,company_type'])
            ->when($role, fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', $role)))
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->when($search, fn ($q) => $q->where(function ($sub) use ($search) {
                $sub->where('name', 'like', "%{$search}%")
                    ->orWhere('email', 'like', "%{$search}%")
                    ->orWhere('user_code', 'like', "%{$search}%");
            }))
            ->latest()
            ->get();

        return response()->json(['users' => $users]);
    }

    public function storeUser(Request $request): JsonResponse
    {
        $data = $request->validate([
            'company_id' => ['required', 'integer', 'exists:companies,id'],
            'role' => ['required', Rule::in([Role::TRAINER, Role::STUDENT, Role::VENDOR])],
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'email', 'max:255', 'unique:users,email'],
            'phone' => ['nullable', 'string', 'max:40'],
            'job_title' => ['nullable', 'string', 'max:120'],
            'expertise' => ['nullable', 'string', 'max:255'],
            'password' => ['nullable', Password::min(8)],
        ]);

        $company = Company::findOrFail($data['company_id']);
        if (in_array($data['role'], [Role::TRAINER, Role::STUDENT], true)) {
            if ($quotaError = TenantAccessService::checkVendorQuota($company, $data['role'])) {
                return response()->json(['message' => $quotaError], 422);
            }
        }

        $role = Role::where('name', $data['role'])->firstOrFail();
        $plainPassword = ! empty($data['password']) ? $data['password'] : (Str::random(10) . '@9A');
        $prefix = $company->company_type === 'owner' ? 'PCS' : ($company->vendor_code ?? 'VND');

        $user = User::create([
            'user_code' => CodeGeneratorService::userCode($prefix),
            'company_id' => $company->id,
            'role_id' => $role->id,
            'name' => $data['name'],
            'email' => $data['email'],
            'phone' => $data['phone'] ?? null,
            'job_title' => $data['job_title'] ?? null,
            'expertise' => $data['expertise'] ?? null,
            'password' => Hash::make($plainPassword),
            'status' => 'active',
            'must_change_password' => empty($data['password']),
            'email_verified_at' => now(),
        ]);

        TenantAccessService::sendMailSafe(
            $user->email,
            new PlatformNotificationMail(
                mailSubject: 'PCS LearnSphere — Your Account Credentials',
                recipientName: $user->name,
                heading: 'Your PCS LearnSphere Account is Ready',
                lines: [
                    "An account ({$user->user_code}) has been created for you under {$company->company_name} with role: {$role->display_name}.",
                    $data['role'] === Role::STUDENT
                        ? 'Explore the Course Catalog after signing in to select a course and submit an enrollment request.'
                        : 'Sign in with your credentials below and update your password on first login.',
                ],
                actionLabel: 'Sign In Now',
                actionUrl: rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/') . '/login',
                highlightBox: "User ID: {$user->user_code}\nEmail: {$user->email}\nTemporary Password: {$plainPassword}"
            )
        );

        AuditLogService::record(
            'user.created',
            "Super Admin created {$role->name} user {$user->email} ({$user->user_code}).",
            $request->user()->id,
            $company->id,
            User::class,
            $user->id,
            ['role' => $role->name],
            $request
        );

        return response()->json([
            'message' => 'User created and credentials emailed.',
            'user' => $user->load(['role', 'company']),
        ], 201);
    }

    public function updateUserStatus(Request $request, User $user): JsonResponse
    {
        if ($user->id === $request->user()->id) {
            return response()->json(['message' => 'Cannot deactivate your own account.'], 422);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['active', 'inactive', 'pending'])],
        ]);

        $oldStatus = $user->status;
        $user->update(['status' => $data['status']]);
        if ($data['status'] !== 'active') {
            $user->tokens()->delete();
        }

        AuditLogService::record(
            'user.status_updated',
            "User {$user->email} status changed from {$oldStatus} to {$data['status']}.",
            $request->user()->id,
            $user->company_id,
            User::class,
            $user->id,
            [],
            $request
        );

        return response()->json(['message' => 'User status updated.', 'user' => $user->load(['role', 'company'])]);
    }

    public function plans(): JsonResponse
    {
        $plans = SubscriptionPlan::withCount('vendorSubscriptions')->orderBy('price')->get();
        return response()->json(['plans' => $plans]);
    }

    public function storePlan(Request $request): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'description' => ['nullable', 'string'],
            'price' => ['required', 'numeric', 'min:0'],
            'duration_days' => ['required', 'integer', 'min:1'],
            'billing_cycle' => ['required', Rule::in(['monthly', 'quarterly', 'yearly'])],
            'max_trainers' => ['required', 'integer', 'min:1'],
            'max_students' => ['required', 'integer', 'min:1'],
            'max_courses' => ['required', 'integer', 'min:1'],
            'features' => ['nullable', 'array'],
            'is_popular' => ['sometimes', 'boolean'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $plan = SubscriptionPlan::create([
            ...$data,
            'slug' => Str::slug($data['name']) . '-' . Str::random(4),
        ]);

        AuditLogService::record('plan.created', "Subscription plan {$plan->name} created.", $request->user()->id, $request->user()->company_id, SubscriptionPlan::class, $plan->id, [], $request);

        return response()->json(['message' => 'Subscription plan created.', 'plan' => $plan], 201);
    }

    public function updatePlan(Request $request, SubscriptionPlan $plan): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'description' => ['nullable', 'string'],
            'price' => ['required', 'numeric', 'min:0'],
            'duration_days' => ['required', 'integer', 'min:1'],
            'billing_cycle' => ['required', Rule::in(['monthly', 'quarterly', 'yearly'])],
            'max_trainers' => ['required', 'integer', 'min:1'],
            'max_students' => ['required', 'integer', 'min:1'],
            'max_courses' => ['required', 'integer', 'min:1'],
            'features' => ['nullable', 'array'],
            'is_popular' => ['sometimes', 'boolean'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $plan->update($data);
        AuditLogService::record('plan.updated', "Subscription plan {$plan->name} updated.", $request->user()->id, $request->user()->company_id, SubscriptionPlan::class, $plan->id, [], $request);

        return response()->json(['message' => 'Subscription plan updated.', 'plan' => $plan->fresh()]);
    }

    public function categories(): JsonResponse
    {
        return response()->json([
            'categories' => CourseCategory::withCount('courses')->orderBy('name')->get(),
        ]);
    }

    public function storeCategory(Request $request): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'description' => ['nullable', 'string'],
            'icon' => ['nullable', 'string', 'max:50'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $category = CourseCategory::create([
            'company_id' => $request->user()->company_id,
            'name' => $data['name'],
            'slug' => Str::slug($data['name']) . '-' . Str::random(3),
            'description' => $data['description'] ?? null,
            'icon' => $data['icon'] ?? 'BookOpen',
            'is_active' => $data['is_active'] ?? true,
        ]);

        return response()->json(['message' => 'Category created.', 'category' => $category], 201);
    }

    public function deleteCategory(CourseCategory $category): JsonResponse
    {
        if ($category->courses()->exists()) {
            return response()->json(['message' => 'Cannot delete category with existing courses.'], 422);
        }
        $category->delete();

        return response()->json(['message' => 'Category deleted.']);
    }

    public function payments(Request $request): JsonResponse
    {
        $companyId = $request->integer('company_id') ?: null;

        $payments = Payment::with(['company:id,company_name', 'user:id,name,email', 'course:id,title', 'subscription.plan:id,name'])
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->latest()
            ->get();

        return response()->json(['payments' => $payments]);
    }

    public function reports(): JsonResponse
    {
        $companies = Company::withCount([
            'users as students_count' => fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', Role::STUDENT)),
            'users as trainers_count' => fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', Role::TRAINER)),
            'courses',
            'enrollments',
            'batches',
        ])
            ->withSum(['payments as total_revenue' => fn ($q) => $q->where('status', 'completed')], 'amount')
            ->get();

        $trainerSharingCount = TrainerAssignment::count();

        return response()->json([
            'company_breakdown' => $companies,
            'total_platform_revenue' => (float) Payment::where('status', 'completed')->sum('amount'),
            'course_revenue' => (float) Payment::where('status', 'completed')->where('payment_type', 'course_enrollment')->sum('amount'),
            'subscription_revenue' => (float) Payment::where('status', 'completed')->where('payment_type', 'vendor_subscription')->sum('amount'),
            'pending_payments_amount' => (float) Payment::where('status', 'pending')->sum('amount'),
            'trainer_sharing_count' => $trainerSharingCount,
            'certificates_issued' => Certificate::where('status', 'valid')->count(),
            'active_batches' => Batch::where('status', 'active')->count(),
        ]);
    }

    public function exportReportCsv(): StreamedResponse
    {
        $companies = Company::withCount([
            'users as students_count' => fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', Role::STUDENT)),
            'users as trainers_count' => fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', Role::TRAINER)),
            'courses',
            'enrollments',
        ])
            ->withSum(['payments as total_revenue' => fn ($q) => $q->where('status', 'completed')], 'amount')
            ->get();

        return response()->streamDownload(function () use ($companies) {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['Vendor ID', 'Company Name', 'Type', 'Status', 'Subscription', 'Students', 'Trainers', 'Courses', 'Enrollments', 'Revenue (INR)']);
            foreach ($companies as $c) {
                fputcsv($out, [
                    $c->vendor_code ?? ('COMP-' . $c->id),
                    $c->company_name,
                    $c->company_type,
                    $c->status,
                    $c->subscription_status,
                    $c->students_count,
                    $c->trainers_count,
                    $c->courses_count,
                    $c->enrollments_count,
                    (float) ($c->total_revenue ?? 0),
                ]);
            }
            fclose($out);
        }, 'pcs-learnsphere-platform-report.csv', ['Content-Type' => 'text/csv']);
    }

    public function courseMonitor(Course $course): JsonResponse
    {
        $course->load([
            'company:id,company_name',
            'category:id,name',
            'instructor:id,name,email,user_code',
            'trainers:id,name,email,user_code,expertise,company_id',
            'modules.lessons',
            'batches.trainers:id,name,email',
            'batches.participatingCompanies:id,company_name',
        ]);

        $enrollments = Enrollment::with(['user:id,name,email,user_code,company_id', 'company:id,company_name', 'batch:id,name,batch_code'])
            ->where('course_id', $course->id)
            ->latest()
            ->get();

        $companyCounts = $enrollments->groupBy('company_id')->map(function ($group) {
            $first = $group->first();
            return [
                'company_id' => $first->company_id,
                'company_name' => $first->company?->company_name ?? 'Unknown',
                'total_students' => $group->count(),
                'completed_students' => $group->where('status', 'completed')->count(),
                'avg_progress' => (int) round($group->avg('progress_percent') ?? 0),
            ];
        })->values();

        $assignments = Assignment::withCount('submissions')->where('course_id', $course->id)->get();
        $quizzes = Quiz::withCount('attempts')->where('course_id', $course->id)->get();
        $attendanceSummary = Attendance::where('course_id', $course->id)
            ->selectRaw('status, count(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status');
        $certificates = Certificate::with('user:id,name,email,user_code')
            ->where('course_id', $course->id)
            ->latest('issued_at')
            ->get();

        return response()->json([
            'course' => $course,
            'enrollments' => $enrollments,
            'company_breakdown' => $companyCounts,
            'assignments' => $assignments,
            'quizzes' => $quizzes,
            'attendance_summary' => $attendanceSummary,
            'certificates' => $certificates,
            'summary' => [
                'total_enrolled' => $enrollments->count(),
                'avg_progress' => (int) round($enrollments->avg('progress_percent') ?? 0),
                'completed_count' => $enrollments->where('status', 'completed')->count(),
                'certificates_count' => $certificates->count(),
                'assignment_submissions' => AssignmentSubmission::whereIn('assignment_id', $assignments->pluck('id'))->count(),
                'quiz_attempts' => QuizAttempt::whereIn('quiz_id', $quizzes->pluck('id'))->count(),
            ],
        ]);
    }

    public function auditLogs(Request $request): JsonResponse
    {
        $companyId = $request->integer('company_id') ?: null;
        $action = $request->string('action')->toString();

        $logs = AuditLog::with(['user:id,name,email,user_code', 'company:id,company_name'])
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->when($action, fn ($q) => $q->where('action', 'like', "%{$action}%"))
            ->latest('created_at')
            ->take(100)
            ->get();

        return response()->json(['audit_logs' => $logs]);
    }

    public function settings(): JsonResponse
    {
        return response()->json([
            'settings' => PlatformSetting::orderBy('group')->orderBy('key')->get(),
        ]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $data = $request->validate([
            'settings' => ['required', 'array'],
            'settings.*.key' => ['required', 'string'],
            'settings.*.value' => ['nullable', 'string'],
        ]);

        foreach ($data['settings'] as $item) {
            PlatformSetting::updateOrCreate(
                ['key' => $item['key']],
                ['value' => $item['value'] ?? '']
            );
        }

        AuditLogService::record('settings.updated', 'Platform settings updated by Super Admin.', $request->user()->id, $request->user()->company_id, null, null, [], $request);

        return response()->json([
            'message' => 'Platform settings saved.',
            'settings' => PlatformSetting::orderBy('group')->orderBy('key')->get(),
        ]);
    }
}
