<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Batch;
use App\Models\Company;
use App\Models\CompanyCourseOffering;
use App\Models\Course;
use App\Models\CourseDiscussion;
use App\Models\CourseTrainer;
use App\Models\LiveClass;
use App\Models\Role;
use App\Models\TrainerAssignment;
use App\Models\TrainerAvailability;
use App\Models\TrainerRequest;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\BatchScheduleConflictService;
use App\Services\CodeGeneratorService;
use App\Services\MeetingScheduleService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class TrainerSharingController extends Controller
{
    private function qualifiedTrainerIdsForCourse(?Course $course): ?array
    {
        if (! $course) {
            return null;
        }
        $mapped = CourseTrainer::where('course_id', $course->id)->pluck('trainer_id');
        if ($course->instructor_id) {
            $mapped->push($course->instructor_id);
        }

        return $mapped->unique()->values()->all();
    }

    public function marketplace(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $skill = $request->string('skill')->toString();
        $companyId = $request->integer('company_id') ?: null;
        $courseId = $request->integer('course_id') ?: null;
        $trainerRoleId = Role::where('name', Role::TRAINER)->value('id');

        $qualifiedIds = null;
        if ($courseId) {
            $course = Course::find($courseId);
            $qualifiedIds = $this->qualifiedTrainerIdsForCourse($course);
        }

        $query = User::with([
            'company:id,company_name,company_type,organization_number,organization_code,vendor_code',
            'taughtCourses:id,title,course_code',
            'trainerAvailabilities' => fn ($q) => $q->where('status', 'available')->orderBy('available_from'),
        ])
            ->withCount([
                'trainerAssignments as active_assignments_count' => fn ($q) => $q->whereIn('status', ['assigned', 'active']),
            ])
            ->where('role_id', $trainerRoleId)
            ->where('status', 'active')
            ->whereHas('company', fn ($q) => $q->where('status', 'active'))
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->when($qualifiedIds !== null, fn ($q) => count($qualifiedIds) > 0 ? $q->whereIn('id', $qualifiedIds) : $q->whereRaw('1 = 0'))
            ->when($skill, fn ($q) => $q->where(function ($sub) use ($skill) {
                $sub->where('expertise', 'like', "%{$skill}%")
                    ->orWhere('name', 'like', "%{$skill}%")
                    ->orWhere('job_title', 'like', "%{$skill}%");
            }));

        if (! $request->boolean('include_own') && $user->isOrganization()) {
            $query->where('company_id', '!=', $user->company_id);
        }

        return response()->json([
            'trainers' => $query->get(['id', 'user_code', 'company_id', 'name', 'email', 'job_title', 'expertise']),
        ]);
    }

    public function requests(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');

        $trainerSelect = $user->isSuperAdmin() ? 'id,user_code,name,email,expertise' : 'id,user_code,name';
        $query = TrainerRequest::with([
            'company:id,company_name,company_email,organization_number,organization_code,vendor_code',
            'providerCompany:id,company_name,company_email,organization_number,organization_code,vendor_code',
            'requester:id,name,email',
            'requestedTrainer:' . $trainerSelect,
            'course:id,title,course_code,duration',
            'batch:id,name,batch_code,start_date,schedule_summary',
            'assignment.trainer:' . $trainerSelect,
            'assignment.batch:id,name,batch_code,schedule_summary',
        ]);

        if ($user->isOrganization()) {
            $query->where(function ($q) use ($user) {
                $q->where('company_id', $user->company_id)
                    ->orWhere('provider_company_id', $user->company_id);
            });
        } elseif (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $items = $query->latest()->get()->map(function (TrainerRequest $tr) use ($user) {
            $arr = $tr->toArray();
            if (! $user->isSuperAdmin()) {
                $arr['requested_trainer'] = TenantAccessService::sanitizeTrainerForViewer($tr->requestedTrainer, $user);
                if (isset($arr['assignment']) && $tr->assignment) {
                    $arr['assignment']['trainer'] = TenantAccessService::sanitizeTrainerForViewer($tr->assignment->trainer, $user);
                }
            }
            return $arr;
        });

        return response()->json(['requests' => $items]);
    }

    public function storeRequest(Request $request): JsonResponse
    {
        $user = $request->user()->load(['role', 'company']);
        if (! $user->hasRole(Role::ORGANIZATION, Role::SUPER_ADMIN)) {
            return response()->json(['message' => 'Only admins can submit trainer allocation requests.'], 403);
        }

        $data = $request->validate([
            'provider_company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'requested_trainer_id' => ['nullable', 'integer', 'exists:users,id'],
            'course_id' => ['nullable', 'integer', 'exists:courses,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'skill_area' => ['nullable', 'string', 'max:255'],
            'student_count' => ['required', 'integer', 'min:1', 'max:1000'],
            'preferred_batch_name' => ['nullable', 'string', 'max:255'],
            'preferred_start_date' => ['required', 'date'],
            'preferred_end_date' => ['nullable', 'date', 'after_or_equal:preferred_start_date'],
            'preferred_class_days' => ['nullable', 'array'],
            'preferred_class_days.*' => ['string', 'max:20'],
            'preferred_class_time' => ['nullable', 'string', 'max:80'],
            'expected_duration' => ['nullable', 'string', 'max:80'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $course = ! empty($data['course_id']) ? Course::findOrFail($data['course_id']) : null;
        if ($course && ! TenantAccessService::canAccessCourse($user, $course)) {
            return response()->json(['message' => 'Invalid or unauthorized course selected.'], 403);
        }

        $skillArea = trim((string) ($data['skill_area'] ?? ''));
        if ($skillArea === '' && $course) {
            $skillArea = $course->title;
        }
        if ($skillArea === '') {
            return response()->json(['message' => 'Please select a Course or specify Required Trainer Skills.'], 422);
        }

        $providerCompanyId = $data['provider_company_id'] ?? Company::where('company_type', 'owner')->value('id');
        if (! empty($data['requested_trainer_id'])) {
            $reqTrainer = User::with('role')->findOrFail($data['requested_trainer_id']);
            if ($reqTrainer->role?->name !== Role::TRAINER) {
                return response()->json(['message' => 'Requested user is not a trainer.'], 422);
            }
            $qualifiedIds = $this->qualifiedTrainerIdsForCourse($course);
            if ($qualifiedIds !== null && count($qualifiedIds) > 0 && ! in_array($reqTrainer->id, $qualifiedIds, true)) {
                return response()->json(['message' => "Trainer {$reqTrainer->name} is not qualified for '{$course->title}'."], 422);
            }
            $providerCompanyId = $reqTrainer->company_id;
        }

        $endDate = $data['preferred_end_date'] ?? Carbon::parse($data['preferred_start_date'])->addDays(30)->toDateString();

        $trainerRequest = TrainerRequest::create([
            'company_id' => $user->company_id,
            'provider_company_id' => $providerCompanyId,
            'requested_by' => $user->id,
            'course_id' => $course?->id,
            'batch_id' => $data['batch_id'] ?? null,
            'requested_trainer_id' => $data['requested_trainer_id'] ?? null,
            'skill_area' => $skillArea,
            'student_count' => $data['student_count'],
            'preferred_batch_name' => $data['preferred_batch_name'] ?? null,
            'preferred_start_date' => $data['preferred_start_date'],
            'preferred_end_date' => $endDate,
            'preferred_class_days' => $data['preferred_class_days'] ?? [],
            'preferred_class_time' => $data['preferred_class_time'] ?? null,
            'expected_duration' => $data['expected_duration'] ?? ($course?->duration ?? null),
            'notes' => $data['notes'] ?? null,
            'status' => 'pending',
        ]);

        // Notify Provider Admin (either PCS Super Admin or Target Organization Admin)
        $provider = Company::find($providerCompanyId);
        if ($provider && $provider->isOwner()) {
            TenantAccessService::notifySuperAdmins(
                'New Trainer Request',
                "{$user->company->company_name} requested a qualified Trainer for {$skillArea} ({$data['student_count']} students).",
                'trainer_request',
                '/super-admin/trainer-sharing'
            );
        } elseif ($provider) {
            User::where('company_id', $provider->id)
                ->whereHas('role', fn ($q) => $q->where('name', Role::ORGANIZATION))
                ->get()
                ->each(function (User $providerAdmin) use ($user, $skillArea, $provider) {
                    TenantAccessService::notify(
                        $providerAdmin->id,
                        'Incoming Trainer Allocation Request',
                        "{$user->company->company_name} requested a trainer from your organization for {$skillArea}.",
                        'trainer_request',
                        '/organization/trainer-requests',
                        $provider->id,
                        true
                    );
                });
        }

        AuditLogService::record('trainer_request.created', "Trainer request created for {$skillArea}.", $user->id, $user->company_id, TrainerRequest::class, $trainerRequest->id, [], $request);

        return response()->json([
            'message' => 'Trainer allocation request submitted.',
            'request' => $trainerRequest->load(['company:id,company_name', 'providerCompany:id,company_name', 'course:id,title,course_code', 'batch:id,name,batch_code', 'requestedTrainer:id,user_code,name']),
        ], 201);
    }

    public function reviewRequest(Request $request, TrainerRequest $trainerRequest): JsonResponse
    {
        $reviewer = $request->user()->load('role');
        $isProviderAdmin = $reviewer->isSuperAdmin()
            || ($reviewer->isOrganization() && (int) $trainerRequest->provider_company_id === (int) $reviewer->company_id);

        if (! $isProviderAdmin) {
            return response()->json(['message' => 'Forbidden: only the trainer provider organization admin can review this request.'], 403);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['approved', 'rejected', 'assigned'])],
            'review_notes' => ['nullable', 'string', 'max:1000'],
            'trainer_id' => ['nullable', 'integer', 'exists:users,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'batch_name' => ['nullable', 'string', 'max:255'],
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date', 'after_or_equal:start_date'],
            'class_days' => ['nullable', 'array'],
            'start_time' => ['nullable', 'string', 'max:10'],
            'end_time' => ['nullable', 'string', 'max:10'],
            'timezone' => ['nullable', 'string', 'max:64'],
            'platform' => ['nullable', Rule::in(['zoom', 'google_meet'])],
            'meeting_url' => ['nullable', 'url', 'max:500'],
        ]);

        $trainerRequest->loadMissing(['course', 'company']);
        $trainerId = $data['trainer_id'] ?? $trainerRequest->requested_trainer_id;

        if ($data['status'] !== 'rejected' && $trainerId) {
            $trainer = User::with('role')->findOrFail($trainerId);
            if ($trainer->role?->name !== Role::TRAINER) {
                return response()->json(['message' => 'Selected user is not a Trainer.'], 422);
            }
            $qualifiedIds = $this->qualifiedTrainerIdsForCourse($trainerRequest->course);
            if ($qualifiedIds !== null && count($qualifiedIds) > 0 && ! in_array($trainer->id, $qualifiedIds, true)) {
                return response()->json([
                    'message' => "Trainer {$trainer->name} is not qualified for '{$trainerRequest->course->title}'. Only course-eligible trainers may be assigned.",
                ], 422);
            }
        }

        if (! empty($data['batch_id']) && ! empty($data['trainer_id']) && in_array($data['status'], ['approved', 'assigned'], true)) {
            $targetBatch = Batch::find($data['batch_id']);
            $candidateTrainer = User::find($data['trainer_id']);
            if ($targetBatch && $candidateTrainer) {
                $candidateSchedule = [
                    'status' => $targetBatch->status,
                    'start_date' => $data['start_date'] ?? $targetBatch->start_date,
                    'end_date' => $data['end_date'] ?? $targetBatch->end_date,
                    'class_days' => $data['class_days'] ?? $targetBatch->class_days ?? [],
                    'start_time' => $data['start_time'] ?? $targetBatch->start_time,
                    'end_time' => $data['end_time'] ?? $targetBatch->end_time,
                    'timezone' => $data['timezone'] ?? $targetBatch->timezone ?? 'Asia/Kolkata',
                ];
                if ($conflict = BatchScheduleConflictService::findTrainerConflict($candidateTrainer->id, $candidateSchedule, $targetBatch->id)) {
                    return response()->json([
                        'message' => BatchScheduleConflictService::formatTrainerConflictMessage($candidateTrainer, $conflict),
                    ], 422);
                }
            }
        }

        $assignment = null;
        $batch = null;

        DB::transaction(function () use ($data, $reviewer, $trainerRequest, $trainerId, &$assignment, &$batch) {
            $isAssigning = in_array($data['status'], ['approved', 'assigned'], true) && $trainerId;
            $nextStatus = $isAssigning ? 'assigned' : $data['status'];

            $startDate = $data['start_date'] ?? ($trainerRequest->preferred_start_date?->toDateString() ?? now()->toDateString());
            $endDate = $data['end_date'] ?? ($trainerRequest->preferred_end_date?->toDateString() ?? now()->addDays(30)->toDateString());
            $timezone = $data['timezone'] ?? 'Asia/Kolkata';
            $classDays = $data['class_days'] ?? ($trainerRequest->preferred_class_days ?? []);
            $daysText = ! empty($classDays) ? implode(' / ', $classDays) : 'Scheduled Days';
            $timeText = ! empty($data['start_time'])
                ? ($data['start_time'] . (! empty($data['end_time']) ? ' - ' . $data['end_time'] : ''))
                : ($trainerRequest->preferred_class_time ?? 'TBA');
            $scheduleSummary = "{$daysText} · {$timeText} ({$timezone})";

            $targetBatchId = $data['batch_id'] ?? $trainerRequest->batch_id;
            if ($isAssigning && ! $targetBatchId && $trainerRequest->course_id && (! empty($data['batch_name']) || ! empty($trainerRequest->preferred_batch_name))) {
                $batch = Batch::create([
                    'course_id' => $trainerRequest->course_id,
                    'owner_company_id' => $trainerRequest->company_id,
                    'batch_code' => CodeGeneratorService::batchCode(),
                    'name' => $data['batch_name'] ?: $trainerRequest->preferred_batch_name,
                    'batch_type' => 'single_company',
                    'schedule_summary' => $scheduleSummary,
                    'class_days' => $classDays,
                    'start_time' => $data['start_time'] ?? null,
                    'end_time' => $data['end_time'] ?? null,
                    'timezone' => $timezone,
                    'platform' => $data['platform'] ?? 'zoom',
                    'meeting_url' => $data['meeting_url'] ?? null,
                    'start_date' => $startDate,
                    'end_date' => $endDate,
                    'max_capacity' => max(10, (int) $trainerRequest->student_count),
                    'status' => 'active',
                ]);
                $batch->participatingCompanies()->sync([$trainerRequest->company_id]);
                CourseDiscussion::firstOrCreate(
                    ['course_id' => $trainerRequest->course_id, 'batch_id' => $batch->id],
                    ['company_id' => $batch->owner_company_id, 'title' => "{$trainerRequest->course->title} · {$batch->name}", 'is_locked' => false]
                );
                $targetBatchId = $batch->id;
            } elseif ($targetBatchId) {
                $batch = Batch::find($targetBatchId);
                if ($batch && (! empty($data['start_time']) || ! empty($data['class_days']) || ! empty($data['meeting_url']))) {
                    $batch->update([
                        'schedule_summary' => $scheduleSummary,
                        'class_days' => ! empty($classDays) ? $classDays : $batch->class_days,
                        'start_time' => $data['start_time'] ?? $batch->start_time,
                        'end_time' => $data['end_time'] ?? $batch->end_time,
                        'timezone' => $timezone,
                        'platform' => $data['platform'] ?? $batch->platform,
                        'meeting_url' => $data['meeting_url'] ?? $batch->meeting_url,
                        'start_date' => $startDate,
                        'end_date' => $endDate,
                    ]);
                }
            }

            $trainerRequest->update([
                'batch_id' => $targetBatchId,
                'status' => $nextStatus,
                'reviewed_by' => $reviewer->id,
                'review_notes' => $data['review_notes'] ?? null,
                'reviewed_at' => now(),
            ]);

            if ($isAssigning) {
                $trainer = User::findOrFail($trainerId);
                $assignment = TrainerAssignment::create([
                    'company_id' => $trainerRequest->company_id,
                    'trainer_company_id' => $trainer->company_id,
                    'trainer_id' => $trainer->id,
                    'course_id' => $trainerRequest->course_id,
                    'batch_id' => $targetBatchId,
                    'trainer_request_id' => $trainerRequest->id,
                    'assigned_by' => $reviewer->id,
                    'start_date' => $startDate,
                    'end_date' => $endDate,
                    'expires_at' => $endDate,
                    'schedule_notes' => $scheduleSummary . (! empty($data['review_notes']) ? " | {$data['review_notes']}" : ''),
                    'agreement_notes' => $data['review_notes'] ?? null,
                    'status' => 'active',
                ]);

                if ($batch) {
                    $batch->trainers()->syncWithoutDetaching([
                        $trainer->id => ['is_primary' => $batch->trainers()->count() === 0, 'assigned_by' => $reviewer->id],
                    ]);

                    if (! empty($data['meeting_url']) || ! empty($batch->meeting_url)) {
                        MeetingScheduleService::syncBatchSchedule($batch->fresh());
                    }
                }

                TenantAccessService::notify(
                    $trainer->id,
                    'Assigned to Training Request',
                    "You are assigned to {$trainerRequest->company->company_name} for {$trainerRequest->skill_area}" . ($batch ? " (Batch: {$batch->name}, {$scheduleSummary})" : '') . '.',
                    'success',
                    $batch ? "/trainer/batches/{$batch->id}" : '/trainer/companies',
                    $trainer->company_id,
                    true
                );
            }
        });

        TenantAccessService::notify(
            $trainerRequest->requested_by,
            'Trainer Request ' . ($assignment ? 'Confirmed & Assigned' : ucfirst($data['status'])),
            "Your request for {$trainerRequest->skill_area} was " . ($assignment ? "assigned to {$assignment->trainer->name}" : $data['status']) . '.',
            $data['status'] === 'rejected' ? 'warning' : 'success',
            '/organization/trainer-requests',
            $trainerRequest->company_id,
            true
        );

        AuditLogService::record('trainer_request.reviewed', "Trainer request #{$trainerRequest->id} {$data['status']}.", $reviewer->id, $reviewer->company_id, TrainerRequest::class, $trainerRequest->id, [], $request);

        return response()->json([
            'message' => $assignment ? 'Qualified trainer assigned and batch schedule confirmed.' : "Trainer request marked as {$data['status']}.",
            'request' => $trainerRequest->fresh(['assignment.trainer:id,user_code,name,email', 'batch:id,name,batch_code,schedule_summary', 'course:id,title']),
            'assignment' => $assignment,
            'batch' => $batch,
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

        $trainerSelect = $user->isSuperAdmin() ? 'id,user_code,name,email,expertise' : 'id,user_code,name';
        $query = TrainerAssignment::with([
            'company:id,company_name,company_email',
            'trainerCompany:id,company_name',
            'trainer:' . $trainerSelect,
            'course:id,title',
            'batch:id,name,batch_code',
            'trainerRequest:id,skill_area,student_count',
        ]);

        if ($user->isOrganization()) {
            $query->where(function ($q) use ($user) {
                $q->where('company_id', $user->company_id)
                    ->orWhere('trainer_company_id', $user->company_id);
            });
        } elseif ($user->isTrainer()) {
            $query->where('trainer_id', $user->id);
        } elseif (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $items = $query->latest()->get()->map(function (TrainerAssignment $a) use ($user) {
            $arr = $a->toArray();
            if (! $user->isSuperAdmin()) {
                $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($a->trainer, $user);
            }
            return $arr;
        });

        return response()->json(['assignments' => $items]);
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

        if (! empty($data['course_id'])) {
            $course = Course::findOrFail($data['course_id']);
            $qualifiedIds = $this->qualifiedTrainerIdsForCourse($course);
            if ($qualifiedIds !== null && count($qualifiedIds) > 0 && ! in_array($trainer->id, $qualifiedIds, true)) {
                return response()->json([
                    'message' => "Trainer {$trainer->name} is not qualified for '{$course->title}'.",
                ], 422);
            }
        }

        if (! $admin->isSuperAdmin() && (int) $trainer->company_id !== (int) $admin->company_id) {
            return response()->json(['message' => 'Forbidden: organization admins can only allocate their own trainers.'], 403);
        }

        $targetCompany = Company::findOrFail($data['company_id']);

        if (! empty($data['batch_id'])) {
            $existingBatch = Batch::find($data['batch_id']);
            if ($existingBatch && ($conflict = BatchScheduleConflictService::findTrainerConflict($trainer->id, $existingBatch, $existingBatch->id))) {
                return response()->json([
                    'message' => BatchScheduleConflictService::formatTrainerConflictMessage($trainer, $conflict),
                ], 422);
            }
        }

        $assignment = DB::transaction(function () use ($data, $trainer, $admin, $targetCompany) {
            $endDate = $data['end_date'] ?? now()->addDays(30)->toDateString();
            $req = ! empty($data['trainer_request_id']) ? TrainerRequest::find($data['trainer_request_id']) : null;
            $batchId = $data['batch_id'] ?? $req?->batch_id;

            if (! $batchId && $req && $req->course_id && $req->preferred_batch_name) {
                $batch = Batch::create([
                    'course_id' => $req->course_id,
                    'owner_company_id' => $targetCompany->id,
                    'batch_code' => CodeGeneratorService::batchCode(),
                    'name' => $req->preferred_batch_name,
                    'batch_type' => 'single_company',
                    'schedule_summary' => $data['schedule_notes'] ?? ($req->preferred_class_time ?: 'Scheduled Cohort'),
                    'class_days' => $req->preferred_class_days ?? [],
                    'start_date' => $data['start_date'] ?? ($req->preferred_start_date?->toDateString() ?? now()->toDateString()),
                    'end_date' => $endDate,
                    'max_capacity' => max(10, (int) $req->student_count),
                    'status' => 'active',
                ]);
                $batch->participatingCompanies()->sync([$targetCompany->id]);
                CourseDiscussion::firstOrCreate(
                    ['course_id' => $req->course_id, 'batch_id' => $batch->id],
                    ['company_id' => $batch->owner_company_id, 'title' => ($req->course?->title ?? 'Course') . " · {$batch->name}", 'is_locked' => false]
                );
                $batchId = $batch->id;
            }

            $assignment = TrainerAssignment::create([
                'company_id' => $targetCompany->id,
                'trainer_company_id' => $trainer->company_id,
                'trainer_id' => $trainer->id,
                'course_id' => $data['course_id'] ?? $req?->course_id,
                'batch_id' => $batchId,
                'trainer_request_id' => $data['trainer_request_id'] ?? null,
                'assigned_by' => $admin->id,
                'start_date' => $data['start_date'] ?? now()->toDateString(),
                'end_date' => $endDate,
                'expires_at' => $endDate,
                'schedule_notes' => $data['schedule_notes'] ?? null,
                'agreement_notes' => $data['agreement_notes'] ?? null,
                'status' => 'active',
            ]);

            if ($batchId) {
                $targetBatch = Batch::find($batchId);
                if ($targetBatch) {
                    $targetBatch->trainers()->syncWithoutDetaching([
                        $trainer->id => ['is_primary' => $targetBatch->trainers()->count() === 0, 'assigned_by' => $admin->id],
                    ]);
                }
            }

            if ($req) {
                $req->update([
                    'batch_id' => $batchId,
                    'status' => 'assigned',
                    'reviewed_by' => $admin->id,
                    'reviewed_at' => now(),
                ]);
                TenantAccessService::notify(
                    $req->requested_by,
                    'Trainer Request Confirmed & Assigned',
                    "Trainer {$trainer->name} ({$trainer->user_code}) has been assigned for {$req->skill_area}.",
                    'success',
                    '/organization/trainer-requests',
                    $targetCompany->id,
                    true
                );
            }

            return $assignment;
        });

        if (! $trainer->isTrainerAllocated()) {
            TenantAccessService::allocateTrainerAccount($trainer, $admin->id);
            $trainer->refresh();
        }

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
            || ($user->isOrganization() && in_array((int) $user->company_id, [(int) $assignment->company_id, (int) $assignment->trainer_company_id], true));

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
        $trainerSelect = $user->isSuperAdmin() ? 'id,user_code,name,email,expertise' : 'id,user_code,name';
        $query = TrainerAvailability::with('trainer:' . $trainerSelect);

        if ($user->isTrainer()) {
            $query->where('trainer_id', $user->id);
        } elseif ($user->isOrganization()) {
            $query->where('company_id', $user->company_id);
        } elseif (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $items = $query->orderBy('available_from')->get()->map(function (TrainerAvailability $av) use ($user) {
            $arr = $av->toArray();
            if (! $user->isSuperAdmin()) {
                $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($av->trainer, $user);
            }
            return $arr;
        });

        return response()->json(['availability' => $items]);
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
