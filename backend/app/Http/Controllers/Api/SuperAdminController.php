<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Company;
use App\Models\CourseCategory;
use App\Models\Payment;
use App\Models\PlatformSetting;
use App\Models\Role;
use App\Models\SubscriptionPlan;
use App\Models\TrainerAssignment;
use App\Models\User;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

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
            ])
            ->when($status, fn ($q) => $q->where('status', $status))
            ->when($search, fn ($q) => $q->where(function ($sub) use ($search) {
                $sub->where('company_name', 'like', "%{$search}%")
                    ->orWhere('company_email', 'like', "%{$search}%");
            }))
            ->orderByRaw("CASE WHEN company_type = 'owner' THEN 0 ELSE 1 END")
            ->latest()
            ->get();

        return response()->json(['companies' => $companies]);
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
                $company->id
            );
        }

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

        $users = User::with(['role:id,name,display_name', 'company:id,company_name,company_type'])
            ->when($role, fn ($q) => $q->whereHas('role', fn ($r) => $r->where('name', $role)))
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->when($search, fn ($q) => $q->where(function ($sub) use ($search) {
                $sub->where('name', 'like', "%{$search}%")
                    ->orWhere('email', 'like', "%{$search}%");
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
            'password' => ['required', Password::min(8)],
        ]);

        $role = Role::where('name', $data['role'])->firstOrFail();

        $user = User::create([
            'company_id' => $data['company_id'],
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
            'message' => 'User created successfully.',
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

        $user->update(['status' => $data['status']]);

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
        ])
            ->withSum(['payments as total_revenue' => fn ($q) => $q->where('status', 'completed')], 'amount')
            ->get();

        $trainerSharingCount = TrainerAssignment::count();

        return response()->json([
            'company_breakdown' => $companies,
            'total_platform_revenue' => (float) Payment::where('status', 'completed')->sum('amount'),
            'course_revenue' => (float) Payment::where('status', 'completed')->where('payment_type', 'course_enrollment')->sum('amount'),
            'subscription_revenue' => (float) Payment::where('status', 'completed')->where('payment_type', 'vendor_subscription')->sum('amount'),
            'trainer_sharing_count' => $trainerSharingCount,
        ]);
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

        return response()->json([
            'message' => 'Platform settings saved.',
            'settings' => PlatformSetting::orderBy('group')->orderBy('key')->get(),
        ]);
    }
}
