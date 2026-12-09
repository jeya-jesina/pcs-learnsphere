<?php

namespace App\Services;

use App\Models\Batch;
use App\Models\Lesson;
use App\Models\LiveClass;
use App\Models\MeetingLinkJob;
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
        if (empty($batch->meeting_url) || ! in_array($batch->status, ['upcoming', 'active'], true)) {
            return [];
        }

        $batch->loadMissing(['course.category', 'trainers']);

        $tz = $batch->timezone ?: self::DEFAULT_TIMEZONE;
        $classDays = Batch::normalizeClassDays($batch->class_days ?? []) ?? [];
        if (empty($classDays)) {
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
            ? Lesson::where('course_id', $batch->course_id)
                ->orderByRaw('COALESCE(day_number, sort_order, id) ASC')
                ->orderBy('sort_order')
                ->first()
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
                    'original_scheduled_at' => $existing->original_scheduled_at ?? $scheduledAt,
                    'original_end_time' => $existing->original_end_time ?? $endAt,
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

        return $synced;
    }

    /**
     * Find an existing session for a batch on a specific local date (Y-m-d).
     */
    public static function findBatchSessionForDate(int $batchId, string $dateStr, string $tz = self::DEFAULT_TIMEZONE): ?LiveClass
    {
        $byClassDate = LiveClass::where('batch_id', $batchId)
            ->whereDate('class_date', $dateStr)
            ->orderByRaw("CASE WHEN status IN ('cancelled', 'holiday') THEN 1 ELSE 0 END")
            ->first();

        if ($byClassDate) {
            return $byClassDate;
        }

        $dayStartUtc = Carbon::parse("{$dateStr} 00:00:00", $tz)->utc();
        $dayEndUtc = Carbon::parse("{$dateStr} 23:59:59", $tz)->utc();

        return LiveClass::where('batch_id', $batchId)
            ->whereBetween('scheduled_at', [$dayStartUtc, $dayEndUtc])
            ->orderByRaw("CASE WHEN status IN ('cancelled', 'holiday') THEN 1 ELSE 0 END")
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
     * Create a special one-off class session for a batch and schedule its activation/deactivation jobs.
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
        ?int $trainerId = null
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
            $trainerId
        ) {
            $batch->loadMissing(['course.category', 'trainers']);
            $tz = $batch->timezone ?: self::DEFAULT_TIMEZONE;
            [$activateAt, $deactivateAt] = self::computeActivationWindow($startUtc, $endUtc);
            $effectiveTrainerId = $trainerId ?? $batch->trainers->first()?->id ?? $batch->course?->instructor_id ?? $actor->id;
            $courseLabel = $batch->course?->category?->name ?? $batch->course?->title ?? 'Batch';

            $liveClass = LiveClass::create([
                'company_id' => $batch->owner_company_id,
                'course_id' => $batch->course_id,
                'batch_id' => $batch->id,
                'class_date' => $dateStr,
                'trainer_id' => $effectiveTrainerId,
                'title' => "{$courseLabel} — Special Class (" . Carbon::parse($dateStr, $tz)->format('d M') . ')',
                'platform' => $batch->platform ?: 'zoom',
                'meeting_url' => $batch->meeting_url,
                'scheduled_at' => $startUtc->copy()->utc(),
                'end_time' => $endUtc->copy()->utc(),
                'activate_at' => $activateAt,
                'deactivate_at' => $deactivateAt,
                'timezone' => $tz,
                'duration_minutes' => max(15, (int) $startUtc->diffInMinutes($endUtc)),
                'attendance_required' => true,
                'reminder_minutes_before' => 15,
                'status' => 'scheduled',
                'meeting_status' => LiveClass::MEETING_STATUS_SCHEDULED,
                'is_auto_scheduled' => true,
                'is_one_day_override' => true,
                'is_special_class' => true,
                'original_scheduled_at' => $startUtc->copy()->utc(),
                'original_end_time' => $endUtc->copy()->utc(),
                'cancellation_reason' => $reason,
            ]);

            self::upsertSessionJobs($liveClass);
            $fresh = $liveClass->fresh();

            ScheduleChangeLog::create([
                'batch_id' => $batch->id,
                'live_class_id' => $fresh->id,
                'trainer_id' => $effectiveTrainerId,
                'changed_by' => $actor->id,
                'change_type' => 'special_class',
                'source' => $source,
                'class_date' => $dateStr,
                'original_scheduled_at' => null,
                'original_end_time' => null,
                'updated_scheduled_at' => $fresh->scheduled_at,
                'updated_end_time' => $fresh->end_time,
                'activate_at' => $fresh->activate_at,
                'deactivate_at' => $fresh->deactivate_at,
                'previous_status' => null,
                'new_status' => $fresh->meeting_status,
                'chatbot_message' => $chatbotMessage,
                'cancellation_reason' => $reason,
                'metadata' => ['timezone' => $tz, 'is_special_class' => true],
                'modified_at' => now(),
            ]);

            AuditLogService::record(
                'meeting_schedule.special_class',
                "Special class scheduled for batch #{$batch->id} on {$dateStr}.",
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
