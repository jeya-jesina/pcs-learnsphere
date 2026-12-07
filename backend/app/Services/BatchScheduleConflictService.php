<?php

namespace App\Services;

use App\Models\Batch;
use App\Models\Enrollment;
use App\Models\TrainerAssignment;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class BatchScheduleConflictService
{
    public const ACTIVE_BATCH_STATUSES = ['upcoming', 'active'];

    /**
     * Determine whether two batch schedules overlap in date range, weekdays, and time slot.
     */
    public static function batchesOverlap(Batch|array $a, Batch|array $b): bool
    {
        $aStatus = $a instanceof Batch ? $a->status : ($a['status'] ?? 'active');
        $bStatus = $b instanceof Batch ? $b->status : ($b['status'] ?? 'active');

        if (! in_array($aStatus, self::ACTIVE_BATCH_STATUSES, true) || ! in_array($bStatus, self::ACTIVE_BATCH_STATUSES, true)) {
            return false;
        }

        // 1. Both schedules must specify a start_time to compare time slots.
        $aStartTime = $a instanceof Batch ? $a->start_time : ($a['start_time'] ?? null);
        $bStartTime = $b instanceof Batch ? $b->start_time : ($b['start_time'] ?? null);
        if (empty($aStartTime) || empty($bStartTime)) {
            return false;
        }

        // 2. Date range overlap check
        $aStartDate = self::toDateString($a instanceof Batch ? $a->start_date : ($a['start_date'] ?? null));
        $aEndDate = self::toDateString($a instanceof Batch ? $a->end_date : ($a['end_date'] ?? null));
        $bStartDate = self::toDateString($b instanceof Batch ? $b->start_date : ($b['start_date'] ?? null));
        $bEndDate = self::toDateString($b instanceof Batch ? $b->end_date : ($b['end_date'] ?? null));

        if ($aStartDate && $bEndDate && $aStartDate > $bEndDate) {
            return false;
        }
        if ($bStartDate && $aEndDate && $bStartDate > $aEndDate) {
            return false;
        }

        // 3. Weekday overlap check (if both define class_days)
        $aDays = self::normalizeDays($a instanceof Batch ? ($a->class_days ?? []) : ($a['class_days'] ?? []));
        $bDays = self::normalizeDays($b instanceof Batch ? ($b->class_days ?? []) : ($b['class_days'] ?? []));
        if (! empty($aDays) && ! empty($bDays) && empty(array_intersect($aDays, $bDays))) {
            return false;
        }

        // 4. Time-of-day overlap check (normalized to UTC on a reference date)
        $aTz = ($a instanceof Batch ? $a->timezone : ($a['timezone'] ?? null)) ?: 'Asia/Kolkata';
        $bTz = ($b instanceof Batch ? $b->timezone : ($b['timezone'] ?? null)) ?: 'Asia/Kolkata';
        $aEndTime = $a instanceof Batch ? $a->end_time : ($a['end_time'] ?? null);
        $bEndTime = $b instanceof Batch ? $b->end_time : ($b['end_time'] ?? null);

        [$aStartTs, $aEndTs] = self::timeInterval($aStartTime, $aEndTime, $aTz);
        [$bStartTs, $bEndTs] = self::timeInterval($bStartTime, $bEndTime, $bTz);

        if ($aStartTs === null || $bStartTs === null) {
            return false;
        }

        // Half-open interval overlap: back-to-back slots like 10:00-11:00 and 11:00-12:00 do NOT conflict.
        return $aStartTs < $bEndTs && $bStartTs < $aEndTs;
    }

    /**
     * Find an active/upcoming batch where the given trainer is already scheduled at an overlapping time.
     */
    public static function findTrainerConflict(int $trainerId, Batch|array $candidateSchedule, ?int $ignoreBatchId = null): ?Batch
    {
        $pivotBatchIds = DB::table('batch_trainers')
            ->where('trainer_id', $trainerId)
            ->pluck('batch_id');

        $sharedBatchIds = TrainerAssignment::where('trainer_id', $trainerId)
            ->whereIn('status', ['assigned', 'active'])
            ->whereNotNull('batch_id')
            ->pluck('batch_id');

        $batchIds = $pivotBatchIds->merge($sharedBatchIds)->unique()->filter()->values();
        if ($batchIds->isEmpty()) {
            return null;
        }

        $batches = Batch::whereIn('id', $batchIds)
            ->whereIn('status', self::ACTIVE_BATCH_STATUSES)
            ->when($ignoreBatchId, fn ($q) => $q->where('id', '!=', $ignoreBatchId))
            ->get();

        foreach ($batches as $existing) {
            if (self::batchesOverlap($existing, $candidateSchedule)) {
                return $existing;
            }
        }

        return null;
    }

    /**
     * Find an active/upcoming batch where the given student is already enrolled at an overlapping time.
     */
    public static function findStudentConflict(int $studentId, Batch|array $candidateSchedule, ?int $ignoreBatchId = null): ?Batch
    {
        $batchIds = Enrollment::where('user_id', $studentId)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->whereNotNull('batch_id')
            ->pluck('batch_id')
            ->unique()
            ->filter()
            ->values();

        if ($batchIds->isEmpty()) {
            return null;
        }

        $batches = Batch::whereIn('id', $batchIds)
            ->whereIn('status', self::ACTIVE_BATCH_STATUSES)
            ->when($ignoreBatchId, fn ($q) => $q->where('id', '!=', $ignoreBatchId))
            ->get();

        foreach ($batches as $existing) {
            if (self::batchesOverlap($existing, $candidateSchedule)) {
                return $existing;
            }
        }

        return null;
    }

    public static function formatTrainerConflictMessage(User $trainer, Batch $conflictBatch): string
    {
        $schedule = self::describeBatchSchedule($conflictBatch);

        return "Already this trainer ({$trainer->name}) is added to another batch at the same time ({$conflictBatch->name} · {$schedule}). Choose a different timing.";
    }

    public static function formatStudentConflictMessage(User $student, Batch $conflictBatch): string
    {
        $schedule = self::describeBatchSchedule($conflictBatch);

        return "Already this student ({$student->name}) is added to another batch at the same time ({$conflictBatch->name} · {$schedule}). Choose a different timing.";
    }

    public static function describeBatchSchedule(Batch $batch): string
    {
        if (! empty($batch->schedule_summary)) {
            return $batch->schedule_summary;
        }

        $days = ! empty($batch->class_days) ? implode(' / ', $batch->class_days) : 'Scheduled days';
        $time = $batch->start_time ? ($batch->start_time . ($batch->end_time ? " - {$batch->end_time}" : '')) : '';

        return trim($days . ($time ? " · {$time}" : ''));
    }

    private static function toDateString(mixed $date): ?string
    {
        if ($date instanceof Carbon || $date instanceof \DateTimeInterface) {
            return $date->format('Y-m-d');
        }
        if (is_string($date) && trim($date) !== '') {
            return substr(trim($date), 0, 10);
        }

        return null;
    }

    private static function normalizeDays(array $days): array
    {
        if (empty($days)) {
            return [];
        }

        return Batch::normalizeClassDays($days) ?? array_values(array_filter(array_map('strval', $days)));
    }

    /**
     * Convert HH:MM time bounds into UTC timestamps on a fixed reference date for overlap comparison.
     *
     * @return array{0: int|null, 1: int|null}
     */
    private static function timeInterval(string $startTime, ?string $endTime, string $timezone): array
    {
        try {
            $tz = in_array($timezone, timezone_identifiers_list(), true) ? $timezone : 'Asia/Kolkata';
            $start = Carbon::parse('2026-01-05 ' . trim($startTime), $tz)->utc();
            $end = ! empty($endTime)
                ? Carbon::parse('2026-01-05 ' . trim($endTime), $tz)->utc()
                : $start->copy()->addMinutes(60);

            if ($end->lessThanOrEqualTo($start)) {
                $end->addDay();
            }

            return [$start->getTimestamp(), $end->getTimestamp()];
        } catch (\Throwable) {
            return [null, null];
        }
    }
}
