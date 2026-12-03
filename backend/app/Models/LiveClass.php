<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Carbon;

class LiveClass extends Model
{
    protected $fillable = [
        'company_id',
        'course_id',
        'batch_id',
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
        'timezone',
        'duration_minutes',
        'attendance_required',
        'reminder_minutes_before',
        'reminder_sent_at',
        'status',
        'topic_completed',
        'completed_at',
        'cancellation_reason',
        'session_notes',
    ];

    protected function casts(): array
    {
        return [
            'scheduled_at' => 'datetime',
            'end_time' => 'datetime',
            'reminder_sent_at' => 'datetime',
            'completed_at' => 'datetime',
            'attendance_required' => 'boolean',
            'topic_completed' => 'boolean',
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
     * @return array{state: string, can_join: bool, starts_at: string|null, ends_at: string|null, timezone: string}
     */
    public function accessState(?Carbon $now = null): array
    {
        $tz = $this->timezone ?: 'Asia/Kolkata';
        $current = ($now ? $now->copy() : now())->timezone($tz);
        $startsAt = $this->scheduled_at?->copy()->timezone($tz);
        $endsAt = ($this->end_time ?? $this->scheduled_at?->copy()->addMinutes((int) ($this->duration_minutes ?? 60)))?->copy()->timezone($tz);

        if (in_array($this->status, ['cancelled', 'holiday', 'completed'], true)) {
            return [
                'state' => $this->status,
                'can_join' => false,
                'starts_at' => $startsAt?->toIso8601String(),
                'ends_at' => $endsAt?->toIso8601String(),
                'timezone' => $tz,
            ];
        }

        if (! $startsAt || ! $endsAt) {
            return [
                'state' => 'upcoming',
                'can_join' => false,
                'starts_at' => $startsAt?->toIso8601String(),
                'ends_at' => $endsAt?->toIso8601String(),
                'timezone' => $tz,
            ];
        }

        if ($current->lt($startsAt)) {
            $state = 'upcoming';
            $canJoin = false;
        } elseif ($current->lte($endsAt)) {
            $state = 'active';
            $canJoin = true;
        } else {
            $state = 'expired';
            $canJoin = false;
        }

        return [
            'state' => $state,
            'can_join' => $canJoin,
            'starts_at' => $startsAt->toIso8601String(),
            'ends_at' => $endsAt->toIso8601String(),
            'timezone' => $tz,
        ];
    }
}
