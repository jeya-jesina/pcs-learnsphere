<?php

namespace App\Services;

use App\Models\Batch;
use App\Models\ChatbotScheduleContext;
use App\Models\CourseDiscussion;
use App\Models\LiveClass;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

class ChatbotScheduleAnalyzerService
{
    public const DEFAULT_TIMEZONE = 'Asia/Kolkata';

    /**
     * Analyze and optionally execute a trainer's natural-language schedule message.
     *
     * @return array{
     *   handled: bool,
     *   schedule_updated: bool,
     *   needs_clarification: bool,
     *   status_code: int,
     *   reply: string|null,
     *   intent?: string|null,
     *   live_class?: array|null,
     *   parsed?: array
     * }
     */
    public static function handleMessage(
        User $user,
        string $message,
        ?Batch $scopedBatch = null,
        ?CourseDiscussion $discussion = null,
        bool $fromGroupChat = false
    ): array {
        $trimmed = trim($message);
        if ($trimmed === '') {
            return self::unhandled();
        }

        // Only authenticated trainers may modify schedules via the chatbot.
        if (! $user->isTrainer()) {
            if ($fromGroupChat) {
                return self::unhandled();
            }

            return [
                'handled' => true,
                'schedule_updated' => false,
                'needs_clarification' => false,
                'status_code' => 403,
                'reply' => 'Only authenticated trainers can modify their assigned batch schedules through the chatbot.',
            ];
        }

        if ($scopedBatch && ! TenantAccessService::canManageBatch($user, $scopedBatch)) {
            return [
                'handled' => true,
                'schedule_updated' => false,
                'needs_clarification' => false,
                'status_code' => 403,
                'reply' => 'Forbidden: you are not assigned to this batch and cannot modify its schedule.',
            ];
        }

        // Check if there is an active multi-turn clarification context waiting for this trainer.
        $pendingContext = self::findPendingContext($user, $scopedBatch, $discussion);

        if ($pendingContext) {
            if (self::looksLikeCancelPrompt($trimmed)) {
                $pendingContext->update(['status' => ChatbotScheduleContext::STATUS_CANCELLED]);
                return self::clarificationReply('Cancelled the pending schedule update. Your existing schedule remains unchanged.', false);
            }

            // If user sent a brand new complete schedule instruction, supersede the old context.
            if (! self::looksLikeFreshScheduleCommand($trimmed)) {
                return self::continueContext($user, $pendingContext, $trimmed, $scopedBatch);
            }

            $pendingContext->update(['status' => ChatbotScheduleContext::STATUS_CANCELLED]);
        }

        // In group chat, ignore normal discussion messages that are not schedule-change instructions.
        if ($fromGroupChat && ! self::looksLikeScheduleIntent($trimmed)) {
            return self::unhandled();
        }

        return self::processFreshMessage($user, $trimmed, $scopedBatch, $discussion, $fromGroupChat);
    }

    private static function processFreshMessage(
        User $user,
        string $message,
        ?Batch $scopedBatch,
        ?CourseDiscussion $discussion,
        bool $fromGroupChat
    ): array {
        $lower = strtolower($message);

        // Reject / clarify uncertain or hedged messages without making automatic changes.
        if (self::isUncertainMessage($lower)) {
            return self::clarificationReply(
                'Your message sounds tentative, so I have not made any schedule changes. Please confirm the exact date, new start time, and end time (or state clearly if the class is cancelled).'
            );
        }

        $intent = self::detectIntent($lower);
        if (! $intent) {
            if ($fromGroupChat) {
                return self::unhandled();
            }

            return self::clarificationReply(
                'I could not determine a clear schedule instruction. You can tell me things like: "Today my class is at 1 PM instead of 10 AM", "I am on leave today", "Today\'s class is postponed to 3 PM", or "Schedule a special class tomorrow from 4 PM to 5 PM".'
            );
        }

        // Check for ambiguous "next week" without a specific weekday or date.
        if (self::hasAmbiguousNextWeek($lower)) {
            return self::clarificationReply(
                'You mentioned "next week" without a specific day. Which day next week would you like to update (for example, "next week Monday" or a specific date)?'
            );
        }

        // Resolve trainer's assigned batch.
        [$batch, $batchCandidates] = self::resolveBatch($user, $message, $scopedBatch);
        if (! $batch) {
            if ($batchCandidates->isEmpty()) {
                return [
                    'handled' => true,
                    'schedule_updated' => false,
                    'needs_clarification' => false,
                    'status_code' => 422,
                    'reply' => 'No active assigned batch was found for your trainer account.',
                ];
            }

            // Try narrowing multiple batches by original time if mentioned (e.g. "instead of 10 AM").
            $timeInfo = self::extractTimes($message);
            if (! empty($timeInfo['original_time'])) {
                $matchedByTime = $batchCandidates->filter(
                    fn (Batch $b) => self::normalizeTime($b->start_time) === $timeInfo['original_time']
                )->values();
                if ($matchedByTime->count() === 1) {
                    $batch = $matchedByTime->first();
                }
            }

            if (! $batch) {
                $names = $batchCandidates->map(fn (Batch $b) => "{$b->name} ({$b->batch_code})")->implode(', ');
                self::savePendingContext($user, null, $discussion, $intent, 'batch', [
                    'original_message' => $message,
                ]);

                return self::clarificationReply(
                    "You are assigned to multiple batches: {$names}. Which batch should I update?"
                );
            }
        }

        $tz = $batch->timezone ?: self::DEFAULT_TIMEZONE;
        $nowLocal = Carbon::now($tz);

        // Parse date(s) in Asia/Kolkata.
        $dates = self::extractDates($message, $tz);
        if (empty($dates)) {
            self::savePendingContext($user, $batch, $discussion, $intent, 'date', [
                'original_message' => $message,
            ]);

            return self::clarificationReply(
                "Which date's class in batch {$batch->name} would you like to update (for example: today, tomorrow, Monday, or YYYY-MM-DD)?"
            );
        }

        $originalDateStr = $dates[0];
        $newDateStr = $dates[1] ?? $dates[0];

        if ($originalDateStr < $nowLocal->toDateString() || $newDateStr < $nowLocal->toDateString()) {
            return [
                'handled' => true,
                'schedule_updated' => false,
                'needs_clarification' => false,
                'status_code' => 422,
                'reply' => 'Cannot modify or schedule classes for a past date. Please specify today or a future date.',
            ];
        }

        return self::executeOrClarify($user, $batch, $discussion, $intent, $originalDateStr, $newDateStr, $message);
    }

    private static function continueContext(
        User $user,
        ChatbotScheduleContext $context,
        string $replyMessage,
        ?Batch $scopedBatch
    ): array {
        $payload = $context->parsed_payload ?? [];
        $batch = $scopedBatch ?? ($context->batch_id ? Batch::find($context->batch_id) : null);
        $discussion = $context->discussion_id ? CourseDiscussion::find($context->discussion_id) : null;
        $combinedMessage = trim(($payload['original_message'] ?? '') . ' | ' . $replyMessage);

        if ($context->pending_field === 'batch') {
            $candidates = self::trainerBatches($user);
            $matched = self::matchBatchInText($candidates, $replyMessage);
            if (! $matched) {
                $names = $candidates->map(fn (Batch $b) => "{$b->name} ({$b->batch_code})")->implode(', ');
                return self::clarificationReply("Please specify one of your assigned batches: {$names}.");
            }
            $context->update(['status' => ChatbotScheduleContext::STATUS_RESOLVED, 'batch_id' => $matched->id]);
            return self::processFreshMessage($user, $combinedMessage, $matched, $discussion, false);
        }

        if ($context->pending_field === 'date') {
            if (! $batch) {
                $context->update(['status' => ChatbotScheduleContext::STATUS_CANCELLED]);
                return self::clarificationReply('Please specify the batch and date again.');
            }
            $tz = $batch->timezone ?: self::DEFAULT_TIMEZONE;
            $dates = self::extractDates($replyMessage, $tz);
            if (empty($dates)) {
                return self::clarificationReply('I still could not understand the date. Please reply with a date like "today", "tomorrow", "Monday", or "2026-12-10".');
            }
            $context->update(['status' => ChatbotScheduleContext::STATUS_RESOLVED]);
            return self::executeOrClarify($user, $batch, $discussion, $context->intent, $dates[0], $dates[1] ?? $dates[0], $combinedMessage);
        }

        if ($context->pending_field === 'end_time') {
            if (! $batch) {
                $context->update(['status' => ChatbotScheduleContext::STATUS_CANCELLED]);
                return self::clarificationReply('Batch context expired. Please repeat your schedule request.');
            }

            $tz = $batch->timezone ?: self::DEFAULT_TIMEZONE;
            $newDateStr = $payload['new_date'];
            $newStartTime = $payload['new_start_time'];
            $endTime = self::extractEndTimeFromFollowup($replyMessage, $newStartTime, $newDateStr, $tz);

            if (! $endTime) {
                return self::clarificationReply(
                    "Please provide a valid end time after {$newStartTime} (for example, \"4:00 PM\" or \"1 hour\")."
                );
            }

            $startLocal = Carbon::parse("{$newDateStr} {$newStartTime}", $tz);
            $endLocal = Carbon::parse("{$newDateStr} {$endTime}", $tz);
            if ($endLocal->lte($startLocal)) {
                return self::clarificationReply(
                    "The end time ({$endTime}) must be after the start time ({$newStartTime}). Please specify a valid end time."
                );
            }

            $context->update(['status' => ChatbotScheduleContext::STATUS_RESOLVED]);

            return self::commitScheduleChange(
                $user,
                $batch,
                $context->intent,
                $payload['original_date'],
                $newDateStr,
                $newStartTime,
                $endTime,
                $combinedMessage
            );
        }

        if ($context->pending_field === 'confirm_special_class') {
            $lower = strtolower($replyMessage);
            if (preg_match('/\b(no|cancel|nevermind|don\'?t)\b/', $lower)) {
                $context->update(['status' => ChatbotScheduleContext::STATUS_CANCELLED]);
                return self::clarificationReply('Okay, no special class was scheduled.', false);
            }

            if (! $batch) {
                $context->update(['status' => ChatbotScheduleContext::STATUS_CANCELLED]);
                return self::clarificationReply('Batch context expired. Please repeat your special class request.');
            }

            $tz = $batch->timezone ?: self::DEFAULT_TIMEZONE;
            $newDateStr = $payload['new_date'];
            $startTime = $payload['new_start_time'] ?? null;
            $endTime = $payload['new_end_time'] ?? null;

            $timeInfo = self::extractTimes($replyMessage);
            $startTime = $startTime ?: $timeInfo['new_start_time'];
            $endTime = $endTime ?: $timeInfo['new_end_time'] ?: ($startTime ? self::extractEndTimeFromFollowup($replyMessage, $startTime, $newDateStr, $tz) : null);

            if (! $startTime || ! $endTime) {
                $context->update([
                    'intent' => 'special_class',
                    'pending_field' => 'end_time',
                    'parsed_payload' => [
                        ...$payload,
                        'new_start_time' => $startTime ?: ($batch->start_time ?: '10:00'),
                    ],
                ]);
                return self::clarificationReply('Please provide both the start and end time for the special class (for example, "1 PM to 2 PM").');
            }

            $context->update(['status' => ChatbotScheduleContext::STATUS_RESOLVED]);

            return self::commitScheduleChange(
                $user,
                $batch,
                'special_class',
                $payload['original_date'],
                $newDateStr,
                $startTime,
                $endTime,
                $combinedMessage
            );
        }

        return self::clarificationReply('Could you please clarify your schedule request with the date and times?');
    }

    private static function executeOrClarify(
        User $user,
        Batch $batch,
        ?CourseDiscussion $discussion,
        string $intent,
        string $originalDateStr,
        string $newDateStr,
        string $message
    ): array {
        $tz = $batch->timezone ?: self::DEFAULT_TIMEZONE;

        if (in_array($intent, ['leave', 'cancel'], true)) {
            $session = MeetingScheduleService::getOrCreateSessionForDate($batch, $originalDateStr);
            if (! $session) {
                return [
                    'handled' => true,
                    'schedule_updated' => false,
                    'needs_clarification' => false,
                    'status_code' => 200,
                    'intent' => $intent,
                    'reply' => "No regular class is scheduled on {$originalDateStr} for batch {$batch->name}, so no meeting link will be activated.",
                ];
            }

            $updated = MeetingScheduleService::applyCancellation(
                $session,
                $user,
                $intent === 'leave' ? 'leave' : 'cancelled',
                'chatbot',
                $intent === 'leave' ? 'Trainer on leave (via chatbot)' : 'Class cancelled by trainer (via chatbot)',
                $message,
                $user->id
            );

            self::notifyBatchParticipants(
                $batch,
                $updated,
                'Class Cancelled',
                "Class for {$batch->name} on " . Carbon::parse($originalDateStr, $tz)->format('d M Y') . " has been cancelled ({$updated->cancellation_reason}). Future regular classes remain unchanged."
            );

            $dateFormatted = Carbon::parse($originalDateStr, $tz)->format('d M Y');

            return [
                'handled' => true,
                'schedule_updated' => true,
                'needs_clarification' => false,
                'status_code' => 200,
                'intent' => $intent,
                'reply' => "Got it. Today's/selected class on {$dateFormatted} for batch {$batch->name} has been marked as Cancelled. The meeting link will not be activated for this session, and all upcoming regular classes remain unchanged.",
                'live_class' => self::formatSessionSummary($updated, $tz),
            ];
        }

        $timeInfo = self::extractTimes($message);
        $newStartTime = $timeInfo['new_start_time'];
        $newEndTime = $timeInfo['new_end_time'];

        if (! $newStartTime) {
            self::savePendingContext($user, $batch, $discussion, $intent, 'end_time', [
                'original_date' => $originalDateStr,
                'new_date' => $newDateStr,
                'new_start_time' => null,
                'original_message' => $message,
            ]);

            return self::clarificationReply(
                "Please specify the new class start and end time for {$newDateStr} (for example, \"3:00 PM to 4:00 PM\")."
            );
        }

        // Check if this is a non-class day when NOT explicitly requesting a special class.
        if ($intent !== 'special_class') {
            $existingSession = MeetingScheduleService::getOrCreateSessionForDate($batch, $originalDateStr);
            if (! $existingSession) {
                self::savePendingContext($user, $batch, $discussion, 'special_class', 'confirm_special_class', [
                    'original_date' => $originalDateStr,
                    'new_date' => $newDateStr,
                    'new_start_time' => $newStartTime,
                    'new_end_time' => $newEndTime,
                    'original_message' => $message,
                ]);

                $dayName = Carbon::parse($originalDateStr, $tz)->format('l, d M Y');

                return self::clarificationReply(
                    "There is no regular class scheduled on {$dayName} for batch {$batch->name}. Would you like to schedule a special class on {$dayName} starting at " . self::formatTimeLabel($newStartTime) . '? Please reply "Yes" (and include the end time if not provided).'
                );
            }
        }

        // Example 1 vs Example 3:
        // If "instead of <original>" is explicitly stated (e.g., "Today my class is at 1 PM instead of 10 AM"),
        // preserve the existing session duration automatically.
        // If postponed/rescheduled without an end time (e.g., "Today's class is postponed to 3 PM"),
        // ask for the new end time before updating.
        if (! $newEndTime) {
            if ($timeInfo['has_instead_of'] && $intent !== 'special_class') {
                $durationMinutes = self::resolveExistingDurationMinutes($batch, $originalDateStr);
                $newEndTime = Carbon::parse("{$newDateStr} {$newStartTime}", $tz)
                    ->addMinutes($durationMinutes)
                    ->format('H:i');
            } else {
                self::savePendingContext($user, $batch, $discussion, $intent, 'end_time', [
                    'original_date' => $originalDateStr,
                    'new_date' => $newDateStr,
                    'new_start_time' => $newStartTime,
                    'original_message' => $message,
                ]);

                $startFormatted = self::formatTimeLabel($newStartTime);
                $dateFormatted = Carbon::parse($newDateStr, $tz)->format('d M Y');

                return self::clarificationReply(
                    "I understood the new start time ({$startFormatted}) for {$dateFormatted}. Please provide the new end time for this class (for example, \"4:00 PM\" or \"1 hour\") before I update the schedule."
                );
            }
        }

        $startLocal = Carbon::parse("{$newDateStr} {$newStartTime}", $tz);
        $endLocal = Carbon::parse("{$newDateStr} {$newEndTime}", $tz);
        if ($endLocal->lte($startLocal)) {
            self::savePendingContext($user, $batch, $discussion, $intent, 'end_time', [
                'original_date' => $originalDateStr,
                'new_date' => $newDateStr,
                'new_start_time' => $newStartTime,
                'original_message' => $message,
            ]);

            return self::clarificationReply(
                'The end time must be after the start time (' . self::formatTimeLabel($newStartTime) . '). Please provide a valid end time.'
            );
        }

        return self::commitScheduleChange(
            $user,
            $batch,
            $intent,
            $originalDateStr,
            $newDateStr,
            $newStartTime,
            $newEndTime,
            $message
        );
    }

    private static function commitScheduleChange(
        User $user,
        Batch $batch,
        string $intent,
        string $originalDateStr,
        string $newDateStr,
        string $newStartTime,
        string $newEndTime,
        string $message
    ): array {
        $tz = $batch->timezone ?: self::DEFAULT_TIMEZONE;
        $newStartUtc = Carbon::parse("{$newDateStr} {$newStartTime}", $tz)->utc();
        $newEndUtc = Carbon::parse("{$newDateStr} {$newEndTime}", $tz)->utc();

        if ($intent === 'special_class') {
            $session = MeetingScheduleService::createSpecialClass(
                $batch,
                $newDateStr,
                $newStartUtc,
                $newEndUtc,
                $user,
                'chatbot',
                $message,
                'Special class scheduled via trainer chatbot',
                $user->id
            );

            $startLabel = $session->scheduled_at->copy()->timezone($tz)->format('d M Y, h:i A');
            $endLabel = $session->end_time->copy()->timezone($tz)->format('h:i A');
            $actLabel = $session->activate_at->copy()->timezone($tz)->format('h:i A');
            $deactLabel = $session->deactivate_at->copy()->timezone($tz)->format('h:i A');

            self::notifyBatchParticipants(
                $batch,
                $session,
                'Special Class Scheduled',
                "Special class for {$batch->name} scheduled on {$startLabel} - {$endLabel} ({$tz}). Meeting link activates at {$actLabel} and deactivates at {$deactLabel}."
            );

            return [
                'handled' => true,
                'schedule_updated' => true,
                'needs_clarification' => false,
                'status_code' => 200,
                'intent' => 'special_class',
                'reply' => "Special class scheduled for batch {$batch->name} on {$startLabel} – {$endLabel} ({$tz}). Meeting link will activate at {$actLabel} and deactivate at {$deactLabel}. Regular recurring classes remain unchanged.",
                'live_class' => self::formatSessionSummary($session, $tz),
            ];
        }

        // Reschedule / one-day time change
        $origSession = MeetingScheduleService::getOrCreateSessionForDate($batch, $originalDateStr);
        if (! $origSession) {
            $session = MeetingScheduleService::createSpecialClass(
                $batch,
                $newDateStr,
                $newStartUtc,
                $newEndUtc,
                $user,
                'chatbot',
                $message,
                'One-day rescheduled class via chatbot',
                $user->id
            );
        } elseif ($newDateStr !== $originalDateStr) {
            $prevStart = $origSession->scheduled_at?->copy();
            $prevEnd = $origSession->end_time?->copy();
            MeetingScheduleService::applyCancellation(
                $origSession,
                $user,
                'rescheduled',
                'chatbot',
                "Moved to {$newDateStr} {$newStartTime}-{$newEndTime}",
                $message,
                $user->id
            );
            $targetExisting = MeetingScheduleService::findBatchSessionForDate($batch->id, $newDateStr, $tz);
            $session = $targetExisting
                ? MeetingScheduleService::applyOneDayReschedule(
                    $targetExisting,
                    $newStartUtc,
                    $newEndUtc,
                    $user,
                    'rescheduled',
                    'chatbot',
                    $message,
                    "Rescheduled from {$originalDateStr}",
                    $user->id,
                    $newDateStr
                )
                : MeetingScheduleService::createSpecialClass(
                    $batch,
                    $newDateStr,
                    $newStartUtc,
                    $newEndUtc,
                    $user,
                    'chatbot',
                    $message,
                    "Rescheduled from {$originalDateStr}",
                    $user->id,
                    [
                        'status' => 'rescheduled',
                        'lesson_id' => $origSession->lesson_id,
                        'topic_title' => $origSession->topic_title,
                        'original_scheduled_at' => $origSession->original_scheduled_at ?? $prevStart,
                        'original_end_time' => $origSession->original_end_time ?? $prevEnd,
                        'metadata' => ['moved_from_date' => $originalDateStr, 'moved_from_live_class_id' => $origSession->id],
                    ]
                );
            if ($targetExisting) {
                $session->update([
                    'lesson_id' => $origSession->lesson_id ?? $session->lesson_id,
                    'topic_title' => $origSession->topic_title ?? $session->topic_title,
                    'original_scheduled_at' => $origSession->original_scheduled_at ?? $prevStart,
                    'original_end_time' => $origSession->original_end_time ?? $prevEnd,
                ]);
                $session = $session->fresh();
            }
        } else {
            $changeType = $intent === 'reschedule' ? 'rescheduled' : 'one_day_time_change';
            $session = MeetingScheduleService::applyOneDayReschedule(
                $origSession,
                $newStartUtc,
                $newEndUtc,
                $user,
                $changeType,
                'chatbot',
                $message,
                'One-day schedule update via trainer chatbot',
                $user->id,
                $newDateStr
            );
        }

        $startLabel = $session->scheduled_at->copy()->timezone($tz)->format('d M Y, h:i A');
        $endLabel = $session->end_time->copy()->timezone($tz)->format('h:i A');
        $actLabel = $session->activate_at->copy()->timezone($tz)->format('h:i A');
        $deactLabel = $session->deactivate_at->copy()->timezone($tz)->format('h:i A');

        self::notifyBatchParticipants(
            $batch,
            $session,
            'Class Schedule Updated',
            "One-day schedule update for {$batch->name}: class on {$startLabel} - {$endLabel} ({$tz}). Meeting link activates at {$actLabel} and deactivates at {$deactLabel}."
        );

        return [
            'handled' => true,
            'schedule_updated' => true,
            'needs_clarification' => false,
            'status_code' => 200,
            'intent' => $intent,
            'reply' => "Updated only {$newDateStr}'s class for batch {$batch->name} to {$startLabel} – {$endLabel} ({$tz}). Meeting link activation: {$actLabel}, deactivation: {$deactLabel}. All future regular class schedules remain unchanged.",
            'live_class' => self::formatSessionSummary($session, $tz),
        ];
    }

    private static function resolveExistingDurationMinutes(Batch $batch, string $dateStr): int
    {
        $tz = $batch->timezone ?: self::DEFAULT_TIMEZONE;
        $session = MeetingScheduleService::findBatchSessionForDate($batch->id, $dateStr, $tz);
        if ($session && $session->duration_minutes) {
            return max(15, (int) $session->duration_minutes);
        }
        if ($batch->start_time && $batch->end_time) {
            [$s, $e] = MeetingScheduleService::buildUtcBounds($dateStr, $batch->start_time, $batch->end_time, $tz);
            return max(15, (int) $s->diffInMinutes($e));
        }

        return 60;
    }

    private static function findPendingContext(User $user, ?Batch $batch, ?CourseDiscussion $discussion): ?ChatbotScheduleContext
    {
        return ChatbotScheduleContext::where('user_id', $user->id)
            ->where('status', ChatbotScheduleContext::STATUS_AWAITING)
            ->where('expires_at', '>', now())
            ->when($discussion, fn ($q) => $q->where('discussion_id', $discussion->id))
            ->when(! $discussion && $batch, fn ($q) => $q->where('batch_id', $batch->id))
            ->latest('id')
            ->first();
    }

    private static function savePendingContext(
        User $user,
        ?Batch $batch,
        ?CourseDiscussion $discussion,
        string $intent,
        string $pendingField,
        array $payload
    ): ChatbotScheduleContext {
        ChatbotScheduleContext::where('user_id', $user->id)
            ->where('status', ChatbotScheduleContext::STATUS_AWAITING)
            ->when($discussion, fn ($q) => $q->where('discussion_id', $discussion->id))
            ->update(['status' => ChatbotScheduleContext::STATUS_CANCELLED]);

        return ChatbotScheduleContext::create([
            'user_id' => $user->id,
            'batch_id' => $batch?->id,
            'discussion_id' => $discussion?->id,
            'intent' => $intent,
            'pending_field' => $pendingField,
            'parsed_payload' => $payload,
            'status' => ChatbotScheduleContext::STATUS_AWAITING,
            'expires_at' => now()->addMinutes(30),
        ]);
    }

    private static function trainerBatches(User $trainer): Collection
    {
        $ids = TenantAccessService::trainerBatchIds($trainer);
        return Batch::whereIn('id', $ids)
            ->whereIn('status', ['upcoming', 'active'])
            ->orderByDesc('id')
            ->get();
    }

    /**
     * @return array{0: Batch|null, 1: Collection<int, Batch>}
     */
    private static function resolveBatch(User $trainer, string $message, ?Batch $scopedBatch): array
    {
        if ($scopedBatch) {
            return [$scopedBatch, collect([$scopedBatch])];
        }

        $candidates = self::trainerBatches($trainer);
        if ($candidates->isEmpty()) {
            return [null, $candidates];
        }
        if ($candidates->count() === 1) {
            return [$candidates->first(), $candidates];
        }

        $matched = self::matchBatchInText($candidates, $message);
        if ($matched) {
            return [$matched, $candidates];
        }

        return [null, $candidates];
    }

    private static function matchBatchInText(Collection $candidates, string $text): ?Batch
    {
        $lower = strtolower($text);
        $best = null;
        $bestLen = 0;

        foreach ($candidates as $batch) {
            $code = strtolower((string) $batch->batch_code);
            $name = strtolower((string) $batch->name);
            if ($code !== '' && str_contains($lower, $code)) {
                return $batch;
            }
            if ($name !== '' && str_contains($lower, $name) && strlen($name) > $bestLen) {
                $best = $batch;
                $bestLen = strlen($name);
            }
        }

        return $best;
    }

    private static function looksLikeCancelPrompt(string $text): bool
    {
        return (bool) preg_match('/^\s*(cancel request|never\s*mind|abort|stop|forget it)\s*$/i', $text);
    }

    private static function looksLikeFreshScheduleCommand(string $text): bool
    {
        $lower = strtolower($text);
        return self::detectIntent($lower) !== null && ! empty(self::extractDates($text, self::DEFAULT_TIMEZONE));
    }

    public static function looksLikeScheduleIntent(string $text): bool
    {
        return self::detectIntent(strtolower($text)) !== null;
    }

    private static function isUncertainMessage(string $lower): bool
    {
        return (bool) preg_match('/\b(maybe|might|not sure|possibly|probably|perhaps|thinking of|unsure|i think)\b/', $lower);
    }

    private static function detectIntent(string $lower): ?string
    {
        if (preg_match('/\b(special class|extra class|additional class|makeup class|make-up class|bonus class)\b/', $lower)) {
            return 'special_class';
        }

        if (preg_match('/\b(i am on leave|i\'?m on leave|on leave|taking leave|take leave|leave today|leave tomorrow|leave on)\b/', $lower)) {
            return 'leave';
        }

        if (preg_match('/\b(no class|cancel(?:led|ed)?(?: the)? class|class(?: is)? cancel(?:led|ed)?|cancel(?:ling)? today|cancel(?:ling)? tomorrow|class off)\b/', $lower)) {
            return 'cancel';
        }

        if (preg_match('/\b(postponed?|preponed?|rescheduled?|reschedule|shifted|moved|pushed|delay(?:ed)?)\b/', $lower)) {
            return 'reschedule';
        }

        if (preg_match('/\b(instead of|time change|timing changed|changed to)\b/', $lower)) {
            return 'one_day_time_change';
        }

        if (preg_match('/\b(?:my |today\'?s |tomorrow\'?s )?class(?: is| will be| starts?)? (?:at|from)\b/', $lower)) {
            return 'one_day_time_change';
        }

        return null;
    }

    private static function hasAmbiguousNextWeek(string $lower): bool
    {
        if (! str_contains($lower, 'next week')) {
            return false;
        }

        $hasWeekday = (bool) preg_match('/\b(mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday)\b/', $lower);
        $hasIsoDate = (bool) preg_match('/\b\d{4}-\d{2}-\d{2}\b/', $lower);

        return ! $hasWeekday && ! $hasIsoDate;
    }

    /**
     * Extract ordered target date strings (Y-m-d) from natural-language text in the specified timezone.
     *
     * @return array<int, string>
     */
    public static function extractDates(string $text, string $tz = self::DEFAULT_TIMEZONE): array
    {
        $now = Carbon::now($tz)->startOfDay();
        $matches = [];

        $patterns = [
            '/\b(day after tomorrow)\b/i' => function () use ($now) {
                return $now->copy()->addDays(2)->toDateString();
            },
            '/\b(today|tonight)\b/i' => function () use ($now) {
                return $now->toDateString();
            },
            '/\b(tomorrow|tmrw|tommorrow)\b/i' => function () use ($now) {
                return $now->copy()->addDay()->toDateString();
            },
            '/\b(\d{4}-\d{2}-\d{2})\b/' => function (array $m) use ($tz) {
                try {
                    return Carbon::createFromFormat('Y-m-d', $m[1], $tz)->toDateString();
                } catch (\Throwable) {
                    return null;
                }
            },
            '/\b(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})\b/' => function (array $m) use ($tz) {
                $norm = str_replace('-', '/', $m[1]);
                try {
                    return Carbon::createFromFormat('d/m/Y', $norm, $tz)->toDateString();
                } catch (\Throwable) {
                    return null;
                }
            },
            '/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(\d{4}))?\b/i' => function (array $m) use ($now, $tz) {
                $year = ! empty($m[3]) ? $m[3] : $now->year;
                try {
                    return Carbon::parse("{$m[1]} {$m[2]} {$year}", $tz)->toDateString();
                } catch (\Throwable) {
                    return null;
                }
            },
            '/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i' => function (array $m) use ($now, $tz) {
                $year = ! empty($m[3]) ? $m[3] : $now->year;
                try {
                    return Carbon::parse("{$m[2]} {$m[1]} {$year}", $tz)->toDateString();
                } catch (\Throwable) {
                    return null;
                }
            },
            '/\b(?:(next\s+week|next|this)\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thurs|fri|sat|sun)(?:\s+(next\s+week))?\b/i' => function (array $m) use ($now) {
                $prefix = strtolower(trim($m[1] ?? ''));
                $suffix = strtolower(trim($m[3] ?? ''));
                $dayWord = strtolower($m[2]);
                $carbonDay = self::weekdayConstant($dayWord);
                if ($carbonDay === null) {
                    return null;
                }

                if (str_contains($prefix, 'next week') || str_contains($suffix, 'next week')) {
                    $nextWeekStart = $now->copy()->startOfWeek(Carbon::MONDAY)->addWeek();
                    $offset = ($carbonDay === Carbon::SUNDAY) ? 6 : ($carbonDay - 1);
                    return $nextWeekStart->copy()->addDays($offset)->toDateString();
                }

                if ($prefix === 'next') {
                    return $now->copy()->next($carbonDay)->toDateString();
                }

                if ($now->dayOfWeek === $carbonDay) {
                    return $now->toDateString();
                }

                return $now->copy()->next($carbonDay)->toDateString();
            },
        ];

        foreach ($patterns as $regex => $resolver) {
            if (preg_match_all($regex, $text, $all, PREG_OFFSET_CAPTURE)) {
                foreach ($all[0] as $idx => $fullMatch) {
                    $subMatches = [];
                    foreach ($all as $groupIdx => $groupMatches) {
                        $subMatches[$groupIdx] = $groupMatches[$idx][0] ?? '';
                    }
                    $resolved = $resolver($subMatches);
                    if ($resolved) {
                        $matches[] = ['offset' => $fullMatch[1], 'date' => $resolved];
                    }
                }
            }
        }

        usort($matches, fn ($a, $b) => $a['offset'] <=> $b['offset']);

        return collect($matches)->pluck('date')->unique()->values()->all();
    }

    /**
     * Extract original_time, new_start_time, new_end_time (HH:MM 24h) and whether "instead of" was used.
     *
     * @return array{original_time: string|null, new_start_time: string|null, new_end_time: string|null, has_instead_of: bool}
     */
    public static function extractTimes(string $text): array
    {
        $working = $text;
        $originalTime = null;
        $hasInsteadOf = false;

        $timeToken = '(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2})';

        // 1. "instead of 10 AM"
        if (preg_match('/\binstead\s+of\s+' . $timeToken . '/i', $working, $m)) {
            $originalTime = self::normalizeParsedTime($m[1]);
            $hasInsteadOf = true;
            $working = str_replace($m[0], ' ', $working);
        }

        // 2. "postponed/rescheduled/shifted/moved from 10 AM to 3 PM (to/- 4 PM)"
        if (preg_match('/\b(?:postponed?|preponed?|rescheduled?|shifted|moved)\s+from\s+' . $timeToken . '\s+(?:to|till|until|-)\s+' . $timeToken . '(?:\s*(?:to|till|until|-|–)\s*' . $timeToken . ')?/i', $working, $m)) {
            $originalTime = $originalTime ?: self::normalizeParsedTime($m[1]);
            $newStart = self::normalizeParsedTime($m[2]);
            $newEnd = ! empty($m[3]) ? self::normalizeParsedTime($m[3]) : null;
            if (! $newEnd) {
                $newEnd = self::extractDurationEndTime($working, $newStart);
            }

            return [
                'original_time' => $originalTime,
                'new_start_time' => $newStart,
                'new_end_time' => $newEnd,
                'has_instead_of' => $hasInsteadOf,
            ];
        }

        // 3. Explicit range: "from 1 PM to 2 PM" / "1 PM - 2 PM" / "between 1 PM and 2 PM"
        if (preg_match('/\b(?:from\s+)?' . $timeToken . '\s*(?:to|till|until|-|–)\s*' . $timeToken . '/i', $working, $m)) {
            $newStart = self::normalizeParsedTime($m[1]);
            $newEnd = self::normalizeParsedTime($m[2]);

            return [
                'original_time' => $originalTime,
                'new_start_time' => $newStart,
                'new_end_time' => $newEnd,
                'has_instead_of' => $hasInsteadOf,
            ];
        }
        if (preg_match('/\bbetween\s+' . $timeToken . '\s+and\s+' . $timeToken . '/i', $working, $m)) {
            return [
                'original_time' => $originalTime,
                'new_start_time' => self::normalizeParsedTime($m[1]),
                'new_end_time' => self::normalizeParsedTime($m[2]),
                'has_instead_of' => $hasInsteadOf,
            ];
        }

        // 4. Single time mention: "at 1 PM" / "to 3 PM" / standalone time token
        if (preg_match('/' . $timeToken . '/i', $working, $m)) {
            $newStart = self::normalizeParsedTime($m[1]);
            $newEnd = self::extractDurationEndTime($working, $newStart);

            return [
                'original_time' => $originalTime,
                'new_start_time' => $newStart,
                'new_end_time' => $newEnd,
                'has_instead_of' => $hasInsteadOf,
            ];
        }

        return [
            'original_time' => $originalTime,
            'new_start_time' => null,
            'new_end_time' => null,
            'has_instead_of' => $hasInsteadOf,
        ];
    }

    private static function extractEndTimeFromFollowup(string $text, string $startTime, string $dateStr, string $tz): ?string
    {
        $times = self::extractTimes($text);
        if (! empty($times['new_end_time'])) {
            return $times['new_end_time'];
        }
        if (! empty($times['new_start_time'])) {
            return $times['new_start_time'];
        }

        return self::extractDurationEndTime($text, $startTime, $dateStr, $tz);
    }

    private static function extractDurationEndTime(string $text, ?string $startTime, ?string $dateStr = null, string $tz = self::DEFAULT_TIMEZONE): ?string
    {
        if (! $startTime) {
            return null;
        }
        $refDate = $dateStr ?: Carbon::now($tz)->toDateString();

        if (preg_match('/\b(\d+(?:\.\d+)?)\s*(hours?|hrs?)\b/i', $text, $m)) {
            $mins = (int) round(((float) $m[1]) * 60);
            return Carbon::parse("{$refDate} {$startTime}", $tz)->addMinutes($mins)->format('H:i');
        }
        if (preg_match('/\b(\d+)\s*(minutes?|mins?)\b/i', $text, $m)) {
            $mins = (int) $m[1];
            return Carbon::parse("{$refDate} {$startTime}", $tz)->addMinutes($mins)->format('H:i');
        }

        return null;
    }

    private static function normalizeParsedTime(string $raw): ?string
    {
        $clean = strtolower(trim(str_replace('.', ':', $raw)));
        $clean = preg_replace('/\s+/', '', $clean);

        if (preg_match('/^(\d{1,2})(?::(\d{2}))?(am|pm)$/', $clean, $m)) {
            $hour = (int) $m[1];
            $min = (int) ($m[2] ?? 0);
            $ampm = $m[3];
            if ($hour < 1 || $hour > 12 || $min > 59) {
                return null;
            }
            if ($ampm === 'pm' && $hour < 12) {
                $hour += 12;
            } elseif ($ampm === 'am' && $hour === 12) {
                $hour = 0;
            }
            return sprintf('%02d:%02d', $hour, $min);
        }

        if (preg_match('/^(\d{1,2}):(\d{2})$/', $clean, $m)) {
            $hour = (int) $m[1];
            $min = (int) $m[2];
            if ($hour > 23 || $min > 59) {
                return null;
            }
            return sprintf('%02d:%02d', $hour, $min);
        }

        return null;
    }

    private static function normalizeTime(?string $time): ?string
    {
        if (! $time) {
            return null;
        }
        return self::normalizeParsedTime($time) ?? substr(trim($time), 0, 5);
    }

    private static function formatTimeLabel(string $hhmm): string
    {
        return Carbon::parse('2026-01-01 ' . $hhmm, self::DEFAULT_TIMEZONE)->format('h:i A');
    }

    private static function weekdayConstant(string $word): ?int
    {
        return match ($word) {
            'mon', 'monday' => Carbon::MONDAY,
            'tue', 'tues', 'tuesday' => Carbon::TUESDAY,
            'wed', 'wednesday' => Carbon::WEDNESDAY,
            'thu', 'thurs', 'thursday' => Carbon::THURSDAY,
            'fri', 'friday' => Carbon::FRIDAY,
            'sat', 'saturday' => Carbon::SATURDAY,
            'sun', 'sunday' => Carbon::SUNDAY,
            default => null,
        };
    }

    private static function notifyBatchParticipants(Batch $batch, LiveClass $session, string $title, string $message): void
    {
        $linkLine = $session->meeting_url ? " Meeting Link: {$session->meeting_url}" : '';
        $fullMessage = str_contains($message, (string) $session->meeting_url) ? $message : ($message . $linkLine);

        MeetingScheduleService::notifyBatchScheduleParticipants(
            $batch,
            $session,
            'schedule_updated',
            $title,
            $fullMessage,
            [
                'send_email' => true,
            ]
        );

        TenantAccessService::notifySuperAdmins(
            $title,
            $fullMessage,
            'schedule_updated',
            "/super-admin/batches/{$batch->id}"
        );
    }

    private static function formatSessionSummary(LiveClass $session, string $tz): array
    {
        return [
            'id' => $session->id,
            'batch_id' => $session->batch_id,
            'class_date' => $session->class_date?->toDateString(),
            'status' => $session->status,
            'meeting_status' => $session->meeting_status,
            'is_one_day_override' => (bool) $session->is_one_day_override,
            'is_special_class' => (bool) $session->is_special_class,
            'scheduled_at' => $session->scheduled_at?->copy()->timezone($tz)->toIso8601String(),
            'end_time' => $session->end_time?->copy()->timezone($tz)->toIso8601String(),
            'activate_at' => $session->activate_at?->copy()->timezone($tz)->toIso8601String(),
            'deactivate_at' => $session->deactivate_at?->copy()->timezone($tz)->toIso8601String(),
            'timezone' => $tz,
        ];
    }

    private static function clarificationReply(string $reply, bool $needsClarification = true): array
    {
        return [
            'handled' => true,
            'schedule_updated' => false,
            'needs_clarification' => $needsClarification,
            'status_code' => 200,
            'reply' => $reply,
        ];
    }

    private static function unhandled(): array
    {
        return [
            'handled' => false,
            'schedule_updated' => false,
            'needs_clarification' => false,
            'status_code' => 200,
            'reply' => null,
        ];
    }
}
