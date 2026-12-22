<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Batch;
use App\Models\CourseDiscussion;
use App\Models\LiveClass;
use App\Models\MeetingLinkJob;
use App\Models\ScheduleChangeLog;
use App\Services\ChatbotScheduleAnalyzerService;
use App\Services\ChatPiiProtectionService;
use App\Services\MeetingScheduleService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;

class MeetingScheduleController extends Controller
{
    public function index(Request $request, Batch $batch): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! TenantAccessService::canAccessBatch($user, $batch)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        MeetingScheduleService::extendMissingFutureSessions($batch);
        MeetingScheduleService::reconcileIfDue();

        $liveClasses = LiveClass::with(['trainer:id,user_code,name', 'replacementTrainer:id,user_code,name', 'lesson:id,title,day_number'])
            ->where('batch_id', $batch->id)
            ->orderBy('scheduled_at')
            ->get()
            ->map(function (LiveClass $lc) use ($user) {
                $arr = $lc->toArray();
                $access = $lc->accessState();
                $arr['access_state'] = $access;
                $arr['meeting_status'] = $access['meeting_status'];
                if (! $user->isSuperAdmin() && ! $access['can_join']) {
                    $arr['meeting_url'] = null;
                }
                return $arr;
            });

        $logs = $user->isStudent()
            ? collect()
            : ScheduleChangeLog::with(['trainer:id,user_code,name', 'changer:id,user_code,name', 'liveClass:id,title,class_date,meeting_status'])
                ->where('batch_id', $batch->id)
                ->latest('modified_at')
                ->get();

        $pendingJobsCount = $user->isSuperAdmin()
            ? MeetingLinkJob::where('batch_id', $batch->id)->where('status', MeetingLinkJob::STATUS_PENDING)->count()
            : null;

        return response()->json([
            'batch_id' => $batch->id,
            'timezone' => $batch->timezone ?: MeetingScheduleService::DEFAULT_TIMEZONE,
            'live_classes' => $liveClasses,
            'schedule_change_logs' => $logs,
            'pending_jobs_count' => $pendingJobsCount,
        ]);
    }

    public function logs(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $batchId = $request->integer('batch_id') ?: null;

        $logs = ScheduleChangeLog::with([
            'batch:id,name,batch_code,course_id',
            'trainer:id,user_code,name',
            'changer:id,user_code,name',
            'liveClass:id,title,class_date,status,meeting_status,scheduled_at,end_time,activate_at,deactivate_at',
        ])
            ->when($batchId, fn ($q) => $q->where('batch_id', $batchId))
            ->latest('modified_at')
            ->take(200)
            ->get();

        return response()->json(['schedule_change_logs' => $logs]);
    }

    public function superAdminUpdate(Request $request, LiveClass $liveClass): JsonResponse
    {
        $admin = $request->user()->load('role');
        if (! $admin->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can manage schedule overrides.'], 403);
        }

        $data = $request->validate([
            'action' => ['required', Rule::in(['reschedule', 'cancel', 'restore'])],
            'class_date' => ['nullable', 'date'],
            'start_time' => ['nullable', 'string', 'max:10'],
            'end_time' => ['nullable', 'string', 'max:10'],
            'scheduled_at' => ['nullable', 'date'],
            'end_at' => ['nullable', 'date'],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $tz = $liveClass->timezone ?: $liveClass->batch?->timezone ?: MeetingScheduleService::DEFAULT_TIMEZONE;
        $liveClass->loadMissing('batch');

        if ($data['action'] === 'cancel') {
            if (
                $liveClass->status === 'cancelled'
                && $liveClass->meeting_status === LiveClass::MEETING_STATUS_CANCELLED
            ) {
                return response()->json([
                    'message' => 'Class session is already cancelled.',
                    'live_class' => $liveClass->fresh(),
                    'changed' => false,
                ]);
            }

            $updated = MeetingScheduleService::applyCancellation(
                $liveClass,
                $admin,
                'super_admin_override',
                'super_admin',
                $data['reason'] ?? 'Cancelled by Super Admin',
                null,
                $liveClass->trainer_id
            );

            if ($updated->batch) {
                $dateLabel = $updated->class_date?->format('d M Y')
                    ?? $updated->scheduled_at?->copy()->timezone($tz)->format('d M Y');
                $timeLabel = $updated->scheduled_at && $updated->end_time
                    ? ($updated->scheduled_at->copy()->timezone($tz)->format('h:i A') . ' - ' . $updated->end_time->copy()->timezone($tz)->format('h:i A'))
                    : '';
                $reasonText = $updated->cancellation_reason ? " Reason: {$updated->cancellation_reason}." : '';

                MeetingScheduleService::notifyBatchScheduleParticipants(
                    $updated->batch,
                    $updated,
                    'class_cancelled',
                    'Class Session Cancelled',
                    "The class session for {$updated->batch->name} scheduled on {$dateLabel}" . ($timeLabel ? " ({$timeLabel} {$tz})" : '') . " has been cancelled.{$reasonText}",
                    [
                        'highlight_box' => "Batch: {$updated->batch->name}\nDate: {$dateLabel}\nTime: {$timeLabel} ({$tz})\nStatus: Cancelled{$reasonText}",
                    ]
                );
            }

            return response()->json([
                'message' => 'Class session cancelled and meeting link disabled.',
                'live_class' => $updated,
                'changed' => true,
            ]);
        }

        if ($data['action'] === 'restore') {
            $origStart = $liveClass->original_scheduled_at ?? $liveClass->scheduled_at;
            $origEnd = $liveClass->original_end_time ?? $liveClass->end_time;
            if (! $origStart || ! $origEnd) {
                return response()->json(['message' => 'Original schedule timestamps are unavailable for restore.'], 422);
            }

            if (
                $liveClass->status === 'scheduled'
                && ! $liveClass->is_one_day_override
                && $liveClass->scheduled_at?->eq($origStart)
                && $liveClass->end_time?->eq($origEnd)
            ) {
                return response()->json([
                    'message' => 'Schedule is already at its original batch timing.',
                    'live_class' => $liveClass->fresh(),
                    'changed' => false,
                ]);
            }

            $updated = MeetingScheduleService::applyOneDayReschedule(
                $liveClass,
                $origStart->copy()->utc(),
                $origEnd->copy()->utc(),
                $admin,
                'super_admin_override',
                'super_admin',
                null,
                $data['reason'] ?? 'Schedule restored by Super Admin',
                $liveClass->trainer_id
            );
            $updated->update(['status' => 'scheduled', 'is_one_day_override' => false]);
            MeetingScheduleService::upsertSessionJobs($updated->fresh());
            $restored = $updated->fresh(['batch']);

            if ($restored->batch) {
                $dateLabel = $restored->scheduled_at->copy()->timezone($tz)->format('d M Y');
                $startLabel = $restored->scheduled_at->copy()->timezone($tz)->format('h:i A');
                $endLabel = $restored->end_time->copy()->timezone($tz)->format('h:i A');
                $linkInfo = $restored->meeting_url ? " Meeting Link: {$restored->meeting_url}" : '';

                MeetingScheduleService::notifyBatchScheduleParticipants(
                    $restored->batch,
                    $restored,
                    'class_restored',
                    'Class Schedule Restored',
                    "The class schedule for {$restored->batch->name} has been restored to {$dateLabel}, {$startLabel} - {$endLabel} ({$tz}).{$linkInfo}",
                    [
                        'highlight_box' => "Batch: {$restored->batch->name}\nDate: {$dateLabel}\nTime: {$startLabel} - {$endLabel} ({$tz})" . ($restored->meeting_url ? "\nMeeting Link: {$restored->meeting_url}" : ''),
                    ]
                );
            }

            return response()->json([
                'message' => 'Schedule restored to original batch timing.',
                'live_class' => $restored,
                'changed' => true,
            ]);
        }

        // Reschedule
        if (! empty($data['scheduled_at'])) {
            $startUtc = Carbon::parse($data['scheduled_at'], $tz)->utc();
            $endUtc = ! empty($data['end_at'])
                ? Carbon::parse($data['end_at'], $tz)->utc()
                : $startUtc->copy()->addMinutes((int) ($liveClass->duration_minutes ?? 60));
            $targetDateStr = $startUtc->copy()->timezone($tz)->toDateString();
        } elseif (! empty($data['start_time']) && ! empty($data['end_time'])) {
            $targetDateStr = $data['class_date']
                ?? $liveClass->class_date?->toDateString()
                ?? $liveClass->scheduled_at->copy()->timezone($tz)->toDateString();
            [$startUtc, $endUtc] = MeetingScheduleService::buildUtcBounds($targetDateStr, $data['start_time'], $data['end_time'], $tz);
        } else {
            return response()->json(['message' => 'Provide either scheduled_at or start_time and end_time to reschedule.'], 422);
        }

        if ($endUtc->lte($startUtc)) {
            return response()->json(['message' => 'End time must be after start time.'], 422);
        }

        $result = MeetingScheduleService::moveSessionToDate(
            $liveClass,
            $startUtc,
            $endUtc,
            $admin,
            'super_admin',
            $data['reason'] ?? 'Updated by Super Admin',
            $targetDateStr
        );

        $updatedSession = $result['session']->fresh(['batch']);

        if ($result['changed'] && $updatedSession->batch) {
            $dateLabel = $updatedSession->scheduled_at->copy()->timezone($tz)->format('d M Y');
            $startLabel = $updatedSession->scheduled_at->copy()->timezone($tz)->format('h:i A');
            $endLabel = $updatedSession->end_time->copy()->timezone($tz)->format('h:i A');
            $actLabel = $updatedSession->activate_at?->copy()->timezone($tz)->format('h:i A');
            $deactLabel = $updatedSession->deactivate_at?->copy()->timezone($tz)->format('h:i A');
            $linkInfo = $updatedSession->meeting_url ? " Meeting Link: {$updatedSession->meeting_url}" : '';

            MeetingScheduleService::notifyBatchScheduleParticipants(
                $updatedSession->batch,
                $updatedSession,
                'class_rescheduled',
                'Class Session Rescheduled',
                "Class for {$updatedSession->batch->name} has been rescheduled to {$dateLabel}, {$startLabel} - {$endLabel} ({$tz})." . ($actLabel && $deactLabel ? " Link active {$actLabel} - {$deactLabel}." : '') . $linkInfo,
                [
                    'highlight_box' => "Batch: {$updatedSession->batch->name}\nUpdated Date: {$dateLabel}\nUpdated Time: {$startLabel} - {$endLabel} ({$tz})" . ($updatedSession->meeting_url ? "\nMeeting Link: {$updatedSession->meeting_url}" : ''),
                ]
            );
        }

        return response()->json([
            'message' => $result['changed']
                ? 'Class schedule updated and activation/deactivation times recalculated.'
                : 'No schedule changes were detected.',
            'live_class' => $updatedSession,
            'original_live_class' => $result['moved'] ? $result['original_session'] : null,
            'moved' => $result['moved'],
            'changed' => $result['changed'],
        ]);
    }

    public function chatbot(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $data = $request->validate([
            'message' => ['required', 'string', 'max:2000'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'discussion_id' => ['nullable', 'integer', 'exists:course_discussions,id'],
        ]);

        if (ChatPiiProtectionService::isRestrictedForUser($user) && ChatPiiProtectionService::containsPersonalInformation($data['message'])) {
            Log::info('Chat PII restriction blocked a chatbot message.', [
                'context' => 'chatbot_schedule',
                'user_id' => $user->id,
                'role' => $user->role?->name,
                'batch_id' => $data['batch_id'] ?? null,
                'discussion_id' => $data['discussion_id'] ?? null,
            ]);

            return response()->json([
                'handled' => true,
                'schedule_updated' => false,
                'needs_clarification' => false,
                'status_code' => 422,
                'code' => ChatPiiProtectionService::ERROR_CODE,
                'message' => ChatPiiProtectionService::RESTRICTION_MESSAGE,
                'reply' => ChatPiiProtectionService::RESTRICTION_MESSAGE,
            ], 422);
        }

        $batch = ! empty($data['batch_id']) ? Batch::find($data['batch_id']) : null;
        $discussion = ! empty($data['discussion_id']) ? CourseDiscussion::find($data['discussion_id']) : null;
        if ($discussion && ! $batch && $discussion->batch_id) {
            $batch = Batch::find($discussion->batch_id);
        }

        $result = ChatbotScheduleAnalyzerService::handleMessage($user, $data['message'], $batch, $discussion, false);

        return response()->json($result, $result['status_code'] ?? 200);
    }
}
