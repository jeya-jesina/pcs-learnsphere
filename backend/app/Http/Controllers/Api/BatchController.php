<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Batch;
use App\Models\Course;
use App\Models\CourseDiscussion;
use App\Models\Enrollment;
use App\Models\Role;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\CodeGeneratorService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class BatchController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $courseId = $request->integer('course_id') ?: null;

        $query = Batch::with([
            'course:id,title,company_id',
            'ownerCompany:id,company_name,vendor_code',
            'participatingCompanies:id,company_name,vendor_code',
            'trainers:id,user_code,name,email,expertise,company_id',
        ])->withCount(['enrollments', 'liveClasses', 'dailyTasks']);

        if ($user->isVendor()) {
            $query->where(function ($q) use ($user) {
                $q->where('owner_company_id', $user->company_id)
                    ->orWhereHas('participatingCompanies', fn ($sub) => $sub->where('companies.id', $user->company_id));
            });
        } elseif ($user->isTrainer()) {
            $batchIds = TenantAccessService::trainerBatchIds($user);
            $query->whereIn('id', $batchIds);
        } elseif ($user->isStudent()) {
            $enrolledBatchIds = Enrollment::where('user_id', $user->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->whereNotNull('batch_id')
                ->pluck('batch_id');
            $query->whereIn('id', $enrolledBatchIds);
        }

        $batches = $query->when($courseId, fn ($q) => $q->where('course_id', $courseId))
            ->latest()
            ->get();

        return response()->json(['batches' => $batches]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->hasRole(Role::SUPER_ADMIN, Role::VENDOR)) {
            return response()->json(['message' => 'Only Super Admin or Vendor Admin can create batches.'], 403);
        }

        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'offering_id' => ['nullable', 'integer', 'exists:company_course_offerings,id'],
            'name' => ['required', 'string', 'max:255'],
            'batch_type' => ['required', Rule::in(['single_company', 'cross_company'])],
            'schedule_summary' => ['nullable', 'string', 'max:255'],
            'start_date' => ['required', 'date'],
            'end_date' => ['nullable', 'date', 'after_or_equal:start_date'],
            'max_capacity' => ['nullable', 'integer', 'min:1', 'max:1000'],
            'company_ids' => ['nullable', 'array'],
            'company_ids.*' => ['integer', 'exists:companies,id'],
            'trainer_ids' => ['nullable', 'array'],
            'trainer_ids.*' => ['integer', 'exists:users,id'],
        ]);

        if ($data['batch_type'] === 'cross_company' && ! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can create cross-company mixed batches.'], 403);
        }

        $course = Course::findOrFail($data['course_id']);
        if (! $user->isSuperAdmin() && (int) $course->company_id !== (int) $user->company_id && ! $course->is_public) {
            return response()->json(['message' => 'Forbidden for this course.'], 403);
        }

        $batch = DB::transaction(function () use ($data, $user, $course) {
            $batch = Batch::create([
                'course_id' => $course->id,
                'offering_id' => $data['offering_id'] ?? null,
                'owner_company_id' => $user->company_id,
                'batch_code' => CodeGeneratorService::batchCode(),
                'name' => $data['name'],
                'batch_type' => $data['batch_type'],
                'schedule_summary' => $data['schedule_summary'] ?? null,
                'start_date' => $data['start_date'],
                'end_date' => $data['end_date'] ?? null,
                'max_capacity' => $data['max_capacity'] ?? 50,
                'status' => 'active',
            ]);

            $companyIds = collect($data['company_ids'] ?? [])->push($user->company_id)->unique()->values();
            $batch->participatingCompanies()->sync($companyIds);

            $trainerIds = collect($data['trainer_ids'] ?? [])->unique()->values();
            foreach ($trainerIds as $idx => $tid) {
                $batch->trainers()->syncWithoutDetaching([
                    (int) $tid => [
                        'is_primary' => $idx === 0,
                        'assigned_by' => $user->id,
                    ],
                ]);
            }

            CourseDiscussion::firstOrCreate(
                ['course_id' => $course->id, 'batch_id' => $batch->id],
                [
                    'company_id' => $batch->owner_company_id,
                    'title' => "{$course->title} · {$batch->name}",
                    'is_locked' => false,
                ]
            );

            return $batch;
        });

        AuditLogService::record('batch.created', "Batch '{$batch->name}' ({$batch->batch_code}) created.", $user->id, $user->company_id, Batch::class, $batch->id, [], $request);

        return response()->json([
            'message' => 'Batch created successfully.',
            'batch' => $batch->load(['course:id,title', 'participatingCompanies:id,company_name', 'trainers:id,name,email']),
        ], 201);
    }

    public function show(Request $request, Batch $batch): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! TenantAccessService::canAccessBatch($user, $batch)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $batch->load([
            'course:id,title,duration',
            'ownerCompany:id,company_name',
            'participatingCompanies:id,company_name',
            'trainers:id,user_code,name,email,expertise,company_id',
            'liveClasses',
            'dailyTasks',
        ]);

        $studentsQuery = Enrollment::with(['user:id,user_code,name,email,company_id', 'company:id,company_name'])
            ->where('batch_id', $batch->id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES);

        if ($user->isVendor()) {
            $studentsQuery->where('company_id', $user->company_id);
        } elseif ($user->isStudent()) {
            $studentsQuery->where('user_id', $user->id);
        }

        return response()->json([
            'batch' => $batch,
            'enrollments' => $studentsQuery->get(),
        ]);
    }

    public function assignTrainers(Request $request, Batch $batch): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin() && ! ($user->isVendor() && (int) $batch->owner_company_id === (int) $user->company_id)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'trainer_ids' => ['required', 'array', 'min:1'],
            'trainer_ids.*' => ['integer', 'exists:users,id'],
        ]);

        $syncData = [];
        foreach ($data['trainer_ids'] as $idx => $tid) {
            $trainer = User::with('role')->findOrFail($tid);
            if ($trainer->role?->name !== Role::TRAINER) {
                return response()->json(['message' => "User {$trainer->name} is not a trainer."], 422);
            }
            $syncData[$trainer->id] = ['is_primary' => $idx === 0, 'assigned_by' => $user->id];
        }

        $batch->trainers()->sync($syncData);
        AuditLogService::record('batch.trainers_updated', "Updated trainers for batch {$batch->batch_code}.", $user->id, $batch->owner_company_id, Batch::class, $batch->id, [], $request);

        return response()->json([
            'message' => 'Batch trainers updated.',
            'batch' => $batch->fresh(['trainers:id,name,email,expertise']),
        ]);
    }

    public function addStudent(Request $request, Batch $batch): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin() && ! ($user->isVendor() && (int) $batch->owner_company_id === (int) $user->company_id)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'student_id' => ['required', 'integer', 'exists:users,id'],
        ]);

        $student = User::with('role')->findOrFail($data['student_id']);
        if ($student->role?->name !== Role::STUDENT) {
            return response()->json(['message' => 'Selected user is not a student.'], 422);
        }
        if ($batch->batch_type === 'single_company' && (int) $student->company_id !== (int) $batch->owner_company_id) {
            return response()->json(['message' => 'Single-company batch cannot enroll students from another company.'], 422);
        }

        $currentCount = Enrollment::where('batch_id', $batch->id)->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)->count();
        if ($currentCount >= (int) $batch->max_capacity) {
            return response()->json(['message' => 'Batch has reached maximum capacity.'], 422);
        }

        $enrollment = Enrollment::updateOrCreate(
            ['user_id' => $student->id, 'course_id' => $batch->course_id],
            [
                'company_id' => $student->company_id,
                'batch_id' => $batch->id,
                'status' => 'active',
                'reviewed_by' => $user->id,
                'reviewed_at' => now(),
                'enrolled_at' => now(),
            ]
        );

        $batch->participatingCompanies()->syncWithoutDetaching([$student->company_id]);

        TenantAccessService::notify(
            $student->id,
            'Added to Training Batch',
            "You have been placed in batch {$batch->name} ({$batch->batch_code}).",
            'success',
            "/student/courses/{$batch->course_id}",
            $student->company_id,
            true
        );

        return response()->json(['message' => 'Student added to batch.', 'enrollment' => $enrollment], 201);
    }
}
