<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\PlatformNotificationMail;
use App\Models\Attendance;
use App\Models\Batch;
use App\Models\BatchNote;
use App\Models\Course;
use App\Models\CourseFeedback;
use App\Models\CourseTrainer;
use App\Models\Enrollment;
use App\Models\LiveClass;
use App\Models\Role;
use App\Models\ScheduleChangeLog;
use App\Models\StudentLeave;
use App\Models\StudentReallocationRequest;
use App\Models\TrainerAssignment;
use App\Models\TrainerLeave;
use App\Models\TrainerReplacement;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\BatchScheduleConflictService;
use App\Services\MeetingScheduleService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class LeaveReplacementFeedbackController extends Controller
{
    // --- Batch Notes & Protected Inline Resource Viewer (No Public Download URLs) ---

    public function batchNotes(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $batchId = $request->integer('batch_id') ?: null;

        $query = BatchNote::with(['batch:id,name,batch_code', 'course:id,title', 'lesson:id,title,day_number', 'trainer:id,user_code,name']);
        if ($batchId) {
            $batch = Batch::findOrFail($batchId);
            if (! TenantAccessService::canAccessBatch($user, $batch)) {
                return response()->json(['message' => 'Forbidden.'], 403);
            }
            $query->where('batch_id', $batchId);
        } elseif ($user->isOrganization()) {
            $batchIds = Batch::where('owner_company_id', $user->company_id)
                ->orWhereHas('participatingCompanies', fn ($q) => $q->where('companies.id', $user->company_id))
                ->pluck('id');
            $query->whereIn('batch_id', $batchIds);
        } elseif ($user->isTrainer()) {
            $query->whereIn('batch_id', TenantAccessService::trainerBatchIds($user));
        } elseif ($user->isStudent()) {
            $batchIds = Enrollment::where('user_id', $user->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->whereNotNull('batch_id')
                ->pluck('batch_id');
            $query->whereIn('batch_id', $batchIds);
        }

        $notes = $query->latest()->get()->map(function (BatchNote $n) use ($user) {
            $arr = [
                ...$n->toArray(),
                'has_file' => (bool) $n->file_path,
                'view_url' => $n->file_path ? url('/api/batch-notes/' . $n->id . '/view') : null,
            ];
            if (! $user->isSuperAdmin()) {
                $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($n->trainer, $user);
            }
            return $arr;
        });

        return response()->json(['batch_notes' => $notes]);
    }

    public function storeBatchNote(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $data = $request->validate([
            'batch_id' => ['required', 'integer', 'exists:batches,id'],
            'lesson_id' => ['nullable', 'integer', 'exists:lessons,id'],
            'live_class_id' => ['nullable', 'integer', 'exists:live_classes,id'],
            'title' => ['required', 'string', 'max:255'],
            'content' => ['nullable', 'string'],
            'resource_url' => ['nullable', 'url', 'max:500'],
            'file' => ['nullable', 'file', 'mimes:pdf,txt,md,png,jpg,jpeg,doc,docx,ppt,pptx', 'max:20480'],
        ]);

        $batch = Batch::findOrFail($data['batch_id']);
        if (! TenantAccessService::canManageBatch($user, $batch)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $filePath = null;
        $fileName = null;
        $fileMime = null;
        if ($request->hasFile('file')) {
            $file = $request->file('file');
            $filePath = $file->store('batch_notes', 'local');
            $fileName = $file->getClientOriginalName();
            $fileMime = $file->getMimeType();
        }

        $note = BatchNote::create([
            'company_id' => $batch->owner_company_id,
            'batch_id' => $batch->id,
            'course_id' => $batch->course_id,
            'lesson_id' => $data['lesson_id'] ?? null,
            'live_class_id' => $data['live_class_id'] ?? null,
            'trainer_id' => $user->id,
            'title' => $data['title'],
            'content' => $data['content'] ?? null,
            'resource_url' => $data['resource_url'] ?? null,
            'file_path' => $filePath,
            'file_name' => $fileName,
            'file_mime' => $fileMime,
        ]);

        return response()->json([
            'message' => 'Batch note shared successfully.',
            'note' => [
                ...$note->load(['trainer:id,user_code,name', 'lesson:id,title'])->toArray(),
                'has_file' => (bool) $note->file_path,
                'view_url' => $note->file_path ? url('/api/batch-notes/' . $note->id . '/view') : null,
            ],
        ], 201);
    }

    public function viewBatchNoteFile(Request $request, BatchNote $batchNote): BinaryFileResponse|JsonResponse
    {
        $user = $request->user()->load('role');
        if (! TenantAccessService::canAccessBatch($user, $batchNote->batch)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if (! $batchNote->file_path || ! Storage::disk('local')->exists($batchNote->file_path)) {
            return response()->json(['message' => 'Note resource not found.'], 404);
        }

        $headers = [
            'Content-Disposition' => 'inline; filename="' . ($batchNote->file_name ?: basename($batchNote->file_path)) . '"',
            'Cache-Control' => 'private, no-store, max-age=0',
            'X-Content-Type-Options' => 'nosniff',
        ];

        if ($user->isStudent()) {
            $completion = \App\Services\StudyMaterialCompletionService::recordBatchNoteViewAndMaybeComplete($user, $batchNote);
            $headers['X-Lesson-Completed'] = ! empty($completion['lesson_completed']) ? '1' : '0';
            if (! empty($completion['lesson_id'])) {
                $headers['X-Lesson-Id'] = (string) $completion['lesson_id'];
            }
            if (isset($completion['progress_percent'])) {
                $headers['X-Course-Progress'] = (string) $completion['progress_percent'];
            }
            $headers['Access-Control-Expose-Headers'] = 'X-Lesson-Completed, X-Lesson-Id, X-Course-Progress';
        }

        return response()->file(Storage::disk('local')->path($batchNote->file_path), $headers);
    }

    // --- Student Leave Requests ---

    public function studentLeaves(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $batchId = $request->integer('batch_id') ?: null;

        $query = StudentLeave::with([
            'student.role:id,name',
            'student.company:id,company_name,company_type',
            'company:id,company_name',
            'batch:id,name,batch_code,course_id',
            'trainer:id,user_code,name',
            'reviewer:id,name',
        ]);

        if ($user->isStudent()) {
            $query->where('student_id', $user->id);
        } elseif ($user->isTrainer()) {
            $batchIds = TenantAccessService::trainerBatchIds($user);
            $query->where(fn ($q) => $q->where('trainer_id', $user->id)->orWhereIn('batch_id', $batchIds));
        } elseif ($user->isOrganization()) {
            $query->where('company_id', $user->company_id);
        }

        if ($batchId) {
            $query->where('batch_id', $batchId);
        }

        $leaves = $query->latest()->get()->map(function (StudentLeave $leave) use ($user) {
            $arr = $leave->toArray();
            if ($leave->student) {
                $arr['student'] = TenantAccessService::sanitizeStudentForViewer($leave->student, $user);
            }
            if ($user->isStudent() || $user->isOrganization()) {
                $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($leave->trainer, $user);
            } elseif ($user->isTrainer() && (int) $leave->trainer_id !== (int) $user->id) {
                unset($arr['trainer']);
            }
            return $arr;
        });

        return response()->json(['student_leaves' => $leaves]);
    }

    public function storeStudentLeave(Request $request): JsonResponse
    {
        $student = $request->user()->load('role');
        $data = $request->validate([
            'batch_id' => ['required', 'integer', 'exists:batches,id'],
            'from_date' => ['required', 'date'],
            'to_date' => ['required', 'date', 'after_or_equal:from_date'],
            'reason' => ['required', 'string', 'max:1000'],
        ]);

        $batch = Batch::with('trainers')->findOrFail($data['batch_id']);
        $enrolled = Enrollment::where('user_id', $student->id)
            ->where('batch_id', $batch->id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->exists();

        if (! $enrolled) {
            return response()->json(['message' => 'You are not actively enrolled in this batch.'], 403);
        }

        $trainer = $batch->trainers->first();
        $leave = StudentLeave::create([
            'company_id' => $student->company_id,
            'batch_id' => $batch->id,
            'student_id' => $student->id,
            'trainer_id' => $trainer?->id,
            'from_date' => $data['from_date'],
            'to_date' => $data['to_date'],
            'reason' => $data['reason'],
            'status' => 'pending',
        ]);

        if ($trainer) {
            $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
            TenantAccessService::notify(
                $trainer->id,
                'Student Leave Request',
                "{$student->name} ({$student->user_code}) applied for leave from {$data['from_date']} to {$data['to_date']} in {$batch->name}.",
                'student_leave_requested',
                '/trainer/availability',
                $trainer->company_id,
                false
            );
            TenantAccessService::sendMailSafe(
                $trainer->email,
                new PlatformNotificationMail(
                    mailSubject: "PCS LearnSphere — Student Leave Request ({$batch->name})",
                    recipientName: $trainer->name,
                    heading: 'Student Leave Request Submitted',
                    lines: [
                        "{$student->name} ({$student->user_code}) has applied for leave from {$data['from_date']} to {$data['to_date']}.",
                        "Reason: {$data['reason']}",
                    ],
                    actionLabel: 'Review Leave Request',
                    actionUrl: "{$frontendUrl}/trainer/availability",
                    highlightBox: "Batch: {$batch->name} ({$batch->batch_code})\nDates: {$data['from_date']} to {$data['to_date']}"
                ),
                'student_leave_requested',
                ['company_id' => $batch->owner_company_id, 'recipient_user_id' => $trainer->id, 'related_type' => StudentLeave::class, 'related_id' => $leave->id]
            );
        }

        TenantAccessService::notifySuperAdmins(
            'Student Leave Request',
            "{$student->name} ({$student->user_code}) applied for leave ({$data['from_date']} to {$data['to_date']}) in {$batch->name}.",
            'info',
            "/super-admin/batches/{$batch->id}"
        );

        AuditLogService::record('student_leave.requested', "Student {$student->user_code} applied for leave in batch {$batch->batch_code}.", $student->id, $student->company_id, StudentLeave::class, $leave->id, [], $request);

        return response()->json([
            'message' => 'Leave request submitted to your batch trainer.',
            'student_leave' => $leave->load(['batch:id,name,batch_code', 'trainer:id,user_code,name']),
        ], 201);
    }

    public function reviewStudentLeave(Request $request, StudentLeave $studentLeave): JsonResponse
    {
        $user = $request->user()->load('role');
        $studentLeave->loadMissing(['batch', 'student', 'trainer']);

        $authorized = $user->isSuperAdmin()
            || ($user->isTrainer() && TenantAccessService::canManageBatch($user, $studentLeave->batch));

        if (! $authorized) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['approved', 'rejected'])],
            'response_reason' => ['nullable', 'string', 'max:500'],
        ]);

        DB::transaction(function () use ($studentLeave, $data, $user) {
            $studentLeave->update([
                'status' => $data['status'],
                'reviewed_by' => $user->id,
                'reviewed_at' => now(),
                'response_reason' => $data['response_reason'] ?? null,
            ]);

            if ($data['status'] === 'approved') {
                $tz = $studentLeave->batch?->timezone ?: MeetingScheduleService::DEFAULT_TIMEZONE;
                $matchingQuery = LiveClass::where('batch_id', $studentLeave->batch_id)
                    ->whereNotIn('status', ['cancelled', 'holiday']);
                $this->applyLocalDateRangeToLiveClassQuery(
                    $matchingQuery,
                    $studentLeave->from_date->toDateString(),
                    $studentLeave->to_date->toDateString(),
                    $tz
                );
                $matchingClasses = $matchingQuery->get();

                foreach ($matchingClasses as $lc) {
                    $localDate = $lc->class_date?->toDateString()
                        ?? $lc->scheduled_at->copy()->timezone($lc->timezone ?: $tz)->toDateString();
                    Attendance::updateOrCreate(
                        ['live_class_id' => $lc->id, 'student_id' => $studentLeave->student_id],
                        [
                            'company_id' => $studentLeave->company_id,
                            'course_id' => $lc->course_id,
                            'batch_id' => $studentLeave->batch_id,
                            'marked_by' => $user->id,
                            'status' => 'approved_leave',
                            'remarks' => 'Approved leave: ' . ($data['response_reason'] ?? $studentLeave->reason),
                            'attendance_date' => $localDate,
                        ]
                    );
                }
            }
        });

        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
        $decision = strtoupper($data['status']);
        $msg = "Your leave request ({$studentLeave->from_date->toDateString()} to {$studentLeave->to_date->toDateString()}) was {$decision}." . (! empty($data['response_reason']) ? " Note: {$data['response_reason']}" : '');

        TenantAccessService::notify($studentLeave->student_id, "Leave Request {$decision}", $msg, 'student_leave_decided', '/student/live-classes', $studentLeave->company_id, false);
        TenantAccessService::sendMailSafe(
            $studentLeave->student->email,
            new PlatformNotificationMail(
                mailSubject: "PCS LearnSphere — Leave Request {$decision}",
                recipientName: $studentLeave->student->name,
                heading: "Student Leave {$decision}",
                lines: [$msg],
                actionLabel: 'View Attendance & Schedule',
                actionUrl: "{$frontendUrl}/student/live-classes"
            ),
            'student_leave_decided',
            ['company_id' => $studentLeave->company_id, 'recipient_user_id' => $studentLeave->student_id, 'related_type' => StudentLeave::class, 'related_id' => $studentLeave->id]
        );

        AuditLogService::record('student_leave.reviewed', "Student leave #{$studentLeave->id} marked {$data['status']}.", $user->id, $studentLeave->company_id, StudentLeave::class, $studentLeave->id, [], $request);

        return response()->json([
            'message' => "Leave request {$data['status']}.",
            'student_leave' => $studentLeave->fresh(['student:id,user_code,name', 'batch:id,name', 'reviewer:id,name']),
        ]);
    }

    // --- Trainer Leave Requests & Temporary Trainer Replacement ---

    public function trainerLeaves(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $trainerSelect = $user->isSuperAdmin() ? 'id,user_code,name,email,expertise' : 'id,user_code,name';
        $query = TrainerLeave::with([
            'trainer:' . $trainerSelect,
            'company:id,company_name',
            'batch:id,name,batch_code',
            'reviewer:id,name',
        ]);

        if ($user->isTrainer()) {
            $query->where('trainer_id', $user->id);
        } elseif ($user->isOrganization()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isStudent()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $items = $query->latest()->get()->map(function (TrainerLeave $tl) use ($user) {
            $arr = $tl->toArray();
            if (! $user->isSuperAdmin()) {
                $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($tl->trainer, $user);
            }
            return $arr;
        });

        return response()->json(['trainer_leaves' => $items]);
    }

    public function storeTrainerLeave(Request $request): JsonResponse
    {
        $trainer = $request->user()->load('role');
        $data = $request->validate([
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'from_date' => ['required', 'date'],
            'to_date' => ['required', 'date', 'after_or_equal:from_date'],
            'reason' => ['required', 'string', 'max:1000'],
        ]);

        $leave = TrainerLeave::create([
            'company_id' => $trainer->company_id,
            'batch_id' => $data['batch_id'] ?? null,
            'trainer_id' => $trainer->id,
            'from_date' => $data['from_date'],
            'to_date' => $data['to_date'],
            'reason' => $data['reason'],
            'status' => 'pending',
        ]);

        $orgAdmins = User::where('company_id', $trainer->company_id)
            ->whereHas('role', fn ($q) => $q->where('name', Role::ORGANIZATION))
            ->get();

        foreach ($orgAdmins as $orgAdmin) {
            TenantAccessService::notify(
                $orgAdmin->id,
                'Trainer Leave Request',
                "Trainer {$trainer->name} ({$trainer->user_code}) requested leave from {$data['from_date']} to {$data['to_date']}.",
                'trainer_leave_requested',
                '/organization/batches',
                $trainer->company_id,
                true
            );
        }

        TenantAccessService::notifySuperAdmins(
            'Trainer Leave Request',
            "Trainer {$trainer->name} ({$trainer->user_code}) requested leave ({$data['from_date']} to {$data['to_date']}).",
            'warning',
            '/super-admin/batches'
        );

        return response()->json(['message' => 'Trainer leave request submitted.', 'trainer_leave' => $leave], 201);
    }

    public function reviewTrainerLeave(Request $request, TrainerLeave $trainerLeave): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can review Trainer leave requests.'], 403);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['approved', 'rejected'])],
            'response_reason' => ['nullable', 'string', 'max:500'],
            'replacement_trainer_id' => ['nullable', 'integer', 'exists:users,id'],
            'session_action' => ['nullable', Rule::in(['cancel', 'keep'])],
        ]);

        if (! empty($data['replacement_trainer_id']) && (int) $data['replacement_trainer_id'] === (int) $trainerLeave->trainer_id) {
            return response()->json(['message' => 'Replacement trainer must be different from the trainer requesting leave.'], 422);
        }

        $replacementTrainer = null;
        if ($data['status'] === 'approved' && ! empty($data['replacement_trainer_id'])) {
            $replacementTrainer = User::with('role')->findOrFail($data['replacement_trainer_id']);
            if ($replacementTrainer->role?->name !== Role::TRAINER) {
                return response()->json(['message' => 'Replacement user must be a Trainer.'], 422);
            }
        }

        $alreadySameStatus = $trainerLeave->status === $data['status'] && ! $replacementTrainer;

        $trainerLeave->loadMissing(['trainer', 'batch']);
        $fromDate = $trainerLeave->from_date->toDateString();
        $toDate = $trainerLeave->to_date->toDateString();
        $defaultTz = $trainerLeave->batch?->timezone ?: MeetingScheduleService::DEFAULT_TIMEZONE;

        $affectedSessions = collect();
        $cancelledSessions = collect();
        $coveredSessions = collect();

        DB::transaction(function () use (
            $trainerLeave,
            $data,
            $user,
            $replacementTrainer,
            $fromDate,
            $toDate,
            $defaultTz,
            &$affectedSessions,
            &$cancelledSessions,
            &$coveredSessions
        ) {
            $trainerLeave->update([
                'status' => $data['status'],
                'reviewed_by' => $user->id,
                'reviewed_at' => now(),
                'response_reason' => $data['response_reason'] ?? null,
            ]);

            if ($data['status'] !== 'approved') {
                return;
            }

            $sessionsQuery = LiveClass::with(['batch.course', 'batch.trainers', 'course'])
                ->where('trainer_id', $trainerLeave->trainer_id)
                ->when($trainerLeave->batch_id, fn ($q) => $q->where('batch_id', $trainerLeave->batch_id))
                ->whereIn('status', ['scheduled', 'rescheduled']);

            $this->applyLocalDateRangeToLiveClassQuery($sessionsQuery, $fromDate, $toDate, $defaultTz);
            $affectedSessions = $sessionsQuery->orderBy('scheduled_at')->get();

            if ($replacementTrainer) {
                $batchesHandled = [];
                foreach ($affectedSessions as $session) {
                    $session->update(['replacement_trainer_id' => $replacementTrainer->id]);
                    $coveredSessions->push($session->fresh(['batch', 'course', 'replacementTrainer']));

                    if ($session->batch_id && ! isset($batchesHandled[$session->batch_id])) {
                        $batchesHandled[$session->batch_id] = true;
                        TrainerReplacement::create([
                            'company_id' => $session->company_id ?? $trainerLeave->company_id,
                            'course_id' => $session->course_id,
                            'batch_id' => $session->batch_id,
                            'live_class_id' => $affectedSessions->where('batch_id', $session->batch_id)->count() === 1 ? $session->id : null,
                            'original_trainer_id' => $trainerLeave->trainer_id,
                            'replacement_trainer_id' => $replacementTrainer->id,
                            'start_date' => $fromDate,
                            'end_date' => $toDate,
                            'reason' => $data['response_reason'] ?? "Covering approved trainer leave ({$trainerLeave->reason})",
                            'assigned_by' => $user->id,
                            'status' => 'active',
                        ]);
                    }
                }
            } elseif (($data['session_action'] ?? 'cancel') !== 'keep') {
                $leaveReason = 'Trainer on approved leave' . (! empty($trainerLeave->reason) ? ": {$trainerLeave->reason}" : '');
                foreach ($affectedSessions as $session) {
                    if ($session->replacement_trainer_id) {
                        continue;
                    }
                    $cancelled = MeetingScheduleService::applyCancellation(
                        $session,
                        $user,
                        'leave',
                        'super_admin',
                        $leaveReason,
                        null,
                        $trainerLeave->trainer_id
                    );
                    $cancelledSessions->push($cancelled);
                }
            }
        });

        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');

        if ($trainerLeave->trainer && ! $alreadySameStatus) {
            MeetingScheduleService::dispatchUniqueNotification(
                $trainerLeave->trainer,
                'Trainer Leave ' . ucfirst($data['status']),
                "Your leave request ({$fromDate} to {$toDate}) was {$data['status']}.",
                'trainer_leave_decided',
                '/trainer/availability',
                $trainerLeave->company_id,
                true,
                "{$frontendUrl}/trainer/availability",
                "Dates: {$fromDate} to {$toDate}\nStatus: " . ucfirst($data['status']),
                TrainerLeave::class,
                $trainerLeave->id
            );
        }

        if ($data['status'] === 'approved' && ! $alreadySameStatus) {
            foreach ($coveredSessions->groupBy('batch_id') as $batchId => $batchSessions) {
                $sample = $batchSessions->first();
                if (! $sample->batch) {
                    continue;
                }
                $datesText = $batchSessions->map(fn ($s) => $s->class_date?->format('d M Y') ?? $s->scheduled_at->copy()->timezone($defaultTz)->format('d M Y'))->unique()->implode(', ');
                $msg = "Temporary Trainer Coverage for {$sample->batch->name} ({$datesText}): {$replacementTrainer->name} will cover for {$trainerLeave->trainer?->name}. Regular schedule remains unchanged.";

                MeetingScheduleService::notifyBatchScheduleParticipants(
                    $sample->batch,
                    $sample,
                    'trainer_replaced',
                    'Substitute Trainer Assigned',
                    $msg,
                    [
                        'trainer_ids' => [$trainerLeave->trainer_id, $replacementTrainer->id],
                        'highlight_box' => "Batch: {$sample->batch->name}\nAffected Dates: {$datesText}\nSubstitute Trainer: {$replacementTrainer->name}" . ($sample->meeting_url ? "\nMeeting Link: {$sample->meeting_url}" : ''),
                    ]
                );
            }

            foreach ($cancelledSessions->groupBy('batch_id') as $batchId => $batchSessions) {
                $sample = $batchSessions->first();
                $batch = $sample->batch;
                if (! $batch) {
                    continue;
                }
                $datesText = $batchSessions->map(fn ($s) => $s->class_date?->format('d M Y') ?? $s->scheduled_at->copy()->timezone($defaultTz)->format('d M Y'))->unique()->implode(', ');
                $msg = "Class session(s) for {$batch->name} on {$datesText} have been cancelled due to approved trainer leave. Regular batch schedule on other dates remains unchanged.";

                $studentIds = Enrollment::where('batch_id', $batch->id)
                    ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                    ->pluck('user_id')
                    ->unique();
                foreach ($studentIds as $sid) {
                    $student = User::find($sid);
                    if ($student) {
                        MeetingScheduleService::dispatchUniqueNotification(
                            $student,
                            'Class Cancelled — Trainer Leave',
                            $msg,
                            'class_cancelled',
                            '/student/live-classes',
                            $student->company_id ?? $batch->owner_company_id,
                            true,
                            "{$frontendUrl}/student/live-classes",
                            "Batch: {$batch->name}\nCancelled Date(s): {$datesText}\nReason: Trainer Leave",
                            LiveClass::class,
                            $sample->id
                        );
                    }
                }
            }
        }

        AuditLogService::record('trainer_leave.reviewed', "Trainer leave #{$trainerLeave->id} marked {$data['status']}.", $user->id, $trainerLeave->company_id, TrainerLeave::class, $trainerLeave->id, [], $request);

        return response()->json([
            'message' => "Trainer leave {$data['status']}.",
            'trainer_leave' => $trainerLeave->fresh(['trainer:id,user_code,name', 'reviewer:id,name']),
            'affected_sessions' => $affectedSessions->map->fresh(['batch:id,name,batch_code', 'replacementTrainer:id,user_code,name'])->values(),
        ]);
    }

    public function trainerReplacements(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        if ($user->isStudent()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $batchId = $request->integer('batch_id') ?: null;

        $query = TrainerReplacement::with([
            'course:id,title',
            'batch:id,name,batch_code',
            'liveClass:id,title,scheduled_at',
            'originalTrainer:id,user_code,name,email',
            'replacementTrainer:id,user_code,name,email',
            'assigner:id,name',
        ]);

        if ($user->isOrganization()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $query->where(fn ($q) => $q->where('original_trainer_id', $user->id)->orWhere('replacement_trainer_id', $user->id));
        }

        if ($batchId) {
            $query->where('batch_id', $batchId);
        }

        $replacements = $query->latest()->get()->map(function (TrainerReplacement $rep) use ($user) {
            $arr = $rep->toArray();
            if ($user->isTrainer()) {
                if ((int) $rep->original_trainer_id !== (int) $user->id) {
                    $arr['original_trainer'] = null;
                }
                if ((int) $rep->replacement_trainer_id !== (int) $user->id) {
                    $arr['replacement_trainer'] = null;
                }
            }
            return $arr;
        });

        return response()->json(['replacements' => $replacements]);
    }

    public function storeTrainerReplacement(Request $request): JsonResponse
    {
        $admin = $request->user()->load('role');
        if (! $admin->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can assign a replacement trainer.'], 403);
        }

        $data = $request->validate([
            'batch_id' => ['required', 'integer', 'exists:batches,id'],
            'live_class_id' => ['nullable', 'integer', 'exists:live_classes,id'],
            'original_trainer_id' => ['required', 'integer', 'exists:users,id'],
            'replacement_trainer_id' => ['required', 'integer', 'different:original_trainer_id', 'exists:users,id'],
            'start_date' => ['required_without:live_class_id', 'nullable', 'date'],
            'end_date' => ['required_without:live_class_id', 'nullable', 'date', 'after_or_equal:start_date'],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $batch = Batch::with(['course.trainers', 'trainers'])->findOrFail($data['batch_id']);
        if ($admin->isOrganization() && (int) $batch->owner_company_id !== (int) $admin->company_id) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $replacementTrainer = User::with('role')->findOrFail($data['replacement_trainer_id']);
        $originalTrainer = User::findOrFail($data['original_trainer_id']);
        if ($replacementTrainer->role?->name !== Role::TRAINER) {
            return response()->json(['message' => 'Replacement user must be a Trainer.'], 422);
        }

        // Verify replacement trainer is qualified for the same course
        $mappedTrainerIds = CourseTrainer::where('course_id', $batch->course_id)->pluck('trainer_id');
        if ($batch->course->instructor_id) {
            $mappedTrainerIds->push($batch->course->instructor_id);
        }
        if ($mappedTrainerIds->isNotEmpty() && ! $mappedTrainerIds->contains($replacementTrainer->id)) {
            return response()->json([
                'message' => "Replacement trainer {$replacementTrainer->name} must be mapped as eligible for '{$batch->course->title}'.",
            ], 422);
        }

        $tz = $batch->timezone ?: MeetingScheduleService::DEFAULT_TIMEZONE;

        $replacement = DB::transaction(function () use ($data, $batch, $admin, $replacementTrainer, $originalTrainer, $tz) {
            $replacement = TrainerReplacement::create([
                'company_id' => $batch->owner_company_id,
                'course_id' => $batch->course_id,
                'batch_id' => $batch->id,
                'live_class_id' => $data['live_class_id'] ?? null,
                'original_trainer_id' => $data['original_trainer_id'],
                'replacement_trainer_id' => $replacementTrainer->id,
                'start_date' => $data['start_date'] ?? null,
                'end_date' => $data['end_date'] ?? null,
                'reason' => $data['reason'] ?? null,
                'assigned_by' => $admin->id,
                'status' => 'active',
            ]);

            if (! empty($data['live_class_id'])) {
                $session = LiveClass::where('id', $data['live_class_id'])
                    ->where('batch_id', $batch->id)
                    ->first();
                if ($session) {
                    $wasLeaveCancelled = $session->status === 'cancelled'
                        && str_contains(strtolower((string) $session->cancellation_reason), 'leave');
                    $session->update([
                        'replacement_trainer_id' => $replacementTrainer->id,
                        ...($wasLeaveCancelled ? [
                            'status' => 'scheduled',
                            'meeting_status' => LiveClass::MEETING_STATUS_SCHEDULED,
                            'cancellation_reason' => null,
                        ] : []),
                    ]);
                    if ($wasLeaveCancelled && ($session->is_auto_scheduled || $session->activate_at !== null)) {
                        MeetingScheduleService::upsertSessionJobs($session->fresh());
                    }
                }
            } elseif (! empty($data['start_date']) && ! empty($data['end_date'])) {
                $sessionsQuery = LiveClass::where('batch_id', $batch->id)
                    ->where('trainer_id', $originalTrainer->id)
                    ->whereNotIn('status', ['completed', 'holiday']);
                $this->applyLocalDateRangeToLiveClassQuery($sessionsQuery, $data['start_date'], $data['end_date'], $tz);

                foreach ($sessionsQuery->get() as $session) {
                    $wasLeaveCancelled = $session->status === 'cancelled'
                        && str_contains(strtolower((string) $session->cancellation_reason), 'leave');
                    if ($session->status === 'cancelled' && ! $wasLeaveCancelled) {
                        continue;
                    }
                    $session->update([
                        'replacement_trainer_id' => $replacementTrainer->id,
                        ...($wasLeaveCancelled ? [
                            'status' => 'scheduled',
                            'meeting_status' => LiveClass::MEETING_STATUS_SCHEDULED,
                            'cancellation_reason' => null,
                        ] : []),
                    ]);
                    if ($wasLeaveCancelled && ($session->is_auto_scheduled || $session->activate_at !== null)) {
                        MeetingScheduleService::upsertSessionJobs($session->fresh());
                    }
                }
            }

            return $replacement;
        });

        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
        $scopeDesc = ! empty($data['live_class_id']) ? 'selected session' : "{$data['start_date']} to {$data['end_date']}";
        $msg = "Temporary Trainer Replacement for Batch {$batch->name} ({$scopeDesc}): {$replacementTrainer->name} will cover for {$originalTrainer->name}.";

        foreach ([$originalTrainer, $replacementTrainer] as $tr) {
            MeetingScheduleService::dispatchUniqueNotification(
                $tr,
                'Trainer Replacement Assigned',
                $msg,
                'trainer_replaced',
                '/trainer/live-classes',
                $tr->company_id ?? $batch->owner_company_id,
                true,
                "{$frontendUrl}/trainer/live-classes",
                "Batch: {$batch->name}\nCoverage Scope: {$scopeDesc}\nSubstitute Trainer: {$replacementTrainer->name}",
                TrainerReplacement::class,
                $replacement->id
            );
        }

        Enrollment::with('user:id,name,email,company_id,notification_preferences')
            ->where('batch_id', $batch->id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->get()
            ->unique('user_id')
            ->each(function (Enrollment $en) use ($msg, $frontendUrl, $replacement, $batch, $scopeDesc, $replacementTrainer) {
                if (! $en->user) {
                    return;
                }
                MeetingScheduleService::dispatchUniqueNotification(
                    $en->user,
                    'Trainer Schedule Update',
                    $msg,
                    'trainer_replaced',
                    '/student/live-classes',
                    $en->company_id,
                    true,
                    "{$frontendUrl}/student/live-classes",
                    "Batch: {$batch->name}\nCoverage Scope: {$scopeDesc}\nSubstitute Trainer: {$replacementTrainer->name}",
                    TrainerReplacement::class,
                    $replacement->id
                );
            });

        AuditLogService::record(
            'trainer.replaced',
            "Assigned temporary replacement {$replacementTrainer->user_code} for {$originalTrainer->user_code} in batch {$batch->batch_code} ({$scopeDesc}).",
            $admin->id,
            $batch->owner_company_id,
            TrainerReplacement::class,
            $replacement->id,
            ['original_trainer_id' => $originalTrainer->id, 'replacement_trainer_id' => $replacementTrainer->id],
            $request
        );

        return response()->json([
            'message' => 'Temporary trainer replacement assigned and participants notified.',
            'replacement' => $replacement->load(['originalTrainer:id,user_code,name', 'replacementTrainer:id,user_code,name', 'batch:id,name,batch_code', 'liveClass:id,title,scheduled_at']),
        ], 201);
    }

    /**
     * Filter LiveClass sessions by local class_date with a timezone-safe UTC fallback for legacy rows lacking class_date.
     */
    private function applyLocalDateRangeToLiveClassQuery($query, string $fromDate, string $toDate, string $tz = MeetingScheduleService::DEFAULT_TIMEZONE)
    {
        $fromUtc = Carbon::parse("{$fromDate} 00:00:00", $tz)->utc();
        $toUtc = Carbon::parse("{$toDate} 23:59:59", $tz)->utc();

        return $query->where(function ($q) use ($fromDate, $toDate, $fromUtc, $toUtc) {
            $q->where(function ($cq) use ($fromDate, $toDate) {
                $cq->whereNotNull('class_date')
                    ->whereDate('class_date', '>=', $fromDate)
                    ->whereDate('class_date', '<=', $toDate);
            })->orWhere(function ($sq) use ($fromUtc, $toUtc) {
                $sq->whereNull('class_date')
                    ->whereBetween('scheduled_at', [$fromUtc, $toUtc]);
            });
        });
    }

    // --- Course Feedback ---

    public function feedbackIndex(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $courseId = $request->integer('course_id') ?: null;

        $query = CourseFeedback::with([
            'course:id,title,course_code',
            'batch:id,name,batch_code',
            'trainer:id,user_code,name',
            'student.role:id,name',
            'student.company:id,company_name,company_type',
            'company:id,company_name',
        ]);

        if ($user->isStudent()) {
            $query->where('student_id', $user->id);
        } elseif ($user->isOrganization()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $courseIds = TenantAccessService::trainerCourseIds($user);
            $query->where(fn ($q) => $q->where('trainer_id', $user->id)->orWhereIn('course_id', $courseIds));
        }

        if ($courseId) {
            $query->where('course_id', $courseId);
        }

        $items = $query->latest()->get()->map(function (CourseFeedback $fb) use ($user) {
            $arr = $fb->toArray();
            if ($fb->student) {
                $arr['student'] = TenantAccessService::sanitizeStudentForViewer($fb->student, $user);
            }
            if (! $user->isSuperAdmin()) {
                $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($fb->trainer, $user);
            }
            return $arr;
        });

        return response()->json([
            'feedback' => $items,
            'averages' => [
                'course_rating' => round((float) ($items->whereNotNull('submitted_at')->avg('course_rating') ?? 0), 2),
                'trainer_rating' => round((float) ($items->whereNotNull('submitted_at')->avg('trainer_rating') ?? 0), 2),
                'experience_rating' => round((float) ($items->whereNotNull('submitted_at')->avg('experience_rating') ?? 0), 2),
                'submitted_count' => $items->whereNotNull('submitted_at')->count(),
            ],
        ]);
    }

    public function storeFeedback(Request $request): JsonResponse
    {
        $student = $request->user();
        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'course_rating' => ['required', 'integer', 'min:1', 'max:5'],
            'trainer_rating' => ['required', 'integer', 'min:1', 'max:5'],
            'experience_rating' => ['required', 'integer', 'min:1', 'max:5'],
            'comments' => ['nullable', 'string', 'max:2000'],
            'allow_update' => ['sometimes', 'boolean'],
        ]);

        $enrollment = Enrollment::with('batch.trainers')
            ->where('user_id', $student->id)
            ->where('course_id', $data['course_id'])
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->first();

        if (! $enrollment) {
            return response()->json(['message' => 'Enrollment required to submit course feedback.'], 403);
        }

        $existing = CourseFeedback::where('course_id', $data['course_id'])->where('student_id', $student->id)->first();
        if ($existing && $existing->submitted_at && ! ($data['allow_update'] ?? false)) {
            return response()->json(['message' => 'You have already submitted feedback for this course.'], 422);
        }

        $course = Course::findOrFail($data['course_id']);
        $trainerId = $enrollment->batch?->trainers->first()?->id ?? $course->instructor_id;

        $feedback = CourseFeedback::updateOrCreate(
            ['course_id' => $course->id, 'student_id' => $student->id],
            [
                'company_id' => $student->company_id,
                'batch_id' => $data['batch_id'] ?? $enrollment->batch_id,
                'trainer_id' => $trainerId,
                'course_rating' => $data['course_rating'],
                'trainer_rating' => $data['trainer_rating'],
                'experience_rating' => $data['experience_rating'],
                'comments' => $data['comments'] ?? null,
                'feedback_requested_at' => $existing?->feedback_requested_at ?? now(),
                'submitted_at' => now(),
            ]
        );

        return response()->json([
            'message' => 'Thank you! Your course feedback has been recorded.',
            'feedback' => $feedback->load(['course:id,title', 'trainer:id,name']),
        ], 201);
    }

    // --- Student Long Absence & Reallocation / Continuation Requests ---

    public function reallocationRequests(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');

        $trainerSelect = $user->isSuperAdmin() ? 'id,user_code,name,expertise' : 'id,user_code,name';
        $query = StudentReallocationRequest::with([
            'student.role:id,name',
            'student.company:id,company_name,company_type',
            'company:id,company_name,organization_number,organization_code,vendor_code',
            'currentBatch:id,name,batch_code,course_id,start_date,end_date,class_days,start_time,end_time,timezone,schedule_summary',
            'targetBatch:id,name,batch_code,start_date,end_date,class_days,start_time,end_time,timezone,schedule_summary',
            'course:id,title,course_code',
            'assignedTrainer:' . $trainerSelect,
            'reviewer:id,name',
        ]);

        if ($user->isStudent()) {
            $query->where('student_id', $user->id);
        } elseif ($user->isOrganization()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $batchIds = TenantAccessService::trainerBatchIds($user);
            $query->where(fn ($q) => $q->where('assigned_trainer_id', $user->id)->orWhereIn('current_batch_id', $batchIds));
        }

        $items = $query->latest()->get()->map(function (StudentReallocationRequest $req) use ($user) {
            $arr = $req->toArray();
            if ($req->student) {
                $arr['student'] = TenantAccessService::sanitizeStudentForViewer($req->student, $user);
            }
            if ($user->isStudent() || $user->isOrganization()) {
                $arr['assigned_trainer'] = TenantAccessService::sanitizeTrainerForViewer($req->assignedTrainer, $user);
            } elseif ($user->isTrainer() && (int) $req->assigned_trainer_id !== (int) $user->id) {
                $arr['assigned_trainer'] = null;
                $arr['catchup_meeting_url'] = null;
            }
            if ($user->isSuperAdmin()) {
                $attCounts = Attendance::where('student_id', $req->student_id)
                    ->where('course_id', $req->course_id)
                    ->selectRaw('status, count(*) as total')
                    ->groupBy('status')
                    ->pluck('total', 'status');
                $arr['attendance_summary'] = $attCounts;
                $arr['suitable_batches'] = Batch::where('course_id', $req->course_id)
                    ->where('id', '!=', $req->current_batch_id)
                    ->whereIn('status', ['upcoming', 'active'])
                    ->get(['id', 'name', 'batch_code', 'start_date', 'end_date', 'class_days', 'start_time', 'end_time', 'timezone', 'schedule_summary']);

                $course = Course::with('trainers:id,user_code,name,expertise')->find($req->course_id);
                $arr['qualified_trainers'] = $course?->trainers ?? collect();

                $studentBatchIds = Enrollment::where('user_id', $req->student_id)
                    ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                    ->whereNotNull('batch_id')
                    ->pluck('batch_id')
                    ->unique();
                $arr['student_active_schedules'] = Batch::whereIn('id', $studentBatchIds)
                    ->whereIn('status', ['upcoming', 'active'])
                    ->get(['id', 'name', 'batch_code', 'start_date', 'end_date', 'class_days', 'start_time', 'end_time', 'timezone', 'schedule_summary']);
            }
            return $arr;
        });

        return response()->json(['reallocation_requests' => $items]);
    }

    public function storeReallocationRequest(Request $request): JsonResponse
    {
        $student = $request->user()->load(['role', 'company']);
        $data = $request->validate([
            'current_batch_id' => ['required', 'integer', 'exists:batches,id'],
            'reason' => ['required', 'string', 'max:500'],
            'missed_from_date' => ['required', 'date'],
            'missed_to_date' => ['required', 'date', 'after_or_equal:missed_from_date'],
            'request_details' => ['required', 'string', 'max:2000'],
        ]);

        $batch = Batch::with('course')->findOrFail($data['current_batch_id']);
        $enrollment = Enrollment::where('user_id', $student->id)
            ->where('batch_id', $batch->id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->first();

        if (! $enrollment) {
            return response()->json(['message' => 'You must be enrolled in the selected batch to submit a reallocation request.'], 403);
        }

        $absentDays = Attendance::where('student_id', $student->id)
            ->where('batch_id', $batch->id)
            ->where('status', 'absent')
            ->count();

        $req = StudentReallocationRequest::create([
            'company_id' => $student->company_id,
            'student_id' => $student->id,
            'current_batch_id' => $batch->id,
            'course_id' => $batch->course_id,
            'reason' => trim($data['reason']),
            'missed_from_date' => $data['missed_from_date'],
            'missed_to_date' => $data['missed_to_date'],
            'consecutive_absences' => $absentDays,
            'request_details' => trim($data['request_details']),
            'status' => 'pending',
        ]);

        TenantAccessService::notifySuperAdmins(
            'Long-Absence Reallocation Request',
            "{$student->name} ({$student->user_code}) submitted a long-absence reallocation/continuation request for {$batch->name} ({$batch->course?->title}).",
            'warning',
            '/super-admin/reallocation-requests'
        );

        $superAdmins = User::whereHas('role', fn ($q) => $q->where('name', Role::SUPER_ADMIN))->where('status', 'active')->get();
        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
        foreach ($superAdmins as $admin) {
            TenantAccessService::sendMailSafe(
                $admin->email,
                new PlatformNotificationMail(
                    mailSubject: "PCS LearnSphere — Student Reallocation Request ({$student->user_code})",
                    recipientName: $admin->name,
                    heading: 'Student Long-Absence Reallocation Request',
                    lines: [
                        "Student {$student->name} ({$student->user_code}) missed classes from {$data['missed_from_date']} to {$data['missed_to_date']} in {$batch->name}.",
                        "Reason: {$data['reason']}",
                        "Details: {$data['request_details']}",
                    ],
                    actionLabel: 'Review Request',
                    actionUrl: "{$frontendUrl}/super-admin/reallocation-requests",
                    highlightBox: "Student ID: {$student->user_code}\nCurrent Batch: {$batch->name}\nCourse: {$batch->course?->title}"
                ),
                'long_absence_requested',
                ['company_id' => $student->company_id, 'recipient_user_id' => $admin->id, 'related_type' => StudentReallocationRequest::class, 'related_id' => $req->id]
            );
        }

        AuditLogService::record('reallocation_request.created', "Student {$student->user_code} submitted long-absence reallocation request for batch {$batch->batch_code}.", $student->id, $student->company_id, StudentReallocationRequest::class, $req->id, [], $request);

        return response()->json([
            'message' => 'Your reallocation / continuation request has been submitted to PCS Super Admin.',
            'reallocation_request' => $req->load(['currentBatch:id,name,batch_code', 'course:id,title']),
        ], 201);
    }

    public function resolveReallocationRequest(Request $request, StudentReallocationRequest $reallocationRequest): JsonResponse
    {
        $admin = $request->user()->load('role');
        if (! $admin->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can authorize student reallocation or continuation arrangements.'], 403);
        }

        $data = $request->validate([
            'action' => ['required', Rule::in(['reallocate_batch', 'assign_trainer', 'reject'])],
            'target_batch_id' => ['required_if:action,reallocate_batch', 'nullable', 'integer', 'exists:batches,id'],
            'assigned_trainer_id' => ['required_if:action,assign_trainer', 'nullable', 'integer', 'exists:users,id'],
            'catchup_start_date' => ['required_if:action,assign_trainer', 'nullable', 'date'],
            'catchup_end_date' => ['required_if:action,assign_trainer', 'nullable', 'date', 'after_or_equal:catchup_start_date'],
            'catchup_days' => ['required_if:action,assign_trainer', 'nullable', 'array', 'min:1'],
            'catchup_days.*' => ['string', 'max:15'],
            'catchup_start_time' => ['required_if:action,assign_trainer', 'nullable', 'date_format:H:i'],
            'catchup_end_time' => ['required_if:action,assign_trainer', 'nullable', 'date_format:H:i'],
            'catchup_timezone' => ['nullable', 'string', 'max:64'],
            'catchup_platform' => ['nullable', Rule::in(['zoom', 'google_meet', 'teams', 'other'])],
            'catchup_meeting_url' => ['nullable', 'url', 'max:500'],
            'admin_notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $reallocationRequest->loadMissing(['student.company', 'currentBatch.trainers', 'course']);
        $student = $reallocationRequest->student;
        $targetBatch = null;
        $assignedTrainer = null;
        $catchupSchedule = null;
        $catchupSummary = null;
        $catchupTz = $data['catchup_timezone'] ?? $reallocationRequest->currentBatch?->timezone ?? 'Asia/Kolkata';

        if ($data['action'] === 'reallocate_batch') {
            $targetBatch = Batch::with('trainers')->findOrFail($data['target_batch_id']);
            if ((int) $targetBatch->course_id !== (int) $reallocationRequest->course_id) {
                return response()->json(['message' => 'Target batch must belong to the same course.'], 422);
            }
            if ((int) $targetBatch->id === (int) $reallocationRequest->current_batch_id) {
                return response()->json(['message' => 'Target batch must be different from the current batch.'], 422);
            }
            $studentConflict = BatchScheduleConflictService::findStudentConflict(
                $student->id,
                $targetBatch,
                $reallocationRequest->current_batch_id
            );
            if ($studentConflict) {
                return response()->json([
                    'message' => BatchScheduleConflictService::formatStudentConflictMessage($student, $studentConflict),
                ], 422);
            }
        }

        if ($data['action'] === 'assign_trainer') {
            $assignedTrainer = User::with('role')->findOrFail($data['assigned_trainer_id']);
            if ($assignedTrainer->role?->name !== Role::TRAINER) {
                return response()->json(['message' => 'Selected user must have the Trainer role.'], 422);
            }
            $mappedIds = CourseTrainer::where('course_id', $reallocationRequest->course_id)->pluck('trainer_id');
            if ($reallocationRequest->course?->instructor_id) {
                $mappedIds->push($reallocationRequest->course->instructor_id);
            }
            if ($mappedIds->isNotEmpty() && ! $mappedIds->contains($assignedTrainer->id)) {
                return response()->json(['message' => "Trainer {$assignedTrainer->name} is not qualified for {$reallocationRequest->course?->title}."], 422);
            }

            $normalizedDays = Batch::normalizeClassDays($data['catchup_days'] ?? []);
            if (empty($normalizedDays)) {
                return response()->json(['message' => 'Please select at least one valid catch-up class weekday (Mon–Sun).'], 422);
            }
            if ($data['catchup_end_time'] <= $data['catchup_start_time']) {
                return response()->json(['message' => 'Catch-up end time must be after the start time.'], 422);
            }

            $catchupSchedule = [
                'status' => 'active',
                'start_date' => $data['catchup_start_date'],
                'end_date' => $data['catchup_end_date'],
                'class_days' => $normalizedDays,
                'start_time' => $data['catchup_start_time'],
                'end_time' => $data['catchup_end_time'],
                'timezone' => $catchupTz,
            ];
            $catchupSummary = BatchScheduleConflictService::formatScheduleSummary(
                $normalizedDays,
                $data['catchup_start_time'],
                $data['catchup_end_time'],
                $catchupTz
            );

            // 1. Strictly prevent overlap with the student's regular current batch timing
            $regularBatch = $reallocationRequest->currentBatch;
            if ($regularBatch && BatchScheduleConflictService::batchesOverlap($regularBatch, $catchupSchedule)) {
                $regDesc = BatchScheduleConflictService::describeBatchSchedule($regularBatch);
                return response()->json([
                    'message' => "Catch-up class timing overlaps with the student's regular batch schedule ({$regularBatch->name} · {$regDesc}). Please select a different timing so both regular and catch-up classes do not clash.",
                ], 422);
            }

            // 2. Prevent overlap with any other active batch the student is enrolled in
            $otherStudentBatch = BatchScheduleConflictService::findStudentConflict(
                $student->id,
                $catchupSchedule,
                $reallocationRequest->current_batch_id
            );
            if ($otherStudentBatch) {
                $desc = BatchScheduleConflictService::describeBatchSchedule($otherStudentBatch);
                return response()->json([
                    'message' => "Catch-up class timing overlaps with another active batch for {$student->name} ({$otherStudentBatch->name} · {$desc}). Please select a different timing.",
                ], 422);
            }

            // 3. Prevent overlap with any existing catch-up session already assigned to the student
            $studentCatchupConflict = BatchScheduleConflictService::findStudentCatchupConflict(
                $student->id,
                $catchupSchedule,
                $reallocationRequest->id
            );
            if ($studentCatchupConflict) {
                $desc = $studentCatchupConflict->catchup_schedule_summary ?: 'existing catch-up session';
                return response()->json([
                    'message' => "Catch-up class timing overlaps with an already assigned catch-up schedule for {$student->name} ({$desc}). Please select a different timing.",
                ], 422);
            }

            // 4. Prevent overlap with selected trainer's active batches
            $trainerBatchConflict = BatchScheduleConflictService::findTrainerConflict(
                $assignedTrainer->id,
                $catchupSchedule
            );
            if ($trainerBatchConflict) {
                $desc = BatchScheduleConflictService::describeBatchSchedule($trainerBatchConflict);
                return response()->json([
                    'message' => "Trainer {$assignedTrainer->name} already has a batch at this time ({$trainerBatchConflict->name} · {$desc}). Please choose a different trainer or timing.",
                ], 422);
            }

            // 5. Prevent overlap with selected trainer's other active catch-up classes
            $trainerCatchupConflict = BatchScheduleConflictService::findTrainerCatchupConflict(
                $assignedTrainer->id,
                $catchupSchedule,
                $reallocationRequest->id
            );
            if ($trainerCatchupConflict) {
                $desc = $trainerCatchupConflict->catchup_schedule_summary ?: 'existing catch-up session';
                return response()->json([
                    'message' => "Trainer {$assignedTrainer->name} already has another catch-up class at this time ({$desc}). Please choose a different trainer or timing.",
                ], 422);
            }
        }

        DB::transaction(function () use ($data, $reallocationRequest, $admin, $student, $targetBatch, $assignedTrainer, $catchupSchedule, $catchupSummary, $catchupTz) {
            if ($data['action'] === 'reallocate_batch' && $targetBatch) {
                // Move enrollment to target batch while preserving all previous attendance, completed lessons, marks, and learning history
                $enrollment = Enrollment::where('user_id', $student->id)
                    ->where('course_id', $reallocationRequest->course_id)
                    ->first();
                if ($enrollment) {
                    $enrollment->update([
                        'batch_id' => $targetBatch->id,
                        'reviewed_by' => $admin->id,
                        'reviewed_at' => now(),
                    ]);
                }
                $targetBatch->participatingCompanies()->syncWithoutDetaching([$student->company_id]);
                $reallocationRequest->update([
                    'status' => 'reallocated',
                    'target_batch_id' => $targetBatch->id,
                    'reviewed_by' => $admin->id,
                    'reviewed_at' => now(),
                    'admin_notes' => $data['admin_notes'] ?? null,
                ]);
            } elseif ($data['action'] === 'assign_trainer' && $assignedTrainer && $catchupSchedule) {
                $noteLines = ["Catch-up schedule: {$catchupSummary} ({$catchupSchedule['start_date']} to {$catchupSchedule['end_date']})"];
                if (! empty($data['admin_notes'])) {
                    $noteLines[] = trim($data['admin_notes']);
                }

                TrainerAssignment::create([
                    'company_id' => $student->company_id,
                    'trainer_company_id' => $assignedTrainer->company_id,
                    'trainer_id' => $assignedTrainer->id,
                    'course_id' => $reallocationRequest->course_id,
                    'batch_id' => $reallocationRequest->current_batch_id,
                    'assigned_by' => $admin->id,
                    'start_date' => $catchupSchedule['start_date'],
                    'end_date' => $catchupSchedule['end_date'],
                    'class_days' => $catchupSchedule['class_days'],
                    'start_time' => $catchupSchedule['start_time'],
                    'end_time' => $catchupSchedule['end_time'],
                    'timezone' => $catchupTz,
                    'platform' => $data['catchup_platform'] ?? null,
                    'meeting_url' => $data['catchup_meeting_url'] ?? null,
                    'schedule_summary' => $catchupSummary,
                    'schedule_notes' => "Continuation / catch-up support for {$student->user_code} | " . implode(' | ', $noteLines),
                    'status' => 'active',
                ]);
                $reallocationRequest->update([
                    'status' => 'continuation_assigned',
                    'assigned_trainer_id' => $assignedTrainer->id,
                    'catchup_start_date' => $catchupSchedule['start_date'],
                    'catchup_end_date' => $catchupSchedule['end_date'],
                    'catchup_days' => $catchupSchedule['class_days'],
                    'catchup_start_time' => $catchupSchedule['start_time'],
                    'catchup_end_time' => $catchupSchedule['end_time'],
                    'catchup_timezone' => $catchupTz,
                    'catchup_platform' => $data['catchup_platform'] ?? null,
                    'catchup_meeting_url' => $data['catchup_meeting_url'] ?? null,
                    'catchup_schedule_summary' => $catchupSummary,
                    'reviewed_by' => $admin->id,
                    'reviewed_at' => now(),
                    'admin_notes' => $data['admin_notes'] ?? null,
                ]);
            } else {
                $reallocationRequest->update([
                    'status' => 'rejected',
                    'reviewed_by' => $admin->id,
                    'reviewed_at' => now(),
                    'admin_notes' => $data['admin_notes'] ?? null,
                ]);
            }
        });

        $adminNoteSuffix = ! empty(trim((string) ($data['admin_notes'] ?? '')))
            ? ' Decision Note: ' . trim($data['admin_notes'])
            : '';

        $summaryMsg = match ($data['action']) {
            'reallocate_batch' => "Your reallocation request was approved. You have been moved to batch {$targetBatch->name} ({$targetBatch->batch_code}) with your previous learning history preserved." . $adminNoteSuffix,
            'assign_trainer' => "Continuation trainer {$assignedTrainer->name} ({$assignedTrainer->user_code}) has been assigned for your missed-class catch-up on {$catchupSummary} ({$catchupSchedule['start_date']} to {$catchupSchedule['end_date']}). Your regular batch ({$reallocationRequest->currentBatch?->name}) continues as scheduled." . (! empty($data['catchup_meeting_url']) ? " Meeting Link: {$data['catchup_meeting_url']}." : '') . $adminNoteSuffix,
            default => "Your reallocation request was reviewed and declined." . $adminNoteSuffix,
        };

        // Notify Student
        TenantAccessService::notify($student->id, 'Reallocation Request Update', $summaryMsg, $data['action'] === 'reject' ? 'warning' : 'success', '/student/batches', $student->company_id, true);

        // Notify Organization Admin if Organization Student
        if ($student->company?->company_type === 'organization') {
            User::where('company_id', $student->company_id)
                ->whereHas('role', fn ($q) => $q->where('name', Role::ORGANIZATION))
                ->where('status', 'active')
                ->get()
                ->each(fn (User $orgAdmin) => TenantAccessService::notify(
                    $orgAdmin->id,
                    'Student Reallocation Update',
                    "PCS Super Admin processed a reallocation request for {$student->name} ({$student->user_code}): {$summaryMsg}",
                    'info',
                    '/organization/students',
                    $student->company_id,
                    true
                ));
        }

        // Notify affected Trainers
        if ($assignedTrainer) {
            TenantAccessService::notify(
                $assignedTrainer->id,
                'Student Continuation Assignment',
                "PCS Super Admin assigned you to conduct catch-up classes for {$student->name} ({$student->user_code}) in {$reallocationRequest->course?->title}. Schedule: {$catchupSummary} ({$catchupSchedule['start_date']} to {$catchupSchedule['end_date']})." . (! empty($data['catchup_meeting_url']) ? " Meeting Link: {$data['catchup_meeting_url']}." : '') . $adminNoteSuffix,
                'info',
                '/trainer/batches',
                $assignedTrainer->company_id,
                true
            );
        }
        if ($targetBatch) {
            foreach ($targetBatch->trainers as $t) {
                TenantAccessService::notify(
                    $t->id,
                    'Student Reallocated to Your Batch',
                    "{$student->name} ({$student->user_code}) was reallocated to {$targetBatch->name} ({$targetBatch->batch_code})." . $adminNoteSuffix,
                    'info',
                    "/trainer/batches/{$targetBatch->id}",
                    $t->company_id,
                    false
                );
            }
        }
        if ($reallocationRequest->currentBatch) {
            foreach ($reallocationRequest->currentBatch->trainers as $oldTrainer) {
                if ($assignedTrainer && (int) $oldTrainer->id === (int) $assignedTrainer->id) {
                    continue;
                }
                $oldTrainerMsg = $data['action'] === 'reallocate_batch'
                    ? "{$student->name} ({$student->user_code}) has been moved out of {$reallocationRequest->currentBatch->name} to {$targetBatch->name} ({$targetBatch->batch_code})." . $adminNoteSuffix
                    : ($data['action'] === 'assign_trainer'
                        ? "{$student->name} ({$student->user_code}) will continue regular classes in {$reallocationRequest->currentBatch->name}, with separate catch-up classes assigned on {$catchupSummary} ({$catchupSchedule['start_date']} to {$catchupSchedule['end_date']})." . $adminNoteSuffix
                        : null);
                if ($oldTrainerMsg) {
                    TenantAccessService::notify(
                        $oldTrainer->id,
                        'Student Schedule Update',
                        $oldTrainerMsg,
                        'info',
                        "/trainer/batches/{$reallocationRequest->currentBatch->id}",
                        $oldTrainer->company_id,
                        false
                    );
                }
            }
        }

        AuditLogService::record('reallocation_request.resolved', "Resolved reallocation request #{$reallocationRequest->id} with action {$data['action']}." . ($catchupSummary ? " Catch-up: {$catchupSummary}." : ''), $admin->id, $student->company_id, StudentReallocationRequest::class, $reallocationRequest->id, ['action' => $data['action'], 'catchup_schedule' => $catchupSummary], $request);

        return response()->json([
            'message' => $summaryMsg,
            'reallocation_request' => $reallocationRequest->fresh(['student:id,user_code,name', 'currentBatch:id,name,batch_code,class_days,start_time,end_time,timezone,schedule_summary', 'targetBatch:id,name,batch_code,class_days,start_time,end_time,timezone,schedule_summary', 'assignedTrainer:id,user_code,name', 'course:id,title']),
        ]);
    }
}
