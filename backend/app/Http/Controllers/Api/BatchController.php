<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\PlatformNotificationMail;
use App\Models\Assignment;
use App\Models\AssignmentSubmission;
use App\Models\Attendance;
use App\Models\Batch;
use App\Models\BatchNote;
use App\Models\Certificate;
use App\Models\ClassCompletionUpdate;
use App\Models\Company;
use App\Models\Course;
use App\Models\CourseDiscussion;
use App\Models\CourseFeedback;
use App\Models\CourseTrainer;
use App\Models\DailyTask;
use App\Models\DailyTaskSubmission;
use App\Models\Enrollment;
use App\Models\LessonProgress;
use App\Models\LiveClass;
use App\Models\Role;
use App\Models\ScheduleChangeLog;
use App\Models\StudentLeave;
use App\Models\StudentReallocationRequest;
use App\Models\TrainerLeave;
use App\Models\TrainerReplacement;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\BatchScheduleConflictService;
use App\Services\CodeGeneratorService;
use App\Services\MeetingScheduleService;
use App\Services\TenantAccessService;
use App\Services\TimezoneService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class BatchController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        MeetingScheduleService::reconcileIfDue();

        $user = $request->user()->load('role');
        $courseId = $request->integer('course_id') ?: null;

        $trainerSelect = $user->isSuperAdmin()
            ? 'trainers:id,user_code,name,email,phone,expertise,company_id'
            : 'trainers:id,user_code,name';

        $query = Batch::with([
            'course:id,title,course_code,category_id,company_id',
            'course.category:id,name',
            'course.modules:id,course_id,title',
            'ownerCompany:id,company_name,organization_number,organization_code,vendor_code',
            'institution:id,institution_code,name,institution_type',
            'participatingCompanies:id,company_name,organization_number,organization_code,vendor_code',
            $trainerSelect,
        ])->withCount(['enrollments', 'liveClasses', 'dailyTasks']);

        if ($user->isOrganization()) {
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
            ->get()
            ->map(function (Batch $batch) use ($user) {
                $totalPlanned = $batch->liveClasses()->count();
                $completedClasses = $batch->liveClasses()->where('status', 'completed')->count();
                $visibleEnrollmentsCount = $user->isStudent()
                    ? null
                    : ($user->isOrganization()
                        ? $batch->enrollments()->where('company_id', $user->company_id)->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)->distinct('user_id')->count('user_id')
                        : $batch->enrollments()->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)->distinct('user_id')->count('user_id'));

                $categoryCourses = $batch->course?->category_id
                    ? Course::where('category_id', $batch->course->category_id)->orderBy('id')->get(['id', 'title', 'total_days'])
                    : collect();

                $batchModules = ($batch->course?->modules ?? collect())
                    ->filter(fn ($m) => $m->title !== 'Daily Lesson Plan & Curriculum')
                    ->values();

                $batchArray = $batch->toArray();
                if ($user->isSuperAdmin()) {
                    // Super Admin sees full trainer records
                } elseif ($user->isOrganization() || $user->isStudent()) {
                    $batchArray['trainers'] = TenantAccessService::sanitizeTrainerList($batch->trainers, $user);
                } elseif ($user->isTrainer()) {
                    $batchArray['trainers'] = [];
                }
                if ($user->isStudent()) {
                    unset($batchArray['enrollments_count']);
                }
                if (! $user->isSuperAdmin()) {
                    $hasActiveSession = $batch->liveClasses()
                        ->get()
                        ->contains(fn (LiveClass $lc) => (bool) ($lc->accessState()['can_join'] ?? false));
                    if (! $hasActiveSession) {
                        $batchArray['meeting_url'] = null;
                    }
                }

                $continuationAssignments = $this->loadContinuationAssignmentsForBatch($user, (int) $batch->id);

                $payload = [
                    ...$batchArray,
                    'category_courses' => $categoryCourses,
                    'batch_modules' => $batchModules,
                    'visible_students_count' => $visibleEnrollmentsCount,
                    'completed_classes_count' => $completedClasses,
                    'planned_classes_count' => $totalPlanned,
                    'course_completion_percent' => $totalPlanned > 0 ? (int) round(($completedClasses / $totalPlanned) * 100) : 0,
                    'continuation_assignments' => $continuationAssignments,
                ];

                if ($user->isSuperAdmin()) {
                    $payload['student_ids'] = $batch->enrollments()
                        ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                        ->distinct('user_id')
                        ->pluck('user_id')
                        ->map(fn ($id) => (int) $id)
                        ->values();
                }

                return $payload;
            });

        return response()->json(['batches' => $batches]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user()->load(['role', 'company']);
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can create batches.'], 403);
        }

        $data = $request->validate([
            'category_id' => ['nullable', 'integer', 'exists:course_categories,id'],
            'course_id' => ['required_without:category_id', 'nullable', 'integer', 'exists:courses,id'],
            'offering_id' => ['nullable', 'integer', 'exists:company_course_offerings,id'],
            'owner_company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'institution_id' => ['nullable', 'integer', 'exists:institutions,id'],
            'name' => ['required', 'string', 'max:255'],
            'batch_type' => ['nullable', Rule::in(['single_company', 'cross_company', 'institution'])],
            'schedule_summary' => ['nullable', 'string', 'max:255'],
            'class_days' => ['nullable', 'array'],
            'class_days.*' => ['string', 'max:20'],
            'start_time' => ['nullable', 'string', 'max:10'],
            'end_time' => ['nullable', 'string', 'max:10'],
            'timezone' => ['nullable', 'string', 'max:64'],
            'platform' => ['nullable', Rule::in(['zoom', 'google_meet'])],
            'meeting_url' => ['nullable', 'url', 'max:500'],
            'start_date' => ['required', 'date'],
            'end_date' => ['nullable', 'date', 'after_or_equal:start_date'],
            'holidays' => ['nullable', 'array'],
            'holidays.*' => ['date'],
            'max_capacity' => ['nullable', 'integer', 'min:1', 'max:1000'],
            'status' => ['sometimes', Rule::in(['upcoming', 'active', 'completed', 'cancelled'])],
            'company_ids' => ['nullable', 'array'],
            'company_ids.*' => ['integer', 'exists:companies,id'],
            'trainer_ids' => ['nullable', 'array', 'max:1'],
            'trainer_ids.*' => ['integer', 'exists:users,id'],
            'student_ids' => ['nullable', 'array'],
            'student_ids.*' => ['integer', 'exists:users,id'],
        ], [
            'trainer_ids.max' => 'Only one trainer can be assigned per batch.',
        ]);

        // Allow any selected class days between Monday and Sunday
        $normalizedDays = $this->resolveNormalizedClassDays($data['class_days'] ?? ['Sat', 'Sun']);
        if ($normalizedDays === null) {
            return response()->json([
                'message' => 'Class days must contain valid weekdays between Monday and Sunday.',
                'errors' => ['class_days' => ['Invalid weekday provided. Allowed values: Mon, Tue, Wed, Thu, Fri, Sat, Sun.']],
            ], 422);
        }
        $data['class_days'] = $normalizedDays;

        $ownerCompany = ! empty($data['owner_company_id']) ? Company::find($data['owner_company_id']) : $user->company;
        $timezone = ! empty($data['timezone'])
            ? $data['timezone']
            : TimezoneService::resolveForCompany($ownerCompany ?? $user->company);

        if ($timeUrlError = $this->validateTimeAndMeetingUrl(
            $data['start_time'] ?? null,
            $data['end_time'] ?? null,
            $timezone,
            $data['platform'] ?? 'zoom',
            $data['meeting_url'] ?? null
        )) {
            return $timeUrlError;
        }

        $categoryId = ! empty($data['category_id']) ? (int) $data['category_id'] : null;
        $explicitCourseProvided = ! empty($data['course_id']);
        $categoryCourseIds = $categoryId
            ? Course::where('category_id', $categoryId)->orderBy('id')->pluck('id')
            : collect();

        if (! $explicitCourseProvided) {
            if ($categoryCourseIds->isEmpty()) {
                return response()->json(['message' => 'Selected category has no courses yet. Please add a course first.'], 422);
            }
            $data['course_id'] = (int) $categoryCourseIds->first();
        }

        $course = Course::with(['trainers', 'instructor.role'])->findOrFail($data['course_id']);
        $targetCourseIdsForEnroll = (! $explicitCourseProvided && $categoryCourseIds->isNotEmpty())
            ? $categoryCourseIds
            : collect([$course->id]);

        $candidateSchedule = [
            'status' => $data['status'] ?? 'active',
            'start_date' => $data['start_date'],
            'end_date' => $data['end_date'] ?? null,
            'class_days' => $data['class_days'] ?? [],
            'start_time' => $data['start_time'] ?? null,
            'end_time' => $data['end_time'] ?? null,
            'timezone' => $timezone,
        ];

        $trainerIds = collect($data['trainer_ids'] ?? [])->map(fn ($id) => (int) $id)->unique()->values();
        if ($errorResponse = $this->validateBatchTrainers($trainerIds, $course, $explicitCourseProvided ? null : $categoryId, $candidateSchedule)) {
            return $errorResponse;
        }

        $ownerCompanyId = ! empty($data['owner_company_id'])
            ? (int) $data['owner_company_id']
            : (int) $user->company_id;

        $scheduleSummary = $this->buildScheduleSummary(
            $data['class_days'],
            $data['start_time'] ?? null,
            $data['end_time'] ?? null,
            $timezone,
            $data['schedule_summary'] ?? null
        );

        $studentIds = collect($data['student_ids'] ?? [])->map(fn ($id) => (int) $id)->unique()->values();
        $maxCapacity = (int) ($data['max_capacity'] ?? 50);
        if ($studentIds->count() > $maxCapacity) {
            return response()->json(['message' => "Selected students ({$studentIds->count()}) exceed batch max capacity ({$maxCapacity})."], 422);
        }

        [$studentError, $studentCompanyIds] = $this->validateBatchStudents($studentIds, $course, $targetCourseIdsForEnroll, $candidateSchedule);
        if ($studentError) {
            return $studentError;
        }

        $uniqueCompanyCount = collect($data['company_ids'] ?? [])
            ->push($ownerCompanyId)
            ->merge($studentCompanyIds)
            ->filter()
            ->unique()
            ->count();

        $resolvedBatchType = $data['batch_type']
            ?? (! empty($data['institution_id']) && $user->isSuperAdmin()
                ? 'institution'
                : ($uniqueCompanyCount > 1 ? 'cross_company' : 'single_company'));

        $batch = DB::transaction(function () use ($data, $user, $course, $targetCourseIdsForEnroll, $ownerCompanyId, $resolvedBatchType, $timezone, $scheduleSummary, $trainerIds, $studentIds) {
            $batch = Batch::create([
                'course_id' => $course->id,
                'offering_id' => $data['offering_id'] ?? null,
                'owner_company_id' => $ownerCompanyId,
                'institution_id' => $user->isSuperAdmin() ? ($data['institution_id'] ?? null) : null,
                'batch_code' => CodeGeneratorService::batchCode(),
                'name' => $data['name'],
                'batch_type' => $resolvedBatchType,
                'schedule_summary' => $scheduleSummary,
                'class_days' => $data['class_days'] ?? [],
                'start_time' => $data['start_time'] ?? null,
                'end_time' => $data['end_time'] ?? null,
                'timezone' => $timezone,
                'platform' => $data['platform'] ?? 'zoom',
                'meeting_url' => $data['meeting_url'] ?? null,
                'start_date' => $data['start_date'],
                'end_date' => $data['end_date'] ?? null,
                'holidays' => ! empty($data['holidays'])
                    ? collect($data['holidays'])->map(fn ($d) => Carbon::parse($d, $timezone)->toDateString())->unique()->values()->all()
                    : null,
                'max_capacity' => $data['max_capacity'] ?? 50,
                'status' => $data['status'] ?? 'active',
            ]);

            $companyIds = collect($data['company_ids'] ?? [])->push($ownerCompanyId);

            foreach ($trainerIds as $idx => $tid) {
                $batch->trainers()->syncWithoutDetaching([
                    (int) $tid => [
                        'is_primary' => $idx === 0,
                        'assigned_by' => $user->id,
                    ],
                ]);
            }

            foreach ($studentIds as $sid) {
                $student = User::findOrFail($sid);
                $companyIds->push($student->company_id);

                foreach ($targetCourseIdsForEnroll as $enrollCourseId) {
                    Enrollment::updateOrCreate(
                        ['user_id' => $student->id, 'course_id' => (int) $enrollCourseId],
                        [
                            'company_id' => $student->company_id,
                            'batch_id' => $batch->id,
                            'status' => 'active',
                            'reviewed_by' => $user->id,
                            'reviewed_at' => now(),
                            'enrolled_at' => now(),
                        ]
                    );
                }
            }

            $batch->participatingCompanies()->sync($companyIds->unique()->values());

            $course->loadMissing('category');
            $discussionTitle = ($course->category?->name ?? $course->title) . " · {$batch->name}";

            CourseDiscussion::firstOrCreate(
                ['course_id' => $course->id, 'batch_id' => $batch->id],
                [
                    'company_id' => $batch->owner_company_id,
                    'title' => $discussionTitle,
                    'is_locked' => false,
                ]
            );

            if (! empty($data['meeting_url']) && $trainerIds->isNotEmpty()) {
                MeetingScheduleService::syncBatchSchedule($batch);
            }

            return $batch;
        });

        $this->notifyBatchAssignments($batch, $course, $scheduleSummary, $trainerIds, $studentIds);

        AuditLogService::record('batch.created', "Batch '{$batch->name}' ({$batch->batch_code}) created.", $user->id, $ownerCompanyId, Batch::class, $batch->id, ['students_added' => $studentIds->count()], $request);

        return response()->json([
            'message' => 'Batch created successfully.',
            'batch' => $batch->load(['course:id,title,course_code', 'participatingCompanies:id,company_name', 'trainers:id,user_code,name,email']),
        ], 201);
    }

    public function update(Request $request, Batch $batch): JsonResponse
    {
        $user = $request->user()->load(['role', 'company']);
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can edit batches.'], 403);
        }

        $data = $request->validate([
            'category_id' => ['nullable', 'integer', 'exists:course_categories,id'],
            'course_id' => ['nullable', 'integer', 'exists:courses,id'],
            'institution_id' => ['nullable', 'integer', 'exists:institutions,id'],
            'name' => ['sometimes', 'required', 'string', 'max:255'],
            'batch_type' => ['nullable', Rule::in(['single_company', 'cross_company', 'institution'])],
            'schedule_summary' => ['nullable', 'string', 'max:255'],
            'class_days' => ['nullable', 'array'],
            'class_days.*' => ['string', 'max:20'],
            'start_time' => ['nullable', 'string', 'max:10'],
            'end_time' => ['nullable', 'string', 'max:10'],
            'timezone' => ['nullable', 'string', 'max:64'],
            'platform' => ['nullable', Rule::in(['zoom', 'google_meet'])],
            'meeting_url' => ['nullable', 'url', 'max:500'],
            'start_date' => ['sometimes', 'required', 'date'],
            'end_date' => ['nullable', 'date'],
            'holidays' => ['nullable', 'array'],
            'holidays.*' => ['date'],
            'max_capacity' => ['nullable', 'integer', 'min:1', 'max:1000'],
            'status' => ['sometimes', Rule::in(['upcoming', 'active', 'completed', 'cancelled'])],
            'trainer_ids' => ['nullable', 'array', 'max:1'],
            'trainer_ids.*' => ['integer', 'exists:users,id'],
            'student_ids' => ['nullable', 'array'],
            'student_ids.*' => ['integer', 'exists:users,id'],
        ], [
            'trainer_ids.max' => 'Only one trainer can be assigned per batch.',
        ]);

        $resolvedStartDate = array_key_exists('start_date', $data)
            ? $data['start_date']
            : $batch->start_date?->toDateString();
        $resolvedEndDate = array_key_exists('end_date', $data)
            ? $data['end_date']
            : $batch->end_date?->toDateString();

        if ($resolvedStartDate && $resolvedEndDate && Carbon::parse($resolvedEndDate)->lt(Carbon::parse($resolvedStartDate))) {
            return response()->json([
                'message' => 'Planned end date must be on or after the start date.',
                'errors' => ['end_date' => ['The end date must be a date after or equal to start date.']],
            ], 422);
        }

        if (array_key_exists('class_days', $data)) {
            $normalizedDays = $this->resolveNormalizedClassDays($data['class_days'] ?? ['Sat', 'Sun']);
            if ($normalizedDays === null) {
                return response()->json([
                    'message' => 'Class days must contain valid weekdays between Monday and Sunday.',
                    'errors' => ['class_days' => ['Invalid weekday provided. Allowed values: Mon, Tue, Wed, Thu, Fri, Sat, Sun.']],
                ], 422);
            }
        } else {
            $normalizedDays = $batch->class_days ?? [];
        }

        $timezone = $data['timezone'] ?? $batch->timezone ?? TimezoneService::resolveForUser($user);
        $startTime = array_key_exists('start_time', $data) ? $data['start_time'] : $batch->start_time;
        $endTime = array_key_exists('end_time', $data) ? $data['end_time'] : $batch->end_time;
        $platform = array_key_exists('platform', $data) ? ($data['platform'] ?? 'zoom') : ($batch->platform ?? 'zoom');
        $meetingUrl = array_key_exists('meeting_url', $data) ? $data['meeting_url'] : $batch->meeting_url;
        $status = $data['status'] ?? $batch->status ?? 'active';

        if ($timeUrlError = $this->validateTimeAndMeetingUrl($startTime, $endTime, $timezone, $platform, $meetingUrl)) {
            return $timeUrlError;
        }

        $batch->loadMissing(['course', 'trainers', 'participatingCompanies']);
        $categoryId = ! empty($data['category_id']) ? (int) $data['category_id'] : null;
        $explicitCourseProvided = ! empty($data['course_id']);
        $categoryCourseIds = $categoryId
            ? Course::where('category_id', $categoryId)->orderBy('id')->pluck('id')
            : collect();

        $resolvedCourseId = $batch->course_id;
        if ($explicitCourseProvided) {
            $resolvedCourseId = (int) $data['course_id'];
        } elseif ($categoryId) {
            if ($categoryCourseIds->isEmpty()) {
                return response()->json(['message' => 'Selected category has no courses yet. Please add a course first.'], 422);
            }
            if ((int) $batch->course?->category_id !== $categoryId) {
                $resolvedCourseId = (int) $categoryCourseIds->first();
            }
        }

        $course = Course::with(['trainers', 'instructor.role'])->findOrFail($resolvedCourseId);
        $targetCourseIdsForEnroll = (! $explicitCourseProvided && $categoryCourseIds->isNotEmpty())
            ? $categoryCourseIds
            : collect([$course->id]);

        $candidateSchedule = [
            'status' => $status,
            'start_date' => $resolvedStartDate,
            'end_date' => $resolvedEndDate,
            'class_days' => $normalizedDays,
            'start_time' => $startTime,
            'end_time' => $endTime,
            'timezone' => $timezone,
        ];

        $existingTrainerIds = $batch->trainers->pluck('id')->map(fn ($id) => (int) $id)->values();
        $hasTrainerPayload = array_key_exists('trainer_ids', $data);
        $trainerIds = $hasTrainerPayload
            ? collect($data['trainer_ids'] ?? [])->map(fn ($id) => (int) $id)->unique()->values()
            : $existingTrainerIds;

        $trainerCategoryForCheck = $explicitCourseProvided ? null : ($categoryId ?? $course->category_id);
        if ($errorResponse = $this->validateBatchTrainers($trainerIds, $course, $trainerCategoryForCheck, $candidateSchedule, $batch->id, $existingTrainerIds)) {
            return $errorResponse;
        }

        $existingStudentIds = Enrollment::where('batch_id', $batch->id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->distinct('user_id')
            ->pluck('user_id')
            ->map(fn ($id) => (int) $id)
            ->values();
        $hasStudentPayload = array_key_exists('student_ids', $data);
        $studentIds = $hasStudentPayload
            ? collect($data['student_ids'] ?? [])->map(fn ($id) => (int) $id)->unique()->values()
            : $existingStudentIds;

        $maxCapacity = (int) ($data['max_capacity'] ?? $batch->max_capacity ?? 50);
        if ($studentIds->count() > $maxCapacity) {
            return response()->json(['message' => "Selected students ({$studentIds->count()}) exceed batch max capacity ({$maxCapacity})."], 422);
        }

        [$studentError, $studentCompanyIds] = $this->validateBatchStudents($studentIds, $course, $targetCourseIdsForEnroll, $candidateSchedule, $batch->id, $existingStudentIds);
        if ($studentError) {
            return $studentError;
        }

        $scheduleSummary = $this->buildScheduleSummary(
            $normalizedDays,
            $startTime,
            $endTime,
            $timezone,
            $data['schedule_summary'] ?? null
        );

        $addedTrainerIds = $trainerIds->diff($existingTrainerIds)->values();
        $addedStudentIds = $studentIds->diff($existingStudentIds)->values();

        $prevScheduleSnapshot = [
            'class_days' => Batch::normalizeClassDays($batch->class_days ?? []) ?? [],
            'start_time' => $batch->start_time ? substr(trim((string) $batch->start_time), 0, 5) : null,
            'end_time' => $batch->end_time ? substr(trim((string) $batch->end_time), 0, 5) : null,
            'timezone' => $batch->timezone ?: MeetingScheduleService::DEFAULT_TIMEZONE,
            'platform' => $batch->platform ?: 'zoom',
            'meeting_url' => $batch->meeting_url ? trim((string) $batch->meeting_url) : null,
            'start_date' => $batch->start_date?->toDateString(),
            'end_date' => $batch->end_date?->toDateString(),
            'holidays' => collect($batch->holidays ?? [])->map(fn ($d) => substr(trim((string) $d), 0, 10))->sort()->values()->all(),
            'status' => $batch->status,
        ];

        DB::transaction(function () use (
            $batch,
            $data,
            $user,
            $course,
            $targetCourseIdsForEnroll,
            $normalizedDays,
            $startTime,
            $endTime,
            $timezone,
            $status,
            $resolvedStartDate,
            $resolvedEndDate,
            $maxCapacity,
            $scheduleSummary,
            $hasTrainerPayload,
            $trainerIds,
            $hasStudentPayload,
            $studentIds,
            $existingStudentIds,
            $studentCompanyIds
        ) {
            $companyIds = collect([$batch->owner_company_id])->merge($studentCompanyIds)->filter()->unique();
            $resolvedBatchType = $data['batch_type']
                ?? ($batch->institution_id
                    ? 'institution'
                    : ($companyIds->count() > 1 ? 'cross_company' : 'single_company'));

            $batch->update([
                'course_id' => $course->id,
                'institution_id' => array_key_exists('institution_id', $data) ? $data['institution_id'] : $batch->institution_id,
                'name' => $data['name'] ?? $batch->name,
                'batch_type' => $resolvedBatchType,
                'schedule_summary' => $scheduleSummary,
                'class_days' => $normalizedDays,
                'start_time' => $startTime,
                'end_time' => $endTime,
                'timezone' => $timezone,
                'platform' => array_key_exists('platform', $data) ? ($data['platform'] ?? 'zoom') : $batch->platform,
                'meeting_url' => array_key_exists('meeting_url', $data) ? $data['meeting_url'] : $batch->meeting_url,
                'start_date' => $resolvedStartDate,
                'end_date' => $resolvedEndDate,
                'holidays' => array_key_exists('holidays', $data)
                    ? (! empty($data['holidays'])
                        ? collect($data['holidays'])->map(fn ($d) => Carbon::parse($d, $timezone)->toDateString())->unique()->values()->all()
                        : null)
                    : $batch->holidays,
                'max_capacity' => $maxCapacity,
                'status' => $status,
            ]);

            if ($hasTrainerPayload) {
                $syncData = [];
                foreach ($trainerIds as $idx => $tid) {
                    $syncData[(int) $tid] = [
                        'is_primary' => $idx === 0,
                        'assigned_by' => $user->id,
                    ];
                }
                $batch->trainers()->sync($syncData);
            }

            if ($hasStudentPayload) {
                $removedStudentIds = $existingStudentIds->diff($studentIds)->values();
                if ($removedStudentIds->isNotEmpty()) {
                    Enrollment::where('batch_id', $batch->id)
                        ->whereIn('user_id', $removedStudentIds)
                        ->update(['batch_id' => null]);
                }

                foreach ($studentIds as $sid) {
                    $student = User::findOrFail($sid);
                    foreach ($targetCourseIdsForEnroll as $enrollCourseId) {
                        Enrollment::updateOrCreate(
                            ['user_id' => $student->id, 'course_id' => (int) $enrollCourseId],
                            [
                                'company_id' => $student->company_id,
                                'batch_id' => $batch->id,
                                'status' => 'active',
                                'reviewed_by' => $user->id,
                                'reviewed_at' => now(),
                                'enrolled_at' => now(),
                            ]
                        );
                    }
                }

                $batch->participatingCompanies()->sync($companyIds->values());
            }

            $course->loadMissing('category');
            $discussionTitle = ($course->category?->name ?? $course->title) . " · {$batch->name}";
            CourseDiscussion::where('batch_id', $batch->id)->update([
                'course_id' => $course->id,
                'title' => $discussionTitle,
            ]);

            $freshBatch = $batch->fresh();
            if ((! empty($freshBatch->meeting_url) && $trainerIds->isNotEmpty())
                || ! empty($prevScheduleSnapshot['meeting_url'])
                || in_array($status, ['cancelled', 'completed'], true)
            ) {
                MeetingScheduleService::syncBatchSchedule($freshBatch);
            }
        });

        $batch->refresh();
        $this->notifyBatchAssignments($batch, $course, $scheduleSummary, $addedTrainerIds, $addedStudentIds);

        $newScheduleSnapshot = [
            'class_days' => Batch::normalizeClassDays($batch->class_days ?? []) ?? [],
            'start_time' => $batch->start_time ? substr(trim((string) $batch->start_time), 0, 5) : null,
            'end_time' => $batch->end_time ? substr(trim((string) $batch->end_time), 0, 5) : null,
            'timezone' => $batch->timezone ?: MeetingScheduleService::DEFAULT_TIMEZONE,
            'platform' => $batch->platform ?: 'zoom',
            'meeting_url' => $batch->meeting_url ? trim((string) $batch->meeting_url) : null,
            'start_date' => $batch->start_date?->toDateString(),
            'end_date' => $batch->end_date?->toDateString(),
            'holidays' => collect($batch->holidays ?? [])->map(fn ($d) => substr(trim((string) $d), 0, 10))->sort()->values()->all(),
            'status' => $batch->status,
        ];

        $scheduleFieldsChanged = $prevScheduleSnapshot['class_days'] !== $newScheduleSnapshot['class_days']
            || $prevScheduleSnapshot['start_time'] !== $newScheduleSnapshot['start_time']
            || $prevScheduleSnapshot['end_time'] !== $newScheduleSnapshot['end_time']
            || $prevScheduleSnapshot['timezone'] !== $newScheduleSnapshot['timezone']
            || $prevScheduleSnapshot['platform'] !== $newScheduleSnapshot['platform']
            || $prevScheduleSnapshot['meeting_url'] !== $newScheduleSnapshot['meeting_url']
            || $prevScheduleSnapshot['start_date'] !== $newScheduleSnapshot['start_date']
            || $prevScheduleSnapshot['end_date'] !== $newScheduleSnapshot['end_date']
            || $prevScheduleSnapshot['holidays'] !== $newScheduleSnapshot['holidays']
            || (
                $prevScheduleSnapshot['status'] !== $newScheduleSnapshot['status']
                && (in_array($newScheduleSnapshot['status'], ['cancelled', 'completed'], true) || in_array($prevScheduleSnapshot['status'], ['cancelled', 'completed'], true))
            );

        if ($scheduleFieldsChanged) {
            if (in_array($batch->status, ['cancelled', 'completed'], true) || empty($batch->meeting_url)) {
                $reasonMsg = empty($batch->meeting_url)
                    ? "Scheduled classes for batch {$batch->name} ({$batch->batch_code}) have been paused because the meeting link was removed."
                    : "Upcoming scheduled classes for batch {$batch->name} ({$batch->batch_code}) have been stopped because the batch status is now {$batch->status}.";
                MeetingScheduleService::notifyBatchScheduleParticipants(
                    $batch,
                    null,
                    'batch_schedule_cancelled',
                    empty($batch->meeting_url) ? 'Batch Meeting Link Removed' : 'Batch Schedule Stopped',
                    $reasonMsg,
                    [
                        'highlight_box' => "Batch: {$batch->name} ({$batch->batch_code})\nStatus: {$batch->status}",
                    ]
                );
            } else {
                $linkText = $batch->meeting_url ? " Meeting Link: {$batch->meeting_url}" : '';
                MeetingScheduleService::notifyBatchScheduleParticipants(
                    $batch,
                    null,
                    'batch_schedule_updated',
                    'Batch Schedule Updated',
                    "Schedule updated for batch {$batch->name} ({$batch->batch_code}): {$scheduleSummary}.{$linkText}",
                    [
                        'highlight_box' => "Batch: {$batch->name} ({$batch->batch_code})\nUpdated Schedule: {$scheduleSummary}" . ($batch->meeting_url ? "\nMeeting Link: {$batch->meeting_url}" : ''),
                    ]
                );
            }
        }

        AuditLogService::record('batch.updated', "Batch '{$batch->name}' ({$batch->batch_code}) updated.", $user->id, $batch->owner_company_id, Batch::class, $batch->id, [], $request);

        return response()->json([
            'message' => 'Batch updated successfully.',
            'batch' => $batch->load(['course:id,title,course_code,category_id', 'course.category:id,name', 'participatingCompanies:id,company_name', 'trainers:id,user_code,name,email']),
        ]);
    }

    public function destroy(Request $request, Batch $batch): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can delete batches.'], 403);
        }

        $batchName = $batch->name;
        $batchCode = $batch->batch_code;
        $ownerCompanyId = $batch->owner_company_id;
        $batchId = $batch->id;

        DB::transaction(function () use ($batch) {
            Enrollment::where('batch_id', $batch->id)->update(['batch_id' => null]);
            LiveClass::where('batch_id', $batch->id)->delete();
            DailyTask::where('batch_id', $batch->id)->delete();
            CourseDiscussion::where('batch_id', $batch->id)->delete();
            $batch->trainers()->detach();
            $batch->participatingCompanies()->detach();
            $batch->delete();
        });

        AuditLogService::record('batch.deleted', "Batch '{$batchName}' ({$batchCode}) deleted.", $user->id, $ownerCompanyId, Batch::class, $batchId, [], $request);

        return response()->json(['message' => 'Batch deleted successfully.']);
    }

    private function validateTimeAndMeetingUrl(?string $startTime, ?string $endTime, string $timezone, string $platform, ?string $meetingUrl): ?JsonResponse
    {
        if (! empty($startTime) && ! empty($endTime)) {
            $startCmp = Carbon::parse('2026-01-01 ' . $startTime, $timezone);
            $endCmp = Carbon::parse('2026-01-01 ' . $endTime, $timezone);
            if ($endCmp->lte($startCmp)) {
                return response()->json([
                    'message' => 'Class end time must be after class start time.',
                    'errors' => ['end_time' => ['End time must be after start time.']],
                ], 422);
            }
        }

        if (! empty($meetingUrl)) {
            $host = strtolower((string) parse_url($meetingUrl, PHP_URL_HOST));
            $validHost = $platform === 'zoom'
                ? (str_ends_with($host, 'zoom.us') || str_ends_with($host, 'zoom.com'))
                : ($host === 'meet.google.com' || str_ends_with($host, '.meet.google.com'));
            if (! $host || ! $validHost) {
                $expected = $platform === 'zoom' ? 'zoom.us / zoom.com' : 'meet.google.com';

                return response()->json([
                    'message' => "Meeting URL must be a valid {$expected} link.",
                    'errors' => ['meeting_url' => ["Meeting URL must be a valid {$expected} link."]],
                ], 422);
            }
        }

        return null;
    }

    private function resolveNormalizedClassDays(array $rawDays): ?array
    {
        if (empty($rawDays)) {
            $rawDays = ['Sat', 'Sun'];
        }

        return Batch::normalizeClassDays($rawDays);
    }

    private function buildScheduleSummary(array $classDays, ?string $startTime, ?string $endTime, string $timezone, ?string $explicitSummary = null): string
    {
        if (! empty($explicitSummary)) {
            return $explicitSummary;
        }

        $daysText = implode(' / ', $classDays);
        $timeText = ! empty($startTime) ? ($startTime . (! empty($endTime) ? ' - ' . $endTime : '')) : null;

        return trim($daysText . ($timeText ? " · {$timeText} ({$timezone})" : ''));
    }

    private function validateBatchTrainers($trainerIds, Course $course, ?int $categoryId, array $candidateSchedule, ?int $ignoreBatchId = null, $alreadyAssignedIds = null): ?JsonResponse
    {
        $mappedIds = $this->eligibleTrainerIdsForCourse($course, $categoryId);
        $alreadyAssigned = collect($alreadyAssignedIds ?? []);

        foreach ($trainerIds as $tid) {
            $trainer = User::with('role')->findOrFail($tid);
            if ($trainer->role?->name !== Role::TRAINER) {
                return response()->json(['message' => "{$trainer->name} is not a Trainer."], 422);
            }
            if ($mappedIds->isNotEmpty() && ! $mappedIds->contains($trainer->id) && ! $alreadyAssigned->contains($trainer->id)) {
                return response()->json([
                    'message' => "Trainer {$trainer->name} is not mapped as an eligible trainer for '{$course->title}'.",
                ], 422);
            }
            if ($conflict = BatchScheduleConflictService::findTrainerConflict($trainer->id, $candidateSchedule, $ignoreBatchId)) {
                return response()->json([
                    'message' => BatchScheduleConflictService::formatTrainerConflictMessage($trainer, $conflict),
                ], 422);
            }
        }

        return null;
    }

    private function validateBatchStudents($studentIds, Course $course, $targetCourseIdsForEnroll, array $candidateSchedule, ?int $ignoreBatchId = null, $alreadyEnrolledIds = null): array
    {
        $studentCompanyIds = collect();
        $alreadyEnrolled = collect($alreadyEnrolledIds ?? []);

        foreach ($studentIds as $sid) {
            $student = User::with('role')->findOrFail($sid);
            if ($student->role?->name !== Role::STUDENT) {
                return [response()->json(['message' => "{$student->name} is not a Student."], 422), collect()];
            }
            if (! $alreadyEnrolled->contains($student->id)) {
                $hasCourseMatch = $student->course_id === null
                    || $targetCourseIdsForEnroll->contains((int) $student->course_id)
                    || Enrollment::where('user_id', $student->id)->whereIn('course_id', $targetCourseIdsForEnroll)->exists();
                if (! $hasCourseMatch) {
                    return [response()->json([
                        'message' => "Student {$student->name} ({$student->user_code}) is registered for a different course/category and is not eligible for '{$course->title}'.",
                    ], 422), collect()];
                }
            }
            if ($conflict = BatchScheduleConflictService::findStudentConflict($student->id, $candidateSchedule, $ignoreBatchId)) {
                return [response()->json([
                    'message' => BatchScheduleConflictService::formatStudentConflictMessage($student, $conflict),
                ], 422), collect()];
            }
            $studentCompanyIds->push($student->company_id);
        }

        return [null, $studentCompanyIds];
    }

    private function notifyBatchAssignments(Batch $batch, Course $course, string $scheduleSummary, $trainerIds, $studentIds): void
    {
        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');

        foreach ($trainerIds as $tid) {
            $trainer = User::find($tid);
            if ($trainer) {
                if (! $trainer->isTrainerAllocated()) {
                    TenantAccessService::allocateTrainerAccount($trainer, auth()->id());
                    $trainer->refresh();
                }
                TenantAccessService::notify($trainer->id, 'Assigned to Batch', "You have been assigned as Trainer for {$batch->name} ({$course->title}).", 'batch_trainer_assigned', "/trainer/batches/{$batch->id}", $trainer->company_id, false);
                TenantAccessService::sendMailSafe(
                    $trainer->email,
                    new PlatformNotificationMail(
                        mailSubject: "PCS LearnSphere — Trainer Batch Assignment: {$batch->name}",
                        recipientName: $trainer->name,
                        heading: 'Batch Trainer Assignment',
                        lines: ["You have been assigned to teach {$course->title} in Batch {$batch->name} ({$batch->batch_code})."],
                        actionLabel: 'Open Batch Workspace',
                        actionUrl: "{$frontendUrl}/trainer/batches/{$batch->id}",
                        highlightBox: "Batch: {$batch->name} ({$batch->batch_code})\nStart Date: {$batch->start_date?->format('d M Y')}\nSchedule: {$scheduleSummary}"
                    ),
                    'batch_trainer_assigned',
                    ['company_id' => $batch->owner_company_id, 'recipient_user_id' => $trainer->id, 'related_type' => Batch::class, 'related_id' => $batch->id]
                );
            }
        }

        foreach ($studentIds as $sid) {
            $student = User::find($sid);
            if ($student) {
                TenantAccessService::notify($student->id, 'Added to Training Batch', "You have been enrolled in batch {$batch->name} ({$course->title}).", 'batch_student_assigned', "/student/courses/{$course->id}", $student->company_id, false);
                TenantAccessService::sendMailSafe(
                    $student->email,
                    new PlatformNotificationMail(
                        mailSubject: "PCS LearnSphere — Added to Batch {$batch->name}",
                        recipientName: $student->name,
                        heading: 'Batch Enrollment Confirmed',
                        lines: ["You have been placed in batch {$batch->name} ({$batch->batch_code}) for {$course->title}."],
                        actionLabel: 'View Course & Schedule',
                        actionUrl: "{$frontendUrl}/student/courses/{$course->id}",
                        highlightBox: "Batch: {$batch->name} ({$batch->batch_code})\nStart Date: {$batch->start_date?->format('d M Y')}\nSchedule: {$scheduleSummary}"
                    ),
                    'batch_student_assigned',
                    ['company_id' => $student->company_id, 'recipient_user_id' => $student->id, 'related_type' => Batch::class, 'related_id' => $batch->id]
                );
            }
        }
    }

    public function eligibleStudents(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can list batch-eligible students.'], 403);
        }

        $categoryId = $request->integer('category_id') ?: null;
        $courseId = $request->integer('course_id') ?: null;
        $search = $request->string('search')->toString();

        $query = User::with([
            'role:id,name,display_name',
            'company:id,company_name,organization_number,organization_code,vendor_code,company_type',
            'institution:id,institution_code,name,institution_type',
            'course:id,title,course_code',
        ])
            ->whereHas('role', fn ($q) => $q->where('name', Role::STUDENT))
            ->where('status', 'active');

        if ($categoryId) {
            $categoryCourseIds = Course::where('category_id', $categoryId)->pluck('id');
            $query->where(function ($q) use ($categoryCourseIds) {
                $q->whereNull('course_id')
                    ->orWhereIn('course_id', $categoryCourseIds)
                    ->orWhereHas('enrollments', fn ($en) => $en->whereIn('course_id', $categoryCourseIds));
            });
        } elseif ($courseId) {
            $query->where(function ($q) use ($courseId) {
                $q->where('course_id', $courseId)
                    ->orWhereHas('enrollments', fn ($en) => $en->where('course_id', $courseId));
            });
        }

        if ($search) {
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                    ->orWhere('user_code', 'like', "%{$search}%")
                    ->orWhere('college_name', 'like', "%{$search}%");
            });
        }

        $students = $query->orderBy('name')->get()->map(function (User $s) use ($user, $request) {
            $arr = TenantAccessService::sanitizeStudentForViewer($s, $user);
            $excludeBatchId = $request->integer('exclude_batch_id') ?: null;
            $startTime = $request->input('start_time');

            if ($startTime || $excludeBatchId) {
                $candidateSchedule = null;
                if ($excludeBatchId && ! $startTime) {
                    $candidateSchedule = Batch::find($excludeBatchId);
                } else {
                    $rawDays = $request->input('class_days', []);
                    if (is_string($rawDays)) {
                        $rawDays = array_filter(array_map('trim', explode(',', $rawDays)));
                    }
                    $candidateSchedule = [
                        'status' => 'active',
                        'start_date' => $request->input('start_date') ?: now()->toDateString(),
                        'end_date' => $request->input('end_date') ?: null,
                        'class_days' => is_array($rawDays) ? $rawDays : [],
                        'start_time' => $startTime,
                        'end_time' => $request->input('end_time') ?: null,
                        'timezone' => $request->input('timezone') ?: 'Asia/Kolkata',
                    ];
                }

                if ($candidateSchedule) {
                    $conflict = BatchScheduleConflictService::findStudentConflict((int) $s->id, $candidateSchedule, $excludeBatchId);
                    $arr['has_schedule_conflict'] = $conflict !== null;
                    $arr['conflict_message'] = $conflict
                        ? BatchScheduleConflictService::formatStudentConflictMessage($s, $conflict)
                        : null;
                }
            }

            return $arr;
        });

        return response()->json(['students' => $students]);
    }

    public function show(Request $request, Batch $batch): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! TenantAccessService::canAccessBatch($user, $batch)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        MeetingScheduleService::extendMissingFutureSessions($batch);
        MeetingScheduleService::reconcileIfDue();

        $batch->load([
            'course' => fn ($q) => $q->with(['category:id,name,description', 'modules.lessons', 'company:id,company_name', 'instructor:id,user_code,name']),
            'ownerCompany:id,company_name,organization_number,organization_code,vendor_code',
            'institution:id,institution_code,name,institution_type',
            'participatingCompanies:id,company_name,organization_number,organization_code,vendor_code',
            'trainers:' . ($user->isSuperAdmin() ? 'id,user_code,name,email,phone,expertise,company_id' : 'id,user_code,name'),
        ]);

        $isRestrictedCohortRole = $user->isStudent() || $user->isTrainer();

        // Strict company data isolation & role-based privacy on student/trainer lists
        if ($user->isTrainer()) {
            $studentsQuery = Enrollment::with(['user:id,user_code,name'])
                ->where('batch_id', $batch->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES);
        } else {
            $studentsQuery = Enrollment::with(['user.role:id,name', 'user.company:id,organization_number,organization_code,vendor_code,company_name,company_type', 'user.course:id,title,course_code', 'company:id,company_name,organization_number,organization_code,vendor_code,company_type'])
                ->where('batch_id', $batch->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES);

            if ($user->isOrganization()) {
                $studentsQuery->where('company_id', $user->company_id);
            } elseif ($user->isStudent()) {
                $studentsQuery->where('user_id', $user->id);
            }
        }
        $enrollments = $studentsQuery->get()->unique('user_id')->values();
        $visibleStudentIds = $enrollments->pluck('user_id')->all();

        $rawLiveClasses = LiveClass::with(['trainer:id,user_code,name', 'replacementTrainer:id,user_code,name', 'lesson:id,title,day_number'])
            ->where('batch_id', $batch->id)
            ->orderBy('scheduled_at')
            ->get();

        $sequenceMap = MeetingScheduleService::resolveBatchSessionSequenceMap($rawLiveClasses);

        if ($user->isStudent()) {
            $rawLiveClasses = $rawLiveClasses
                ->reject(fn (LiveClass $lc) => (bool) ($sequenceMap[(int) $lc->id]['is_moved_tombstone'] ?? false))
                ->values();
        }

        $liveClasses = $rawLiveClasses->map(function (LiveClass $lc) use ($user, $sequenceMap) {
            $arr = $lc->toArray();
            $access = $lc->accessState();
            $seq = $sequenceMap[(int) $lc->id] ?? null;
            $arr['access_state'] = $access;
            $arr['meeting_status'] = $access['meeting_status'];
            $arr['current_day_number'] = $seq['sequence_day_number'] ?? null;
            $arr['current_module_number'] = $seq['module_number'] ?? null;
            $arr['current_module_title'] = $seq['module_title'] ?? null;
            $arr['current_topic_title'] = $seq['topic_title'] ?? $lc->topic_title ?? $lc->title;
            if (! $user->isSuperAdmin() && ! $access['can_join']) {
                $arr['meeting_url'] = null;
            }
            if ($user->isStudent() || $user->isOrganization()) {
                $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($lc->trainer, $user);
                $arr['replacement_trainer'] = TenantAccessService::sanitizeTrainerForViewer($lc->replacementTrainer, $user);
            } elseif ($user->isTrainer()) {
                if ((int) $lc->trainer_id !== (int) $user->id) {
                    unset($arr['trainer']);
                }
                if ((int) $lc->replacement_trainer_id !== (int) $user->id) {
                    unset($arr['replacement_trainer']);
                }
            }
            return $arr;
        });

        $attendance = $user->isTrainer()
            ? collect()
            : Attendance::with(['student:id,user_code,name', 'liveClass:id,title,scheduled_at'])
                ->where('batch_id', $batch->id)
                ->whereIn('student_id', $visibleStudentIds ?: [0])
                ->orderByDesc('attendance_date')
                ->get();

        $dailyTasks = DailyTask::with([
            'lesson:id,title,day_number',
            'trainer:id,user_code,name',
            'submissions' => fn ($q) => $q->whereIn('student_id', $visibleStudentIds ?: [0])->with('student:id,user_code,name'),
        ])
            ->where(fn ($q) => $q->where('batch_id', $batch->id)->orWhere(fn ($sub) => $sub->whereNull('batch_id')->where('course_id', $batch->course_id)))
            ->latest()
            ->get()
            ->map(function (DailyTask $task) use ($user) {
                $arr = $task->toArray();
                if ($user->isStudent() || $user->isOrganization()) {
                    $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($task->trainer, $user);
                } elseif ($user->isTrainer()) {
                    $arr['submissions'] = [];
                    if ((int) $task->trainer_id !== (int) $user->id) {
                        unset($arr['trainer']);
                    }
                }
                return $arr;
            });

        $assignments = Assignment::with([
            'trainer:id,user_code,name',
            'submissions' => fn ($q) => $q->whereIn('student_id', $visibleStudentIds ?: [0])->with('student:id,user_code,name'),
        ])
            ->where('course_id', $batch->course_id)
            ->latest()
            ->get()
            ->map(function (Assignment $assignment) use ($user) {
                $arr = $assignment->toArray();
                if ($user->isStudent() || $user->isOrganization()) {
                    $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($assignment->trainer, $user);
                } elseif ($user->isTrainer()) {
                    $arr['submissions'] = [];
                    if ((int) $assignment->trainer_id !== (int) $user->id) {
                        unset($arr['trainer']);
                    }
                }
                return $arr;
            });

        $notes = BatchNote::with(['trainer:id,user_code,name', 'lesson:id,title,day_number'])
            ->where('batch_id', $batch->id)
            ->latest()
            ->get()
            ->map(function (BatchNote $note) use ($user) {
                $arr = [
                    ...$note->toArray(),
                    'has_file' => (bool) $note->file_path,
                    'view_url' => $note->file_path ? url('/api/batch-notes/' . $note->id . '/view') : null,
                ];
                if ($user->isStudent() || $user->isOrganization()) {
                    $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($note->trainer, $user);
                } elseif ($user->isTrainer() && (int) $note->trainer_id !== (int) $user->id) {
                    unset($arr['trainer'], $arr['trainer_id']);
                }
                return $arr;
            });

        $discussion = CourseDiscussion::firstOrCreate(
            ['course_id' => $batch->course_id, 'batch_id' => $batch->id],
            ['company_id' => $batch->owner_company_id, 'title' => "{$batch->course?->title} · {$batch->name}", 'is_locked' => false]
        );

        $studentLeaves = $user->isTrainer()
            ? collect()
            : StudentLeave::with(['student:id,user_code,name', 'trainer:id,user_code,name'])
                ->where('batch_id', $batch->id)
                ->whereIn('student_id', $visibleStudentIds ?: [0])
                ->latest()
                ->get()
                ->map(function (StudentLeave $leave) use ($user) {
                    $arr = $leave->toArray();
                    if ($user->isStudent() || $user->isOrganization()) {
                        $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($leave->trainer, $user);
                    }
                    return $arr;
                });

        $trainerLeaves = $user->isStudent()
            ? collect()
            : TrainerLeave::with(['trainer:id,user_code,name'])
                ->where(function ($q) use ($batch, $user) {
                    if ($user->isTrainer()) {
                        $q->where('batch_id', $batch->id)->where('trainer_id', $user->id);
                    } else {
                        $q->where('batch_id', $batch->id)->orWhereIn('trainer_id', $batch->trainers->pluck('id'));
                    }
                })
                ->latest()
                ->get();

        $replacements = $isRestrictedCohortRole
            ? collect()
            : TrainerReplacement::with(['originalTrainer:id,user_code,name', 'replacementTrainer:id,user_code,name', 'liveClass:id,title,scheduled_at'])
                ->where('batch_id', $batch->id)
                ->latest()
                ->get();

        $feedback = $user->isTrainer()
            ? collect()
            : CourseFeedback::with(['student:id,user_code,name', 'trainer:id,user_code,name'])
                ->where('course_id', $batch->course_id)
                ->whereIn('student_id', $visibleStudentIds ?: [0])
                ->whereNotNull('submitted_at')
                ->latest()
                ->get()
                ->map(function (CourseFeedback $fb) use ($user) {
                    $arr = $fb->toArray();
                    if ($user->isStudent() || $user->isOrganization()) {
                        $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($fb->trainer, $user);
                    }
                    return $arr;
                });

        $certificatesQuery = Certificate::with(['user:id,user_code,name'])
            ->where('course_id', $batch->course_id)
            ->whereIn('user_id', $visibleStudentIds ?: [0]);
        if ($user->isStudent()) {
            $certificatesQuery->where('released_to_student', true);
        }
        $certificates = $user->isTrainer() ? collect() : $certificatesQuery->latest('issued_at')->get();

        $classUpdates = $user->isStudent()
            ? collect()
            : ClassCompletionUpdate::with(['trainer:id,user_code,name', 'lesson:id,title,day_number', 'confirmer:id,name'])
                ->where('batch_id', $batch->id)
                ->when($user->isTrainer(), fn ($q) => $q->where('trainer_id', $user->id))
                ->latest('class_date')
                ->get()
                ->map(function (ClassCompletionUpdate $cu) use ($user) {
                    $arr = $cu->toArray();
                    if ($user->isOrganization()) {
                        $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($cu->trainer, $user);
                    }
                    return $arr;
                });

        $courseModules = $batch->course?->modules ?? collect();
        $hasNamedCourseModules = $courseModules->count() > 1
            || ($courseModules->count() === 1 && $courseModules->first()->title !== 'Daily Lesson Plan & Curriculum');

        $categoryCurriculum = $hasNamedCourseModules
            ? $this->buildBatchCourseModulesCurriculum($batch, $user, $liveClasses)
            : ($batch->course?->category
                ? CourseController::buildCategoryCurriculumData($batch->course->category, $user, $batch)
                : null);
        $categoryCourseIds = collect($categoryCurriculum['modules'] ?? [])
            ->map(fn ($m) => $m['course_id'] ?? $m['id'] ?? null)
            ->filter()
            ->unique()
            ->values()
            ->all();
        if (empty($categoryCourseIds) && $batch->course_id) {
            $categoryCourseIds = [$batch->course_id];
        }

        $totalLessons = (int) ($categoryCurriculum['total_lessons_count']
            ?? ($batch->course?->modules->sum(fn ($m) => $m->lessons->count()) ?? 0));
        $completedLessonIds = $liveClasses->where('topic_completed', true)->pluck('lesson_id')->filter()->unique();
        $plannedClasses = $liveClasses->count();
        $completedClasses = $liveClasses->where('status', 'completed')->count();
        $cancelledHolidayClasses = $liveClasses->whereIn('status', ['cancelled', 'holiday'])->count();
        $upcomingClasses = $liveClasses->whereIn('status', ['scheduled', 'rescheduled', 'live'])->count();

        if ($user->isStudent()) {
            $sanitizedEnrollments = collect();
            $studentBreakdown = collect();
        } elseif ($user->isTrainer()) {
            $sanitizedEnrollments = $enrollments->map(function (Enrollment $en) {
                return [
                    'id' => $en->id,
                    'batch_id' => $en->batch_id,
                    'status' => $en->status,
                    'user' => $en->user ? [
                        'id' => $en->user->id,
                        'user_code' => $en->user->user_code,
                        'name' => $en->user->name,
                    ] : null,
                ];
            })->values();

            $studentBreakdown = $enrollments->map(function (Enrollment $en) {
                return [
                    'enrollment_id' => $en->id,
                    'student_id' => $en->user_id,
                    'user_code' => $en->user?->user_code,
                    'name' => $en->user?->name,
                    'status' => $en->status,
                ];
            })->values();
        } else {
            $sanitizedEnrollments = $enrollments->map(function (Enrollment $en) use ($user) {
                $arr = $en->toArray();
                if ($en->user) {
                    $arr['user'] = TenantAccessService::sanitizeStudentForViewer($en->user, $user);
                }
                return $arr;
            })->values();

            $studentBreakdown = $enrollments->map(function (Enrollment $en) use ($user, $liveClasses, $attendance, $dailyTasks, $assignments, $studentLeaves, $totalLessons, $categoryCourseIds) {
                $sid = $en->user_id;
                $attRows = $attendance->where('student_id', $sid);
                $presentCount = $attRows->whereIn('status', ['present', 'late'])->count();
                $absentCount = $attRows->where('status', 'absent')->count();
                $excusedCount = $attRows->whereIn('status', ['excused', 'on_leave', 'approved_leave'])->count();
                $completedSessionsCount = max(1, $liveClasses->where('status', 'completed')->count());
                $attendancePct = $liveClasses->where('status', 'completed')->count() > 0
                    ? (int) round(($presentCount / $completedSessionsCount) * 100)
                    : 0;

                $completedTopicsCount = LessonProgress::where('user_id', $sid)
                    ->whereIn('course_id', $categoryCourseIds ?: [$en->course_id])
                    ->where('is_completed', true)
                    ->count();

                $taskSubs = $dailyTasks->map(fn ($t) => collect(is_array($t) ? ($t['submissions'] ?? []) : $t->submissions)->firstWhere('student_id', $sid))->filter();
                $tasksCompleted = $taskSubs->whereIn('status', ['submitted', 'completed', 'graded', 'reviewed'])->count();
                $taskAvgMarks = $taskSubs->whereNotNull('marks')->avg('marks');
                $assignSubs = $assignments->map(fn ($a) => collect(is_array($a) ? ($a['submissions'] ?? []) : $a->submissions)->firstWhere('student_id', $sid))->filter();
                $assignAvgScore = $assignSubs->whereNotNull('score')->avg('score');

                $sanitizedUser = $en->user ? TenantAccessService::sanitizeStudentForViewer($en->user, $user) : [];

                $row = [
                    'enrollment_id' => $en->id,
                    'student_id' => $sid,
                    'user_code' => $en->user?->user_code,
                    'name' => $en->user?->name,
                    'progress_percent' => (int) $en->progress_percent,
                    'status' => $en->status,
                    'classes_attended' => $presentCount,
                    'classes_missed' => $absentCount,
                    'approved_leave_days' => $studentLeaves->where('student_id', $sid)->where('status', 'approved')->count() + $excusedCount,
                    'attendance_percent' => min(100, $attendancePct),
                    'topics_completed' => $completedTopicsCount,
                    'total_topics' => $totalLessons,
                    'tasks_assigned' => $dailyTasks->count(),
                    'tasks_completed' => $tasksCompleted,
                    'tasks_pending' => max(0, $dailyTasks->count() - $tasksCompleted),
                    'average_task_marks' => $taskAvgMarks !== null ? round((float) $taskAvgMarks, 1) : null,
                    'average_assignment_score' => $assignAvgScore !== null ? round((float) $assignAvgScore, 1) : null,
                    'company_name' => $en->company?->company_name,
                    'college_name' => $en->user?->college_name,
                    'degree' => $en->user?->degree,
                    'purpose_of_joining' => $en->user?->purpose_of_joining,
                ];
                if (array_key_exists('email', $sanitizedUser)) {
                    $row['email'] = $sanitizedUser['email'];
                }

                return $row;
            })->values();
        }

        $scheduleChangeLogs = $isRestrictedCohortRole
            ? collect()
            : ScheduleChangeLog::with(['trainer:id,user_code,name', 'changer:id,user_code,name', 'liveClass:id,title,class_date,meeting_status'])
                ->where('batch_id', $batch->id)
                ->latest('modified_at')
                ->get();

        $sanitizedTrainers = $user->isSuperAdmin()
            ? null
            : ($user->isTrainer() ? [] : TenantAccessService::sanitizeTrainerList($batch->trainers, $user));

        if ($isRestrictedCohortRole && $batch->course) {
            $batch->course->setRelation('instructor', null);
            $batch->course->instructor_id = null;
        } elseif ($user->isOrganization() && $batch->course) {
            $batch->course->setRelation('instructor', null);
        }

        if ($user->isTrainer()) {
            $batch->setRelation('trainers', collect());
        }

        $batchPayload = $batch->toArray();
        $batchPayload['has_meeting_url'] = filled($batch->meeting_url);
        if ($user->isStudent()) {
            $batchPayload['trainers'] = $sanitizedTrainers;
            unset($batchPayload['enrollments_count']);
            $batchPayload['visible_students_count'] = null;
        } elseif ($user->isOrganization()) {
            $batchPayload['trainers'] = $sanitizedTrainers;
            $batchPayload['visible_students_count'] = $enrollments->count();
            if (isset($batchPayload['course'])) {
                $batchPayload['course']['instructor'] = TenantAccessService::sanitizeTrainerForViewer($batch->course?->instructor, $user);
            }
        } elseif ($user->isTrainer()) {
            $batchPayload['trainers'] = [];
            $batchPayload['enrollments_count'] = $enrollments->count();
            $batchPayload['visible_students_count'] = $enrollments->count();
        } else {
            $batchPayload['visible_students_count'] = $enrollments->count();
        }
        if (! $user->isSuperAdmin()) {
            $hasActiveSession = $liveClasses->contains(fn ($lc) => (bool) ($lc['access_state']['can_join'] ?? false));
            if (! $hasActiveSession) {
                $batchPayload['meeting_url'] = null;
            }
        }

        $continuationAssignments = $this->loadContinuationAssignmentsForBatch($user, (int) $batch->id);

        return response()->json([
            'batch' => $batchPayload,
            'category_curriculum' => $categoryCurriculum,
            'enrollments' => $sanitizedEnrollments,
            'live_classes' => $liveClasses,
            'schedule_change_logs' => $scheduleChangeLogs,
            'attendance_records' => $attendance,
            'daily_tasks' => $dailyTasks,
            'assignments' => $assignments,
            'batch_notes' => $notes,
            'class_updates' => $classUpdates,
            'discussion' => $discussion,
            'student_leaves' => $studentLeaves,
            'trainer_leaves' => $trainerLeaves,
            'trainer_replacements' => $replacements,
            'continuation_assignments' => $continuationAssignments,
            'feedback' => $feedback,
            'certificates' => $certificates,
            'student_breakdown' => $studentBreakdown,
            'progress_summary' => [
                'planned_classes' => $plannedClasses,
                'completed_classes' => $completedClasses,
                'upcoming_classes' => $upcomingClasses,
                'cancelled_holiday_classes' => $cancelledHolidayClasses,
                'total_topics' => $totalLessons,
                'completed_topics' => $completedLessonIds->count(),
                'remaining_topics' => max(0, $totalLessons - $completedLessonIds->count()),
                'course_completion_percent' => $totalLessons > 0
                    ? (int) round(($completedLessonIds->count() / $totalLessons) * 100)
                    : ($plannedClasses > 0 ? (int) round(($completedClasses / $plannedClasses) * 100) : 0),
                'average_student_progress' => (int) round($enrollments->avg('progress_percent') ?? 0),
            ],
        ]);
    }

    public function assignTrainers(Request $request, Batch $batch): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can allocate Trainers to Batches.'], 403);
        }

        $data = $request->validate([
            'trainer_ids' => ['required', 'array', 'size:1'],
            'trainer_ids.*' => ['integer', 'exists:users,id'],
        ], [
            'trainer_ids.size' => 'Only one trainer can be assigned per batch.',
        ]);

        $course = $batch->course()->with(['trainers', 'instructor.role'])->firstOrFail();
        $mappedIds = $this->eligibleTrainerIdsForCourse($course, $course->category_id);

        $syncData = [];
        foreach ($data['trainer_ids'] as $idx => $tid) {
            $trainer = User::with('role')->findOrFail($tid);
            if ($trainer->role?->name !== Role::TRAINER) {
                return response()->json(['message' => "User {$trainer->name} is not a trainer."], 422);
            }
            if ($mappedIds->isNotEmpty() && ! $mappedIds->contains($trainer->id)) {
                return response()->json(['message' => "Trainer {$trainer->name} is not mapped as an eligible trainer for {$course->title}."], 422);
            }
            if ($conflict = BatchScheduleConflictService::findTrainerConflict($trainer->id, $batch, $batch->id)) {
                return response()->json([
                    'message' => BatchScheduleConflictService::formatTrainerConflictMessage($trainer, $conflict),
                ], 422);
            }
            $syncData[$trainer->id] = ['is_primary' => $idx === 0, 'assigned_by' => $user->id];
        }

        $batch->trainers()->sync($syncData);
        foreach ($syncData as $tid => $pivot) {
            $assignedTrainer = User::find($tid);
            if ($assignedTrainer && ! $assignedTrainer->isTrainerAllocated()) {
                TenantAccessService::allocateTrainerAccount($assignedTrainer, $user->id);
            }
        }
        if (! empty($batch->meeting_url)) {
            MeetingScheduleService::syncBatchSchedule($batch->fresh());
        }
        AuditLogService::record('batch.trainers_updated', "Updated trainer for batch {$batch->batch_code}.", $user->id, $batch->owner_company_id, Batch::class, $batch->id, [], $request);

        return response()->json([
            'message' => 'Batch trainer updated.',
            'batch' => $batch->fresh(['trainers:id,user_code,name,email,expertise']),
        ]);
    }

    private function eligibleTrainerIdsForCourse(Course $course, ?int $categoryId = null)
    {
        if ($categoryId) {
            return Course::with(['trainers', 'instructor.role'])
                ->where('category_id', $categoryId)
                ->get()
                ->flatMap(function (Course $c) {
                    $ids = $c->trainers->pluck('id');
                    if ($c->instructor?->isTrainer()) {
                        $ids = $ids->push($c->instructor_id);
                    }
                    return $ids;
                })
                ->unique()
                ->values();
        }

        $ids = $course->trainers->pluck('id');
        if ($course->instructor?->isTrainer()) {
            $ids = $ids->push($course->instructor_id);
        }

        return $ids->unique()->values();
    }

    private function buildBatchCourseModulesCurriculum(Batch $batch, User $user, $liveClasses): array
    {
        $course = $batch->course;
        $course->loadMissing([
            'category:id,name,description',
            'modules' => fn ($q) => $q->orderBy('sort_order')->orderBy('id'),
            'modules.lessons' => fn ($q) => $q
                ->orderByRaw('COALESCE(day_number, sort_order, id) ASC')
                ->orderBy('sort_order')
                ->orderBy('id'),
        ]);

        $completedLessonIds = collect();
        $progressByLesson = collect();
        if ($user->isStudent()) {
            $progressByLesson = LessonProgress::where('user_id', $user->id)
                ->where('course_id', $course->id)
                ->get()
                ->keyBy('lesson_id');
            $completedLessonIds = $progressByLesson
                ->filter(fn ($p) => (bool) $p->is_completed)
                ->keys()
                ->map(fn ($id) => (int) $id)
                ->values();
        } else {
            $completedLessonIds = $liveClasses
                ->filter(fn ($lc) => (bool) ($lc['topic_completed'] ?? false) || ($lc['status'] ?? '') === 'completed')
                ->pluck('lesson_id')
                ->filter()
                ->unique()
                ->map(fn ($id) => (int) $id)
                ->values();
        }

        $currentActiveLessonId = null;
        $nextUpcomingLessonId = null;
        foreach ($course->modules as $mod) {
            foreach ($mod->lessons as $lItem) {
                if (! $completedLessonIds->contains((int) $lItem->id)) {
                    if ($currentActiveLessonId === null) {
                        $currentActiveLessonId = (int) $lItem->id;
                    } elseif ($nextUpcomingLessonId === null) {
                        $nextUpcomingLessonId = (int) $lItem->id;
                        break 2;
                    }
                }
            }
        }

        $modules = $course->modules->values()->map(function ($mod, int $idx) use ($user, $progressByLesson, $completedLessonIds, $currentActiveLessonId, $nextUpcomingLessonId, $course) {
            $lessons = $mod->lessons->values()->map(function ($lesson) use ($user, $progressByLesson, $completedLessonIds, $currentActiveLessonId, $nextUpcomingLessonId) {
                $prog = $progressByLesson->get($lesson->id);
                $isCompleted = $completedLessonIds->contains((int) $lesson->id);

                if ($user->isStudent()) {
                    if ($isCompleted) {
                        $lessonStatus = 'completed';
                        $canView = true;
                    } elseif ((int) $lesson->id === $currentActiveLessonId || $lesson->is_preview) {
                        $lessonStatus = 'in_progress';
                        $canView = true;
                    } elseif ((int) $lesson->id === $nextUpcomingLessonId) {
                        $lessonStatus = 'upcoming';
                        $canView = false;
                    } else {
                        $lessonStatus = 'locked';
                        $canView = false;
                    }
                } else {
                    $lessonStatus = $isCompleted ? 'completed' : ((int) $lesson->id === $currentActiveLessonId ? 'in_progress' : 'upcoming');
                    $canView = true;
                }

                return [
                    'id' => $lesson->id,
                    'course_id' => $lesson->course_id,
                    'module_id' => $lesson->module_id,
                    'title' => $lesson->title,
                    'lesson_type' => $lesson->lesson_type === 'video' ? 'notes' : $lesson->lesson_type,
                    'duration_minutes' => $lesson->duration_minutes,
                    'sort_order' => $lesson->sort_order,
                    'day_number' => $lesson->day_number,
                    'is_preview' => $lesson->is_preview,
                    'is_mandatory' => $lesson->is_mandatory,
                    'is_completed' => $isCompleted,
                    'completion_source' => $isCompleted ? ($prog?->completion_source ?: 'class_session') : null,
                    'completion_source_label' => ($isCompleted && $prog?->completion_source === 'study_materials')
                        ? 'Completed through Study Materials'
                        : null,
                    'lesson_status' => $lessonStatus,
                    'progress_status' => $lessonStatus,
                    'completed_topics' => $canView ? ($prog?->completed_topics ?? []) : [],
                    'locked' => ! $canView,
                    'content' => $canView ? $lesson->content : null,
                    'notes_content' => $canView ? ($lesson->notes_content ?? $lesson->content) : null,
                    'topics' => $canView ? ($lesson->topics ?? []) : [],
                    'subtopics' => $canView ? ($lesson->subtopics ?? []) : [],
                    'learning_objectives' => $canView ? $lesson->learning_objectives : null,
                    'expected_completion' => $canView ? $lesson->expected_completion : null,
                    'external_links' => $canView ? ($lesson->external_links ?? []) : [],
                    'has_document' => (bool) $lesson->document_path,
                    'document_url' => $canView && $lesson->document_path ? url('/api/lessons/' . $lesson->id . '/resource') : null,
                ];
            });

            return [
                'module_number' => $idx + 1,
                'id' => $mod->id,
                'course_id' => $course->id,
                'title' => $mod->title,
                'description' => $mod->description,
                'duration_days' => $lessons->count(),
                'lessons_count' => $lessons->count(),
                'completed_lessons_count' => $lessons->where('is_completed', true)->count(),
                'lessons' => $lessons,
            ];
        });

        return [
            'category' => $course->category ? [
                'id' => $course->category->id,
                'name' => $course->category->name,
                'description' => $course->category->description,
            ] : null,
            'course_id' => $course->id,
            'course_title' => $course->title,
            'modules_count' => $modules->count(),
            'total_duration_days' => CourseController::courseDurationDays($course) ?: $modules->sum('lessons_count'),
            'total_lessons_count' => $modules->sum('lessons_count'),
            'completed_lessons_count' => $modules->sum('completed_lessons_count'),
            'has_full_access' => true,
            'modules' => $modules,
        ];
    }

    public function addStudent(Request $request, Batch $batch): JsonResponse
    {
        $request->merge(['student_ids' => [$request->input('student_id')]]);
        return $this->addStudents($request, $batch);
    }

    public function addStudents(Request $request, Batch $batch): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can allocate Students to Batches.'], 403);
        }

        $data = $request->validate([
            'student_ids' => ['required', 'array', 'min:1'],
            'student_ids.*' => ['integer', 'exists:users,id'],
        ]);

        $batch->load(['course', 'trainers']);
        $currentCount = Enrollment::where('batch_id', $batch->id)->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)->count();
        $addedEnrollments = [];
        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');

        foreach (array_unique($data['student_ids']) as $sid) {
            $student = User::with('role')->findOrFail($sid);
            if ($student->role?->name !== Role::STUDENT) {
                return response()->json(['message' => "{$student->name} is not a student."], 422);
            }
            $hasCourseMatch = $student->course_id === null
                || (int) $student->course_id === (int) $batch->course_id
                || Enrollment::where('user_id', $student->id)->where('course_id', $batch->course_id)->exists();
            if (! $hasCourseMatch) {
                return response()->json([
                    'message' => "Student {$student->name} ({$student->user_code}) is registered for a different course and cannot be placed in this batch.",
                ], 422);
            }
            if ($batch->batch_type === 'single_company' && ! $user->isSuperAdmin() && (int) $student->company_id !== (int) $batch->owner_company_id) {
                return response()->json(['message' => 'Single-company batch cannot enroll students from another company.'], 422);
            }
            if ($currentCount >= (int) $batch->max_capacity) {
                return response()->json(['message' => 'Batch has reached maximum capacity.'], 422);
            }
            if ($conflict = BatchScheduleConflictService::findStudentConflict($student->id, $batch, $batch->id)) {
                return response()->json([
                    'message' => BatchScheduleConflictService::formatStudentConflictMessage($student, $conflict),
                ], 422);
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
            $currentCount++;
            $addedEnrollments[] = $enrollment;

            TenantAccessService::notify(
                $student->id,
                'Added to Training Batch',
                "You have been placed in batch {$batch->name} ({$batch->batch_code}) for {$batch->course?->title}.",
                'batch_student_assigned',
                "/student/courses/{$batch->course_id}",
                $student->company_id,
                false
            );
            TenantAccessService::sendMailSafe(
                $student->email,
                new PlatformNotificationMail(
                    mailSubject: "PCS LearnSphere — Placed in Batch {$batch->name}",
                    recipientName: $student->name,
                    heading: 'Batch Allocation Confirmed',
                    lines: ["You have been added to batch {$batch->name} ({$batch->batch_code}) for {$batch->course?->title}."],
                    actionLabel: 'Open Course & Schedule',
                    actionUrl: "{$frontendUrl}/student/courses/{$batch->course_id}",
                    highlightBox: "Batch: {$batch->name} ({$batch->batch_code})\nSchedule: " . ($batch->schedule_summary ?? 'See dashboard')
                ),
                'batch_student_assigned',
                ['company_id' => $student->company_id, 'recipient_user_id' => $student->id, 'related_type' => Batch::class, 'related_id' => $batch->id]
            );
        }

        foreach ($batch->trainers as $trainer) {
            TenantAccessService::notify(
                $trainer->id,
                'Batch Roster Updated',
                count($addedEnrollments) . " student(s) added to batch {$batch->name} ({$batch->batch_code}).",
                'batch_roster_updated',
                "/trainer/batches/{$batch->id}",
                $trainer->company_id,
                false
            );
        }

        AuditLogService::record('batch.students_added', 'Added ' . count($addedEnrollments) . " student(s) to batch {$batch->batch_code}.", $user->id, $batch->owner_company_id, Batch::class, $batch->id, [], $request);

        return response()->json([
            'message' => count($addedEnrollments) . ' student(s) added to batch.',
            'enrollment' => $addedEnrollments[0] ?? null,
            'enrollments' => $addedEnrollments,
        ], 201);
    }

    /**
     * Load role-scoped approved continuation catch-up schedules and batch reallocations linked to a batch.
     */
    private function loadContinuationAssignmentsForBatch(User $user, int $batchId): array
    {
        $query = StudentReallocationRequest::with([
            'student:id,user_code,name,company_id',
            'assignedTrainer:id,user_code,name',
            'currentBatch:id,name,batch_code,schedule_summary',
            'targetBatch:id,name,batch_code,schedule_summary',
            'course:id,title',
        ])
            ->whereIn('status', ['continuation_assigned', 'reallocated'])
            ->where(fn ($q) => $q->where('current_batch_id', $batchId)->orWhere('target_batch_id', $batchId));

        if ($user->isStudent()) {
            $query->where('student_id', $user->id);
        } elseif ($user->isOrganization()) {
            $query->where('company_id', $user->company_id);
        }

        return $query->latest('reviewed_at')->get()->map(function (StudentReallocationRequest $req) use ($user) {
            $arr = $req->toArray();
            $isAssignedTrainer = $user->isTrainer() && (int) $req->assigned_trainer_id === (int) $user->id;
            $canSeeLink = $user->isSuperAdmin()
                || ($user->isStudent() && (int) $req->student_id === (int) $user->id)
                || ($user->isOrganization() && (int) $req->company_id === (int) $user->company_id)
                || $isAssignedTrainer;

            if (! $canSeeLink) {
                $arr['catchup_meeting_url'] = null;
            }
            if ($req->assignedTrainer && ($user->isStudent() || $user->isOrganization())) {
                $arr['assigned_trainer'] = TenantAccessService::sanitizeTrainerForViewer($req->assignedTrainer, $user);
            } elseif ($user->isTrainer() && ! $isAssignedTrainer) {
                $arr['assigned_trainer'] = null;
            }
            if ($req->student && $user->isTrainer()) {
                $arr['student'] = [
                    'id' => $req->student->id,
                    'user_code' => $req->student->user_code,
                    'name' => $req->student->name,
                ];
            }

            return $arr;
        })->values()->all();
    }
}
