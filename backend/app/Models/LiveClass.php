<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Carbon;

class LiveClass extends Model
{
    public const MEETING_STATUS_SCHEDULED = 'scheduled';
    public const MEETING_STATUS_ACTIVE = 'active';
    public const MEETING_STATUS_INACTIVE = 'inactive';
    public const MEETING_STATUS_CANCELLED = 'cancelled';

    protected $fillable = [
        'company_id',
        'course_id',
        'batch_id',
        'class_date',
        'trainer_id',
        'replacement_trainer_id',
        'lesson_id',
        'topic_title',
        'title',
        'description',
        'platform',
        'meeting_url',
        'scheduled_at',
        'end_time',
        'activate_at',
        'deactivate_at',
        'activated_at',
        'deactivated_at',
        'timezone',
        'duration_minutes',
        'attendance_required',
        'reminder_minutes_before',
        'reminder_sent_at',
        'status',
        'meeting_status',
        'is_auto_scheduled',
        'is_one_day_override',
        'is_special_class',
        'original_scheduled_at',
        'original_end_time',
        'topic_completed',
        'completed_at',
        'cancellation_reason',
        'session_notes',
    ];

    protected function casts(): array
    {
        return [
            'class_date' => 'date',
            'scheduled_at' => 'datetime',
            'end_time' => 'datetime',
            'activate_at' => 'datetime',
            'deactivate_at' => 'datetime',
            'activated_at' => 'datetime',
            'deactivated_at' => 'datetime',
            'original_scheduled_at' => 'datetime',
            'original_end_time' => 'datetime',
            'reminder_sent_at' => 'datetime',
            'completed_at' => 'datetime',
            'attendance_required' => 'boolean',
            'topic_completed' => 'boolean',
            'is_auto_scheduled' => 'boolean',
            'is_one_day_override' => 'boolean',
            'is_special_class' => 'boolean',
        ];
    }

    public function replacementTrainer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'replacement_trainer_id');
    }

    public function lesson(): BelongsTo
    {
        return $this->belongsTo(Lesson::class);
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function course(): BelongsTo
    {
        return $this->belongsTo(Course::class);
    }

    public function batch(): BelongsTo
    {
        return $this->belongsTo(Batch::class);
    }

    public function trainer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'trainer_id');
    }

    public function attendanceRecords(): HasMany
    {
        return $this->hasMany(Attendance::class);
    }

    public function classCompletionUpdate(): HasOne
    {
        return $this->hasOne(ClassCompletionUpdate::class);
    }

    public function meetingLinkJobs(): HasMany
    {
        return $this->hasMany(MeetingLinkJob::class);
    }

    public function scheduleChangeLogs(): HasMany
    {
        return $this->hasMany(ScheduleChangeLog::class);
    }

    /**
     * Check whether a scheduled timestamp falls on Saturday or Sunday in the given timezone.
     */
    public static function isWeekendInTimezone(Carbon|string $dateTime, string $timezone = 'Asia/Kolkata'): bool
    {
        $dt = $dateTime instanceof Carbon
            ? $dateTime->copy()->timezone($timezone)
            : Carbon::parse($dateTime, $timezone);

        return $dt->isWeekend();
    }

    /**
     * Compute server-side time-window access state for this class session.
     *
     * Automated batch sessions enforce [scheduled_at - 2h, end_time + 1h] with
     * statuses: scheduled, active, inactive, cancelled.
     * Legacy manual sessions without activate_at/deactivate_at retain [scheduled_at, end_time].
     *
     * @return array{
     *   state: string,
     *   meeting_status: string,
     *   can_join: bool,
     *   has_started: bool,
     *   has_ended: bool,
     *   can_complete: bool,
     *   starts_at: string|null,
     *   ends_at: string|null,
     *   activate_at: string|null,
     *   deactivate_at: string|null,
     *   timezone: string
     * }
     */
    public function accessState(?Carbon $now = null): array
    {
        $tz = $this->timezone ?: 'Asia/Kolkata';
        $current = ($now ? $now->copy() : now())->timezone($tz);
        $startsAt = $this->scheduled_at?->copy()->timezone($tz);
        $endsAt = ($this->end_time ?? $this->scheduled_at?->copy()->addMinutes((int) ($this->duration_minutes ?? 60)))?->copy()->timezone($tz);
        $activateAt = $this->activate_at?->copy()->timezone($tz);
        $deactivateAt = $this->deactivate_at?->copy()->timezone($tz);
        $hasStarted = $startsAt ? $current->gte($startsAt) : false;
        $hasEnded = $endsAt ? $current->gte($endsAt) : false;

        if ($this->meeting_status === self::MEETING_STATUS_CANCELLED || in_array($this->status, ['cancelled', 'holiday', 'completed'], true)) {
            $isCancelled = $this->meeting_status === self::MEETING_STATUS_CANCELLED || in_array($this->status, ['cancelled', 'holiday'], true);
            return [
                'state' => $isCancelled ? ($this->status === 'holiday' ? 'holiday' : 'cancelled') : 'completed',
                'meeting_status' => $isCancelled ? self::MEETING_STATUS_CANCELLED : self::MEETING_STATUS_INACTIVE,
                'can_join' => false,
                'has_started' => $hasStarted,
                'has_ended' => $hasEnded,
                'can_complete' => false,
                'starts_at' => $startsAt?->toIso8601String(),
                'ends_at' => $endsAt?->toIso8601String(),
                'activate_at' => $activateAt?->toIso8601String(),
                'deactivate_at' => $deactivateAt?->toIso8601String(),
                'timezone' => $tz,
            ];
        }

        if (! $startsAt || ! $endsAt) {
            return [
                'state' => $this->is_auto_scheduled ? self::MEETING_STATUS_SCHEDULED : 'upcoming',
                'meeting_status' => self::MEETING_STATUS_SCHEDULED,
                'can_join' => false,
                'has_started' => false,
                'has_ended' => false,
                'can_complete' => false,
                'starts_at' => $startsAt?->toIso8601String(),
                'ends_at' => $endsAt?->toIso8601String(),
                'activate_at' => $activateAt?->toIso8601String(),
                'deactivate_at' => $deactivateAt?->toIso8601String(),
                'timezone' => $tz,
            ];
        }

        if ($this->is_auto_scheduled || $activateAt !== null || $deactivateAt !== null) {
            $windowStart = $activateAt ?? $startsAt->copy()->subHours(2);
            $windowEnd = $deactivateAt ?? $endsAt->copy()->addHour();

            if ($current->lt($windowStart)) {
                $state = self::MEETING_STATUS_SCHEDULED;
                $meetingStatus = self::MEETING_STATUS_SCHEDULED;
                $canJoin = false;
            } elseif ($current->lte($windowEnd)) {
                $state = self::MEETING_STATUS_ACTIVE;
                $meetingStatus = self::MEETING_STATUS_ACTIVE;
                $canJoin = true;
            } else {
                $state = self::MEETING_STATUS_INACTIVE;
                $meetingStatus = self::MEETING_STATUS_INACTIVE;
                $canJoin = false;
            }

            return [
                'state' => $state,
                'meeting_status' => $meetingStatus,
                'can_join' => $canJoin,
                'has_started' => $hasStarted,
                'has_ended' => $hasEnded,
                'can_complete' => $hasEnded,
                'starts_at' => $startsAt->toIso8601String(),
                'ends_at' => $endsAt->toIso8601String(),
                'activate_at' => $windowStart->toIso8601String(),
                'deactivate_at' => $windowEnd->toIso8601String(),
                'timezone' => $tz,
            ];
        }

        if ($current->lt($startsAt)) {
            $state = 'upcoming';
            $meetingStatus = self::MEETING_STATUS_SCHEDULED;
            $canJoin = false;
        } elseif ($current->lte($endsAt)) {
            $state = 'active';
            $meetingStatus = self::MEETING_STATUS_ACTIVE;
            $canJoin = true;
        } else {
            $state = 'expired';
            $meetingStatus = self::MEETING_STATUS_INACTIVE;
            $canJoin = false;
        }

        return [
            'state' => $state,
            'meeting_status' => $meetingStatus,
            'can_join' => $canJoin,
            'has_started' => $hasStarted,
            'has_ended' => $hasEnded,
            'can_complete' => $hasEnded,
            'starts_at' => $startsAt->toIso8601String(),
            'ends_at' => $endsAt->toIso8601String(),
            'activate_at' => null,
            'deactivate_at' => null,
            'timezone' => $tz,
        ];
    }
}
