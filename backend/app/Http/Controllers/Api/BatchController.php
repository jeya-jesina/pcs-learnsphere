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
use App\Models\StudentLeave;
use App\Models\TrainerLeave;
use App\Models\TrainerReplacement;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\CodeGeneratorService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class BatchController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $courseId = $request->integer('course_id') ?: null;

        $query = Batch::with([
            'course:id,title,course_code,company_id',
            'ownerCompany:id,company_name,vendor_code',
            'institution:id,institution_code,name,institution_type',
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
            ->get()
            ->map(function (Batch $batch) use ($user) {
                $totalPlanned = $batch->liveClasses()->count();
                $completedClasses = $batch->liveClasses()->where('status', 'completed')->count();
                $visibleEnrollmentsCount = $user->isVendor()
                    ? $batch->enrollments()->where('company_id', $user->company_id)->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)->count()
                    : ($user->isStudent() ? 1 : $batch->enrollments()->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)->count());

                return [
                    ...$batch->toArray(),
                    'visible_students_count' => $visibleEnrollmentsCount,
                    'completed_classes_count' => $completedClasses,
                    'planned_classes_count' => $totalPlanned,
                    'course_completion_percent' => $totalPlanned > 0 ? (int) round(($completedClasses / $totalPlanned) * 100) : 0,
                ];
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
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'offering_id' => ['nullable', 'integer', 'exists:company_course_offerings,id'],
            'owner_company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'institution_id' => ['nullable', 'integer', 'exists:institutions,id'],
            'name' => ['required', 'string', 'max:255'],
            'batch_type' => ['required', Rule::in(['single_company', 'cross_company', 'institution'])],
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
            'max_capacity' => ['nullable', 'integer', 'min:1', 'max:1000'],
            'status' => ['sometimes', Rule::in(['upcoming', 'active', 'completed', 'cancelled'])],
            'company_ids' => ['nullable', 'array'],
            'company_ids.*' => ['integer', 'exists:companies,id'],
            'trainer_ids' => ['nullable', 'array'],
            'trainer_ids.*' => ['integer', 'exists:users,id'],
            'student_ids' => ['nullable', 'array'],
            'student_ids.*' => ['integer', 'exists:users,id'],
        ]);

        // Enforce Saturday & Sunday ONLY class schedule
        $rawDays = $data['class_days'] ?? ['Sat', 'Sun'];
        if (empty($rawDays)) {
            $rawDays = ['Sat', 'Sun'];
        }
        $normalizedDays = [];
        foreach ($rawDays as $day) {
            $d = strtolower(trim((string) $day));
            if (in_array($d, ['sat', 'saturday'], true)) {
                $normalizedDays[] = 'Sat';
            } elseif (in_array($d, ['sun', 'sunday'], true)) {
                $normalizedDays[] = 'Sun';
            } else {
                return response()->json([
                    'message' => 'Regular classes can only be scheduled on Saturday and Sunday (Monday to Friday are not allowed).',
                    'errors' => ['class_days' => ['Only Saturday and Sunday are permitted for batch schedules.']],
                ], 422);
            }
        }
        $data['class_days'] = array_values(array_unique($normalizedDays));

        $timezone = $data['timezone'] ?? 'Asia/Kolkata';
        if (! empty($data['meeting_url']) && ! LiveClass::isWeekendInTimezone($data['start_date'] . ' ' . ($data['start_time'] ?? '10:00'), $timezone)) {
            return response()->json([
                'message' => 'Initial class session date must fall on Saturday or Sunday.',
                'errors' => ['start_date' => ['Class sessions can only be scheduled on Saturday or Sunday.']],
            ], 422);
        }

        $course = Course::with('trainers')->findOrFail($data['course_id']);

        // Validate trainers are mapped as eligible for this course
        $trainerIds = collect($data['trainer_ids'] ?? [])->unique()->values();
        $mappedIds = $course->trainers->pluck('id')->merge($course->instructor_id ? [$course->instructor_id] : [])->unique();
        foreach ($trainerIds as $tid) {
            $trainer = User::with('role')->findOrFail($tid);
            if ($trainer->role?->name !== Role::TRAINER) {
                return response()->json(['message' => "{$trainer->name} is not a Trainer."], 422);
            }
            if ($mappedIds->isNotEmpty() && ! $mappedIds->contains($trainer->id)) {
                return response()->json([
                    'message' => "Trainer {$trainer->name} is not mapped as an eligible trainer for '{$course->title}'.",
                ], 422);
            }
        }

        $ownerCompanyId = ! empty($data['owner_company_id'])
            ? (int) $data['owner_company_id']
            : (int) $user->company_id;

        $daysText = implode(' / ', $data['class_days']);
        $timeText = ! empty($data['start_time']) ? ($data['start_time'] . (! empty($data['end_time']) ? ' - ' . $data['end_time'] : '')) : null;
        $scheduleSummary = ! empty($data['schedule_summary'])
            ? $data['schedule_summary']
            : trim($daysText . ($timeText ? " · {$timeText} ({$timezone})" : ''));

        $studentIds = collect($data['student_ids'] ?? [])->unique()->values();
        foreach ($studentIds as $sid) {
            $student = User::with('role')->findOrFail($sid);
            if ($student->role?->name !== Role::STUDENT) {
                return response()->json(['message' => "{$student->name} is not a Student."], 422);
            }
            $hasCourseMatch = $student->course_id === null
                || (int) $student->course_id === (int) $course->id
                || Enrollment::where('user_id', $student->id)->where('course_id', $course->id)->exists();
            if (! $hasCourseMatch) {
                return response()->json([
                    'message' => "Student {$student->name} ({$student->user_code}) is registered for a different course and is not eligible for '{$course->title}'.",
                ], 422);
            }
        }

        $batch = DB::transaction(function () use ($data, $user, $course, $ownerCompanyId, $timezone, $scheduleSummary, $trainerIds, $studentIds) {
            $batch = Batch::create([
                'course_id' => $course->id,
                'offering_id' => $data['offering_id'] ?? null,
                'owner_company_id' => $ownerCompanyId,
                'institution_id' => $user->isSuperAdmin() ? ($data['institution_id'] ?? null) : null,
                'batch_code' => CodeGeneratorService::batchCode(),
                'name' => $data['name'],
                'batch_type' => $data['batch_type'],
                'schedule_summary' => $scheduleSummary,
                'class_days' => $data['class_days'] ?? [],
                'start_time' => $data['start_time'] ?? null,
                'end_time' => $data['end_time'] ?? null,
                'timezone' => $timezone,
                'platform' => $data['platform'] ?? 'zoom',
                'meeting_url' => $data['meeting_url'] ?? null,
                'start_date' => $data['start_date'],
                'end_date' => $data['end_date'] ?? null,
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

                Enrollment::updateOrCreate(
                    ['user_id' => $student->id, 'course_id' => $course->id],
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

            $batch->participatingCompanies()->sync($companyIds->unique()->values());

            CourseDiscussion::firstOrCreate(
                ['course_id' => $course->id, 'batch_id' => $batch->id],
                [
                    'company_id' => $batch->owner_company_id,
                    'title' => "{$course->title} · {$batch->name}",
                    'is_locked' => false,
                ]
            );

            if (! empty($data['meeting_url']) && $trainerIds->isNotEmpty()) {
                $startTimeStr = $data['start_time'] ?? '10:00';
                $scheduledAt = Carbon::parse($data['start_date'] . ' ' . $startTimeStr, $timezone)->utc();
                $endAt = ! empty($data['end_time'])
                    ? Carbon::parse($data['start_date'] . ' ' . $data['end_time'], $timezone)->utc()
                    : $scheduledAt->copy()->addMinutes(60);

                LiveClass::create([
                    'company_id' => $batch->owner_company_id,
                    'course_id' => $course->id,
                    'batch_id' => $batch->id,
                    'trainer_id' => (int) $trainerIds->first(),
                    'title' => "{$course->title} — Batch Kickoff Session",
                    'platform' => $data['platform'] ?? 'zoom',
                    'meeting_url' => $data['meeting_url'],
                    'scheduled_at' => $scheduledAt,
                    'end_time' => $endAt,
                    'timezone' => $timezone,
                    'duration_minutes' => max(15, (int) $scheduledAt->diffInMinutes($endAt)),
                    'attendance_required' => true,
                    'reminder_minutes_before' => 15,
                    'status' => 'scheduled',
                ]);
            }

            return $batch;
        });

        // Notify & Email assigned trainers and added students
        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
        foreach ($trainerIds as $tid) {
            $trainer = User::find($tid);
            if ($trainer) {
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

        AuditLogService::record('batch.created', "Batch '{$batch->name}' ({$batch->batch_code}) created.", $user->id, $ownerCompanyId, Batch::class, $batch->id, ['students_added' => $studentIds->count()], $request);

        return response()->json([
            'message' => 'Batch created successfully.',
            'batch' => $batch->load(['course:id,title,course_code', 'participatingCompanies:id,company_name', 'trainers:id,user_code,name,email']),
        ], 201);
    }

    public function eligibleStudents(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can list batch-eligible students.'], 403);
        }

        $courseId = $request->integer('course_id') ?: null;
        $search = $request->string('search')->toString();

        $query = User::with([
            'role:id,name,display_name',
            'company:id,company_name,vendor_code,company_type',
            'institution:id,institution_code,name,institution_type',
            'course:id,title,course_code',
        ])
            ->whereHas('role', fn ($q) => $q->where('name', Role::STUDENT))
            ->where('status', 'active');

        if ($courseId) {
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

        $students = $query->orderBy('name')->get()->map(fn (User $s) => TenantAccessService::sanitizeStudentForViewer($s, $user));

        return response()->json(['students' => $students]);
    }

    public function show(Request $request, Batch $batch): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! TenantAccessService::canAccessBatch($user, $batch)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $batch->load([
            'course' => fn ($q) => $q->with(['modules.lessons', 'company:id,company_name', 'instructor:id,user_code,name']),
            'ownerCompany:id,company_name,vendor_code',
            'institution:id,institution_code,name,institution_type',
            'participatingCompanies:id,company_name,vendor_code',
            'trainers:id,user_code,name,email,expertise,company_id',
        ]);

        // Strict company data isolation & student privacy on student list & analytics
        $studentsQuery = Enrollment::with(['user.role:id,name', 'user.company:id,vendor_code,company_name,company_type', 'user.course:id,title,course_code', 'company:id,company_name,vendor_code,company_type'])
            ->where('batch_id', $batch->id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES);

        if ($user->isVendor()) {
            $studentsQuery->where('company_id', $user->company_id);
        } elseif ($user->isStudent()) {
            $studentsQuery->where('user_id', $user->id);
        }
        $enrollments = $studentsQuery->get();
        $visibleStudentIds = $enrollments->pluck('user_id')->all();

        $liveClasses = LiveClass::with(['trainer:id,user_code,name', 'replacementTrainer:id,user_code,name', 'lesson:id,title,day_number'])
            ->where('batch_id', $batch->id)
            ->orderBy('scheduled_at')
            ->get()
            ->map(function (LiveClass $lc) use ($user) {
                $arr = $lc->toArray();
                $access = $lc->accessState();
                $arr['access_state'] = $access;
                if ($user->isStudent() && ! $access['can_join']) {
                    $arr['meeting_url'] = null;
                }
                return $arr;
            });

        $attendance = Attendance::with(['student:id,user_code,name', 'liveClass:id,title,scheduled_at'])
            ->where('batch_id', $batch->id)
            ->whereIn('student_id', $visibleStudentIds ?: [0])
            ->orderByDesc('attendance_date')
            ->get();

        $dailyTasks = DailyTask::with([
            'lesson:id,title,day_number',
            'trainer:id,name',
            'submissions' => fn ($q) => $q->whereIn('student_id', $visibleStudentIds ?: [0])->with('student:id,user_code,name'),
        ])
            ->where(fn ($q) => $q->where('batch_id', $batch->id)->orWhere(fn ($sub) => $sub->whereNull('batch_id')->where('course_id', $batch->course_id)))
            ->latest()
            ->get();

        $assignments = Assignment::with([
            'trainer:id,name',
            'submissions' => fn ($q) => $q->whereIn('student_id', $visibleStudentIds ?: [0])->with('student:id,user_code,name'),
        ])->where('course_id', $batch->course_id)->latest()->get();

        $notes = BatchNote::with(['trainer:id,name,user_code', 'lesson:id,title,day_number'])
            ->where('batch_id', $batch->id)
            ->latest()
            ->get()
            ->map(fn (BatchNote $note) => [
                ...$note->toArray(),
                'has_file' => (bool) $note->file_path,
                'view_url' => $note->file_path ? url('/api/batch-notes/' . $note->id . '/view') : null,
            ]);

        $discussion = CourseDiscussion::firstOrCreate(
            ['course_id' => $batch->course_id, 'batch_id' => $batch->id],
            ['company_id' => $batch->owner_company_id, 'title' => "{$batch->course?->title} · {$batch->name}", 'is_locked' => false]
        );

        $studentLeaves = StudentLeave::with(['student:id,user_code,name', 'trainer:id,name'])
            ->where('batch_id', $batch->id)
            ->whereIn('student_id', $visibleStudentIds ?: [0])
            ->latest()
            ->get();

        $trainerLeaves = $user->isStudent()
            ? collect()
            : TrainerLeave::with(['trainer:id,user_code,name'])
                ->where(fn ($q) => $q->where('batch_id', $batch->id)->orWhereIn('trainer_id', $batch->trainers->pluck('id')))
                ->latest()
                ->get();

        $replacements = TrainerReplacement::with(['originalTrainer:id,user_code,name', 'replacementTrainer:id,user_code,name', 'liveClass:id,title,scheduled_at'])
            ->where('batch_id', $batch->id)
            ->latest()
            ->get();

        $feedback = CourseFeedback::with(['student:id,user_code,name', 'trainer:id,name'])
            ->where('course_id', $batch->course_id)
            ->whereIn('student_id', $visibleStudentIds ?: [0])
            ->whereNotNull('submitted_at')
            ->latest()
            ->get();

        $certificatesQuery = Certificate::with(['user:id,user_code,name'])
            ->where('course_id', $batch->course_id)
            ->whereIn('user_id', $visibleStudentIds ?: [0]);
        if ($user->isStudent()) {
            $certificatesQuery->where('released_to_student', true);
        }
        $certificates = $certificatesQuery->latest('issued_at')->get();

        $classUpdates = $user->isStudent()
            ? collect()
            : ClassCompletionUpdate::with(['trainer:id,user_code,name', 'lesson:id,title,day_number', 'confirmer:id,name'])
                ->where('batch_id', $batch->id)
                ->latest('class_date')
                ->get();

        $totalLessons = $batch->course?->modules->sum(fn ($m) => $m->lessons->count()) ?? 0;
        $completedLessonIds = $liveClasses->where('topic_completed', true)->pluck('lesson_id')->filter()->unique();
        $plannedClasses = $liveClasses->count();
        $completedClasses = $liveClasses->where('status', 'completed')->count();
        $cancelledHolidayClasses = $liveClasses->whereIn('status', ['cancelled', 'holiday'])->count();
        $upcomingClasses = $liveClasses->whereIn('status', ['scheduled', 'rescheduled', 'live'])->count();

        $sanitizedEnrollments = $enrollments->map(function (Enrollment $en) use ($user) {
            $arr = $en->toArray();
            if ($en->user) {
                $arr['user'] = TenantAccessService::sanitizeStudentForViewer($en->user, $user);
            }
            return $arr;
        })->values();

        $studentBreakdown = $enrollments->map(function (Enrollment $en) use ($user, $liveClasses, $attendance, $dailyTasks, $assignments, $studentLeaves, $totalLessons) {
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
                ->where('course_id', $en->course_id)
                ->where('is_completed', true)
                ->count();

            $taskSubs = $dailyTasks->map(fn ($t) => $t->submissions->firstWhere('student_id', $sid))->filter();
            $tasksCompleted = $taskSubs->whereIn('status', ['submitted', 'completed', 'graded', 'reviewed'])->count();
            $taskAvgMarks = $taskSubs->whereNotNull('marks')->avg('marks');
            $assignSubs = $assignments->map(fn ($a) => $a->submissions->firstWhere('student_id', $sid))->filter();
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
            ];

            if (! $user->isTrainer()) {
                $row['company_name'] = $en->company?->company_name;
                $row['college_name'] = $en->user?->college_name;
                $row['degree'] = $en->user?->degree;
                $row['purpose_of_joining'] = $en->user?->purpose_of_joining;
                if (array_key_exists('email', $sanitizedUser)) {
                    $row['email'] = $sanitizedUser['email'];
                }
            }

            return $row;
        })->values();

        return response()->json([
            'batch' => $batch,
            'enrollments' => $sanitizedEnrollments,
            'live_classes' => $liveClasses,
            'attendance_records' => $attendance,
            'daily_tasks' => $dailyTasks,
            'assignments' => $assignments,
            'batch_notes' => $notes,
            'class_updates' => $classUpdates,
            'discussion' => $discussion,
            'student_leaves' => $studentLeaves,
            'trainer_leaves' => $trainerLeaves,
            'trainer_replacements' => $replacements,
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
            'trainer_ids' => ['required', 'array', 'min:1'],
            'trainer_ids.*' => ['integer', 'exists:users,id'],
        ]);

        $course = $batch->course()->with('trainers')->firstOrFail();
        $mappedIds = $course->trainers->pluck('id')->merge($course->instructor_id ? [$course->instructor_id] : [])->unique();

        $syncData = [];
        foreach ($data['trainer_ids'] as $idx => $tid) {
            $trainer = User::with('role')->findOrFail($tid);
            if ($trainer->role?->name !== Role::TRAINER) {
                return response()->json(['message' => "User {$trainer->name} is not a trainer."], 422);
            }
            if ($mappedIds->isNotEmpty() && ! $mappedIds->contains($trainer->id)) {
                return response()->json(['message' => "Trainer {$trainer->name} is not mapped as an eligible trainer for {$course->title}."], 422);
            }
            $syncData[$trainer->id] = ['is_primary' => $idx === 0, 'assigned_by' => $user->id];
        }

        $batch->trainers()->sync($syncData);
        AuditLogService::record('batch.trainers_updated', "Updated trainers for batch {$batch->batch_code}.", $user->id, $batch->owner_company_id, Batch::class, $batch->id, [], $request);

        return response()->json([
            'message' => 'Batch trainers updated.',
            'batch' => $batch->fresh(['trainers:id,user_code,name,email,expertise']),
        ]);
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
}
