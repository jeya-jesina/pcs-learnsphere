<?php

namespace App\Services;

use App\Mail\PlatformNotificationMail;
use App\Models\Batch;
use App\Models\Course;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\LiveClass;
use App\Models\MeetingLinkJob;
use App\Models\Notification;
use App\Models\ScheduleChangeLog;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class MeetingScheduleService
{
    public const DEFAULT_TIMEZONE = 'Asia/Kolkata';
    public const ACTIVATION_HOURS_BEFORE = 2;
    public const DEACTIVATION_HOURS_AFTER = 1;
    public const DEFAULT_HORIZON_DAYS = 30;

    /**
     * Compute activation (2h before start) and deactivation (1h after end) timestamps in UTC.
     *
     * @return array{0: Carbon, 1: Carbon}
     */
    public static function computeActivationWindow(Carbon $startUtc, Carbon $endUtc): array
    {
        return [
            $startUtc->copy()->utc()->subHours(self::ACTIVATION_HOURS_BEFORE),
            $endUtc->copy()->utc()->addHours(self::DEACTIVATION_HOURS_AFTER),
        ];
    }

    /**
     * Generate and synchronize recurring daily/weekly class sessions and persistent activation/deactivation jobs
     * for a Batch based on its class_days, start_time, end_time, start_date, end_date, and holidays.
     *
     * Existing one-day overrides, special classes, completed, cancelled, and holiday sessions are preserved untouched.
     *
     * @return array<int, LiveClass>
     */
    public static function syncBatchSchedule(Batch $batch, int $horizonDays = self::DEFAULT_HORIZON_DAYS): array
    {
        $tz = $batch->timezone ?: self::DEFAULT_TIMEZONE;

        if (empty($batch->meeting_url) || ! in_array($batch->status, ['upcoming', 'active'], true)) {
            $reason = empty($batch->meeting_url)
                ? 'Batch meeting link removed'
                : "Batch marked {$batch->status}";
            self::cancelObsoleteBatchSessions($batch, [], null, null, [], $tz, true, $reason);
            return [];
        }

        $batch->loadMissing(['course.category', 'trainers']);

        $classDays = Batch::normalizeClassDays($batch->class_days ?? []) ?? [];
        if (empty($classDays)) {
            self::cancelObsoleteBatchSessions($batch, [], null, null, [], $tz, true, 'Batch class days cleared');
            return [];
        }

        $primaryTrainerId = $batch->trainers
            ->sortByDesc(fn ($t) => (bool) ($t->pivot?->is_primary ?? false))
            ->first()?->id
            ?? $batch->course?->instructor_id;

        if (! $primaryTrainerId) {
            return [];
        }

        $startTimeStr = $batch->start_time ?: '10:00';
        $endTimeStr = $batch->end_time;
        $holidays = collect($batch->holidays ?? [])
            ->map(fn ($d) => substr(trim((string) $d), 0, 10))
            ->filter()
            ->unique()
            ->all();

        $todayLocal = Carbon::now($tz)->startOfDay();
        $batchStartLocal = $batch->start_date
            ? Carbon::parse($batch->start_date->toDateString(), $tz)->startOfDay()
            : $todayLocal->copy();

        $windowStart = $batchStartLocal->greaterThan($todayLocal) ? $batchStartLocal->copy() : $todayLocal->copy();
        $maxEnd = $windowStart->copy()->addDays(max(1, $horizonDays));
        $batchEndLocal = $batch->end_date
            ? Carbon::parse($batch->end_date->toDateString(), $tz)->startOfDay()
            : null;
        $windowEnd = ($batchEndLocal && $batchEndLocal->lessThan($maxEnd)) ? $batchEndLocal->copy() : $maxEnd;

        if ($windowEnd->lt($windowStart)) {
            return [];
        }

        $firstLesson = $batch->course_id
            ? (self::buildOrderedCurriculumForBatch($batch)['items']->first()['lesson'] ?? null)
            : null;

        $hasAnySession = LiveClass::where('batch_id', $batch->id)->exists();
        $synced = [];

        $cursor = $windowStart->copy();
        while ($cursor->lte($windowEnd)) {
            $dayShort = $cursor->format('D');
            $dateStr = $cursor->toDateString();

            if (! in_array($dayShort, $classDays, true)) {
                $cursor->addDay();
                continue;
            }

            $existing = self::findBatchSessionForDate($batch->id, $dateStr, $tz);

            if (in_array($dateStr, $holidays, true)) {
                if ($existing && ! in_array($existing->status, ['cancelled', 'holiday', 'completed'], true)) {
                    $existing->update([
                        'status' => 'holiday',
                        'meeting_status' => LiveClass::MEETING_STATUS_CANCELLED,
                        'cancellation_reason' => $existing->cancellation_reason ?: 'Scheduled holiday',
                    ]);
                    self::upsertSessionJobs($existing->fresh());
                }
                $cursor->addDay();
                continue;
            }

            if ($existing) {
                if (
                    $existing->is_one_day_override
                    || $existing->is_special_class
                    || in_array($existing->status, ['completed', 'cancelled', 'holiday', 'live'], true)
                    || $existing->meeting_status === LiveClass::MEETING_STATUS_CANCELLED
                ) {
                    self::upsertSessionJobs($existing);
                    $synced[] = $existing;
                    $cursor->addDay();
                    continue;
                }

                [$scheduledAt, $endAt] = self::buildUtcBounds($dateStr, $startTimeStr, $endTimeStr, $tz);
                [$activateAt, $deactivateAt] = self::computeActivationWindow($scheduledAt, $endAt);

                $timeChanged = ! $existing->scheduled_at?->eq($scheduledAt)
                    || ! $existing->end_time?->eq($endAt);

                $existing->update([
                    'class_date' => $dateStr,
                    'trainer_id' => $existing->trainer_id ?: $primaryTrainerId,
                    'platform' => $batch->platform ?: 'zoom',
                    'meeting_url' => $batch->meeting_url,
                    'scheduled_at' => $scheduledAt,
                    'end_time' => $endAt,
                    'activate_at' => $activateAt,
                    'deactivate_at' => $deactivateAt,
                    'timezone' => $tz,
                    'duration_minutes' => max(15, (int) $scheduledAt->diffInMinutes($endAt)),
                    'is_auto_scheduled' => true,
                    'original_scheduled_at' => $scheduledAt,
                    'original_end_time' => $endAt,
                    ...($timeChanged ? ['reminder_sent_at' => null] : []),
                ]);
                self::upsertSessionJobs($existing->fresh());
                $synced[] = $existing->fresh();
                $cursor->addDay();
                continue;
            }

            [$scheduledAt, $endAt] = self::buildUtcBounds($dateStr, $startTimeStr, $endTimeStr, $tz);
            [$activateAt, $deactivateAt] = self::computeActivationWindow($scheduledAt, $endAt);

            $lessonForSession = ! $hasAnySession ? $firstLesson : null;
            $courseLabel = $batch->course?->category?->name ?? $batch->course?->title ?? 'Batch';
            $title = $lessonForSession
                ? "{$courseLabel} — Day {$lessonForSession->day_number}: {$lessonForSession->title}"
                : "{$courseLabel} — {$batch->name} ({$cursor->format('d M')})";

            $liveClass = LiveClass::create([
                'company_id' => $batch->owner_company_id,
                'course_id' => $batch->course_id,
                'batch_id' => $batch->id,
                'class_date' => $dateStr,
                'lesson_id' => $lessonForSession?->id,
                'topic_title' => $lessonForSession?->title,
                'trainer_id' => $primaryTrainerId,
                'title' => $title,
                'platform' => $batch->platform ?: 'zoom',
                'meeting_url' => $batch->meeting_url,
                'scheduled_at' => $scheduledAt,
                'end_time' => $endAt,
                'activate_at' => $activateAt,
                'deactivate_at' => $deactivateAt,
                'timezone' => $tz,
                'duration_minutes' => max(15, (int) $scheduledAt->diffInMinutes($endAt)),
                'attendance_required' => true,
                'reminder_minutes_before' => 15,
                'status' => 'scheduled',
                'meeting_status' => LiveClass::MEETING_STATUS_SCHEDULED,
                'is_auto_scheduled' => true,
                'is_one_day_override' => false,
                'is_special_class' => false,
                'original_scheduled_at' => $scheduledAt,
                'original_end_time' => $endAt,
            ]);

            $hasAnySession = true;
            self::upsertSessionJobs($liveClass);
            $synced[] = $liveClass->fresh();
            $cursor->addDay();
        }

        self::cancelObsoleteBatchSessions($batch, $classDays, $batchStartLocal, $batchEndLocal, $holidays, $tz);
        self::assignMissingLessonsForBatch($batch);

        return array_values(array_map(fn (LiveClass $s) => $s->fresh() ?? $s, $synced));
    }

    /**
     * Cancel future regular auto-scheduled sessions and pending jobs that no longer belong to the batch schedule.
     */
    public static function cancelObsoleteBatchSessions(
        Batch $batch,
        array $classDays,
        ?Carbon $batchStartLocal,
        ?Carbon $batchEndLocal,
        array $holidays,
        string $tz = self::DEFAULT_TIMEZONE,
        bool $cancelAllUnstarted = false,
        ?string $customReason = null
    ): int {
        $todayStr = Carbon::now($tz)->startOfDay()->toDateString();

        $query = LiveClass::where('batch_id', $batch->id)
            ->whereIn('status', ['scheduled', 'rescheduled'])
            ->where(function ($q) use ($todayStr, $tz) {
                $q->whereDate('class_date', '>=', $todayStr)
                    ->orWhere(function ($sub) use ($todayStr, $tz) {
                        $sub->whereNull('class_date')
                            ->where('scheduled_at', '>=', Carbon::parse($todayStr . ' 00:00:00', $tz)->utc());
                    });
            });

        if (! $cancelAllUnstarted) {
            $query->where('is_one_day_override', false)
                ->where('is_special_class', false);
        }

        $cancelled = 0;
        foreach ($query->get() as $session) {
            $dateStr = $session->class_date?->toDateString()
                ?? $session->scheduled_at?->copy()->timezone($tz)->toDateString();
            if (! $dateStr) {
                continue;
            }

            $sessionDay = Carbon::parse($dateStr, $tz)->startOfDay();
            $dayShort = $sessionDay->format('D');
            $isHoliday = in_array($dateStr, $holidays, true);

            $shouldCancel = $cancelAllUnstarted
                || $isHoliday
                || empty($classDays)
                || ! in_array($dayShort, $classDays, true)
                || ($batchStartLocal && $sessionDay->lt($batchStartLocal))
                || ($batchEndLocal && $sessionDay->gt($batchEndLocal));

            if (! $shouldCancel) {
                continue;
            }

            $nextStatus = $isHoliday ? 'holiday' : 'cancelled';
            $reason = $customReason
                ?? ($isHoliday ? 'Scheduled holiday' : 'Removed from batch recurring schedule');

            $session->update([
                'status' => $nextStatus,
                'meeting_status' => LiveClass::MEETING_STATUS_CANCELLED,
                'cancellation_reason' => $reason,
            ]);
            self::upsertSessionJobs($session->fresh());
            $cancelled++;
        }

        return $cancelled;
    }

    /**
     * Find an existing session for a batch on a specific local date (Y-m-d).
     */
    public static function findBatchSessionForDate(int $batchId, string $dateStr, string $tz = self::DEFAULT_TIMEZONE): ?LiveClass
    {
        $byClassDate = LiveClass::where('batch_id', $batchId)
            ->whereDate('class_date', $dateStr)
            ->orderByRaw("CASE WHEN status IN ('cancelled', 'holiday') THEN 1 ELSE 0 END")
            ->orderBy('is_special_class')
            ->orderBy('id')
            ->first();

        if ($byClassDate) {
            return $byClassDate;
        }

        $dayStartUtc = Carbon::parse("{$dateStr} 00:00:00", $tz)->utc();
        $dayEndUtc = Carbon::parse("{$dateStr} 23:59:59", $tz)->utc();

        return LiveClass::where('batch_id', $batchId)
            ->whereBetween('scheduled_at', [$dayStartUtc, $dayEndUtc])
            ->orderByRaw("CASE WHEN status IN ('cancelled', 'holiday') THEN 1 ELSE 0 END")
            ->orderBy('is_special_class')
            ->orderBy('id')
            ->first();
    }

    /**
     * Retrieve or materialize the batch's class session for a given date (e.g. a future scheduled date beyond the 30-day rolling window).
     */
    public static function getOrCreateSessionForDate(Batch $batch, string $dateStr, bool $allowNonClassDay = false): ?LiveClass
    {
        $tz = $batch->timezone ?: self::DEFAULT_TIMEZONE;
        $existing = self::findBatchSessionForDate($batch->id, $dateStr, $tz);
        if ($existing) {
            if (! $existing->class_date) {
                $existing->update(['class_date' => $dateStr]);
            }
            return $existing;
        }

        $batch->loadMissing(['course.category', 'trainers']);
        $targetDay = Carbon::parse($dateStr, $tz)->startOfDay();
        $dayShort = $targetDay->format('D');

        if ($batch->start_date && $targetDay->lt(Carbon::parse($batch->start_date->toDateString(), $tz)->startOfDay())) {
            return null;
        }
        if ($batch->end_date && $targetDay->gt(Carbon::parse($batch->end_date->toDateString(), $tz)->startOfDay())) {
            return null;
        }

        $holidays = collect($batch->holidays ?? [])->map(fn ($d) => substr(trim((string) $d), 0, 10))->all();
        if (! $allowNonClassDay && in_array($dateStr, $holidays, true)) {
            return null;
        }

        $classDays = Batch::normalizeClassDays($batch->class_days ?? []) ?? [];
        if (! $allowNonClassDay && ! empty($classDays) && ! in_array($dayShort, $classDays, true)) {
            return null;
        }

        $primaryTrainerId = $batch->trainers
            ->sortByDesc(fn ($t) => (bool) ($t->pivot?->is_primary ?? false))
            ->first()?->id
            ?? $batch->course?->instructor_id;

        if (! $primaryTrainerId || empty($batch->meeting_url)) {
            return null;
        }

        $startTimeStr = $batch->start_time ?: '10:00';
        [$scheduledAt, $endAt] = self::buildUtcBounds($dateStr, $startTimeStr, $batch->end_time, $tz);
        [$activateAt, $deactivateAt] = self::computeActivationWindow($scheduledAt, $endAt);
        $courseLabel = $batch->course?->category?->name ?? $batch->course?->title ?? 'Batch';

        $liveClass = LiveClass::create([
            'company_id' => $batch->owner_company_id,
            'course_id' => $batch->course_id,
            'batch_id' => $batch->id,
            'class_date' => $dateStr,
            'trainer_id' => $primaryTrainerId,
            'title' => "{$courseLabel} — {$batch->name} ({$targetDay->format('d M')})",
            'platform' => $batch->platform ?: 'zoom',
            'meeting_url' => $batch->meeting_url,
            'scheduled_at' => $scheduledAt,
            'end_time' => $endAt,
            'activate_at' => $activateAt,
            'deactivate_at' => $deactivateAt,
            'timezone' => $tz,
            'duration_minutes' => max(15, (int) $scheduledAt->diffInMinutes($endAt)),
            'attendance_required' => true,
            'reminder_minutes_before' => 15,
            'status' => 'scheduled',
            'meeting_status' => LiveClass::MEETING_STATUS_SCHEDULED,
            'is_auto_scheduled' => true,
            'original_scheduled_at' => $scheduledAt,
            'original_end_time' => $endAt,
        ]);

        self::upsertSessionJobs($liveClass);

        return $liveClass->fresh();
    }

    /**
     * Upsert persistent activate/deactivate jobs for a LiveClass without creating duplicates,
     * and align meeting_status with the current clock.
     */
    public static function upsertSessionJobs(LiveClass $liveClass, ?Carbon $now = null): void
    {
        if (! $liveClass->batch_id) {
            return;
        }

        $current = ($now ? $now->copy() : now())->utc();

        if (in_array($liveClass->status, ['cancelled', 'holiday', 'completed'], true) || $liveClass->meeting_status === LiveClass::MEETING_STATUS_CANCELLED) {
            $nextMeetingStatus = $liveClass->status === 'completed'
                ? LiveClass::MEETING_STATUS_INACTIVE
                : LiveClass::MEETING_STATUS_CANCELLED;

            $liveClass->update(['meeting_status' => $nextMeetingStatus]);

            MeetingLinkJob::where('live_class_id', $liveClass->id)
                ->where('status', MeetingLinkJob::STATUS_PENDING)
                ->update(['status' => MeetingLinkJob::STATUS_CANCELLED]);

            return;
        }

        $activateAt = $liveClass->activate_at?->copy()->utc()
            ?? $liveClass->scheduled_at->copy()->utc()->subHours(self::ACTIVATION_HOURS_BEFORE);
        $endTime = $liveClass->end_time?->copy()->utc()
            ?? $liveClass->scheduled_at->copy()->utc()->addMinutes((int) ($liveClass->duration_minutes ?? 60));
        $deactivateAt = $liveClass->deactivate_at?->copy()->utc()
            ?? $endTime->copy()->addHours(self::DEACTIVATION_HOURS_AFTER);

        if (! $liveClass->activate_at || ! $liveClass->deactivate_at) {
            $liveClass->update([
                'activate_at' => $activateAt,
                'deactivate_at' => $deactivateAt,
            ]);
        }

        if ($current->lt($activateAt)) {
            $liveClass->update([
                'meeting_status' => LiveClass::MEETING_STATUS_SCHEDULED,
                'activated_at' => null,
                'deactivated_at' => null,
            ]);

            self::upsertSingleJob($liveClass, MeetingLinkJob::ACTION_ACTIVATE, $activateAt, MeetingLinkJob::STATUS_PENDING, null);
            self::upsertSingleJob($liveClass, MeetingLinkJob::ACTION_DEACTIVATE, $deactivateAt, MeetingLinkJob::STATUS_PENDING, null);
        } elseif ($current->lte($deactivateAt)) {
            $activatedAt = $liveClass->activated_at ?? $current;
            $liveClass->update([
                'meeting_status' => LiveClass::MEETING_STATUS_ACTIVE,
                'activated_at' => $activatedAt,
                'deactivated_at' => null,
            ]);

            self::upsertSingleJob($liveClass, MeetingLinkJob::ACTION_ACTIVATE, $activateAt, MeetingLinkJob::STATUS_COMPLETED, $activatedAt);
            self::upsertSingleJob($liveClass, MeetingLinkJob::ACTION_DEACTIVATE, $deactivateAt, MeetingLinkJob::STATUS_PENDING, null);
        } else {
            $deactivatedAt = $liveClass->deactivated_at ?? $current;
            $liveClass->update([
                'meeting_status' => LiveClass::MEETING_STATUS_INACTIVE,
                'deactivated_at' => $deactivatedAt,
            ]);

            $activateStatus = $liveClass->activated_at
                ? MeetingLinkJob::STATUS_COMPLETED
                : MeetingLinkJob::STATUS_SKIPPED;
            self::upsertSingleJob($liveClass, MeetingLinkJob::ACTION_ACTIVATE, $activateAt, $activateStatus, $liveClass->activated_at ?? $current);
            self::upsertSingleJob($liveClass, MeetingLinkJob::ACTION_DEACTIVATE, $deactivateAt, MeetingLinkJob::STATUS_COMPLETED, $deactivatedAt);
        }
    }

    /**
     * Apply a one-day schedule/time change to a single LiveClass without altering the Batch's recurring template.
     */
    public static function applyOneDayReschedule(
        LiveClass $liveClass,
        Carbon $newStartUtc,
        Carbon $newEndUtc,
        User $actor,
        string $changeType = 'one_day_time_change',
        string $source = 'chatbot',
        ?string $chatbotMessage = null,
        ?string $reason = null,
        ?int $trainerId = null,
        ?string $newDateStr = null
    ): LiveClass {
        return DB::transaction(function () use (
            $liveClass,
            $newStartUtc,
            $newEndUtc,
            $actor,
            $changeType,
            $source,
            $chatbotMessage,
            $reason,
            $trainerId,
            $newDateStr
        ) {
            $tz = $liveClass->timezone ?: self::DEFAULT_TIMEZONE;
            $origStart = $liveClass->original_scheduled_at ?? $liveClass->scheduled_at;
            $origEnd = $liveClass->original_end_time ?? $liveClass->end_time;
            $prevStart = $liveClass->scheduled_at?->copy();
            $prevEnd = $liveClass->end_time?->copy();
            $prevStatus = $liveClass->meeting_status ?: $liveClass->status;

            $effectiveDateStr = $newDateStr ?? $newStartUtc->copy()->timezone($tz)->toDateString();
            [$activateAt, $deactivateAt] = self::computeActivationWindow($newStartUtc, $newEndUtc);

            $liveClass->update([
                'class_date' => $effectiveDateStr,
                'scheduled_at' => $newStartUtc->copy()->utc(),
                'end_time' => $newEndUtc->copy()->utc(),
                'activate_at' => $activateAt,
                'deactivate_at' => $deactivateAt,
                'activated_at' => null,
                'deactivated_at' => null,
                'duration_minutes' => max(15, (int) $newStartUtc->diffInMinutes($newEndUtc)),
                'status' => 'rescheduled',
                'meeting_status' => LiveClass::MEETING_STATUS_SCHEDULED,
                'is_auto_scheduled' => true,
                'is_one_day_override' => true,
                'original_scheduled_at' => $origStart,
                'original_end_time' => $origEnd,
                'cancellation_reason' => $reason ?? $liveClass->cancellation_reason,
                'reminder_sent_at' => null,
            ]);

            $fresh = $liveClass->fresh();
            self::upsertSessionJobs($fresh);
            $fresh = $liveClass->fresh();

            ScheduleChangeLog::create([
                'batch_id' => $fresh->batch_id,
                'live_class_id' => $fresh->id,
                'trainer_id' => $trainerId ?? $fresh->trainer_id,
                'changed_by' => $actor->id,
                'change_type' => $changeType,
                'source' => $source,
                'class_date' => $effectiveDateStr,
                'original_scheduled_at' => $prevStart,
                'original_end_time' => $prevEnd,
                'updated_scheduled_at' => $fresh->scheduled_at,
                'updated_end_time' => $fresh->end_time,
                'activate_at' => $fresh->activate_at,
                'deactivate_at' => $fresh->deactivate_at,
                'previous_status' => $prevStatus,
                'new_status' => $fresh->meeting_status,
                'chatbot_message' => $chatbotMessage,
                'cancellation_reason' => $reason,
                'metadata' => [
                    'timezone' => $tz,
                    'is_one_day_override' => true,
                ],
                'modified_at' => now(),
            ]);

            AuditLogService::record(
                'meeting_schedule.updated',
                "Schedule updated ({$changeType}) for batch #{$fresh->batch_id} on {$effectiveDateStr}.",
                $actor->id,
                $fresh->company_id,
                LiveClass::class,
                $fresh->id,
                [
                    'source' => $source,
                    'activate_at' => $fresh->activate_at?->toIso8601String(),
                    'deactivate_at' => $fresh->deactivate_at?->toIso8601String(),
                ]
            );

            return $fresh;
        });
    }

    /**
     * Cancel a specific class session (e.g., trainer leave or holiday) and cancel pending link activation jobs.
     */
    public static function applyCancellation(
        LiveClass $liveClass,
        User $actor,
        string $changeType = 'cancelled',
        string $source = 'chatbot',
        ?string $reason = null,
        ?string $chatbotMessage = null,
        ?int $trainerId = null
    ): LiveClass {
        return DB::transaction(function () use (
            $liveClass,
            $actor,
            $changeType,
            $source,
            $reason,
            $chatbotMessage,
            $trainerId
        ) {
            $tz = $liveClass->timezone ?: self::DEFAULT_TIMEZONE;
            $prevStart = $liveClass->scheduled_at?->copy();
            $prevEnd = $liveClass->end_time?->copy();
            $prevStatus = $liveClass->meeting_status ?: $liveClass->status;
            $dateStr = $liveClass->class_date?->toDateString()
                ?? $liveClass->scheduled_at->copy()->timezone($tz)->toDateString();

            $liveClass->update([
                'status' => $changeType === 'holiday' ? 'holiday' : 'cancelled',
                'meeting_status' => LiveClass::MEETING_STATUS_CANCELLED,
                'is_one_day_override' => true,
                'topic_completed' => false,
                'completed_at' => null,
                'cancellation_reason' => $reason ?: ($changeType === 'leave' ? 'Trainer on leave' : 'Class cancelled'),
            ]);

            $fresh = $liveClass->fresh();
            self::upsertSessionJobs($fresh);
            $fresh = $liveClass->fresh();

            ScheduleChangeLog::create([
                'batch_id' => $fresh->batch_id,
                'live_class_id' => $fresh->id,
                'trainer_id' => $trainerId ?? $fresh->trainer_id,
                'changed_by' => $actor->id,
                'change_type' => $changeType,
                'source' => $source,
                'class_date' => $dateStr,
                'original_scheduled_at' => $prevStart,
                'original_end_time' => $prevEnd,
                'updated_scheduled_at' => null,
                'updated_end_time' => null,
                'activate_at' => null,
                'deactivate_at' => null,
                'previous_status' => $prevStatus,
                'new_status' => LiveClass::MEETING_STATUS_CANCELLED,
                'chatbot_message' => $chatbotMessage,
                'cancellation_reason' => $fresh->cancellation_reason,
                'metadata' => ['timezone' => $tz],
                'modified_at' => now(),
            ]);

            AuditLogService::record(
                'meeting_schedule.cancelled',
                "Class on {$dateStr} cancelled ({$changeType}) for batch #{$fresh->batch_id}.",
                $actor->id,
                $fresh->company_id,
                LiveClass::class,
                $fresh->id,
                ['source' => $source, 'reason' => $fresh->cancellation_reason]
            );

            return $fresh;
        });
    }

    /**
     * Create a special or cross-date rescheduled class session for a batch and schedule its activation/deactivation jobs.
     */
    public static function createSpecialClass(
        Batch $batch,
        string $dateStr,
        Carbon $startUtc,
        Carbon $endUtc,
        User $actor,
        string $source = 'chatbot',
        ?string $chatbotMessage = null,
        ?string $reason = null,
        ?int $trainerId = null,
        array $options = []
    ): LiveClass {
        return DB::transaction(function () use (
            $batch,
            $dateStr,
            $startUtc,
            $endUtc,
            $actor,
            $source,
            $chatbotMessage,
            $reason,
            $trainerId,
            $options
        ) {
            $batch->loadMissing(['course.category', 'trainers']);
            $tz = $batch->timezone ?: self::DEFAULT_TIMEZONE;
            [$activateAt, $deactivateAt] = self::computeActivationWindow($startUtc, $endUtc);
            $effectiveTrainerId = $trainerId ?? $batch->trainers->first()?->id ?? $batch->course?->instructor_id ?? $actor->id;
            $courseLabel = $batch->course?->category?->name ?? $batch->course?->title ?? 'Batch';
            $sessionStatus = $options['status'] ?? 'scheduled';
            $changeType = $options['change_type'] ?? 'special_class';

            $liveClass = LiveClass::create([
                'company_id' => $batch->owner_company_id,
                'course_id' => $batch->course_id,
                'batch_id' => $batch->id,
                'class_date' => $dateStr,
                'lesson_id' => $options['lesson_id'] ?? null,
                'topic_title' => $options['topic_title'] ?? null,
                'trainer_id' => $effectiveTrainerId,
                'replacement_trainer_id' => $options['replacement_trainer_id'] ?? null,
                'title' => $options['title'] ?? "{$courseLabel} — Special Class (" . Carbon::parse($dateStr, $tz)->format('d M') . ')',
                'platform' => $batch->platform ?: 'zoom',
                'meeting_url' => $options['meeting_url'] ?? $batch->meeting_url,
                'scheduled_at' => $startUtc->copy()->utc(),
                'end_time' => $endUtc->copy()->utc(),
                'activate_at' => $activateAt,
                'deactivate_at' => $deactivateAt,
                'timezone' => $tz,
                'duration_minutes' => max(15, (int) $startUtc->diffInMinutes($endUtc)),
                'attendance_required' => true,
                'reminder_minutes_before' => 15,
                'status' => $sessionStatus,
                'meeting_status' => LiveClass::MEETING_STATUS_SCHEDULED,
                'is_auto_scheduled' => true,
                'is_one_day_override' => true,
                'is_special_class' => true,
                'original_scheduled_at' => $options['original_scheduled_at'] ?? $startUtc->copy()->utc(),
                'original_end_time' => $options['original_end_time'] ?? $endUtc->copy()->utc(),
                'cancellation_reason' => $reason,
            ]);

            self::upsertSessionJobs($liveClass);
            $fresh = $liveClass->fresh();

            ScheduleChangeLog::create([
                'batch_id' => $batch->id,
                'live_class_id' => $fresh->id,
                'trainer_id' => $effectiveTrainerId,
                'changed_by' => $actor->id,
                'change_type' => $changeType,
                'source' => $source,
                'class_date' => $dateStr,
                'original_scheduled_at' => $options['log_original_scheduled_at'] ?? null,
                'original_end_time' => $options['log_original_end_time'] ?? null,
                'updated_scheduled_at' => $fresh->scheduled_at,
                'updated_end_time' => $fresh->end_time,
                'activate_at' => $fresh->activate_at,
                'deactivate_at' => $fresh->deactivate_at,
                'previous_status' => $options['previous_status'] ?? null,
                'new_status' => $fresh->meeting_status,
                'chatbot_message' => $chatbotMessage,
                'cancellation_reason' => $reason,
                'metadata' => ['timezone' => $tz, 'is_special_class' => true, ...($options['metadata'] ?? [])],
                'modified_at' => now(),
            ]);

            AuditLogService::record(
                "meeting_schedule.{$changeType}",
                "Session scheduled ({$changeType}) for batch #{$batch->id} on {$dateStr}.",
                $actor->id,
                $batch->owner_company_id,
                LiveClass::class,
                $fresh->id,
                ['source' => $source, 'activate_at' => $fresh->activate_at?->toIso8601String()]
            );

            return $fresh;
        });
    }

    /**
     * Move or reschedule a session cleanly: same-day updates modify in place, while cross-date moves mark the
     * regular source session cancelled/overridden (so syncBatchSchedule never recreates it) and create/update target date.
     *
     * @return array{session: LiveClass, original_session: LiveClass, moved: bool, changed: bool}
     */
    public static function moveSessionToDate(
        LiveClass $liveClass,
        Carbon $newStartUtc,
        Carbon $newEndUtc,
        User $actor,
        string $source = 'super_admin',
        ?string $reason = null,
        ?string $newDateStr = null
    ): array {
        $tz = $liveClass->timezone ?: self::DEFAULT_TIMEZONE;
        $origDateStr = $liveClass->class_date?->toDateString()
            ?? $liveClass->scheduled_at?->copy()->timezone($tz)->toDateString();
        $targetDateStr = $newDateStr ?? $newStartUtc->copy()->timezone($tz)->toDateString();

        $sameTimes = $liveClass->scheduled_at?->eq($newStartUtc)
            && $liveClass->end_time?->eq($newEndUtc)
            && ! in_array($liveClass->status, ['cancelled', 'holiday'], true);

        if ($origDateStr === $targetDateStr && $sameTimes) {
            return [
                'session' => $liveClass,
                'original_session' => $liveClass,
                'moved' => false,
                'changed' => false,
            ];
        }

        if ($origDateStr === $targetDateStr || $liveClass->is_special_class || ! $liveClass->batch_id) {
            $updated = self::applyOneDayReschedule(
                $liveClass,
                $newStartUtc,
                $newEndUtc,
                $actor,
                $source === 'super_admin' ? 'super_admin_override' : 'one_day_time_change',
                $source,
                null,
                $reason,
                $liveClass->trainer_id,
                $targetDateStr
            );

            return [
                'session' => $updated,
                'original_session' => $updated,
                'moved' => $origDateStr !== $targetDateStr,
                'changed' => true,
            ];
        }

        return DB::transaction(function () use (
            $liveClass,
            $newStartUtc,
            $newEndUtc,
            $actor,
            $source,
            $reason,
            $tz,
            $origDateStr,
            $targetDateStr
        ) {
            $batch = $liveClass->batch()->with(['course.category', 'trainers'])->firstOrFail();
            $prevStart = $liveClass->scheduled_at?->copy();
            $prevEnd = $liveClass->end_time?->copy();
            $prevStatus = $liveClass->status;

            $timeSummary = $newStartUtc->copy()->timezone($tz)->format('h:i A') . ' - ' . $newEndUtc->copy()->timezone($tz)->format('h:i A');
            $moveNote = trim(($reason ? "{$reason} — " : '') . "Rescheduled to {$targetDateStr} ({$timeSummary})");

            $cancelledOrig = self::applyCancellation(
                $liveClass,
                $actor,
                'rescheduled',
                $source,
                $moveNote,
                null,
                $liveClass->trainer_id
            );

            $courseLabel = $batch->course?->category?->name ?? $batch->course?->title ?? 'Batch';
            $targetDateLabel = Carbon::parse($targetDateStr, $tz)->format('d M');
            $targetReason = $reason ?: "Rescheduled from {$origDateStr}";

            // Only reuse an existing CANCELLED special session on targetDateStr; never overwrite another date's active regular class.
            $reusableTarget = LiveClass::where('batch_id', $batch->id)
                ->whereDate('class_date', $targetDateStr)
                ->where('is_special_class', true)
                ->whereIn('status', ['cancelled', 'holiday'])
                ->first();

            if ($reusableTarget) {
                $targetSession = self::applyOneDayReschedule(
                    $reusableTarget,
                    $newStartUtc,
                    $newEndUtc,
                    $actor,
                    'super_admin_override',
                    $source,
                    null,
                    $targetReason,
                    $liveClass->trainer_id,
                    $targetDateStr
                );
                $targetSession->update([
                    'original_scheduled_at' => $liveClass->original_scheduled_at ?? $prevStart,
                    'original_end_time' => $liveClass->original_end_time ?? $prevEnd,
                    'lesson_id' => $liveClass->lesson_id ?? $targetSession->lesson_id,
                    'topic_title' => $liveClass->topic_title ?? $targetSession->topic_title,
                ]);
                $targetSession = $targetSession->fresh();
            } else {
                $targetSession = self::createSpecialClass(
                    $batch,
                    $targetDateStr,
                    $newStartUtc,
                    $newEndUtc,
                    $actor,
                    $source,
                    null,
                    $targetReason,
                    $liveClass->trainer_id,
                    [
                        'status' => 'rescheduled',
                        'change_type' => 'super_admin_override',
                        'title' => "{$courseLabel} — {$batch->name} ({$targetDateLabel}, Rescheduled)",
                        'lesson_id' => $liveClass->lesson_id,
                        'topic_title' => $liveClass->topic_title,
                        'meeting_url' => $liveClass->meeting_url ?: $batch->meeting_url,
                        'replacement_trainer_id' => $liveClass->replacement_trainer_id,
                        'original_scheduled_at' => $liveClass->original_scheduled_at ?? $prevStart,
                        'original_end_time' => $liveClass->original_end_time ?? $prevEnd,
                        'log_original_scheduled_at' => $prevStart,
                        'log_original_end_time' => $prevEnd,
                        'previous_status' => $prevStatus,
                        'metadata' => ['moved_from_date' => $origDateStr, 'moved_from_live_class_id' => $liveClass->id],
                    ]
                );
            }

            return [
                'session' => $targetSession,
                'original_session' => $cancelledOrig,
                'moved' => true,
                'changed' => true,
            ];
        });
    }

    /**
     * Notify assigned trainers and active enrolled students for a batch/session schedule update with duplicate prevention.
     */
    public static function notifyBatchScheduleParticipants(
        Batch $batch,
        ?LiveClass $session,
        string $eventType,
        string $title,
        string $message,
        array $options = []
    ): array {
        $batch->loadMissing([
            'course:id,title',
            'trainers:id,name,email,company_id,notification_preferences',
        ]);

        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
        $sendEmail = (bool) ($options['send_email'] ?? true);
        $highlightBox = $options['highlight_box'] ?? null;
        $relatedType = $session ? LiveClass::class : Batch::class;
        $relatedId = $session?->id ?? $batch->id;

        $trainerIds = collect($options['trainer_ids'] ?? [])
            ->merge($batch->trainers->pluck('id'))
            ->when($session?->trainer_id, fn ($c) => $c->push($session->trainer_id))
            ->when($session?->replacement_trainer_id, fn ($c) => $c->push($session->replacement_trainer_id))
            ->filter()
            ->unique()
            ->values();

        $studentIds = Enrollment::where('batch_id', $batch->id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->pluck('user_id')
            ->filter()
            ->unique()
            ->values();

        $notifiedTrainerIds = [];
        $notifiedStudentIds = [];

        foreach ($trainerIds as $tid) {
            $trainer = User::find($tid);
            if ($trainer && self::dispatchUniqueNotification(
                $trainer,
                $title,
                $message,
                $eventType,
                '/trainer/live-classes',
                $trainer->company_id ?? $batch->owner_company_id,
                $sendEmail,
                "{$frontendUrl}/trainer/live-classes",
                $highlightBox,
                $relatedType,
                $relatedId
            )) {
                $notifiedTrainerIds[] = $trainer->id;
            }
        }

        foreach ($studentIds as $sid) {
            $student = User::find($sid);
            if ($student && self::dispatchUniqueNotification(
                $student,
                $title,
                $message,
                $eventType,
                '/student/live-classes',
                $student->company_id ?? $batch->owner_company_id,
                $sendEmail,
                "{$frontendUrl}/student/live-classes",
                $highlightBox,
                $relatedType,
                $relatedId
            )) {
                $notifiedStudentIds[] = $student->id;
            }
        }

        return [
            'trainer_ids' => $notifiedTrainerIds,
            'student_ids' => $notifiedStudentIds,
        ];
    }

    /**
     * Dispatch an in-app notification + optional email only if an identical notification was not already sent recently.
     */
    public static function dispatchUniqueNotification(
        User $recipient,
        string $title,
        string $message,
        string $eventType,
        string $actionPath,
        ?int $companyId,
        bool $sendEmail,
        string $fullActionUrl,
        ?string $highlightBox = null,
        ?string $relatedType = null,
        ?int $relatedId = null,
        int $dedupWindowMinutes = 10
    ): bool {
        $alreadySent = Notification::where('user_id', $recipient->id)
            ->where('type', $eventType)
            ->where('title', $title)
            ->where('message', $message)
            ->where('created_at', '>=', now()->subMinutes($dedupWindowMinutes))
            ->exists();

        if ($alreadySent) {
            return false;
        }

        TenantAccessService::notify(
            $recipient->id,
            $title,
            $message,
            $eventType,
            $actionPath,
            $companyId,
            false
        );

        $emailEnabled = $recipient->notification_preferences['email'] ?? true;
        if ($sendEmail && $emailEnabled && ! empty($recipient->email)) {
            TenantAccessService::sendMailSafe(
                $recipient->email,
                new PlatformNotificationMail(
                    mailSubject: "PCS LearnSphere — {$title}",
                    recipientName: $recipient->name,
                    heading: $title,
                    lines: [$message],
                    actionLabel: 'View Class Schedule',
                    actionUrl: $fullActionUrl,
                    highlightBox: $highlightBox
                ),
                $eventType,
                [
                    'company_id' => $companyId,
                    'recipient_user_id' => $recipient->id,
                    'related_type' => $relatedType,
                    'related_id' => $relatedId,
                ]
            );
        }

        return true;
    }

    /**
     * Process all due persistent activation and deactivation jobs atomically.
     *
     * @return array{activated: int, deactivated: int, skipped: int}
     */
    public static function processDueJobs(?Carbon $now = null): array
    {
        $current = ($now ? $now->copy() : now())->utc();
        $activated = 0;
        $deactivated = 0;
        $skipped = 0;

        $dueActivationIds = MeetingLinkJob::where('action', MeetingLinkJob::ACTION_ACTIVATE)
            ->where('status', MeetingLinkJob::STATUS_PENDING)
            ->where('run_at', '<=', $current)
            ->orderBy('run_at')
            ->pluck('id');

        foreach ($dueActivationIds as $jobId) {
            DB::transaction(function () use ($jobId, $current, &$activated, &$skipped) {
                $job = MeetingLinkJob::where('id', $jobId)->lockForUpdate()->first();
                if (! $job || $job->status !== MeetingLinkJob::STATUS_PENDING) {
                    return;
                }

                $lc = LiveClass::where('id', $job->live_class_id)->lockForUpdate()->first();
                if (! $lc || in_array($lc->status, ['cancelled', 'holiday', 'completed'], true) || $lc->meeting_status === LiveClass::MEETING_STATUS_CANCELLED) {
                    $job->update([
                        'status' => MeetingLinkJob::STATUS_CANCELLED,
                        'executed_at' => $current,
                        'attempts' => $job->attempts + 1,
                    ]);
                    $skipped++;
                    return;
                }

                $deactivateAt = $lc->deactivate_at?->copy()->utc()
                    ?? ($lc->end_time?->copy()->utc() ?? $lc->scheduled_at->copy()->utc()->addMinutes((int) ($lc->duration_minutes ?? 60)))->addHours(self::DEACTIVATION_HOURS_AFTER);

                if ($current->gt($deactivateAt)) {
                    $job->update([
                        'status' => MeetingLinkJob::STATUS_SKIPPED,
                        'executed_at' => $current,
                        'attempts' => $job->attempts + 1,
                    ]);
                    $skipped++;
                    return;
                }

                $lc->update([
                    'meeting_status' => LiveClass::MEETING_STATUS_ACTIVE,
                    'activated_at' => $lc->activated_at ?? $current,
                ]);
                $job->update([
                    'status' => MeetingLinkJob::STATUS_COMPLETED,
                    'executed_at' => $current,
                    'attempts' => $job->attempts + 1,
                ]);
                $activated++;
            });
        }

        $dueDeactivationIds = MeetingLinkJob::where('action', MeetingLinkJob::ACTION_DEACTIVATE)
            ->where('status', MeetingLinkJob::STATUS_PENDING)
            ->where('run_at', '<=', $current)
            ->orderBy('run_at')
            ->pluck('id');

        foreach ($dueDeactivationIds as $jobId) {
            DB::transaction(function () use ($jobId, $current, &$deactivated, &$skipped) {
                $job = MeetingLinkJob::where('id', $jobId)->lockForUpdate()->first();
                if (! $job || $job->status !== MeetingLinkJob::STATUS_PENDING) {
                    return;
                }

                $lc = LiveClass::where('id', $job->live_class_id)->lockForUpdate()->first();
                if (! $lc) {
                    $job->update([
                        'status' => MeetingLinkJob::STATUS_SKIPPED,
                        'executed_at' => $current,
                        'attempts' => $job->attempts + 1,
                    ]);
                    $skipped++;
                    return;
                }

                if (in_array($lc->status, ['cancelled', 'holiday'], true) || $lc->meeting_status === LiveClass::MEETING_STATUS_CANCELLED) {
                    $job->update([
                        'status' => MeetingLinkJob::STATUS_CANCELLED,
                        'executed_at' => $current,
                        'attempts' => $job->attempts + 1,
                    ]);
                    $skipped++;
                    return;
                }

                $lc->update([
                    'meeting_status' => LiveClass::MEETING_STATUS_INACTIVE,
                    'deactivated_at' => $lc->deactivated_at ?? $current,
                ]);
                $job->update([
                    'status' => MeetingLinkJob::STATUS_COMPLETED,
                    'executed_at' => $current,
                    'attempts' => $job->attempts + 1,
                ]);
                $deactivated++;
            });
        }

        return [
            'activated' => $activated,
            'deactivated' => $deactivated,
            'skipped' => $skipped,
        ];
    }

    /**
     * Reconcile any due pending jobs immediately when endpoints are accessed.
     */
    public static function reconcileIfDue(?Carbon $now = null): void
    {
        $current = ($now ? $now->copy() : now())->utc();
        if (MeetingLinkJob::where('status', MeetingLinkJob::STATUS_PENDING)->where('run_at', '<=', $current)->exists()) {
            self::processDueJobs($current);
        }
    }

    /**
     * Strictly append-only extension for missing future recurring sessions within the rolling horizon.
     * Never modifies or cancels already-generated schedules, overrides, holidays, or tombstones.
     */
    public static function extendMissingFutureSessions(Batch $batch, int $horizonDays = self::DEFAULT_HORIZON_DAYS): int
    {
        if (empty($batch->meeting_url) || ! in_array($batch->status, ['upcoming', 'active'], true)) {
            return 0;
        }

        $classDays = Batch::normalizeClassDays($batch->class_days ?? []) ?? [];
        if (empty($classDays)) {
            return 0;
        }

        $tz = $batch->timezone ?: self::DEFAULT_TIMEZONE;
        $todayLocal = Carbon::now($tz)->startOfDay();
        $batchStartLocal = $batch->start_date
            ? Carbon::parse($batch->start_date->toDateString(), $tz)->startOfDay()
            : $todayLocal->copy();

        $windowStart = $batchStartLocal->greaterThan($todayLocal) ? $batchStartLocal->copy() : $todayLocal->copy();
        $maxEnd = $windowStart->copy()->addDays(max(1, $horizonDays));
        $batchEndLocal = $batch->end_date
            ? Carbon::parse($batch->end_date->toDateString(), $tz)->startOfDay()
            : null;
        $windowEnd = ($batchEndLocal && $batchEndLocal->lessThan($maxEnd)) ? $batchEndLocal->copy() : $maxEnd;

        if ($windowEnd->lt($windowStart)) {
            return 0;
        }

        $batch->loadMissing(['course.category', 'trainers']);
        $primaryTrainerId = $batch->trainers
            ->sortByDesc(fn ($t) => (bool) ($t->pivot?->is_primary ?? false))
            ->first()?->id
            ?? $batch->course?->instructor_id;

        if (! $primaryTrainerId) {
            return 0;
        }

        $holidays = collect($batch->holidays ?? [])
            ->map(fn ($d) => substr(trim((string) $d), 0, 10))
            ->filter()
            ->unique()
            ->all();
        $startTimeStr = $batch->start_time ?: '10:00';
        $endTimeStr = $batch->end_time;
        $courseLabel = $batch->course?->category?->name ?? $batch->course?->title ?? 'Batch';

        $created = 0;
        $cursor = $windowStart->copy();
        while ($cursor->lte($windowEnd)) {
            $dayShort = $cursor->format('D');
            $dateStr = $cursor->toDateString();

            if (! in_array($dayShort, $classDays, true) || in_array($dateStr, $holidays, true)) {
                $cursor->addDay();
                continue;
            }

            if (self::findBatchSessionForDate($batch->id, $dateStr, $tz)) {
                $cursor->addDay();
                continue;
            }

            [$scheduledAt, $endAt] = self::buildUtcBounds($dateStr, $startTimeStr, $endTimeStr, $tz);
            [$activateAt, $deactivateAt] = self::computeActivationWindow($scheduledAt, $endAt);

            $liveClass = LiveClass::create([
                'company_id' => $batch->owner_company_id,
                'course_id' => $batch->course_id,
                'batch_id' => $batch->id,
                'class_date' => $dateStr,
                'trainer_id' => $primaryTrainerId,
                'title' => "{$courseLabel} — {$batch->name} ({$cursor->format('d M')})",
                'platform' => $batch->platform ?: 'zoom',
                'meeting_url' => $batch->meeting_url,
                'scheduled_at' => $scheduledAt,
                'end_time' => $endAt,
                'activate_at' => $activateAt,
                'deactivate_at' => $deactivateAt,
                'timezone' => $tz,
                'duration_minutes' => max(15, (int) $scheduledAt->diffInMinutes($endAt)),
                'attendance_required' => true,
                'reminder_minutes_before' => 15,
                'status' => 'scheduled',
                'meeting_status' => LiveClass::MEETING_STATUS_SCHEDULED,
                'is_auto_scheduled' => true,
                'is_one_day_override' => false,
                'is_special_class' => false,
                'original_scheduled_at' => $scheduledAt,
                'original_end_time' => $endAt,
            ]);

            self::upsertSessionJobs($liveClass);
            $created++;
            $cursor->addDay();
        }

        if ($created > 0) {
            self::assignMissingLessonsForBatch($batch);
        }

        return $created;
    }

    /**
     * Extend rolling recurring schedules across all active/upcoming batches with meeting URLs.
     */
    public static function extendRollingSchedules(int $horizonDays = self::DEFAULT_HORIZON_DAYS): int
    {
        $batches = Batch::with(['course.category', 'trainers'])
            ->whereIn('status', ['upcoming', 'active'])
            ->whereNotNull('meeting_url')
            ->get();

        $totalSynced = 0;
        foreach ($batches as $batch) {
            $synced = self::syncBatchSchedule($batch, $horizonDays);
            $totalSynced += count($synced);
        }

        return $totalSynced;
    }

    /**
     * Build the ordered curriculum sequence (modules -> lessons, category courses -> lessons, or single course lessons)
     * for a Batch. Single source of truth used by both schedule lesson mapping and day-sequence resolution.
     *
     * @return array{category_name: string, category_courses: \Illuminate\Support\Collection, items: \Illuminate\Support\Collection}
     */
    public static function buildOrderedCurriculumForBatch(Batch $batch): array
    {
        $batch->loadMissing([
            'course.category:id,name',
            'course.modules' => fn ($q) => $q->orderBy('sort_order')->orderBy('id'),
            'course.modules.lessons' => fn ($q) => $q
                ->orderByRaw('COALESCE(day_number, sort_order, id) ASC')
                ->orderBy('sort_order')
                ->orderBy('id'),
        ]);

        $course = $batch->course;
        if (! $course) {
            return [
                'category_name' => 'Batch',
                'category_courses' => collect(),
                'items' => collect(),
            ];
        }

        $courseModules = $course->modules ?? collect();
        $hasNamedModules = $courseModules->count() > 1
            || ($courseModules->count() === 1 && $courseModules->first()->title !== 'Daily Lesson Plan & Curriculum');

        $orderedCurriculum = collect();
        $categoryCourses = collect();

        if ($hasNamedModules) {
            foreach ($courseModules->values() as $modIdx => $mod) {
                foreach ($mod->lessons as $lessonItem) {
                    $orderedCurriculum->push([
                        'module_number' => $modIdx + 1,
                        'module_title' => $mod->title,
                        'lesson' => $lessonItem,
                    ]);
                }
            }
        } elseif ($course->category_id) {
            $categoryCourses = Course::with([
                'lessons' => fn ($q) => $q
                    ->orderByRaw('COALESCE(day_number, sort_order, id) ASC')
                    ->orderBy('sort_order')
                    ->orderBy('id'),
            ])
                ->where('category_id', $course->category_id)
                ->orderBy('id')
                ->get();

            foreach ($categoryCourses->values() as $catIdx => $catCourse) {
                foreach ($catCourse->lessons as $lessonItem) {
                    $orderedCurriculum->push([
                        'module_number' => $catIdx + 1,
                        'module_title' => $catCourse->title,
                        'lesson' => $lessonItem,
                    ]);
                }
            }
        } else {
            $lessons = Lesson::where('course_id', $course->id)
                ->orderByRaw('COALESCE(day_number, sort_order, id) ASC')
                ->orderBy('sort_order')
                ->orderBy('id')
                ->get();
            foreach ($lessons as $lessonItem) {
                $orderedCurriculum->push([
                    'module_number' => null,
                    'module_title' => $course->title,
                    'lesson' => $lessonItem,
                ]);
            }
        }

        return [
            'category_name' => $course->category?->name ?? $course->title,
            'category_courses' => $categoryCourses->map(fn ($c) => ['id' => $c->id, 'title' => $c->title, 'total_days' => $c->total_days])->values(),
            'items' => $orderedCurriculum->values(),
        ];
    }

    /**
     * Persistently attach sequential curriculum lessons to active batch sessions whose lesson_id is still null.
     * Never overwrites an existing lesson_id (so rescheduled, override, and completed sessions preserve their lesson identity).
     * Never assigns the same lesson to two active/completed sessions in the same batch.
     *
     * @return int Number of sessions updated with a lesson_id.
     */
    public static function assignMissingLessonsForBatch(Batch $batch): int
    {
        if (! $batch->course_id) {
            return 0;
        }

        $curriculum = self::buildOrderedCurriculumForBatch($batch);
        $currItems = $curriculum['items'];
        if ($currItems->isEmpty()) {
            return 0;
        }

        $courseLabel = $curriculum['category_name'];
        $sessions = LiveClass::where('batch_id', $batch->id)->get();
        if ($sessions->isEmpty()) {
            return 0;
        }

        $movedIds = [];
        $moveLogs = ScheduleChangeLog::where('batch_id', $batch->id)
            ->whereNotNull('metadata')
            ->get(['metadata']);
        foreach ($moveLogs as $log) {
            $movedId = $log->metadata['moved_from_live_class_id'] ?? null;
            if ($movedId) {
                $movedIds[(int) $movedId] = true;
            }
        }

        $isMovedTombstone = function (LiveClass $session) use ($movedIds): bool {
            if ($session->status !== 'cancelled') {
                return false;
            }
            if (isset($movedIds[(int) $session->id])) {
                return true;
            }
            return is_string($session->cancellation_reason)
                && preg_match('/Rescheduled to \d{4}-\d{2}-\d{2}/i', $session->cancellation_reason) === 1;
        };

        $activeSessions = $sessions
            ->filter(fn (LiveClass $s) => ! in_array($s->status, ['cancelled', 'holiday'], true) && ! $isMovedTombstone($s))
            ->sortBy(function (LiveClass $s) {
                $origTs = ($s->original_scheduled_at ?? $s->scheduled_at)?->timestamp ?? PHP_INT_MAX;
                $schedTs = $s->scheduled_at?->timestamp ?? PHP_INT_MAX;
                return sprintf('%015d-%015d-%010d', $origTs, $schedTs, (int) $s->id);
            })
            ->values();

        // Preserve every lesson already linked to an active/completed session so we never create duplicates.
        $usedLessonIds = $activeSessions
            ->pluck('lesson_id')
            ->filter()
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->flip()
            ->all();

        $nextLessonIdx = 0;
        $updated = 0;

        foreach ($activeSessions as $seqIdx => $session) {
            if ($session->lesson_id) {
                continue;
            }

            $assignedLesson = null;
            while ($nextLessonIdx < $currItems->count()) {
                $candidate = $currItems->get($nextLessonIdx)['lesson'] ?? null;
                $nextLessonIdx++;
                if ($candidate && ! isset($usedLessonIds[(int) $candidate->id])) {
                    $assignedLesson = $candidate;
                    break;
                }
            }

            if (! $assignedLesson) {
                break;
            }

            $seqDay = $seqIdx + 1;
            $updates = [
                'lesson_id' => $assignedLesson->id,
                'topic_title' => $session->topic_title ?: $assignedLesson->title,
            ];

            // Only replace generic auto-scheduled date placeholders; never overwrite custom/rescheduled titles.
            $genericTitlePrefix = "{$courseLabel} — {$batch->name} (";
            if (
                ! $session->is_one_day_override
                && ! $session->is_special_class
                && ! in_array($session->status, ['completed', 'live'], true)
                && is_string($session->title)
                && str_starts_with($session->title, $genericTitlePrefix)
            ) {
                $updates['title'] = "{$courseLabel} — Day {$seqDay}: {$assignedLesson->title}";
            }

            $session->update($updates);
            $usedLessonIds[(int) $assignedLesson->id] = true;
            $updated++;
        }

        return $updated;
    }

    /**
     * Resolve stable curriculum Day sequence, module/lesson mapping, and moved-tombstone flags for LiveClasses.
     *
     * @param  iterable<int, LiveClass>  $liveClasses
     * @return array<int, array<string, mixed>>
     */
    public static function resolveBatchSessionSequenceMap(iterable $liveClasses): array
    {
        $items = collect($liveClasses)->values();
        if ($items->isEmpty()) {
            return [];
        }

        $batchIds = $items->pluck('batch_id')->filter()->unique()->values();
        $batchesById = $batchIds->isNotEmpty()
            ? Batch::with([
                'course.category:id,name',
                'course.modules' => fn ($q) => $q->orderBy('sort_order')->orderBy('id'),
                'course.modules.lessons' => fn ($q) => $q
                    ->orderByRaw('COALESCE(day_number, sort_order, id) ASC')
                    ->orderBy('sort_order')
                    ->orderBy('id'),
            ])->whereIn('id', $batchIds)->get()->keyBy('id')
            : collect();

        $allBatchSessionsByBatch = $batchIds->isNotEmpty()
            ? LiveClass::with('lesson.course:id,title')
                ->whereIn('batch_id', $batchIds)
                ->get()
                ->groupBy('batch_id')
            : collect();

        $movedSourceIdsByBatch = [];
        if ($batchIds->isNotEmpty()) {
            $moveLogs = ScheduleChangeLog::whereIn('batch_id', $batchIds)
                ->whereNotNull('metadata')
                ->get(['batch_id', 'metadata']);
            foreach ($moveLogs as $log) {
                $movedId = $log->metadata['moved_from_live_class_id'] ?? null;
                if ($movedId) {
                    $movedSourceIdsByBatch[(int) $log->batch_id][(int) $movedId] = true;
                }
            }
        }

        $curriculumByBatch = [];
        $sequenceMap = [];

        foreach ($batchIds as $bid) {
            $batch = $batchesById->get($bid);
            $course = $batch?->course;
            if (! $batch || ! $course) {
                continue;
            }

            $built = self::buildOrderedCurriculumForBatch($batch);
            $curriculumByBatch[(int) $bid] = [
                'batch' => $batch,
                'course' => $course,
                'category_name' => $built['category_name'],
                'category_courses' => $built['category_courses'],
                'items' => $built['items'],
            ];

            $batchSessions = $allBatchSessionsByBatch->get($bid, collect());
            $movedIds = $movedSourceIdsByBatch[(int) $bid] ?? [];

            $isMovedTombstone = function (LiveClass $session) use ($movedIds): bool {
                if ($session->status !== 'cancelled') {
                    return false;
                }
                if (isset($movedIds[(int) $session->id])) {
                    return true;
                }
                return is_string($session->cancellation_reason)
                    && preg_match('/Rescheduled to \d{4}-\d{2}-\d{2}/i', $session->cancellation_reason) === 1;
            };

            $activeSessions = $batchSessions
                ->filter(fn (LiveClass $s) => ! in_array($s->status, ['cancelled', 'holiday'], true) && ! $isMovedTombstone($s))
                ->sortBy(function (LiveClass $s) {
                    $origTs = ($s->original_scheduled_at ?? $s->scheduled_at)?->timestamp ?? PHP_INT_MAX;
                    $schedTs = $s->scheduled_at?->timestamp ?? PHP_INT_MAX;
                    return sprintf('%015d-%015d-%010d', $origTs, $schedTs, (int) $s->id);
                })
                ->values();

            $activeSeqById = [];
            foreach ($activeSessions as $idx => $s) {
                $activeSeqById[(int) $s->id] = $idx + 1;
            }

            $curr = $curriculumByBatch[(int) $bid];
            $currItems = $curr['items'];
            $courseLabel = $curr['category_name'];

            foreach ($batchSessions as $s) {
                $tombstone = $isMovedTombstone($s);
                if (in_array($s->status, ['cancelled', 'holiday'], true)) {
                    $sequenceMap[(int) $s->id] = [
                        'sequence_day_number' => null,
                        'is_moved_tombstone' => $tombstone,
                        'module_number' => null,
                        'module_title' => $course->title,
                        'topic_title' => $s->topic_title ?: $s->title,
                        'topics' => [],
                        'effective_lesson_id' => $s->lesson_id,
                        'category_name' => $curr['category_name'],
                        'category_courses' => $curr['category_courses'],
                    ];
                    continue;
                }

                $seqDay = $activeSeqById[(int) $s->id] ?? 1;
                $matchedCurr = null;

                if ($s->lesson_id && $s->lesson) {
                    $matchedCurr = $currItems->first(fn ($entry) => (int) $entry['lesson']->id === (int) $s->lesson_id);
                    if (! $matchedCurr) {
                        $matchedCurr = [
                            'module_number' => null,
                            'module_title' => $s->lesson->course?->title ?? $course->title,
                            'lesson' => $s->lesson,
                        ];
                    }
                } elseif ($seqDay <= $currItems->count()) {
                    $matchedCurr = $currItems->get($seqDay - 1);
                }

                $lessonObj = $matchedCurr['lesson'] ?? null;
                $subtopics = $lessonObj
                    ? array_values(array_filter([
                        ...(is_array($lessonObj->topics) ? $lessonObj->topics : []),
                        ...(is_array($lessonObj->subtopics) ? $lessonObj->subtopics : []),
                    ]))
                    : [];

                $sequenceMap[(int) $s->id] = [
                    'sequence_day_number' => $seqDay,
                    'is_moved_tombstone' => false,
                    'module_number' => $matchedCurr['module_number'] ?? null,
                    'module_title' => $matchedCurr['module_title'] ?? $course->title,
                    'topic_title' => $s->topic_title ?: ($lessonObj?->title ?? "{$courseLabel} — Day {$seqDay} Session"),
                    'topics' => $subtopics,
                    'effective_lesson_id' => $lessonObj?->id,
                    'category_name' => $curr['category_name'],
                    'category_courses' => $curr['category_courses'],
                ];
            }
        }

        // Handle standalone sessions without a batch_id
        foreach ($items as $s) {
            if ($s->batch_id || isset($sequenceMap[(int) $s->id])) {
                continue;
            }
            $lessonObj = $s->lesson;
            $subtopics = $lessonObj
                ? array_values(array_filter([
                    ...(is_array($lessonObj->topics) ? $lessonObj->topics : []),
                    ...(is_array($lessonObj->subtopics) ? $lessonObj->subtopics : []),
                ]))
                : [];
            $sequenceMap[(int) $s->id] = [
                'sequence_day_number' => in_array($s->status, ['cancelled', 'holiday'], true) ? null : ($lessonObj?->day_number ?? null),
                'is_moved_tombstone' => false,
                'module_number' => null,
                'module_title' => $lessonObj?->course?->title ?? $s->course?->title,
                'topic_title' => $s->topic_title ?? $lessonObj?->title ?? $s->title,
                'topics' => $subtopics,
                'effective_lesson_id' => $lessonObj?->id,
                'category_name' => $s->course?->category?->name ?? $s->course?->title,
                'category_courses' => [],
            ];
        }

        return $sequenceMap;
    }

    /**
     * Build UTC start and end timestamps from a local date and HH:MM time strings.
     *
     * @return array{0: Carbon, 1: Carbon}
     */
    public static function buildUtcBounds(string $dateStr, string $startTimeStr, ?string $endTimeStr, string $tz = self::DEFAULT_TIMEZONE): array
    {
        $startLocal = Carbon::parse("{$dateStr} {$startTimeStr}", $tz);
        $endLocal = ! empty($endTimeStr)
            ? Carbon::parse("{$dateStr} {$endTimeStr}", $tz)
            : $startLocal->copy()->addMinutes(60);

        if ($endLocal->lte($startLocal)) {
            $endLocal->addDay();
        }

        return [$startLocal->utc(), $endLocal->utc()];
    }

    private static function upsertSingleJob(
        LiveClass $liveClass,
        string $action,
        Carbon $runAtUtc,
        string $status,
        ?Carbon $executedAt
    ): void {
        MeetingLinkJob::updateOrCreate(
            [
                'live_class_id' => $liveClass->id,
                'action' => $action,
            ],
            [
                'batch_id' => $liveClass->batch_id,
                'run_at' => $runAtUtc->copy()->utc(),
                'status' => $status,
                'executed_at' => $executedAt?->copy()->utc(),
            ]
        );
    }
}
