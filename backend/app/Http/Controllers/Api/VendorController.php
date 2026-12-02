<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\PlatformNotificationMail;
use App\Models\AssignmentSubmission;
use App\Models\Attendance;
use App\Models\AuditLog;
use App\Models\Batch;
use App\Models\Certificate;
use App\Models\CompanyCourseOffering;
use App\Models\Course;
use App\Models\Enrollment;
use App\Models\Payment;
use App\Models\QuizAttempt;
use App\Models\Role;
use App\Models\SubscriptionPlan;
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

class VendorController extends Controller
{
    public function company(Request $request): JsonResponse
    {
        $company = $request->user()->company()->firstOrFail();

        return response()->json([
            'company' => [
                ...$company->toArray(),
                'company_logo_url' => $company->company_logo ? url('/api/storage/' . ltrim($company->company_logo, '/')) : null,
            ],
        ]);
    }

    public function updateCompany(Request $request): JsonResponse
    {
        $company = $request->user()->company()->firstOrFail();

        $data = $request->validate([
            'company_name' => ['required', 'string', 'max:255'],
            'contact_person' => ['required', 'string', 'max:255'],
            'phone' => ['required', 'string', 'max:40'],
            'address' => ['required', 'string', 'max:500'],
            'registration_number' => ['nullable', 'string', 'max:100'],
            'gst_number' => ['nullable', 'string', 'max:50'],
            'brand_color' => ['nullable', 'string', 'max:20'],
            'company_logo' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp,svg', 'max:2048'],
        ]);

        if ($request->hasFile('company_logo')) {
            $data['company_logo'] = $request->file('company_logo')->store('company_logos', 'public');
        }

        $company->update([
            'company_name' => $data['company_name'],
            'contact_person' => $data['contact_person'],
            'phone' => $data['phone'],
            'address' => $data['address'],
            'registration_number' => $data['registration_number'] ?? $company->registration_number,
            'gst_number' => $data['gst_number'] ?? $company->gst_number,
            'brand_color' => $data['brand_color'] ?? $company->brand_color,
            'company_logo' => $data['company_logo'] ?? $company->company_logo,
        ]);

        AuditLogService::record('vendor.company_updated', 'Company profile updated.', $request->user()->id, $company->id, null, null, [], $request);

        return response()->json([
            'message' => 'Company profile updated.',
            'company' => [
                ...$company->fresh()->toArray(),
                'company_logo_url' => $company->company_logo ? url('/api/storage/' . ltrim($company->company_logo, '/')) : null,
            ],
        ]);
    }

    public function users(Request $request): JsonResponse
    {
        $companyId = $request->user()->company_id;
        $role = $request->string('role')->toString();

        $users = User::with('role:id,name,display_name')
            ->where('company_id', $companyId)
            ->when($role, fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', $role)))
            ->latest()
            ->get();

        return response()->json(['users' => $users]);
    }

    public function storeUser(Request $request): JsonResponse
    {
        $vendor = $request->user()->load('company');
        $company = $vendor->company;

        $data = $request->validate([
            'role' => ['required', Rule::in([Role::TRAINER, Role::STUDENT])],
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'email', 'max:255', 'unique:users,email'],
            'phone' => ['nullable', 'string', 'max:40'],
            'job_title' => ['nullable', 'string', 'max:120'],
            'expertise' => ['nullable', 'string', 'max:255'],
            'password' => ['nullable', Password::min(8)],
        ]);

        if ($quotaError = TenantAccessService::checkVendorQuota($company, $data['role'])) {
            return response()->json(['message' => $quotaError], 422);
        }

        $role = Role::where('name', $data['role'])->firstOrFail();
        $plainPassword = ! empty($data['password']) ? $data['password'] : (Str::random(10) . '@9A');
        $prefix = $company->vendor_code ?? 'VND';

        $user = User::create([
            'user_code' => CodeGeneratorService::userCode($prefix),
            'company_id' => $vendor->company_id,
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
                mailSubject: "PCS LearnSphere — {$company->company_name} Account Credentials",
                recipientName: $user->name,
                heading: 'Your Learning Account is Active',
                lines: [
                    "You have been added to {$company->company_name} on PCS LearnSphere as a {$role->display_name}.",
                    $data['role'] === Role::STUDENT
                        ? 'Log in and visit the Course Catalog to browse offerings and request course enrollment.'
                        : 'Log in using the credentials below and update your temporary password.',
                ],
                actionLabel: 'Sign In to Portal',
                actionUrl: rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/') . '/login',
                highlightBox: "User ID: {$user->user_code}\nEmail: {$user->email}\nTemporary Password: {$plainPassword}"
            )
        );

        AuditLogService::record(
            'vendor.user_created',
            "Vendor created {$data['role']} {$user->email} ({$user->user_code}).",
            $vendor->id,
            $company->id,
            User::class,
            $user->id,
            ['role' => $data['role']],
            $request
        );

        return response()->json([
            'message' => ucfirst($data['role']) . ' added to your company and credentials emailed.',
            'user' => $user->load('role'),
        ], 201);
    }

    public function bulkImportUsers(Request $request): JsonResponse
    {
        $vendor = $request->user()->load('company');
        $company = $vendor->company;

        $data = $request->validate([
            'members' => ['required', 'array', 'min:1', 'max:100'],
            'members.*.role' => ['required', Rule::in([Role::TRAINER, Role::STUDENT])],
            'members.*.name' => ['required', 'string', 'max:255'],
            'members.*.email' => ['required', 'email', 'max:255'],
            'members.*.phone' => ['nullable', 'string', 'max:40'],
            'members.*.job_title' => ['nullable', 'string', 'max:120'],
            'members.*.expertise' => ['nullable', 'string', 'max:255'],
        ]);

        $roles = Role::whereIn('name', [Role::TRAINER, Role::STUDENT])->get()->keyBy('name');
        $created = [];
        $skipped = [];

        foreach ($data['members'] as $row) {
            if (User::where('email', $row['email'])->exists()) {
                $skipped[] = ['email' => $row['email'], 'reason' => 'Email already exists'];
                continue;
            }
            if ($quotaError = TenantAccessService::checkVendorQuota($company, $row['role'])) {
                $skipped[] = ['email' => $row['email'], 'reason' => $quotaError];
                continue;
            }

            $tempPassword = Str::random(10) . '@9A';
            $user = User::create([
                'user_code' => CodeGeneratorService::userCode($company->vendor_code ?? 'VND'),
                'company_id' => $company->id,
                'role_id' => $roles[$row['role']]->id,
                'name' => $row['name'],
                'email' => $row['email'],
                'phone' => $row['phone'] ?? null,
                'job_title' => $row['job_title'] ?? null,
                'expertise' => $row['expertise'] ?? null,
                'password' => Hash::make($tempPassword),
                'status' => 'active',
                'must_change_password' => true,
                'email_verified_at' => now(),
            ]);

            TenantAccessService::sendMailSafe(
                $user->email,
                new PlatformNotificationMail(
                    mailSubject: "PCS LearnSphere — {$company->company_name} Account Credentials",
                    recipientName: $user->name,
                    heading: 'Your Account Has Been Created',
                    lines: ["Welcome to {$company->company_name} on PCS LearnSphere."],
                    actionLabel: 'Sign In',
                    actionUrl: rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/') . '/login',
                    highlightBox: "User ID: {$user->user_code}\nEmail: {$user->email}\nTemporary Password: {$tempPassword}"
                )
            );

            $created[] = $user;
        }

        AuditLogService::record('vendor.bulk_import', 'Bulk imported ' . count($created) . ' users.', $vendor->id, $company->id, null, null, ['skipped' => count($skipped)], $request);

        return response()->json([
            'message' => count($created) . ' member(s) imported, ' . count($skipped) . ' skipped.',
            'created_count' => count($created),
            'skipped' => $skipped,
        ], 201);
    }

    public function updateUserStatus(Request $request, User $user): JsonResponse
    {
        if ((int) $user->company_id !== (int) $request->user()->company_id) {
            return response()->json(['message' => 'Forbidden: user belongs to another company.'], 403);
        }

        if ($user->id === $request->user()->id) {
            return response()->json(['message' => 'Cannot change your own status.'], 422);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['active', 'inactive'])],
        ]);

        $user->update(['status' => $data['status']]);
        if ($data['status'] !== 'active') {
            $user->tokens()->delete();
        }

        AuditLogService::record('vendor.user_status_updated', "Member {$user->email} marked {$data['status']}.", $request->user()->id, $request->user()->company_id, User::class, $user->id, [], $request);

        return response()->json(['message' => 'Member status updated.', 'user' => $user->load('role')]);
    }

    public function enrollments(Request $request): JsonResponse
    {
        $companyId = $request->user()->company_id;

        $enrollments = Enrollment::with([
            'user:id,user_code,name,email',
            'course:id,title,price,duration',
            'batch:id,name,batch_code',
        ])
            ->where('company_id', $companyId)
            ->latest()
            ->get();

        return response()->json(['enrollments' => $enrollments]);
    }

    public function enrollStudent(Request $request): JsonResponse
    {
        $vendor = $request->user();

        $data = $request->validate([
            'user_id' => ['required', 'integer', 'exists:users,id'],
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
        ]);

        $student = User::with('role')->findOrFail($data['user_id']);
        $course = Course::findOrFail($data['course_id']);

        if ((int) $student->company_id !== (int) $vendor->company_id || $student->role?->name !== Role::STUDENT) {
            return response()->json(['message' => 'Forbidden: student must belong to your company.'], 403);
        }

        if ((int) $course->company_id !== (int) $vendor->company_id && ! $course->is_public) {
            return response()->json(['message' => 'Forbidden: cannot enroll in another company private course.'], 403);
        }

        $enrollment = Enrollment::updateOrCreate(
            ['user_id' => $student->id, 'course_id' => $course->id],
            [
                'company_id' => $vendor->company_id,
                'batch_id' => $data['batch_id'] ?? null,
                'status' => 'active',
                'reviewed_by' => $vendor->id,
                'reviewed_at' => now(),
                'enrolled_at' => now(),
            ]
        );

        TenantAccessService::notify(
            $student->id,
            'Course Enrollment Assigned',
            "You have been enrolled in {$course->title}.",
            'success',
            "/student/courses/{$course->id}",
            $vendor->company_id,
            true
        );

        return response()->json([
            'message' => 'Student enrolled successfully.',
            'enrollment' => $enrollment->load(['user:id,name,email', 'course:id,title', 'batch:id,name,batch_code']),
        ], 201);
    }

    public function courseOfferings(Request $request): JsonResponse
    {
        $companyId = $request->user()->company_id;

        $offerings = CompanyCourseOffering::with(['course.category:id,name', 'course.company:id,company_name'])
            ->where('company_id', $companyId)
            ->latest()
            ->get();

        $catalogCourses = Course::with(['category:id,name', 'company:id,company_name'])
            ->where('status', 'published')
            ->where(fn ($q) => $q->where('is_public', true)->orWhere('company_id', $companyId))
            ->get();

        return response()->json([
            'offerings' => $offerings,
            'available_courses' => $catalogCourses,
        ]);
    }

    public function upsertCourseOffering(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $targetCompanyId = $user->isSuperAdmin() && $request->filled('company_id')
            ? (int) $request->integer('company_id')
            : (int) $user->company_id;

        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'custom_fee' => ['nullable', 'numeric', 'min:0'],
            'schedule_summary' => ['nullable', 'string', 'max:255'],
            'requires_approval' => ['sometimes', 'boolean'],
            'is_enabled' => ['sometimes', 'boolean'],
            'max_seats' => ['nullable', 'integer', 'min:1'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', 'after_or_equal:starts_at'],
        ]);

        $course = Course::findOrFail($data['course_id']);
        if (! $user->isSuperAdmin() && ! $course->is_public && (int) $course->company_id !== $targetCompanyId) {
            return response()->json(['message' => 'Forbidden: cannot offer another company private course.'], 403);
        }

        $offering = CompanyCourseOffering::updateOrCreate(
            ['company_id' => $targetCompanyId, 'course_id' => $course->id],
            [
                'custom_fee' => $data['custom_fee'] ?? null,
                'schedule_summary' => $data['schedule_summary'] ?? null,
                'requires_approval' => $data['requires_approval'] ?? true,
                'is_enabled' => $data['is_enabled'] ?? true,
                'max_seats' => $data['max_seats'] ?? null,
                'starts_at' => $data['starts_at'] ?? null,
                'ends_at' => $data['ends_at'] ?? null,
            ]
        );

        AuditLogService::record('offering.saved', "Course offering saved for {$course->title}.", $user->id, $targetCompanyId, CompanyCourseOffering::class, $offering->id, [], $request);

        return response()->json([
            'message' => 'Company course offering saved.',
            'offering' => $offering->load(['course:id,title,price', 'company:id,company_name']),
        ], 201);
    }

    public function subscriptions(Request $request): JsonResponse
    {
        $company = $request->user()->company()->firstOrFail();

        $subscriptions = VendorSubscription::with('plan')
            ->where('company_id', $company->id)
            ->latest()
            ->get();

        $plans = SubscriptionPlan::where('is_active', true)->orderBy('price')->get();

        return response()->json([
            'company' => $company,
            'subscriptions' => $subscriptions,
            'plans' => $plans,
        ]);
    }

    public function checkoutSubscription(Request $request): JsonResponse
    {
        $user = $request->user()->load('company');
        $company = $user->company;

        if ($company->status !== 'active') {
            return response()->json([
                'message' => 'Company must be approved by PCS Super Admin before activating a subscription.',
            ], 422);
        }

        $data = $request->validate([
            'subscription_plan_id' => ['required', 'integer', 'exists:subscription_plans,id'],
            'gateway_order_id' => ['nullable', 'string', 'max:120'],
            'gateway_payment_id' => ['nullable', 'string', 'max:120'],
            'gateway_signature' => ['nullable', 'string', 'max:256'],
        ]);

        $razorpaySecret = config('services.razorpay.secret', env('RAZORPAY_KEY_SECRET'));
        if ($razorpaySecret && ! app()->environment('testing')) {
            if (empty($data['gateway_order_id']) || empty($data['gateway_payment_id']) || empty($data['gateway_signature'])) {
                return response()->json(['message' => 'Payment gateway verification parameters are required.'], 422);
            }
            $expected = hash_hmac('sha256', $data['gateway_order_id'] . '|' . $data['gateway_payment_id'], $razorpaySecret);
            if (! hash_equals($expected, $data['gateway_signature'])) {
                return response()->json(['message' => 'Invalid payment signature.'], 422);
            }
        } elseif (! app()->environment('local', 'testing')) {
            return response()->json(['message' => 'Payment gateway is not configured in this environment.'], 503);
        }

        $plan = SubscriptionPlan::where('id', $data['subscription_plan_id'])->where('is_active', true)->firstOrFail();

        [$subscription, $payment] = DB::transaction(function () use ($company, $user, $plan, $data, $razorpaySecret) {
            VendorSubscription::where('company_id', $company->id)
                ->where('status', 'active')
                ->update(['status' => 'expired']);

            $startsAt = now();
            $endsAt = now()->addDays($plan->duration_days);
            $txRef = $data['gateway_payment_id'] ?? ('RZP_SUB_' . strtoupper(Str::random(10)));

            $subscription = VendorSubscription::create([
                'company_id' => $company->id,
                'subscription_plan_id' => $plan->id,
                'amount' => $plan->price,
                'status' => 'active',
                'starts_at' => $startsAt,
                'ends_at' => $endsAt,
                'payment_reference' => $txRef,
            ]);

            $payment = Payment::create([
                'company_id' => $company->id,
                'user_id' => $user->id,
                'subscription_id' => $subscription->id,
                'payment_type' => 'vendor_subscription',
                'gateway' => 'razorpay',
                'gateway_order_id' => $data['gateway_order_id'] ?? ('order_' . Str::random(10)),
                'transaction_reference' => $txRef,
                'amount' => $plan->price,
                'currency' => 'INR',
                'status' => 'completed',
                'payment_meta' => [
                    'mode' => $razorpaySecret ? 'razorpay_verified' : 'razorpay_sandbox',
                    'plan' => $plan->name,
                ],
                'paid_at' => now(),
            ]);

            $company->update([
                'subscription_status' => 'active',
                'subscription_expiry' => $endsAt,
            ]);

            return [$subscription, $payment];
        });

        TenantAccessService::notifySuperAdmins(
            'Vendor Subscription Activated',
            "{$company->company_name} activated the {$plan->name} plan (INR {$plan->price}).",
            'success',
            '/super-admin/payments'
        );

        AuditLogService::record('vendor.subscription_activated', "Subscription activated on {$plan->name}.", $user->id, $company->id, VendorSubscription::class, $subscription->id, [], $request);

        return response()->json([
            'message' => 'Subscription activated successfully.',
            'subscription' => $subscription->load('plan'),
            'payment' => $payment,
            'company' => $company->fresh(),
        ], 201);
    }

    public function payments(Request $request): JsonResponse
    {
        $payments = Payment::with(['user:id,name,email', 'course:id,title', 'subscription.plan:id,name'])
            ->where('company_id', $request->user()->company_id)
            ->latest()
            ->get();

        return response()->json(['payments' => $payments]);
    }

    public function reports(Request $request): JsonResponse
    {
        $companyId = $request->user()->company_id;

        $courses = Course::where('company_id', $companyId)
            ->withCount('enrollments')
            ->get()
            ->map(function (Course $course) {
                $avgProgress = (int) round(Enrollment::where('course_id', $course->id)->avg('progress_percent') ?? 0);
                return [
                    'id' => $course->id,
                    'title' => $course->title,
                    'status' => $course->status,
                    'enrollments_count' => $course->enrollments_count,
                    'average_progress' => $avgProgress,
                ];
            });

        $companyStudentIds = User::where('company_id', $companyId)
            ->whereHas('role', fn ($q) => $q->where('name', Role::STUDENT))
            ->pluck('id');

        $attendanceSummary = Attendance::whereIn('student_id', $companyStudentIds)
            ->selectRaw('status, count(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status');

        $quizAvg = (float) round(QuizAttempt::whereIn('student_id', $companyStudentIds)->avg('percentage') ?? 0, 2);

        return response()->json([
            'courses_performance' => $courses,
            'total_enrollments' => Enrollment::where('company_id', $companyId)->count(),
            'completed_enrollments' => Enrollment::where('company_id', $companyId)->where('status', 'completed')->count(),
            'pending_enrollments' => Enrollment::where('company_id', $companyId)->where('status', 'pending')->count(),
            'total_spend' => (float) Payment::where('company_id', $companyId)->where('status', 'completed')->sum('amount'),
            'certificates_count' => Certificate::where('company_id', $companyId)->where('status', 'valid')->count(),
            'active_batches' => Batch::where(fn ($q) => $q->where('owner_company_id', $companyId)->orWhereHas('participatingCompanies', fn ($sub) => $sub->where('companies.id', $companyId)))->count(),
            'attendance_summary' => $attendanceSummary,
            'average_quiz_score' => $quizAvg,
            'pending_assignments_count' => AssignmentSubmission::whereIn('student_id', $companyStudentIds)->where('status', 'submitted')->count(),
        ]);
    }

    public function exportReportCsv(Request $request): StreamedResponse
    {
        $companyId = $request->user()->company_id;
        $enrollments = Enrollment::with(['user:id,user_code,name,email', 'course:id,title', 'batch:id,name'])
            ->where('company_id', $companyId)
            ->latest()
            ->get();

        return response()->streamDownload(function () use ($enrollments) {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['Student ID', 'Student Name', 'Email', 'Course', 'Batch', 'Status', 'Progress %', 'Enrolled At']);
            foreach ($enrollments as $e) {
                fputcsv($out, [
                    $e->user?->user_code ?? ('USR-' . $e->user_id),
                    $e->user?->name,
                    $e->user?->email,
                    $e->course?->title,
                    $e->batch?->name ?? 'Unassigned',
                    $e->status,
                    $e->progress_percent,
                    optional($e->enrolled_at)->toDateString() ?? '',
                ]);
            }
            fclose($out);
        }, 'company-enrollments-report.csv', ['Content-Type' => 'text/csv']);
    }

    public function auditLogs(Request $request): JsonResponse
    {
        $logs = AuditLog::with('user:id,name,email,user_code')
            ->where('company_id', $request->user()->company_id)
            ->latest('created_at')
            ->take(80)
            ->get();

        return response()->json(['audit_logs' => $logs]);
    }
}
