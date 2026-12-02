<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Batch;
use App\Models\Company;
use App\Models\Course;
use App\Models\Role;
use App\Models\TrainerAssignment;
use App\Models\TrainerAvailability;
use App\Models\TrainerRequest;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class TrainerSharingController extends Controller
{
    public function marketplace(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $skill = $request->string('skill')->toString();
        $companyId = $request->integer('company_id') ?: null;
        $trainerRoleId = Role::where('name', Role::TRAINER)->value('id');

        $query = User::with([
            'company:id,company_name,company_type,vendor_code',
            'trainerAvailabilities' => fn ($q) => $q->where('status', 'available')->orderBy('available_from'),
        ])
            ->withCount([
                'trainerAssignments as active_assignments_count' => fn ($q) => $q->whereIn('status', ['assigned', 'active']),
            ])
            ->where('role_id', $trainerRoleId)
            ->where('status', 'active')
            ->whereHas('company', fn ($q) => $q->where('status', 'active'))
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->when($skill, fn ($q) => $q->where(function ($sub) use ($skill) {
                $sub->where('expertise', 'like', "%{$skill}%")
                    ->orWhere('name', 'like', "%{$skill}%")
                    ->orWhere('job_title', 'like', "%{$skill}%");
            }));

        if (! $request->boolean('include_own') && $user->isVendor()) {
            $query->where('company_id', '!=', $user->company_id);
        }

        return response()->json([
            'trainers' => $query->get(['id', 'user_code', 'company_id', 'name', 'email', 'job_title', 'expertise']),
        ]);
    }

    public function requests(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');

        $query = TrainerRequest::with([
            'company:id,company_name,company_email,vendor_code',
            'providerCompany:id,company_name,company_email,vendor_code',
            'requester:id,name,email',
            'requestedTrainer:id,user_code,name,email,expertise',
            'course:id,title',
            'batch:id,name,batch_code',
            'assignment.trainer:id,name,email,expertise',
        ]);

        if ($user->isVendor()) {
            $query->where(function ($q) use ($user) {
                $q->where('company_id', $user->company_id)
                    ->orWhere('provider_company_id', $user->company_id);
            });
        } elseif (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        return response()->json(['requests' => $query->latest()->get()]);
    }

    public function storeRequest(Request $request): JsonResponse
    {
        $user = $request->user()->load(['role', 'company']);
        if (! $user->hasRole(Role::VENDOR, Role::SUPER_ADMIN)) {
            return response()->json(['message' => 'Only admins can submit trainer allocation requests.'], 403);
        }

        $data = $request->validate([
            'provider_company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'requested_trainer_id' => ['nullable', 'integer', 'exists:users,id'],
            'course_id' => ['nullable', 'integer', 'exists:courses,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'skill_area' => ['required', 'string', 'max:255'],
            'student_count' => ['required', 'integer', 'min:1', 'max:1000'],
            'preferred_start_date' => ['required', 'date'],
            'preferred_end_date' => ['required', 'date', 'after_or_equal:preferred_start_date'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        if (! empty($data['course_id'])) {
            $course = Course::findOrFail($data['course_id']);
            if (! $user->isSuperAdmin() && (int) $course->company_id !== (int) $user->company_id && ! $course->is_public) {
                return response()->json(['message' => 'Invalid course selected.'], 403);
            }
        }

        $providerCompanyId = $data['provider_company_id'] ?? Company::where('company_type', 'owner')->value('id');
        if (! empty($data['requested_trainer_id'])) {
            $reqTrainer = User::with('role')->findOrFail($data['requested_trainer_id']);
            if ($reqTrainer->role?->name !== Role::TRAINER) {
                return response()->json(['message' => 'Requested user is not a trainer.'], 422);
            }
            $providerCompanyId = $reqTrainer->company_id;
        }

        $trainerRequest = TrainerRequest::create([
            'company_id' => $user->company_id,
            'provider_company_id' => $providerCompanyId,
            'requested_by' => $user->id,
            'course_id' => $data['course_id'] ?? null,
            'batch_id' => $data['batch_id'] ?? null,
            'requested_trainer_id' => $data['requested_trainer_id'] ?? null,
            'skill_area' => $data['skill_area'],
            'student_count' => $data['student_count'],
            'preferred_start_date' => $data['preferred_start_date'],
            'preferred_end_date' => $data['preferred_end_date'],
            'notes' => $data['notes'] ?? null,
            'status' => 'pending',
        ]);

        // Notify Provider Admin (either PCS Super Admin or Target Vendor Admin)
        $provider = Company::find($providerCompanyId);
        if ($provider && $provider->isOwner()) {
            TenantAccessService::notifySuperAdmins(
                'New Trainer Sharing Request',
                "{$user->company->company_name} requested a PCS trainer for {$data['skill_area']} ({$data['student_count']} students).",
                'trainer_request',
                '/super-admin/trainer-sharing'
            );
        } elseif ($provider) {
            User::where('company_id', $provider->id)
                ->whereHas('role', fn ($q) => $q->where('name', Role::VENDOR))
                ->get()
                ->each(function (User $providerAdmin) use ($user, $data, $provider) {
                    TenantAccessService::notify(
                        $providerAdmin->id,
                        'Incoming Trainer Allocation Request',
                        "{$user->company->company_name} requested a trainer from your organization for {$data['skill_area']}.",
                        'trainer_request',
                        '/vendor/trainer-requests',
                        $provider->id,
                        true
                    );
                });
        }

        AuditLogService::record('trainer_request.created', "Trainer sharing request created for {$data['skill_area']}.", $user->id, $user->company_id, TrainerRequest::class, $trainerRequest->id, [], $request);

        return response()->json([
            'message' => 'Trainer allocation request submitted.',
            'request' => $trainerRequest->load(['company:id,company_name', 'providerCompany:id,company_name', 'course:id,title', 'requestedTrainer:id,name']),
        ], 201);
    }

    public function reviewRequest(Request $request, TrainerRequest $trainerRequest): JsonResponse
    {
        $reviewer = $request->user()->load('role');
        $isProviderAdmin = $reviewer->isSuperAdmin()
            || ($reviewer->isVendor() && (int) $trainerRequest->provider_company_id === (int) $reviewer->company_id);

        if (! $isProviderAdmin) {
            return response()->json(['message' => 'Forbidden: only the trainer provider organization admin can review this request.'], 403);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['approved', 'rejected'])],
            'review_notes' => ['nullable', 'string', 'max:1000'],
            'trainer_id' => ['nullable', 'integer', 'exists:users,id'],
        ]);

        $assignment = null;

        DB::transaction(function () use ($data, $reviewer, $trainerRequest, &$assignment) {
            $trainerId = $data['trainer_id'] ?? $trainerRequest->requested_trainer_id;
            $nextStatus = ($data['status'] === 'approved' && $trainerId) ? 'assigned' : $data['status'];

            $trainerRequest->update([
                'status' => $nextStatus,
                'reviewed_by' => $reviewer->id,
                'review_notes' => $data['review_notes'] ?? null,
                'reviewed_at' => now(),
            ]);

            if ($data['status'] === 'approved' && $trainerId) {
                $trainer = User::findOrFail($trainerId);
                $assignment = TrainerAssignment::create([
                    'company_id' => $trainerRequest->company_id,
                    'trainer_company_id' => $trainer->company_id,
                    'trainer_id' => $trainer->id,
                    'course_id' => $trainerRequest->course_id,
                    'batch_id' => $trainerRequest->batch_id,
                    'trainer_request_id' => $trainerRequest->id,
                    'assigned_by' => $reviewer->id,
                    'start_date' => $trainerRequest->preferred_start_date,
                    'end_date' => $trainerRequest->preferred_end_date,
                    'expires_at' => $trainerRequest->preferred_end_date,
                    'agreement_notes' => $data['review_notes'] ?? null,
                    'status' => 'active',
                ]);

                if ($trainerRequest->batch_id) {
                    Batch::find($trainerRequest->batch_id)?->trainers()->syncWithoutDetaching([
                        $trainer->id => ['is_primary' => false, 'assigned_by' => $reviewer->id],
                    ]);
                }

                TenantAccessService::notify(
                    $trainer->id,
                    'Cross-Company Training Allocation',
                    "You have been allocated to teach {$trainerRequest->company->company_name} ({$trainerRequest->skill_area}).",
                    'success',
                    '/trainer/companies',
                    $trainer->company_id,
                    true
                );
            }
        });

        TenantAccessService::notify(
            $trainerRequest->requested_by,
            'Trainer Request ' . ucfirst($data['status']),
            "Your request for {$trainerRequest->skill_area} was {$data['status']}.",
            $data['status'] === 'approved' ? 'success' : 'warning',
            '/vendor/trainer-requests',
            $trainerRequest->company_id,
            true
        );

        AuditLogService::record('trainer_request.reviewed', "Trainer request #{$trainerRequest->id} {$data['status']}.", $reviewer->id, $reviewer->company_id, TrainerRequest::class, $trainerRequest->id, [], $request);

        return response()->json([
            'message' => "Trainer request marked as {$data['status']}.",
            'request' => $trainerRequest->fresh(['assignment.trainer:id,name,email']),
            'assignment' => $assignment,
        ]);
    }

    public function availablePcsTrainers(): JsonResponse
    {
        $pcsId = Company::where('company_type', 'owner')->value('id');
        $trainerRoleId = Role::where('name', Role::TRAINER)->value('id');

        $trainers = User::with([
            'trainerAvailabilities' => fn ($q) => $q->where('status', 'available')->orderBy('available_from'),
        ])
            ->withCount([
                'trainerAssignments as active_assignments_count' => fn ($q) => $q->whereIn('status', ['assigned', 'active']),
            ])
            ->where('company_id', $pcsId)
            ->where('role_id', $trainerRoleId)
            ->where('status', 'active')
            ->get(['id', 'user_code', 'company_id', 'name', 'email', 'job_title', 'expertise']);

        return response()->json(['trainers' => $trainers]);
    }

    public function assignments(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');

        $query = TrainerAssignment::with([
            'company:id,company_name,company_email',
            'trainerCompany:id,company_name',
            'trainer:id,user_code,name,email,expertise',
            'course:id,title',
            'batch:id,name,batch_code',
            'trainerRequest:id,skill_area,student_count',
        ]);

        if ($user->isVendor()) {
            $query->where(function ($q) use ($user) {
                $q->where('company_id', $user->company_id)
                    ->orWhere('trainer_company_id', $user->company_id);
            });
        } elseif ($user->isTrainer()) {
            $query->where('trainer_id', $user->id);
        } elseif (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        return response()->json(['assignments' => $query->latest()->get()]);
    }

    public function assignTrainer(Request $request): JsonResponse
    {
        $admin = $request->user()->load('role');

        $data = $request->validate([
            'trainer_id' => ['required', 'integer', 'exists:users,id'],
            'company_id' => ['required', 'integer', 'exists:companies,id'],
            'course_id' => ['nullable', 'integer', 'exists:courses,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'trainer_request_id' => ['nullable', 'integer', 'exists:trainer_requests,id'],
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date', 'after_or_equal:start_date'],
            'schedule_notes' => ['nullable', 'string', 'max:1000'],
            'agreement_notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $trainer = User::with('role')->findOrFail($data['trainer_id']);
        if ($trainer->role?->name !== Role::TRAINER) {
            return response()->json(['message' => 'Selected user is not a trainer.'], 422);
        }

        if (! $admin->isSuperAdmin() && (int) $trainer->company_id !== (int) $admin->company_id) {
            return response()->json(['message' => 'Forbidden: vendor admins can only allocate their own trainers.'], 403);
        }

        $targetCompany = Company::findOrFail($data['company_id']);

        $assignment = DB::transaction(function () use ($data, $trainer, $admin, $targetCompany) {
            $endDate = $data['end_date'] ?? now()->addDays(30)->toDateString();

            $assignment = TrainerAssignment::create([
                'company_id' => $targetCompany->id,
                'trainer_company_id' => $trainer->company_id,
                'trainer_id' => $trainer->id,
                'course_id' => $data['course_id'] ?? null,
                'batch_id' => $data['batch_id'] ?? null,
                'trainer_request_id' => $data['trainer_request_id'] ?? null,
                'assigned_by' => $admin->id,
                'start_date' => $data['start_date'] ?? now()->toDateString(),
                'end_date' => $endDate,
                'expires_at' => $endDate,
                'schedule_notes' => $data['schedule_notes'] ?? null,
                'agreement_notes' => $data['agreement_notes'] ?? null,
                'status' => 'active',
            ]);

            if (! empty($data['batch_id'])) {
                Batch::find($data['batch_id'])?->trainers()->syncWithoutDetaching([
                    $trainer->id => ['is_primary' => false, 'assigned_by' => $admin->id],
                ]);
            }

            if (! empty($data['trainer_request_id'])) {
                TrainerRequest::where('id', $data['trainer_request_id'])->update([
                    'status' => 'assigned',
                    'reviewed_by' => $admin->id,
                    'reviewed_at' => now(),
                ]);
            }

            return $assignment;
        });

        TenantAccessService::notify(
            $trainer->id,
            'New Company Training Assignment',
            "You have been assigned to teach {$targetCompany->company_name} students while remaining part of your home organization.",
            'success',
            '/trainer/companies',
            $trainer->company_id,
            true
        );

        AuditLogService::record('trainer.assigned', "Trainer {$trainer->email} assigned to {$targetCompany->company_name}.", $admin->id, $targetCompany->id, TrainerAssignment::class, $assignment->id, [], $request);

        return response()->json([
            'message' => 'Trainer assigned successfully.',
            'assignment' => $assignment->load(['company:id,company_name', 'trainer:id,name,email', 'course:id,title', 'batch:id,name,batch_code']),
        ], 201);
    }

    public function updateAssignmentStatus(Request $request, TrainerAssignment $assignment): JsonResponse
    {
        $user = $request->user()->load('role');
        $allowed = $user->isSuperAdmin()
            || ($user->isTrainer() && (int) $assignment->trainer_id === (int) $user->id)
            || ($user->isVendor() && in_array((int) $user->company_id, [(int) $assignment->company_id, (int) $assignment->trainer_company_id], true));

        if (! $allowed) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['assigned', 'active', 'completed', 'cancelled'])],
        ]);

        $assignment->update(['status' => $data['status']]);
        AuditLogService::record('trainer_assignment.status_updated', "Assignment #{$assignment->id} updated to {$data['status']}.", $user->id, $assignment->company_id, TrainerAssignment::class, $assignment->id, [], $request);

        return response()->json(['message' => 'Assignment status updated.', 'assignment' => $assignment->fresh()]);
    }

    public function availability(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $query = TrainerAvailability::with('trainer:id,name,email,expertise');

        if ($user->isTrainer()) {
            $query->where('trainer_id', $user->id);
        } elseif ($user->isVendor()) {
            $query->where('company_id', $user->company_id);
        } elseif (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        return response()->json(['availability' => $query->orderBy('available_from')->get()]);
    }

    public function storeAvailability(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->hasRole(Role::TRAINER, Role::SUPER_ADMIN)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'available_from' => ['required', 'date'],
            'available_to' => ['required', 'date', 'after_or_equal:available_from'],
            'start_time' => ['nullable', 'string', 'max:20'],
            'end_time' => ['nullable', 'string', 'max:20'],
            'status' => ['sometimes', Rule::in(['available', 'booked', 'unavailable'])],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        $slot = TrainerAvailability::create([
            'company_id' => $user->company_id,
            'trainer_id' => $user->id,
            'available_from' => $data['available_from'],
            'available_to' => $data['available_to'],
            'start_time' => $data['start_time'] ?? '09:30',
            'end_time' => $data['end_time'] ?? '17:30',
            'status' => $data['status'] ?? 'available',
            'notes' => $data['notes'] ?? null,
        ]);

        return response()->json(['message' => 'Availability saved.', 'slot' => $slot], 201);
    }

    public function deleteAvailability(Request $request, TrainerAvailability $availability): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin() && (int) $availability->trainer_id !== (int) $user->id) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }
        $availability->delete();

        return response()->json(['message' => 'Availability removed.']);
    }
}
