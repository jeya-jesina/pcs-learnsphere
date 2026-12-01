<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Company;
use App\Models\Course;
use App\Models\Role;
use App\Models\TrainerAssignment;
use App\Models\TrainerAvailability;
use App\Models\TrainerRequest;
use App\Models\User;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class TrainerSharingController extends Controller
{
    public function requests(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');

        $query = TrainerRequest::with([
            'company:id,company_name,company_email',
            'requester:id,name,email',
            'course:id,title',
            'assignment.trainer:id,name,email,expertise',
        ]);

        if ($user->isVendor()) {
            $query->where('company_id', $user->company_id);
        } elseif (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        return response()->json(['requests' => $query->latest()->get()]);
    }

    public function storeRequest(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isVendor()) {
            return response()->json(['message' => 'Only vendor admins can submit trainer requests.'], 403);
        }

        $data = $request->validate([
            'course_id' => ['nullable', 'integer', 'exists:courses,id'],
            'skill_area' => ['required', 'string', 'max:255'],
            'student_count' => ['required', 'integer', 'min:1', 'max:1000'],
            'preferred_start_date' => ['required', 'date'],
            'preferred_end_date' => ['required', 'date', 'after_or_equal:preferred_start_date'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        if (! empty($data['course_id'])) {
            $course = Course::findOrFail($data['course_id']);
            if ((int) $course->company_id !== (int) $user->company_id && ! $course->is_public) {
                return response()->json(['message' => 'Invalid course selected.'], 403);
            }
        }

        $trainerRequest = TrainerRequest::create([
            'company_id' => $user->company_id,
            'requested_by' => $user->id,
            'course_id' => $data['course_id'] ?? null,
            'skill_area' => $data['skill_area'],
            'student_count' => $data['student_count'],
            'preferred_start_date' => $data['preferred_start_date'],
            'preferred_end_date' => $data['preferred_end_date'],
            'notes' => $data['notes'] ?? null,
            'status' => 'pending',
        ]);

        TenantAccessService::notifySuperAdmins(
            'New Trainer Sharing Request',
            "{$user->company->company_name} requested a PCS trainer for {$data['skill_area']} ({$data['student_count']} students).",
            'trainer_request',
            '/super-admin/trainer-sharing'
        );

        return response()->json([
            'message' => 'Trainer request submitted to PCS Super Admin.',
            'request' => $trainerRequest->load(['company:id,company_name', 'course:id,title']),
        ], 201);
    }

    public function reviewRequest(Request $request, TrainerRequest $trainerRequest): JsonResponse
    {
        $data = $request->validate([
            'status' => ['required', Rule::in(['approved', 'rejected'])],
            'review_notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $trainerRequest->update([
            'status' => $data['status'],
            'reviewed_by' => $request->user()->id,
            'review_notes' => $data['review_notes'] ?? null,
            'reviewed_at' => now(),
        ]);

        TenantAccessService::notify(
            $trainerRequest->requested_by,
            'Trainer Request ' . ucfirst($data['status']),
            "Your request for {$trainerRequest->skill_area} was {$data['status']}.",
            $data['status'] === 'approved' ? 'success' : 'warning',
            '/vendor/trainer-requests',
            $trainerRequest->company_id
        );

        return response()->json([
            'message' => "Trainer request marked as {$data['status']}.",
            'request' => $trainerRequest->fresh(),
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
            ->get(['id', 'company_id', 'name', 'email', 'job_title', 'expertise']);

        return response()->json(['trainers' => $trainers]);
    }

    public function assignments(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');

        $query = TrainerAssignment::with([
            'company:id,company_name,company_email',
            'trainerCompany:id,company_name',
            'trainer:id,name,email,expertise',
            'course:id,title',
            'trainerRequest:id,skill_area,student_count',
        ]);

        if ($user->isVendor()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $query->where('trainer_id', $user->id);
        } elseif (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        return response()->json(['assignments' => $query->latest()->get()]);
    }

    public function assignTrainer(Request $request): JsonResponse
    {
        $admin = $request->user();

        $data = $request->validate([
            'trainer_id' => ['required', 'integer', 'exists:users,id'],
            'company_id' => ['required', 'integer', 'exists:companies,id'],
            'course_id' => ['nullable', 'integer', 'exists:courses,id'],
            'trainer_request_id' => ['nullable', 'integer', 'exists:trainer_requests,id'],
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date', 'after_or_equal:start_date'],
            'schedule_notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $trainer = User::with('role')->findOrFail($data['trainer_id']);
        if ($trainer->role?->name !== Role::TRAINER) {
            return response()->json(['message' => 'Selected user is not a trainer.'], 422);
        }

        $targetCompany = Company::findOrFail($data['company_id']);

        $assignment = DB::transaction(function () use ($data, $trainer, $admin, $targetCompany) {
            $assignment = TrainerAssignment::create([
                'company_id' => $targetCompany->id,
                'trainer_company_id' => $trainer->company_id, // PCS trainer remains associated with PCS!
                'trainer_id' => $trainer->id,
                'course_id' => $data['course_id'] ?? null,
                'trainer_request_id' => $data['trainer_request_id'] ?? null,
                'assigned_by' => $admin->id,
                'start_date' => $data['start_date'] ?? now()->toDateString(),
                'end_date' => $data['end_date'] ?? now()->addDays(30)->toDateString(),
                'schedule_notes' => $data['schedule_notes'] ?? null,
                'status' => 'active',
            ]);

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
            "You have been assigned to teach {$targetCompany->company_name} students while remaining part of PCS.",
            'success',
            '/trainer/companies',
            $trainer->company_id
        );

        return response()->json([
            'message' => 'Trainer assigned to vendor company successfully.',
            'assignment' => $assignment->load(['company:id,company_name', 'trainer:id,name,email', 'course:id,title']),
        ], 201);
    }

    public function updateAssignmentStatus(Request $request, TrainerAssignment $assignment): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin() && ! ($user->isTrainer() && (int) $assignment->trainer_id === (int) $user->id)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['assigned', 'active', 'completed', 'cancelled'])],
        ]);

        $assignment->update(['status' => $data['status']]);

        return response()->json(['message' => 'Assignment status updated.', 'assignment' => $assignment->fresh()]);
    }

    public function availability(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $query = TrainerAvailability::with('trainer:id,name,email,expertise');

        if ($user->isTrainer()) {
            $query->where('trainer_id', $user->id);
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
