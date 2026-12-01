<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Course;
use App\Models\Enrollment;
use App\Models\Payment;
use App\Models\Role;
use App\Models\SubscriptionPlan;
use App\Models\User;
use App\Models\VendorSubscription;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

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
            'brand_color' => $data['brand_color'] ?? $company->brand_color,
            'company_logo' => $data['company_logo'] ?? $company->company_logo,
        ]);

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
        $vendor = $request->user();

        $data = $request->validate([
            'role' => ['required', Rule::in([Role::TRAINER, Role::STUDENT])],
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'email', 'max:255', 'unique:users,email'],
            'phone' => ['nullable', 'string', 'max:40'],
            'job_title' => ['nullable', 'string', 'max:120'],
            'expertise' => ['nullable', 'string', 'max:255'],
            'password' => ['required', Password::min(8)],
        ]);

        $role = Role::where('name', $data['role'])->firstOrFail();

        $user = User::create([
            'company_id' => $vendor->company_id,
            'role_id' => $role->id,
            'name' => $data['name'],
            'email' => $data['email'],
            'phone' => $data['phone'] ?? null,
            'job_title' => $data['job_title'] ?? null,
            'expertise' => $data['expertise'] ?? null,
            'password' => Hash::make($data['password']),
            'status' => 'active',
            'email_verified_at' => now(),
        ]);

        return response()->json([
            'message' => ucfirst($data['role']) . ' added to your company.',
            'user' => $user->load('role'),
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

        return response()->json(['message' => 'Member status updated.', 'user' => $user->load('role')]);
    }

    public function enrollments(Request $request): JsonResponse
    {
        $companyId = $request->user()->company_id;

        $enrollments = Enrollment::with(['user:id,name,email', 'course:id,title,price,duration'])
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
                'status' => 'active',
                'enrolled_at' => now(),
            ]
        );

        TenantAccessService::notify(
            $student->id,
            'Course Enrollment Assigned',
            "You have been enrolled in {$course->title}.",
            'success',
            "/student/courses/{$course->id}",
            $vendor->company_id
        );

        return response()->json([
            'message' => 'Student enrolled successfully.',
            'enrollment' => $enrollment->load(['user:id,name,email', 'course:id,title']),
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
            'gateway_payment_id' => ['nullable', 'string', 'max:120'],
        ]);

        $plan = SubscriptionPlan::where('id', $data['subscription_plan_id'])->where('is_active', true)->firstOrFail();

        [$subscription, $payment] = DB::transaction(function () use ($company, $user, $plan, $data) {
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
                'gateway_order_id' => 'order_' . Str::random(10),
                'transaction_reference' => $txRef,
                'amount' => $plan->price,
                'currency' => 'INR',
                'status' => 'completed',
                'payment_meta' => ['mode' => 'razorpay_test', 'plan' => $plan->name],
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

        return response()->json([
            'courses_performance' => $courses,
            'total_enrollments' => Enrollment::where('company_id', $companyId)->count(),
            'completed_enrollments' => Enrollment::where('company_id', $companyId)->where('status', 'completed')->count(),
            'total_spend' => (float) Payment::where('company_id', $companyId)->where('status', 'completed')->sum('amount'),
        ]);
    }
}
