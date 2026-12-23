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
use App\Models\DailyTask;
use App\Models\DiscussionMessage;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\LessonProgress;
use App\Models\LiveClass;
use App\Models\Notification;
use App\Models\Quiz;
use App\Models\QuizAttempt;
use App\Models\QuizQuestion;
use App\Models\Role;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\CertificateService;
use App\Services\MeetingScheduleService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class LearningActivityController extends Controller
{
    public function liveClasses(Request $request): JsonResponse
    {
        MeetingScheduleService::reconcileIfDue();

        $user = $request->user()->load('role');
        $batchId = $request->integer('batch_id') ?: null;

        $query = LiveClass::with([
            'course:id,title,course_code,category_id',
            'course.category:id,name',
            'batch:id,name,batch_code,course_id',
            'trainer:id,user_code,name',
            'replacementTrainer:id,user_code,name',
            'lesson:id,title,day_number,topics,subtopics,learning_objectives,duration_minutes,course_id',
            'lesson.course:id,title',
            'company:id,company_name',
        ]);

        if ($user->isOrganization()) {
            $batchIds = Batch::where('owner_company_id', $user->company_id)
                ->orWhereHas('participatingCompanies', fn ($q) => $q->where('companies.id', $user->company_id))
                ->pluck('id');
            $query->where(fn ($q) => $q->where('company_id', $user->company_id)->orWhereIn('batch_id', $batchIds));
        } elseif ($user->isTrainer()) {
            $courseIds = TenantAccessService::trainerCourseIds($user);
            $batchIds = TenantAccessService::trainerBatchIds($user);
            $query->where(fn ($q) => $q->where('trainer_id', $user->id)
                ->orWhere('replacement_trainer_id', $user->id)
                ->orWhereIn('batch_id', $batchIds)
                ->orWhere(fn ($sub) => $sub->whereNull('batch_id')->whereIn('course_id', $courseIds)));
        } elseif ($user->isStudent()) {
            $enrollments = Enrollment::where('user_id', $user->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->get(['course_id', 'batch_id']);
            $batchIds = $enrollments->pluck('batch_id')->filter();
            $courseOnlyIds = $enrollments->whereNull('batch_id')->pluck('course_id');

            $query->where(function ($q) use ($batchIds, $courseOnlyIds) {
                if ($batchIds->isNotEmpty()) {
                    $q->whereIn('batch_id', $batchIds);
                }
                if ($courseOnlyIds->isNotEmpty()) {
                    $q->orWhere(fn ($sub) => $sub->whereNull('batch_id')->whereIn('course_id', $courseOnlyIds));
                }
                if ($batchIds->isEmpty() && $courseOnlyIds->isEmpty()) {
                    $q->whereRaw('1 = 0');
                }
            });
        }

        if ($batchId) {
            $query->where('batch_id', $batchId);
        }

        $classes = $query->orderBy('scheduled_at')->get();
        $sequenceMap = MeetingScheduleService::resolveBatchSessionSequenceMap($classes);

        if ($user->isStudent()) {
            $classes = $classes
                ->reject(fn (LiveClass $lc) => (bool) ($sequenceMap[(int) $lc->id]['is_moved_tombstone'] ?? false))
                ->values();
        }

        $attMap = $user->isStudent() && $classes->isNotEmpty()
            ? Attendance::where('student_id', $user->id)
                ->whereIn('live_class_id', $classes->pluck('id'))
                ->get()
                ->keyBy('live_class_id')
            : collect();

        $formatted = $classes->map(function (LiveClass $lc) use ($user, $attMap, $sequenceMap) {
            $arr = $lc->toArray();
            $access = $lc->accessState();
            $arr['access_state'] = $access;
            $arr['meeting_status'] = $access['meeting_status'];

            $seq = $sequenceMap[(int) $lc->id] ?? null;
            $effectiveLessonId = $seq['effective_lesson_id'] ?? $lc->lesson_id;

            $notesQuery = BatchNote::with('trainer:id,name')
                ->where(function ($q) use ($lc, $effectiveLessonId) {
                    $q->where('live_class_id', $lc->id);
                    if ($lc->batch_id && $effectiveLessonId) {
                        $q->orWhere(fn ($sub) => $sub->where('batch_id', $lc->batch_id)->where('lesson_id', $effectiveLessonId));
                    }
                })
                ->latest()
                ->get()
                ->map(fn (BatchNote $n) => [
                    'id' => $n->id,
                    'title' => $n->title,
                    'content' => $n->content,
                    'has_file' => (bool) $n->file_path,
                    'file_name' => $n->file_name,
                    'file_mime' => $n->file_mime,
                    'trainer_name' => $n->trainer?->name,
                    'created_at' => $n->created_at,
                ]);

            $arr['category_name'] = $seq['category_name'] ?? ($lc->course?->category?->name ?? $lc->course?->title);
            $arr['category_courses'] = $seq['category_courses'] ?? collect();
            $arr['current_module_title'] = $seq['module_title'] ?? $lc->course?->title;
            $arr['current_module_number'] = $seq['module_number'] ?? null;
            $arr['current_day_number'] = $seq['sequence_day_number'] ?? null;
            $arr['current_topic_title'] = $seq['topic_title'] ?? $lc->topic_title ?? $lc->title;
            $arr['current_topics'] = $seq['topics'] ?? [];
            $arr['effective_lesson_id'] = $effectiveLessonId;
            $arr['batch_notes'] = $notesQuery;

            if (! $user->isSuperAdmin() && ! $access['can_join']) {
                $arr['meeting_url'] = null;
            }

            if ($user->isStudent()) {
                $rec = $attMap[$lc->id] ?? null;
                $arr['my_attendance'] = $rec;
                $arr['join_status'] = $rec?->join_status ?? 'waiting_for_class';
                $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($lc->trainer, $user);
                $arr['replacement_trainer'] = TenantAccessService::sanitizeTrainerForViewer($lc->replacementTrainer, $user);
                $arr['batch_notes'] = collect($arr['batch_notes'] ?? [])->values();
            } elseif ($user->isOrganization()) {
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

        return response()->json([
            'live_classes' => $formatted,
            'google_meet_api_configured' => (bool) config('services.google_meet.enabled', false),
        ]);
    }

    public function storeLiveClass(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can schedule class sessions.'], 403);
        }

        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'batch_id' => ['required', 'integer', 'exists:batches,id'],
            'lesson_id' => ['nullable', 'integer', 'exists:lessons,id'],
            'trainer_id' => ['nullable', 'integer', 'exists:users,id'],
            'topic_title' => ['nullable', 'string', 'max:255'],
            'title' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'platform' => ['required', Rule::in(['zoom', 'google_meet'])],
            'meeting_url' => ['required', 'url', 'max:500'],
            'scheduled_at' => ['required', 'date'],
            'end_time' => ['nullable', 'date'],
            'timezone' => ['nullable', 'string', 'max:64'],
            'duration_minutes' => ['nullable', 'integer', 'min:15', 'max:480'],
            'reminder_minutes_before' => ['nullable', 'integer', 'min:5', 'max:120'],
            'attendance_required' => ['sometimes', 'boolean'],
        ]);

        if (! $this->isValidMeetingUrl($data['platform'], $data['meeting_url'])) {
            $expected = $data['platform'] === 'zoom' ? 'zoom.us / zoom.com' : 'meet.google.com';
            return response()->json(['message' => "Meeting URL must be a valid {$expected} link."], 422);
        }

        // Enforce unique meeting link per session (do not reuse an earlier/expired meeting link)
        $cleanUrl = trim($data['meeting_url']);
        if (LiveClass::where('meeting_url', $cleanUrl)->exists()) {
            return response()->json([
                'message' => 'This meeting link has already been used for another class session. Each class session must have its own dedicated meeting link.',
                'errors' => ['meeting_url' => ['Meeting link must be unique per class session.']],
            ], 422);
        }

        $course = Course::findOrFail($data['course_id']);
        $batch = Batch::with('trainers')->findOrFail($data['batch_id']);
        if ((int) $batch->course_id !== (int) $course->id) {
            return response()->json(['message' => 'Batch belongs to a different course.'], 422);
        }

        $timezone = $data['timezone'] ?? ($batch->timezone ?? 'Asia/Kolkata');
        $scheduledLocal = Carbon::parse($data['scheduled_at'], $timezone);

        $scheduledAt = $scheduledLocal->copy()->utc();
        if (! empty($data['end_time'])) {
            $endAt = Carbon::parse($data['end_time'], $timezone)->utc();
            $duration = max(15, (int) $scheduledAt->diffInMinutes($endAt));
        } else {
            $duration = (int) ($data['duration_minutes'] ?? 60);
            $endAt = $scheduledAt->copy()->addMinutes($duration);
        }

        $trainerId = ! empty($data['trainer_id'])
            ? (int) $data['trainer_id']
            : ($batch->trainers->first()?->id ?? $course->instructor_id);

        $lesson = ! empty($data['lesson_id']) ? Lesson::find($data['lesson_id']) : null;

        $liveClass = LiveClass::create([
            'company_id' => $batch->owner_company_id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'trainer_id' => $trainerId,
            'lesson_id' => $lesson?->id,
            'topic_title' => $data['topic_title'] ?? $lesson?->title,
            'title' => $data['title'],
            'description' => $data['description'] ?? null,
            'platform' => $data['platform'],
            'meeting_url' => $cleanUrl,
            'scheduled_at' => $scheduledAt,
            'end_time' => $endAt,
            'timezone' => $timezone,
            'duration_minutes' => $duration,
            'attendance_required' => $data['attendance_required'] ?? true,
            'reminder_minutes_before' => $data['reminder_minutes_before'] ?? 15,
            'status' => 'scheduled',
        ]);

        $this->notifySessionParticipants($liveClass, 'class_scheduled', 'Live Class Scheduled', "New class '{$liveClass->title}' scheduled for {$scheduledAt->copy()->timezone($timezone)->format('d M Y, h:i A')} ({$timezone}).");

        AuditLogService::record('live_class.scheduled', "Live class '{$liveClass->title}' scheduled via {$liveClass->platform}.", $user->id, $liveClass->company_id, LiveClass::class, $liveClass->id, [], $request);

        return response()->json([
            'message' => 'Live class scheduled and participants notified.',
            'live_class' => $liveClass->load(['course:id,title', 'batch:id,name,batch_code', 'trainer:id,user_code,name', 'lesson:id,title,day_number']),
        ], 201);
    }

    public function updateLiveClassStatus(Request $request, LiveClass $liveClass): JsonResponse
    {
        $user = $request->user()->load('role');
        $liveClass->loadMissing(['course', 'batch']);
        $allowed = TenantAccessService::canTeachOrManageActivity($user, $liveClass->course, $liveClass->batch);
        if (! $allowed) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['scheduled', 'live', 'completed', 'cancelled', 'rescheduled', 'holiday'])],
            'scheduled_at' => ['nullable', 'date'],
            'duration_minutes' => ['nullable', 'integer', 'min:15', 'max:480'],
            'meeting_url' => ['nullable', 'url', 'max:500'],
            'cancellation_reason' => ['nullable', 'string', 'max:500'],
            'replacement_scheduled_at' => ['nullable', 'date'],
            'replacement_meeting_url' => ['nullable', 'url', 'max:500'],
        ]);

        if ($data['status'] === 'completed' && ! $user->isSuperAdmin()) {
            return response()->json([
                'message' => 'Please submit the Daily Class Completion Update so Super Admin can confirm session completion.',
            ], 422);
        }

        $timezone = $liveClass->timezone ?? 'Asia/Kolkata';
        $newScheduledAt = ! empty($data['scheduled_at']) ? Carbon::parse($data['scheduled_at'], $timezone)->utc() : $liveClass->scheduled_at;
        $newDuration = (int) ($data['duration_minutes'] ?? $liveClass->duration_minutes ?? 60);

        if ($data['status'] === 'rescheduled' && ! empty($data['scheduled_at'])) {
            if (! empty($data['meeting_url'])) {
                if (! $this->isValidMeetingUrl($liveClass->platform, $data['meeting_url'])) {
                    return response()->json(['message' => 'Invalid meeting URL for platform ' . $liveClass->platform . '.'], 422);
                }
                if (LiveClass::where('meeting_url', trim($data['meeting_url']))->where('id', '!=', $liveClass->id)->exists()) {
                    return response()->json(['message' => 'Rescheduled session must use a separate unique meeting link.'], 422);
                }
            } elseif ($liveClass->scheduled_at && $liveClass->scheduled_at->isPast()) {
                return response()->json(['message' => 'Please provide a new separate meeting link for the rescheduled session.'], 422);
            }
        }

        $updates = [
            'status' => $data['status'],
            'scheduled_at' => $newScheduledAt,
            'end_time' => $newScheduledAt->copy()->addMinutes($newDuration),
            'duration_minutes' => $newDuration,
            'meeting_url' => ! empty($data['meeting_url']) ? trim($data['meeting_url']) : $liveClass->meeting_url,
            'cancellation_reason' => $data['cancellation_reason'] ?? $liveClass->cancellation_reason,
        ];

        // When marked holiday or cancelled: never falsely mark attendance present or lesson complete
        if (in_array($data['status'], ['holiday', 'cancelled'], true)) {
            $updates['topic_completed'] = false;
            $updates['completed_at'] = null;
            $updates['meeting_status'] = LiveClass::MEETING_STATUS_CANCELLED;
            $updates['is_one_day_override'] = true;
        }
        if ($data['status'] === 'rescheduled') {
            $updates['reminder_sent_at'] = null;
            $updates['is_one_day_override'] = true;
            if ($liveClass->is_auto_scheduled || $liveClass->activate_at !== null) {
                [$actAt, $deactAt] = MeetingScheduleService::computeActivationWindow(
                    $newScheduledAt,
                    $newScheduledAt->copy()->addMinutes($newDuration)
                );
                $updates['activate_at'] = $actAt;
                $updates['deactivate_at'] = $deactAt;
                $updates['activated_at'] = null;
                $updates['deactivated_at'] = null;
                $updates['meeting_status'] = LiveClass::MEETING_STATUS_SCHEDULED;
            }
        }

        $liveClass->update($updates);
        if ($liveClass->batch_id && ($liveClass->is_auto_scheduled || $liveClass->activate_at !== null)) {
            MeetingScheduleService::upsertSessionJobs($liveClass->fresh());
        }

        $replacementSession = null;
        if (in_array($data['status'], ['holiday', 'cancelled'], true) && ! empty($data['replacement_scheduled_at'])) {
            $repTime = Carbon::parse($data['replacement_scheduled_at'], $timezone)->utc();
            $repUrl = ! empty($data['replacement_meeting_url'])
                ? trim($data['replacement_meeting_url'])
                : (! empty($data['meeting_url']) ? trim($data['meeting_url']) : null);

            if (! $repUrl) {
                return response()->json(['message' => 'A separate meeting link is required for the makeup class session.'], 422);
            }
            if (LiveClass::where('meeting_url', $repUrl)->exists()) {
                return response()->json(['message' => 'Makeup session must use a unique meeting link not already used by another session.'], 422);
            }

            $repEndTime = $repTime->copy()->addMinutes($newDuration);
            [$repActAt, $repDeactAt] = MeetingScheduleService::computeActivationWindow($repTime, $repEndTime);
            $replacementSession = LiveClass::create([
                'company_id' => $liveClass->company_id,
                'course_id' => $liveClass->course_id,
                'batch_id' => $liveClass->batch_id,
                'class_date' => $repTime->copy()->timezone($timezone)->toDateString(),
                'trainer_id' => $liveClass->replacement_trainer_id ?? $liveClass->trainer_id,
                'lesson_id' => $liveClass->lesson_id,
                'topic_title' => $liveClass->topic_title,
                'title' => $liveClass->title . ' (Makeup Session)',
                'description' => $liveClass->description,
                'platform' => $liveClass->platform,
                'meeting_url' => $repUrl,
                'scheduled_at' => $repTime,
                'end_time' => $repEndTime,
                'activate_at' => $repActAt,
                'deactivate_at' => $repDeactAt,
                'timezone' => $timezone,
                'duration_minutes' => $newDuration,
                'attendance_required' => $liveClass->attendance_required,
                'reminder_minutes_before' => $liveClass->reminder_minutes_before ?? 15,
                'status' => 'scheduled',
                'meeting_status' => LiveClass::MEETING_STATUS_SCHEDULED,
                'is_auto_scheduled' => (bool) $liveClass->batch_id,
                'is_one_day_override' => true,
                'is_special_class' => true,
                'original_scheduled_at' => $repTime,
                'original_end_time' => $repEndTime,
            ]);
            if ($replacementSession->batch_id) {
                MeetingScheduleService::upsertSessionJobs($replacementSession);
            }
        }

        if (in_array($data['status'], ['holiday', 'cancelled', 'rescheduled'], true)) {
            $eventMap = [
                'holiday' => ['class_holiday', 'Class Marked as Holiday'],
                'cancelled' => ['class_cancelled', 'Class Session Cancelled'],
                'rescheduled' => ['class_rescheduled', 'Class Session Rescheduled'],
            ];
            [$eventType, $heading] = $eventMap[$data['status']];
            $reasonSuffix = ! empty($data['cancellation_reason']) ? " Reason: {$data['cancellation_reason']}" : '';
            $timeInfo = $newScheduledAt->copy()->timezone($timezone)->format('d M Y, h:i A') . " ({$timezone})";
            $repSuffix = $replacementSession ? ' Makeup class scheduled for ' . $replacementSession->scheduled_at->copy()->timezone($timezone)->format('d M Y, h:i A') . '.' : '';

            $this->notifySessionParticipants(
                $liveClass->fresh(),
                $eventType,
                $heading,
                "Class '{$liveClass->title}' status is now " . strtoupper($data['status']) . " ({$timeInfo}).{$reasonSuffix}{$repSuffix}"
            );
        }

        AuditLogService::record('live_class.status_updated', "Live class '{$liveClass->title}' marked {$data['status']}.", $user->id, $liveClass->company_id, LiveClass::class, $liveClass->id, [], $request);

        return response()->json([
            'message' => 'Live class updated.',
            'live_class' => $liveClass->fresh(['course:id,title', 'batch:id,name,batch_code', 'trainer:id,name', 'replacementTrainer:id,name', 'lesson:id,title']),
            'replacement_session' => $replacementSession,
        ]);
    }

    public function joinLiveClass(Request $request, LiveClass $liveClass): JsonResponse
    {
        MeetingScheduleService::reconcileIfDue();
        $liveClass->refresh();

        $user = $request->user()->load('role');
        if ($liveClass->meeting_status === LiveClass::MEETING_STATUS_CANCELLED || in_array($liveClass->status, ['cancelled', 'holiday', 'completed'], true)) {
            return response()->json([
                'message' => "Cannot join: this class session is marked as {$liveClass->status}.",
            ], 422);
        }

        $access = $liveClass->accessState();

        if ($user->isStudent()) {
            $enrollment = Enrollment::where('user_id', $user->id)
                ->where('course_id', $liveClass->course_id)
                ->whereNotNull('batch_id')
                ->when($liveClass->batch_id, fn ($q) => $q->where('batch_id', $liveClass->batch_id))
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->first();
            if (! $enrollment) {
                return response()->json(['message' => 'Authorized Batch allocation is required to join this live class.'], 403);
            }

            if (in_array($access['state'], ['upcoming', 'scheduled'], true)) {
                return response()->json([
                    'message' => 'Class has not started yet. The meeting link will be available during the permitted active window.',
                    'access_state' => $access,
                ], 403);
            }

            if (! $access['can_join']) {
                return response()->json([
                    'message' => 'This class session has ended and its meeting link is inactive.',
                    'access_state' => $access,
                ], 403);
            }

            // Record click timestamp & join status without prematurely claiming trainer-verified full attendance
            $existingAtt = Attendance::where('live_class_id', $liveClass->id)->where('student_id', $user->id)->first();
            $sessionDate = $liveClass->class_date?->toDateString()
                ?? $liveClass->scheduled_at->copy()->timezone($liveClass->timezone ?: MeetingScheduleService::DEFAULT_TIMEZONE)->toDateString();

            Attendance::updateOrCreate(
                ['live_class_id' => $liveClass->id, 'student_id' => $user->id],
                [
                    'company_id' => $user->company_id,
                    'course_id' => $liveClass->course_id,
                    'batch_id' => $liveClass->batch_id ?? $enrollment->batch_id,
                    'status' => $existingAtt?->marked_by ? $existingAtt->status : 'joined_pending',
                    'attendance_date' => $sessionDate,
                    'join_clicked_at' => now(),
                    'join_status' => 'joined_clicked',
                ]
            );
        } elseif ($user->isTrainer()) {
            $liveClass->loadMissing(['course', 'batch']);
            if (! TenantAccessService::canTeachOrManageActivity($user, $liveClass->course, $liveClass->batch)) {
                return response()->json(['message' => 'Forbidden: you are not assigned to this session.'], 403);
            }
            if (in_array($access['state'], ['upcoming', 'scheduled'], true)) {
                return response()->json([
                    'message' => 'Meeting link is not active yet. It becomes available 2 hours before the scheduled class start time.',
                    'access_state' => $access,
                ], 403);
            }
            if (! $access['can_join']) {
                return response()->json([
                    'message' => 'This class session has already ended and the meeting link is now inactive.',
                    'access_state' => $access,
                ], 403);
            }
            if (in_array($liveClass->status, ['scheduled', 'rescheduled'], true)) {
                $liveClass->update(['status' => 'live']);
            }
        } elseif (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        return response()->json([
            'meeting_url' => $liveClass->meeting_url,
            'platform' => $liveClass->platform,
            'join_status' => 'joined_clicked',
            'session_status' => $liveClass->fresh()->status,
            'access_state' => $access,
            'recorded_at' => now()->toIso8601String(),
        ]);
    }

    public function completeSession(Request $request, LiveClass $liveClass): JsonResponse
    {
        $user = $request->user()->load('role');
        $liveClass->loadMissing(['course.category', 'batch', 'lesson']);
        $allowed = TenantAccessService::canTeachOrManageActivity($user, $liveClass->course, $liveClass->batch);
        if (! $allowed) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if (in_array($liveClass->status, ['cancelled', 'holiday'], true)) {
            return response()->json(['message' => 'Holiday or cancelled classes cannot be marked completed.'], 422);
        }

        $hasExistingUpdate = ClassCompletionUpdate::where('live_class_id', $liveClass->id)->exists();
        if (! $user->isSuperAdmin() && ! $hasExistingUpdate) {
            $access = $liveClass->accessState();
            if (! ($access['has_ended'] ?? false)) {
                $message = ($access['has_started'] ?? false)
                    ? 'This class is still in progress. You can complete the class and upload documents after the scheduled end time.'
                    : 'This class has not started yet. You can complete the class and upload documents only after the class finishes.';

                return response()->json([
                    'message' => $message,
                    'access_state' => $access,
                ], 422);
            }
        }

        $data = $request->validate([
            'records' => ['nullable', 'array'],
            'records.*.student_id' => ['required', 'integer', 'exists:users,id'],
            'records.*.status' => ['required', Rule::in(['present', 'absent', 'late', 'approved_leave', 'excused', 'on_leave', 'joined_pending'])],
            'records.*.remarks' => ['nullable', 'string', 'max:255'],
            'mark_topic_completed' => ['sometimes', 'boolean'],
            'topic_covered' => ['nullable', 'string', 'max:255'],
            'day_number' => ['nullable', 'integer', 'min:1'],
            'class_date' => ['nullable', 'date'],
            'actual_start_time' => ['nullable', 'string', 'max:20'],
            'actual_end_time' => ['nullable', 'string', 'max:20'],
            'session_notes' => ['nullable', 'string', 'max:4000'],
            'class_summary' => ['nullable', 'string', 'max:4000'],
            'note_title' => ['nullable', 'string', 'max:255'],
            'note_content' => ['nullable', 'string'],
            'note_url' => ['nullable', 'url', 'max:500'],
            'notes_file' => ['nullable', 'file', 'mimes:pdf,txt,md,png,jpg,jpeg,doc,docx,ppt,pptx', 'max:20480'],
            'tasks_assigned' => ['nullable', 'string', 'max:2000'],
            'student_participation' => ['nullable', 'string', 'max:2000'],
            'completion_status' => ['nullable', Rule::in(['completed', 'partial', 'needs_followup'])],
            'additional_remarks' => ['nullable', 'string', 'max:2000'],
            'task_title' => ['nullable', 'string', 'max:255'],
            'task_description' => ['nullable', 'string'],
            'task_due_date' => ['nullable', 'date'],
        ]);

        $enrollments = Enrollment::with('user')
            ->when($liveClass->batch_id, fn ($q) => $q->where('batch_id', $liveClass->batch_id))
            ->when(! $liveClass->batch_id, fn ($q) => $q->where('course_id', $liveClass->course_id))
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->get()
            ->unique('user_id')
            ->keyBy('user_id');

        $notesFilePath = null;
        $notesFileName = null;
        $notesFileMime = null;
        if ($request->hasFile('notes_file')) {
            $file = $request->file('notes_file');
            $notesFilePath = $file->store('batch_notes', 'local');
            $notesFileName = $file->getClientOriginalName();
            $notesFileMime = $file->getMimeType();
        }

        $isSuperAdmin = $user->isSuperAdmin();
        $markTopic = $data['mark_topic_completed'] ?? true;
        $summaryText = trim((string) ($data['class_summary'] ?? $data['session_notes'] ?? 'Class session delivered as scheduled.'));
        $classUpdate = null;

        DB::transaction(function () use ($data, $liveClass, $enrollments, $user, $isSuperAdmin, $markTopic, $summaryText, $notesFilePath, $notesFileName, $notesFileMime, &$classUpdate) {
            foreach (($data['records'] ?? []) as $rec) {
                $enrollment = $enrollments[$rec['student_id']] ?? null;
                if (! $enrollment) {
                    continue;
                }
                $attStatus = match ($rec['status']) {
                    'excused', 'on_leave' => 'approved_leave',
                    'joined_pending' => 'present',
                    default => $rec['status'],
                };
                $sessionDate = $liveClass->class_date?->toDateString()
                    ?? $liveClass->scheduled_at->copy()->timezone($liveClass->timezone ?: MeetingScheduleService::DEFAULT_TIMEZONE)->toDateString();

                Attendance::updateOrCreate(
                    ['live_class_id' => $liveClass->id, 'student_id' => $rec['student_id']],
                    [
                        'company_id' => $enrollment->company_id,
                        'course_id' => $liveClass->course_id,
                        'batch_id' => $liveClass->batch_id ?? $enrollment->batch_id,
                        'marked_by' => $user->id,
                        'status' => $attStatus,
                        'join_status' => 'trainer_marked',
                        'remarks' => $rec['remarks'] ?? null,
                        'attendance_date' => $sessionDate,
                    ]
                );
            }

            $tz = $liveClass->timezone ?? 'Asia/Kolkata';
            $seqMeta = MeetingScheduleService::resolveBatchSessionSequenceMap([$liveClass])[(int) $liveClass->id] ?? [];
            $resolvedLessonId = $liveClass->lesson_id ?: ($seqMeta['effective_lesson_id'] ?? null);
            $resolvedLesson = $resolvedLessonId ? Lesson::find($resolvedLessonId) : null;

            $existingClassUpdate = ClassCompletionUpdate::where('live_class_id', $liveClass->id)->first();
            $nextReviewStatus = $isSuperAdmin ? 'confirmed' : 'processed';
            $shouldMarkTopic = (bool) ($data['mark_topic_completed'] ?? (($data['completion_status'] ?? 'completed') !== 'partial'));

            $classUpdate = ClassCompletionUpdate::updateOrCreate(
                ['live_class_id' => $liveClass->id],
                [
                    'company_id' => $liveClass->company_id,
                    'batch_id' => $liveClass->batch_id,
                    'course_id' => $liveClass->course_id,
                    'lesson_id' => $resolvedLessonId,
                    'trainer_id' => $user->isTrainer() ? $user->id : ($liveClass->replacement_trainer_id ?? $liveClass->trainer_id ?? $user->id),
                    'day_number' => $data['day_number'] ?? ($seqMeta['sequence_day_number'] ?? $resolvedLesson?->day_number),
                    'class_date' => $data['class_date'] ?? $liveClass->scheduled_at->copy()->timezone($tz)->toDateString(),
                    'topic_covered' => $data['topic_covered'] ?? $liveClass->topic_title ?? $resolvedLesson?->title ?? ($seqMeta['topic_title'] ?? $liveClass->title),
                    'actual_start_time' => $data['actual_start_time'] ?? $liveClass->scheduled_at->copy()->timezone($tz)->format('H:i'),
                    'actual_end_time' => $data['actual_end_time'] ?? ($liveClass->end_time ? $liveClass->end_time->copy()->timezone($tz)->format('H:i') : null),
                    'class_summary' => $summaryText,
                    'notes_summary' => $data['note_content'] ?? $data['note_title'] ?? $existingClassUpdate?->notes_summary,
                    'notes_file_path' => $notesFilePath ?? $existingClassUpdate?->notes_file_path,
                    'notes_file_name' => $notesFileName ?? $existingClassUpdate?->notes_file_name,
                    'tasks_assigned' => $data['tasks_assigned'] ?? $data['task_title'] ?? $existingClassUpdate?->tasks_assigned,
                    'student_participation' => $data['student_participation'] ?? $existingClassUpdate?->student_participation,
                    'completion_status' => $data['completion_status'] ?? 'completed',
                    'additional_remarks' => $data['additional_remarks'] ?? $existingClassUpdate?->additional_remarks,
                    'review_status' => $nextReviewStatus,
                    'confirmed_by' => $isSuperAdmin ? $user->id : $existingClassUpdate?->confirmed_by,
                    'confirmed_at' => $isSuperAdmin ? now() : ($existingClassUpdate?->confirmed_at ?? now()),
                ]
            );

            if (! empty($data['note_title']) || $notesFilePath) {
                if ($liveClass->batch_id) {
                    $dayLabel = ! empty($classUpdate->day_number) ? "Day {$classUpdate->day_number}" : 'Class';
                    $noteTitle = $data['note_title'] ?: "{$dayLabel} Notes — {$classUpdate->topic_covered}";
                    $noteContent = $data['note_content'] ?: $summaryText;

                    $batchNoteMatch = $notesFilePath
                        ? ['batch_id' => $liveClass->batch_id, 'live_class_id' => $liveClass->id, 'file_name' => $notesFileName, 'title' => $noteTitle]
                        : ['batch_id' => $liveClass->batch_id, 'live_class_id' => $liveClass->id, 'title' => $noteTitle];

                    BatchNote::updateOrCreate(
                        $batchNoteMatch,
                        [
                            'company_id' => $liveClass->company_id,
                            'course_id' => $liveClass->course_id,
                            'lesson_id' => $resolvedLessonId,
                            'trainer_id' => $user->id,
                            'content' => $noteContent,
                            'resource_url' => $data['note_url'] ?? null,
                            'file_path' => $notesFilePath,
                            'file_name' => $notesFileName,
                            'file_mime' => $notesFileMime,
                        ]
                    );

                    // Share the Trainer's uploaded Day + Topic note/document straight into Batch Group Chat (View-Only)
                    $discussion = CourseDiscussion::firstOrCreate(
                        ['course_id' => $liveClass->course_id, 'batch_id' => $liveClass->batch_id],
                        [
                            'company_id' => $liveClass->company_id,
                            'title' => ($liveClass->course?->category?->name ?? $liveClass->course?->title) . " · {$liveClass->batch?->name}",
                            'is_locked' => false,
                        ]
                    );
                    $chatNoteBody = "{$dayLabel} Topic Notes Shared: {$classUpdate->topic_covered}\n{$noteContent}";
                    $msgMatch = $notesFilePath
                        ? ['discussion_id' => $discussion->id, 'live_class_id' => $liveClass->id, 'attachment_path' => $notesFilePath]
                        : ['discussion_id' => $discussion->id, 'live_class_id' => $liveClass->id, 'message_type' => 'resource', 'body' => $chatNoteBody];
                    DiscussionMessage::firstOrCreate(
                        $msgMatch,
                        [
                            'user_id' => $user->id,
                            'lesson_id' => $resolvedLessonId,
                            'live_class_id' => $liveClass->id,
                            'message_type' => 'resource',
                            'body' => $chatNoteBody,
                            'resource_url' => $data['note_url'] ?? null,
                            'attachment_path' => $notesFilePath,
                            'attachment_name' => $notesFileName,
                            'material_metadata' => [
                                'day_number' => $classUpdate->day_number ? (int) $classUpdate->day_number : null,
                                'topic' => $classUpdate->topic_covered,
                                'matched_by' => 'class_update',
                            ],
                            'reactions' => [],
                        ]
                    );
                }
            }

            if (! empty($data['task_title']) && $liveClass->batch_id) {
                DailyTask::create([
                    'company_id' => $liveClass->company_id,
                    'course_id' => $liveClass->course_id,
                    'batch_id' => $liveClass->batch_id,
                    'lesson_id' => $resolvedLessonId,
                    'trainer_id' => $user->id,
                    'title' => $data['task_title'],
                    'description' => $data['task_description'] ?? 'Post-class daily practice task.',
                    'submission_type' => 'text',
                    'start_date' => now()->toDateString(),
                    'due_date' => ! empty($data['task_due_date']) ? Carbon::parse($data['task_due_date']) : now()->addDays(2),
                    'status' => 'published',
                ]);
            }

            $this->applyConfirmedSessionCompletion($liveClass, $enrollments, $shouldMarkTopic, $summaryText, $user->id, $resolvedLessonId);
        });

        if (! $isSuperAdmin) {
            TenantAccessService::notifySuperAdmins(
                'Trainer Class Update Processed',
                "{$user->name} submitted a Class Update for '{$liveClass->title}' ({$liveClass->batch?->name}). Student lesson progress has been automatically updated for present students; absent students remain pending until they view trainer-shared notes.",
                'info',
                '/super-admin/class-updates'
            );
        }

        AuditLogService::record(
            $isSuperAdmin ? 'live_class.completed' : 'live_class.update_processed',
            ($isSuperAdmin ? 'Confirmed completion' : 'Auto-processed trainer class update') . " for '{$liveClass->title}'.",
            $user->id,
            $liveClass->company_id,
            LiveClass::class,
            $liveClass->id,
            [
                'class_update_id' => $classUpdate?->id,
                'auto_processed' => ! $isSuperAdmin,
            ],
            $request
        );

        return response()->json([
            'message' => $isSuperAdmin
                ? 'Class completed, attendance recorded, and progress updated.'
                : 'Class update submitted and lesson progress automatically updated for present students. Absent students remain pending until they view trainer-shared notes.',
            'live_class' => $liveClass->fresh(['course:id,title', 'batch:id,name,batch_code', 'lesson:id,title,day_number']),
            'class_update' => $classUpdate?->fresh(['trainer:id,user_code,name', 'lesson:id,title,day_number']),
        ]);
    }

    public function classUpdates(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $batchId = $request->integer('batch_id') ?: null;
        $reviewStatus = $request->string('review_status')->toString();

        $query = ClassCompletionUpdate::with([
            'batch:id,name,batch_code,course_id',
            'course:id,title,course_code',
            'liveClass:id,title,scheduled_at,end_time,status',
            'lesson:id,title,day_number',
            'trainer:id,user_code,name',
            'confirmer:id,name',
        ]);

        if ($user->isTrainer()) {
            $query->where('trainer_id', $user->id);
        } elseif ($user->isOrganization()) {
            $batchIds = Batch::where('owner_company_id', $user->company_id)
                ->orWhereHas('participatingCompanies', fn ($q) => $q->where('companies.id', $user->company_id))
                ->pluck('id');
            $query->whereIn('batch_id', $batchIds);
        } elseif ($user->isStudent()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if ($batchId) {
            $query->where('batch_id', $batchId);
        }
        if ($reviewStatus) {
            $query->where('review_status', $reviewStatus);
        }

        return response()->json(['class_updates' => $query->latest('class_date')->latest('id')->get()]);
    }

    public function confirmClassUpdate(Request $request, ClassCompletionUpdate $classUpdate): JsonResponse
    {
        $admin = $request->user()->load('role');
        if (! $admin->isSuperAdmin()) {
            return response()->json(['message' => 'Only Super Admin can confirm class completion updates.'], 403);
        }

        $data = $request->validate([
            'action' => ['required', Rule::in(['confirm', 'request_revision'])],
            'review_notes' => ['nullable', 'string', 'max:1000'],
            'mark_topic_completed' => ['sometimes', 'boolean'],
        ]);

        $classUpdate->loadMissing(['liveClass', 'trainer', 'batch', 'course']);
        $liveClass = $classUpdate->liveClass;

        if ($data['action'] === 'request_revision') {
            $classUpdate->update([
                'review_status' => 'revision_requested',
                'review_notes' => $data['review_notes'] ?? 'Please review and resubmit session details.',
                'confirmed_by' => $admin->id,
                'confirmed_at' => null,
            ]);

            if ($classUpdate->trainer) {
                TenantAccessService::notify(
                    $classUpdate->trainer_id,
                    'Class Update Revision Requested',
                    "Super Admin requested revision on your class update for {$classUpdate->topic_covered}." . (! empty($data['review_notes']) ? " Note: {$data['review_notes']}" : ''),
                    'warning',
                    '/trainer/live-classes',
                    $classUpdate->trainer->company_id,
                    true
                );
            }

            return response()->json([
                'message' => 'Revision requested from trainer.',
                'class_update' => $classUpdate->fresh(['trainer:id,user_code,name', 'confirmer:id,name']),
            ]);
        }

        $enrollments = Enrollment::with('user')
            ->when($classUpdate->batch_id, fn ($q) => $q->where('batch_id', $classUpdate->batch_id))
            ->when(! $classUpdate->batch_id, fn ($q) => $q->where('course_id', $classUpdate->course_id))
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->get()
            ->unique('user_id')
            ->keyBy('user_id');

        $markTopic = $data['mark_topic_completed'] ?? ($classUpdate->completion_status !== 'partial');

        DB::transaction(function () use ($classUpdate, $admin, $data, $liveClass, $enrollments, $markTopic) {
            $classUpdate->update([
                'review_status' => 'confirmed',
                'confirmed_by' => $admin->id,
                'confirmed_at' => now(),
                'review_notes' => $data['review_notes'] ?? null,
            ]);

            if ($liveClass) {
                if (in_array($liveClass->status, ['cancelled', 'holiday'], true)) {
                    abort(422, 'Holiday or cancelled classes cannot be confirmed as completed.');
                }
                $this->applyConfirmedSessionCompletion($liveClass, $enrollments, (bool) $markTopic, $classUpdate->class_summary, $admin->id, $classUpdate->lesson_id);
            }
        });

        if ($classUpdate->trainer) {
            TenantAccessService::notify(
                $classUpdate->trainer_id,
                'Class Completion Confirmed',
                "Your class update for '{$classUpdate->topic_covered}' has been confirmed by Super Admin. Lesson & student progress updated.",
                'success',
                '/trainer/live-classes',
                $classUpdate->trainer->company_id,
                false
            );
        }

        AuditLogService::record('class_update.confirmed', "Confirmed class update #{$classUpdate->id} for {$classUpdate->topic_covered}.", $admin->id, $classUpdate->company_id, ClassCompletionUpdate::class, $classUpdate->id, [], $request);

        return response()->json([
            'message' => 'Class completion confirmed and lesson/batch progress updated.',
            'class_update' => $classUpdate->fresh(['trainer:id,user_code,name', 'confirmer:id,name', 'liveClass']),
        ]);
    }

    private function applyConfirmedSessionCompletion(
        LiveClass $liveClass,
        $enrollments,
        bool $markTopic,
        string $summaryText,
        ?int $actorUserId = null,
        ?int $preferredLessonId = null
    ): void {
        if (in_array($liveClass->status, ['cancelled', 'holiday'], true)) {
            return;
        }

        // Preserve original lesson_id on rescheduled/existing sessions; fall back to class update or sequential day map.
        $effectiveLessonId = $liveClass->lesson_id ?: $preferredLessonId;
        if (! $effectiveLessonId) {
            $seqMeta = MeetingScheduleService::resolveBatchSessionSequenceMap([$liveClass])[(int) $liveClass->id] ?? [];
            $effectiveLessonId = $seqMeta['effective_lesson_id'] ?? null;
        }
        $lesson = $effectiveLessonId ? Lesson::with('course')->find($effectiveLessonId) : null;

        $liveUpdates = [
            'status' => 'completed',
            'topic_completed' => $markTopic && $lesson !== null,
            'completed_at' => now(),
            'session_notes' => $summaryText ?: $liveClass->session_notes,
        ];
        if (! $liveClass->lesson_id && $lesson) {
            $liveUpdates['lesson_id'] = $lesson->id;
            $liveUpdates['topic_title'] = $liveClass->topic_title ?: $lesson->title;
        }
        $liveClass->update($liveUpdates);

        if ($markTopic && $lesson) {
            $targetCourse = $lesson->course ?? $liveClass->course;
            $targetCourseId = (int) ($targetCourse?->id ?? $lesson->course_id ?? $liveClass->course_id);

            foreach ($enrollments as $en) {
                $att = Attendance::where('live_class_id', $liveClass->id)->where('student_id', $en->user_id)->first();
                if ($att && in_array($att->status, ['absent', 'approved_leave'], true)) {
                    continue;
                }
                $existingProgress = LessonProgress::where('user_id', $en->user_id)
                    ->where('lesson_id', $lesson->id)
                    ->first();
                if (! $existingProgress || ! $existingProgress->is_completed) {
                    LessonProgress::updateOrCreate(
                        ['user_id' => $en->user_id, 'lesson_id' => $lesson->id],
                        [
                            'company_id' => $en->company_id,
                            'course_id' => $targetCourseId,
                            'status' => 'completed',
                            'is_completed' => true,
                            'completion_source' => 'class_session',
                            'started_at' => $existingProgress?->started_at ?? now(),
                            'completed_at' => now(),
                            'time_spent_minutes' => (int) ($liveClass->duration_minutes ?? 60),
                        ]
                    );
                }
                if ($en->user && $targetCourse) {
                    $courseEnrollment = (int) $en->course_id === $targetCourseId
                        ? $en
                        : (Enrollment::where('user_id', $en->user_id)->where('course_id', $targetCourseId)->first() ?? $en);
                    CertificateService::evaluateAndIssue($en->user, $targetCourse, $courseEnrollment);
                }
            }
        }

        // Automatically generate and share daily topic summary document in the Batch Group Chat & Batch Notes
        if ($liveClass->batch_id) {
            $liveClass->loadMissing(['course.category', 'batch', 'lesson', 'trainer', 'replacementTrainer']);
            $dayNum = $liveClass->lesson?->day_number;
            $topicName = $liveClass->lesson?->title ?? $liveClass->topic_title ?? $liveClass->title;
            $subtopics = array_filter([
                ...(is_array($liveClass->lesson?->topics) ? $liveClass->lesson->topics : []),
                ...(is_array($liveClass->lesson?->subtopics) ? $liveClass->lesson->subtopics : []),
            ]);
            $trainerName = $liveClass->replacementTrainer?->name ?? $liveClass->trainer?->name ?? 'Trainer';
            $catOrCourse = $liveClass->course?->category?->name
                ? "{$liveClass->course->category->name} — {$liveClass->course->title}"
                : ($liveClass->course?->title ?? 'Course');
            $dayLabel = $dayNum ? "Day {$dayNum}" : 'Session';

            $summaryLines = [
                'PCS LearnSphere — Daily Class Topics Summary',
                str_repeat('=', 48),
                "Batch: {$liveClass->batch?->name} ({$liveClass->batch?->batch_code})",
                "Program / Module: {$catOrCourse}",
                "{$dayLabel}: {$topicName}",
                "Trainer: {$trainerName}",
                'Date: ' . ($liveClass->scheduled_at ? $liveClass->scheduled_at->copy()->timezone($liveClass->timezone ?? 'Asia/Kolkata')->format('d M Y, h:i A') : now()->format('d M Y')),
                '',
            ];
            if (! empty($subtopics)) {
                $summaryLines[] = 'Topics Covered:';
                foreach ($subtopics as $st) {
                    $summaryLines[] = '  - ' . $st;
                }
                $summaryLines[] = '';
            }
            if (! empty($liveClass->lesson?->learning_objectives)) {
                $summaryLines[] = 'Learning Objectives:';
                $summaryLines[] = $liveClass->lesson->learning_objectives;
                $summaryLines[] = '';
            }
            $summaryLines[] = 'Class Summary:';
            $summaryLines[] = $summaryText ?: 'Session completed successfully.';

            $summaryDocContent = implode("\n", $summaryLines);
            $summaryPath = "batch_summaries/session-summary-{$liveClass->id}.txt";
            $summaryFileName = 'Day-' . ($dayNum ?: $liveClass->id) . '-Topic-Summary.txt';
            Storage::disk('local')->put($summaryPath, $summaryDocContent);

            $senderId = $liveClass->replacement_trainer_id ?? $liveClass->trainer_id ?? $actorUserId ?? 1;
            $noteTitle = "{$dayLabel} Summary — {$topicName}";

            BatchNote::firstOrCreate(
                ['batch_id' => $liveClass->batch_id, 'live_class_id' => $liveClass->id, 'title' => $noteTitle],
                [
                    'company_id' => $liveClass->company_id,
                    'course_id' => $liveClass->course_id,
                    'lesson_id' => $liveClass->lesson_id,
                    'trainer_id' => $senderId,
                    'content' => $summaryDocContent,
                    'file_path' => $summaryPath,
                    'file_name' => $summaryFileName,
                    'file_mime' => 'text/plain',
                ]
            );

            $discussion = CourseDiscussion::firstOrCreate(
                ['course_id' => $liveClass->course_id, 'batch_id' => $liveClass->batch_id],
                [
                    'company_id' => $liveClass->company_id,
                    'title' => "{$liveClass->course?->title} · {$liveClass->batch?->name}",
                    'is_locked' => false,
                ]
            );

            $chatBody = "{$dayLabel} Class Completed — {$topicName}\n"
                . (! empty($subtopics) ? 'Topics: ' . implode(', ', $subtopics) . "\n" : '')
                . ($summaryText ?: 'Session summary attached (view-only).');

            DiscussionMessage::firstOrCreate(
                ['discussion_id' => $discussion->id, 'attachment_path' => $summaryPath],
                [
                    'user_id' => $senderId,
                    'lesson_id' => $liveClass->lesson_id,
                    'live_class_id' => $liveClass->id,
                    'message_type' => 'announcement',
                    'body' => $chatBody,
                    'attachment_path' => $summaryPath,
                    'attachment_name' => $summaryFileName,
                    'material_metadata' => [
                        'day_number' => $dayNum ? (int) $dayNum : null,
                        'topic' => $topicName,
                        'matched_by' => 'session_summary',
                    ],
                    'reactions' => [],
                ]
            );
        }
    }

    public function triggerReminders(): JsonResponse
    {
        Artisan::call('lms:send-class-reminders');
        return response()->json([
            'message' => trim(Artisan::output()) ?: 'Reminder check completed.',
        ]);
    }

    private function notifySessionParticipants(LiveClass $liveClass, string $eventType, string $title, string $message): void
    {
        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
        $liveClass->loadMissing(['course:id,title', 'batch:id,name', 'trainer:id,name,email,company_id,notification_preferences', 'replacementTrainer:id,name,email,company_id,notification_preferences']);

        $linkInfo = ($eventType !== 'class_cancelled' && $eventType !== 'class_holiday' && $liveClass->meeting_url)
            ? "\nMeeting Link: {$liveClass->meeting_url}"
            : '';

        $enrollments = Enrollment::with('user:id,name,email,company_id,notification_preferences')
            ->where('course_id', $liveClass->course_id)
            ->when($liveClass->batch_id, fn ($q) => $q->where('batch_id', $liveClass->batch_id))
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->get()
            ->unique('user_id');

        foreach ($enrollments as $en) {
            if (! $en->user) {
                continue;
            }
            MeetingScheduleService::dispatchUniqueNotification(
                $en->user,
                $title,
                $message,
                $eventType,
                '/student/live-classes',
                $en->company_id,
                true,
                "{$frontendUrl}/student/live-classes",
                "Course: {$liveClass->course?->title}\nBatch: " . ($liveClass->batch?->name ?? 'Course Session') . "\nSession: {$liveClass->title}{$linkInfo}",
                LiveClass::class,
                $liveClass->id
            );
        }

        $activeTrainer = $liveClass->replacementTrainer ?? $liveClass->trainer;
        if ($activeTrainer) {
            MeetingScheduleService::dispatchUniqueNotification(
                $activeTrainer,
                $title,
                $message,
                $eventType,
                '/trainer/live-classes',
                $activeTrainer->company_id,
                true,
                "{$frontendUrl}/trainer/live-classes",
                "Course: {$liveClass->course?->title}\nBatch: " . ($liveClass->batch?->name ?? 'Course Session') . "\nSession: {$liveClass->title}{$linkInfo}",
                LiveClass::class,
                $liveClass->id
            );
        }
    }

    public function attendanceList(Request $request, LiveClass $liveClass): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! TenantAccessService::canTeachOrManageActivity($user, $liveClass->course, $liveClass->batch)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $enrolledStudents = Enrollment::with(['user.role:id,name', 'user.company:id,company_name,company_type'])
            ->where('course_id', $liveClass->course_id)
            ->when($liveClass->batch_id, fn ($q) => $q->where('batch_id', $liveClass->batch_id))
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->get()
            ->pluck('user')
            ->filter();

        $marked = Attendance::where('live_class_id', $liveClass->id)->get()->keyBy('student_id');

        $roster = $enrolledStudents->map(function ($student) use ($marked, $user) {
            $rec = $marked[$student->id] ?? null;
            $sanitized = TenantAccessService::sanitizeStudentForViewer($student, $user);
            $item = [
                'student_id' => $student->id,
                'user_code' => $student->user_code,
                'name' => $student->name,
                'status' => (! $rec?->status || $rec->status === 'joined_pending') ? 'present' : $rec->status,
                'join_status' => $rec?->join_status ?? 'not_joined',
                'remarks' => $rec?->remarks ?? '',
            ];
            if (array_key_exists('email', $sanitized)) {
                $item['email'] = $sanitized['email'];
            }
            return $item;
        })->values();

        return response()->json([
            'live_class' => $liveClass->load('course:id,title'),
            'roster' => $roster,
        ]);
    }

    public function saveAttendance(Request $request, LiveClass $liveClass): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! TenantAccessService::canTeachOrManageActivity($user, $liveClass->course, $liveClass->batch)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if (in_array($liveClass->status, ['cancelled', 'holiday'], true)) {
            return response()->json(['message' => 'Cannot record attendance for a cancelled or holiday class.'], 422);
        }

        $data = $request->validate([
            'records' => ['required', 'array'],
            'records.*.student_id' => ['required', 'integer', 'exists:users,id'],
            'records.*.status' => ['required', Rule::in(['present', 'absent', 'late', 'approved_leave', 'excused', 'on_leave', 'joined_pending'])],
            'records.*.remarks' => ['nullable', 'string', 'max:255'],
        ]);

        $enrolledMap = Enrollment::where('course_id', $liveClass->course_id)
            ->when($liveClass->batch_id, fn ($q) => $q->where('batch_id', $liveClass->batch_id))
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->get()
            ->keyBy('user_id');

        foreach ($data['records'] as $rec) {
            $enrollment = $enrolledMap[$rec['student_id']] ?? null;
            if (! $enrollment) {
                continue;
            }
            $attStatus = match ($rec['status']) {
                'excused', 'on_leave' => 'approved_leave',
                'joined_pending' => 'present',
                default => $rec['status'],
            };
            Attendance::updateOrCreate(
                ['live_class_id' => $liveClass->id, 'student_id' => $rec['student_id']],
                [
                    'company_id' => $enrollment->company_id,
                    'course_id' => $liveClass->course_id,
                    'batch_id' => $liveClass->batch_id ?? $enrollment->batch_id,
                    'marked_by' => $user->id,
                    'status' => $attStatus,
                    'join_status' => 'trainer_marked',
                    'remarks' => $rec['remarks'] ?? null,
                    'attendance_date' => $liveClass->scheduled_at->toDateString(),
                ]
            );
        }

        return response()->json(['message' => 'Attendance recorded successfully.']);
    }

    public function attendanceHistory(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $batchId = $request->integer('batch_id') ?: null;

        $query = Attendance::with([
            'student.role:id,name',
            'student.company:id,company_name,company_type',
            'batch:id,name,batch_code',
            'course:id,title,course_code',
            'liveClass:id,title,scheduled_at,status',
        ]);

        if ($user->isOrganization()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $query->whereIn('batch_id', TenantAccessService::trainerBatchIds($user));
        } elseif ($user->isStudent()) {
            $query->where('student_id', $user->id);
        }

        if ($batchId) {
            $query->where('batch_id', $batchId);
        }

        $records = $query->orderByDesc('attendance_date')->latest('id')->get()->map(function (Attendance $a) use ($user) {
            $arr = $a->toArray();
            if ($a->student) {
                $arr['student'] = TenantAccessService::sanitizeStudentForViewer($a->student, $user);
            }
            return $arr;
        });

        return response()->json(['attendance' => $records]);
    }

    public function assignments(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $query = Assignment::with(['course:id,title', 'trainer:id,user_code,name', 'submissions.student:id,user_code,name,company_id', 'submissions.student.role:id,name', 'submissions.student.company:id,company_type']);

        if ($user->isOrganization()) {
            $batchCourseIds = Batch::where('owner_company_id', $user->company_id)
                ->orWhereHas('participatingCompanies', fn ($q) => $q->where('companies.id', $user->company_id))
                ->pluck('course_id')
                ->filter()
                ->unique();
            $query->where(fn ($q) => $q->where('company_id', $user->company_id)->orWhereIn('course_id', $batchCourseIds));
        } elseif ($user->isTrainer()) {
            $courseIds = TenantAccessService::trainerCourseIds($user);
            $query->whereIn('course_id', $courseIds);
        } elseif ($user->isStudent()) {
            $enrolledIds = Enrollment::where('user_id', $user->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->pluck('course_id');
            $query->whereIn('course_id', $enrolledIds);
        }

        $items = $query->latest()->get()->map(function (Assignment $assignment) use ($user) {
            $mySubmission = null;
            if ($user->isStudent()) {
                $mySubmission = $assignment->submissions->firstWhere('student_id', $user->id);
                $assignment->unsetRelation('submissions');
            } elseif ($user->isOrganization()) {
                $filteredSubs = $assignment->submissions->filter(fn ($s) => (int) ($s->company_id ?? $s->student?->company_id) === (int) $user->company_id)->values();
                $assignment->setRelation('submissions', $filteredSubs);
            }
            $arr = $assignment->toArray();
            if (! $user->isSuperAdmin()) {
                $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($assignment->trainer, $user);
            }
            if ($user->isTrainer() && isset($arr['submissions']) && is_array($arr['submissions'])) {
                $arr['submissions'] = array_map(function ($sub) {
                    if (isset($sub['student']) && is_array($sub['student'])) {
                        $sub['student'] = [
                            'id' => $sub['student']['id'] ?? null,
                            'user_code' => $sub['student']['user_code'] ?? null,
                            'name' => $sub['student']['name'] ?? null,
                        ];
                    }
                    return $sub;
                }, $arr['submissions']);
            }
            return [
                ...$arr,
                'my_submission' => $mySubmission,
            ];
        });

        return response()->json(['assignments' => $items]);
    }

    public function storeAssignment(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'title' => ['required', 'string', 'max:255'],
            'description' => ['required', 'string'],
            'due_date' => ['nullable', 'date'],
            'max_score' => ['nullable', 'integer', 'min:10', 'max:1000'],
        ]);

        $course = Course::findOrFail($data['course_id']);
        if (! TenantAccessService::canTeachOrManageActivity($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $assignment = Assignment::create([
            'company_id' => $course->company_id,
            'course_id' => $course->id,
            'trainer_id' => $user->id,
            'title' => $data['title'],
            'description' => $data['description'],
            'due_date' => $data['due_date'] ?? now()->addDays(7),
            'max_score' => $data['max_score'] ?? 100,
            'status' => 'published',
        ]);

        return response()->json(['message' => 'Assignment created.', 'assignment' => $assignment], 201);
    }

    public function submitAssignment(Request $request, Assignment $assignment): JsonResponse
    {
        $student = $request->user();
        $enrolled = Enrollment::where('user_id', $student->id)
            ->where('course_id', $assignment->course_id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->exists();

        if (! $enrolled) {
            return response()->json(['message' => 'Forbidden: enroll in course first.'], 403);
        }

        $data = $request->validate([
            'submission_text' => ['required_without:file', 'nullable', 'string'],
            'file' => ['nullable', 'file', 'mimes:pdf,doc,docx,zip,txt', 'max:15360'],
        ]);

        $filePath = null;
        if ($request->hasFile('file')) {
            $filePath = $request->file('file')->store('submissions', 'local');
        }

        $submission = AssignmentSubmission::updateOrCreate(
            ['assignment_id' => $assignment->id, 'student_id' => $student->id],
            [
                'company_id' => $assignment->company_id,
                'student_company_id' => $student->company_id,
                'submission_text' => $data['submission_text'] ?? null,
                'file_path' => $filePath,
                'status' => 'submitted',
                'submitted_at' => now(),
            ]
        );

        return response()->json(['message' => 'Assignment submitted.', 'submission' => $submission], 201);
    }

    public function downloadSubmissionFile(Request $request, AssignmentSubmission $submission): BinaryFileResponse|JsonResponse
    {
        $user = $request->user()->load('role');
        $course = $submission->assignment->course;

        if ((int) $submission->student_id !== (int) $user->id && ! TenantAccessService::canTeachOrManageActivity($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if (! $submission->file_path) {
            return response()->json(['message' => 'File not found.'], 404);
        }

        $disk = Storage::disk('local')->exists($submission->file_path) ? 'local' : 'public';
        if (! Storage::disk($disk)->exists($submission->file_path)) {
            return response()->json(['message' => 'File not found.'], 404);
        }

        return response()->download(Storage::disk($disk)->path($submission->file_path));
    }

    public function gradeSubmission(Request $request, AssignmentSubmission $submission): JsonResponse
    {
        $user = $request->user()->load('role');
        $course = $submission->assignment->course;

        if (! TenantAccessService::canTeachOrManageActivity($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'score' => ['required', 'integer', 'min:0', 'max:' . $submission->assignment->max_score],
            'feedback' => ['nullable', 'string', 'max:1000'],
            'status' => ['sometimes', Rule::in(['graded', 'resubmit'])],
        ]);

        $submission->update([
            'score' => $data['score'],
            'feedback' => $data['feedback'] ?? null,
            'status' => $data['status'] ?? 'graded',
            'graded_at' => now(),
            'graded_by' => $user->id,
        ]);

        TenantAccessService::notify(
            $submission->student_id,
            'Assignment Evaluated',
            "Your submission for {$submission->assignment->title} scored {$data['score']}/{$submission->assignment->max_score}.",
            'success',
            '/student/assessments',
            $submission->student_company_id ?? $submission->company_id,
            true
        );

        $enrollment = Enrollment::where('user_id', $submission->student_id)->where('course_id', $course->id)->first();
        if ($enrollment && $submission->student) {
            CertificateService::evaluateAndIssue($submission->student, $course, $enrollment);
        }

        return response()->json(['message' => 'Submission graded.', 'submission' => $submission->fresh()]);
    }

    public function quizzes(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $query = Quiz::with(['course:id,title', 'batch:id,name,batch_code', 'questions']);

        if ($user->isOrganization()) {
            $batchIds = Batch::where('owner_company_id', $user->company_id)
                ->orWhereHas('participatingCompanies', fn ($q) => $q->where('companies.id', $user->company_id))
                ->pluck('id');
            $query->where(fn ($q) => $q->where('company_id', $user->company_id)->orWhereIn('batch_id', $batchIds));
        } elseif ($user->isTrainer()) {
            $query->whereIn('course_id', TenantAccessService::trainerCourseIds($user));
        } elseif ($user->isStudent()) {
            $enrolledIds = Enrollment::where('user_id', $user->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->pluck('course_id');
            $query->whereIn('course_id', $enrolledIds)->where('is_published', true);
        }

        $quizzes = $query->latest()->get()->map(function (Quiz $quiz) use ($user) {
            $attempt = null;
            $attemptsCount = 0;
            if ($user->isStudent()) {
                $attempts = QuizAttempt::where('quiz_id', $quiz->id)->where('student_id', $user->id)->latest()->get();
                $attempt = $attempts->first();
                $attemptsCount = $attempts->count();
                $quiz->questions->each->makeHidden('correct_option');
            }
            return [
                ...$quiz->toArray(),
                'latest_attempt' => $attempt,
                'attempts_count' => $attemptsCount,
            ];
        });

        return response()->json(['quizzes' => $quizzes]);
    }

    public function storeQuiz(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'title' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'time_limit_minutes' => ['nullable', 'integer', 'min:5', 'max:180'],
            'passing_score' => ['nullable', 'integer', 'min:10', 'max:100'],
            'max_attempts' => ['nullable', 'integer', 'min:1', 'max:20'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', 'after_or_equal:starts_at'],
            'shuffle_questions' => ['sometimes', 'boolean'],
            'negative_marking' => ['nullable', 'numeric', 'min:0', 'max:50'],
            'questions' => ['required', 'array', 'min:1'],
            'questions.*.question_type' => ['sometimes', Rule::in([
                'mcq', 'multi_select', 'true_false', 'fill_blank', 'short_answer', 'long_answer', 'coding', 'output_prediction',
            ])],
            'questions.*.question_text' => ['required', 'string'],
            'questions.*.code_snippet' => ['nullable', 'string'],
            'questions.*.options' => ['nullable', 'array'],
            'questions.*.correct_option' => ['nullable', 'string'],
            'questions.*.explanation' => ['nullable', 'string'],
            'questions.*.points' => ['nullable', 'integer', 'min:1'],
        ]);

        $course = Course::findOrFail($data['course_id']);
        if (! TenantAccessService::canTeachOrManageActivity($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $quiz = Quiz::create([
            'company_id' => $course->company_id,
            'course_id' => $course->id,
            'batch_id' => $data['batch_id'] ?? null,
            'title' => $data['title'],
            'description' => $data['description'] ?? null,
            'time_limit_minutes' => $data['time_limit_minutes'] ?? 20,
            'passing_score' => $data['passing_score'] ?? 60,
            'max_attempts' => $data['max_attempts'] ?? 3,
            'starts_at' => $data['starts_at'] ?? null,
            'ends_at' => $data['ends_at'] ?? null,
            'shuffle_questions' => $data['shuffle_questions'] ?? false,
            'negative_marking' => $data['negative_marking'] ?? 0,
            'is_published' => true,
        ]);

        foreach ($data['questions'] as $index => $q) {
            QuizQuestion::create([
                'company_id' => $course->company_id,
                'quiz_id' => $quiz->id,
                'question_type' => $q['question_type'] ?? 'mcq',
                'question_text' => $q['question_text'],
                'code_snippet' => $q['code_snippet'] ?? null,
                'options' => $q['options'] ?? [],
                'correct_option' => $q['correct_option'] ?? '',
                'explanation' => $q['explanation'] ?? null,
                'points' => $q['points'] ?? 10,
                'sort_order' => $index + 1,
            ]);
        }

        return response()->json(['message' => 'Quiz created.', 'quiz' => $quiz->load('questions')], 201);
    }

    public function startQuiz(Request $request, Quiz $quiz): JsonResponse
    {
        $student = $request->user();
        $enrolled = Enrollment::where('user_id', $student->id)
            ->where('course_id', $quiz->course_id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->exists();

        if (! $enrolled) {
            return response()->json(['message' => 'Forbidden: enroll in course first.'], 403);
        }

        if ($quiz->starts_at && $quiz->starts_at->isFuture()) {
            return response()->json(['message' => 'This quiz has not opened yet.'], 422);
        }
        if ($quiz->ends_at && $quiz->ends_at->isPast()) {
            return response()->json(['message' => 'This quiz window has closed.'], 422);
        }

        $usedAttempts = QuizAttempt::where('quiz_id', $quiz->id)
            ->where('student_id', $student->id)
            ->whereNotNull('completed_at')
            ->count();

        if ($quiz->max_attempts && $usedAttempts >= $quiz->max_attempts) {
            return response()->json(['message' => "Maximum attempts ({$quiz->max_attempts}) reached for this quiz."], 422);
        }

        $questions = $quiz->questions()->get()->each->makeHidden('correct_option');
        if ($quiz->shuffle_questions) {
            $questions = $questions->shuffle()->values();
        }

        return response()->json([
            'quiz' => $quiz,
            'questions' => $questions,
            'started_at' => now()->toIso8601String(),
            'remaining_attempts' => max(0, ($quiz->max_attempts ?? 3) - $usedAttempts),
        ]);
    }

    public function submitQuizAttempt(Request $request, Quiz $quiz): JsonResponse
    {
        $student = $request->user();
        $enrollment = Enrollment::where('user_id', $student->id)
            ->where('course_id', $quiz->course_id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->first();

        if (! $enrollment) {
            return response()->json(['message' => 'Forbidden: enroll in course first.'], 403);
        }

        $completedCount = QuizAttempt::where('quiz_id', $quiz->id)
            ->where('student_id', $student->id)
            ->whereNotNull('completed_at')
            ->count();

        if ($quiz->max_attempts && $completedCount >= $quiz->max_attempts) {
            return response()->json(['message' => "Maximum attempts ({$quiz->max_attempts}) reached."], 422);
        }

        $data = $request->validate([
            'answers' => ['required', 'array'],
            'started_at' => ['nullable', 'date'],
        ]);

        $questions = $quiz->questions()->get();
        $totalPoints = max(1, (int) $questions->sum('points'));
        $score = 0.0;
        $needsManualGrading = false;
        $subjectiveTypes = ['short_answer', 'long_answer', 'coding'];

        foreach ($questions as $question) {
            $given = $data['answers'][(string) $question->id] ?? $data['answers'][$question->id] ?? null;
            $qType = $question->question_type ?? 'mcq';

            if (in_array($qType, $subjectiveTypes, true)) {
                $needsManualGrading = true;
                continue;
            }

            if ($given === null || $given === '') {
                continue;
            }

            $isCorrect = false;
            if ($qType === 'multi_select') {
                $expectedArr = collect(explode(',', (string) $question->correct_option))->map(fn ($v) => trim(strtolower($v)))->filter()->sort()->values()->all();
                $givenArr = is_array($given)
                    ? collect($given)->map(fn ($v) => trim(strtolower((string) $v)))->filter()->sort()->values()->all()
                    : collect(explode(',', (string) $given))->map(fn ($v) => trim(strtolower($v)))->filter()->sort()->values()->all();
                $isCorrect = $expectedArr === $givenArr && ! empty($expectedArr);
            } elseif (in_array($qType, ['fill_blank', 'output_prediction'], true)) {
                $isCorrect = trim(strtolower((string) $given)) === trim(strtolower((string) $question->correct_option));
            } else {
                $isCorrect = (string) $given === (string) $question->correct_option;
            }

            if ($isCorrect) {
                $score += $question->points;
            } elseif ((float) $quiz->negative_marking > 0) {
                $score = max(0, $score - (float) $quiz->negative_marking);
            }
        }

        $percentage = round(($score / $totalPoints) * 100, 2);
        $passed = ! $needsManualGrading && $percentage >= $quiz->passing_score;

        $attempt = QuizAttempt::create([
            'company_id' => $quiz->company_id,
            'student_company_id' => $student->company_id,
            'quiz_id' => $quiz->id,
            'student_id' => $student->id,
            'answers' => $data['answers'],
            'score' => (int) round($score),
            'total_points' => $totalPoints,
            'percentage' => $percentage,
            'passed' => $passed,
            'started_at' => ! empty($data['started_at']) ? Carbon::parse($data['started_at']) : now(),
            'attempt_number' => $completedCount + 1,
            'needs_manual_grading' => $needsManualGrading,
            'completed_at' => now(),
        ]);

        if ($passed && $quiz->course) {
            CertificateService::evaluateAndIssue($student, $quiz->course, $enrollment);
        }

        return response()->json([
            'message' => $needsManualGrading
                ? 'Assessment submitted and queued for trainer evaluation.'
                : ($passed ? 'Congratulations! You passed the assessment.' : 'Assessment submitted.'),
            'attempt' => $attempt,
        ], 201);
    }

    public function gradeQuizAttempt(Request $request, QuizAttempt $attempt): JsonResponse
    {
        $user = $request->user()->load('role');
        $quiz = $attempt->quiz()->with('course')->firstOrFail();

        if (! TenantAccessService::canTeachOrManageActivity($user, $quiz->course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'score' => ['required', 'integer', 'min:0', 'max:' . $attempt->total_points],
            'trainer_feedback' => ['nullable', 'string', 'max:1000'],
        ]);

        $percentage = round(($data['score'] / max(1, $attempt->total_points)) * 100, 2);
        $passed = $percentage >= $quiz->passing_score;

        $attempt->update([
            'score' => $data['score'],
            'percentage' => $percentage,
            'passed' => $passed,
            'needs_manual_grading' => false,
            'trainer_feedback' => $data['trainer_feedback'] ?? null,
            'graded_by' => $user->id,
            'graded_at' => now(),
        ]);

        TenantAccessService::notify(
            $attempt->student_id,
            'Quiz Evaluated',
            "Your attempt on {$quiz->title} was evaluated: {$percentage}%.",
            $passed ? 'success' : 'warning',
            '/student/assessments',
            $attempt->student_company_id ?? $attempt->company_id,
            true
        );

        $enrollment = Enrollment::where('user_id', $attempt->student_id)->where('course_id', $quiz->course_id)->first();
        if ($passed && $enrollment && $attempt->student) {
            CertificateService::evaluateAndIssue($attempt->student, $quiz->course, $enrollment);
        }

        return response()->json(['message' => 'Quiz attempt graded.', 'attempt' => $attempt->fresh()]);
    }

    public function certificates(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');

        $query = Certificate::with([
            'course:id,title,category_id,duration,total_days,total_hours,instructor_id',
            'course.category:id,name',
            'course.instructor:id,name',
            'batch:id,name,batch_code,start_date,end_date',
            'company:id,company_name,company_type,company_logo,certificate_template',
            'user.role:id,name',
            'user.company:id,company_name,company_type',
        ]);

        if ($user->isOrganization()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $query->whereIn('course_id', TenantAccessService::trainerCourseIds($user));
        } elseif ($user->isStudent()) {
            $query->where('user_id', $user->id)->where('released_to_student', true);
        }

        $certs = $query->latest('issued_at')->get()->map(function (Certificate $c) use ($user) {
            $arr = $c->toArray();
            $arr['display_certificate_no'] = $c->display_certificate_no;
            $catName = $c->course?->category?->name;
            $stored = trim((string) ($c->course_name ?? ''));
            $arr['course_name'] = ($catName && ($stored === '' || $stored === trim((string) $c->course?->title)))
                ? $catName
                : ($stored ?: $catName ?: $c->course?->title);
            if ($c->user) {
                $arr['user'] = TenantAccessService::sanitizeStudentForViewer($c->user, $user);
            }
            return $arr;
        });

        return response()->json(['certificates' => $certs]);
    }

    public function downloadCertificatePdf(Request $request, Certificate $certificate): BinaryFileResponse|JsonResponse
    {
        $user = $request->user()->load('role');
        $allowed = $user->isSuperAdmin()
            || ($user->isOrganization() && (int) $certificate->company_id === (int) $user->company_id)
            || ($user->isTrainer() && TenantAccessService::trainerCourseIds($user)->contains($certificate->course_id))
            || ((int) $certificate->user_id === (int) $user->id && (bool) $certificate->released_to_student);

        if (! $allowed) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if (! $certificate->pdf_path || ! str_starts_with($certificate->pdf_path, 'certificates/v18-') || ! Storage::disk('local')->exists($certificate->pdf_path)) {
            CertificateService::generateAndStorePdf($certificate);
            $certificate->refresh();
        }

        $response = response()->download(
            Storage::disk('local')->path($certificate->pdf_path),
            $certificate->certificate_number . '.pdf',
            [
                'Cache-Control' => 'private, no-store, no-cache, must-revalidate, max-age=0',
                'Pragma' => 'no-cache',
                'Expires' => '0',
            ]
        );
        $response->setPrivate();

        return $response;
    }

    public function verifyPublicCertificate(string $certificateNumber): JsonResponse
    {
        $certificate = Certificate::with([
            'user:id,user_code,name',
            'course:id,title,category_id,duration,company_id,instructor_id',
            'course.category:id,name',
            'course.company:id,company_name',
            'course.instructor:id,name',
            'company:id,company_name',
        ])
            ->where('certificate_number', $certificateNumber)
            ->first();

        if (! $certificate) {
            return response()->json(['valid' => false, 'message' => 'Certificate record not found.'], 404);
        }

        return response()->json([
            'valid' => $certificate->status === 'valid',
            'certificate' => [
                'certificate_number' => $certificate->certificate_number,
                'display_certificate_no' => $certificate->display_certificate_no,
                'status' => $certificate->status,
                'issued_at' => $certificate->issued_at,
                'start_date' => $certificate->start_date?->toDateString(),
                'end_date' => $certificate->end_date?->toDateString(),
                'duration' => $certificate->duration_label ?? $certificate->course?->duration,
                'completion_date' => $certificate->completion_date ?? $certificate->issued_at,
                'revoked_at' => $certificate->revoked_at,
                'revocation_reason' => $certificate->revocation_reason,
                'student_name' => $certificate->recipient_name ?: $certificate->user?->name,
                'student_code' => $certificate->user?->user_code,
                'purpose_of_joining' => $certificate->purpose_of_joining ?: 'Course',
                'organization' => $certificate->company?->company_name ?: 'PCS Software Solutions',
                'course_title' => $certificate->course?->category?->name ?: $certificate->course_name ?: $certificate->course?->title,
                'course_provider' => $certificate->course?->company?->company_name ?: 'Pavitha Consultancy Services (PCS)',
                'trainer_name' => $certificate->course?->instructor?->name,
            ],
        ]);
    }

    public function revokeCertificate(Request $request, Certificate $certificate): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin() && ! ($user->isOrganization() && (int) $certificate->company_id === (int) $user->company_id)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['valid', 'revoked'])],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $certificate->update([
            'status' => $data['status'],
            'revoked_at' => $data['status'] === 'revoked' ? now() : null,
            'revocation_reason' => $data['reason'] ?? null,
        ]);

        CertificateService::generateAndStorePdf($certificate->fresh());
        AuditLogService::record('certificate.' . $data['status'], "Certificate {$certificate->certificate_number} marked {$data['status']}.", $user->id, $certificate->company_id, Certificate::class, $certificate->id, [], $request);

        return response()->json(['message' => "Certificate marked {$data['status']}.", 'certificate' => $certificate->fresh()]);
    }

    public function notifications(Request $request): JsonResponse
    {
        $notifications = Notification::where('user_id', $request->user()->id)
            ->latest()
            ->take(25)
            ->get();

        return response()->json([
            'notifications' => $notifications,
            'unread_count' => $notifications->where('is_read', false)->count(),
        ]);
    }

    public function markNotificationRead(Request $request, Notification $notification): JsonResponse
    {
        if ((int) $notification->user_id !== (int) $request->user()->id) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $notification->update(['is_read' => true, 'read_at' => now()]);

        return response()->json(['message' => 'Notification marked read.']);
    }

    public function markAllNotificationsRead(Request $request): JsonResponse
    {
        Notification::where('user_id', $request->user()->id)
            ->where('is_read', false)
            ->update(['is_read' => true, 'read_at' => now()]);

        return response()->json(['message' => 'All notifications marked read.']);
    }

    private function isValidMeetingUrl(string $platform, string $url): bool
    {
        $host = strtolower((string) parse_url($url, PHP_URL_HOST));
        if (! $host) {
            return false;
        }
        if ($platform === 'zoom') {
            return str_ends_with($host, 'zoom.us') || str_ends_with($host, 'zoom.com');
        }
        if ($platform === 'google_meet') {
            return $host === 'meet.google.com' || str_ends_with($host, '.meet.google.com');
        }
        return false;
    }
}
