<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Batch extends Model
{
    protected $fillable = [
        'course_id',
        'offering_id',
        'owner_company_id',
        'institution_id',
        'batch_code',
        'name',
        'batch_type',
        'schedule_summary',
        'class_days',
        'start_time',
        'end_time',
        'timezone',
        'platform',
        'meeting_url',
        'start_date',
        'end_date',
        'holidays',
        'max_capacity',
        'status',
    ];

    protected function casts(): array
    {
        return [
            'class_days' => 'array',
            'holidays' => 'array',
            'start_date' => 'date',
            'end_date' => 'date',
        ];
    }

    public function course(): BelongsTo
    {
        return $this->belongsTo(Course::class);
    }

    public function offering(): BelongsTo
    {
        return $this->belongsTo(CompanyCourseOffering::class, 'offering_id');
    }

    public function ownerCompany(): BelongsTo
    {
        return $this->belongsTo(Company::class, 'owner_company_id');
    }

    public function institution(): BelongsTo
    {
        return $this->belongsTo(Institution::class);
    }

    public function participatingCompanies(): BelongsToMany
    {
        return $this->belongsToMany(Company::class, 'batch_companies', 'batch_id', 'company_id')->withTimestamps();
    }

    public function trainers(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'batch_trainers', 'batch_id', 'trainer_id')
            ->withPivot(['is_primary', 'assigned_by'])
            ->withTimestamps();
    }

    public function enrollments(): HasMany
    {
        return $this->hasMany(Enrollment::class);
    }

    public function liveClasses(): HasMany
    {
        return $this->hasMany(LiveClass::class);
    }

    public function meetingLinkJobs(): HasMany
    {
        return $this->hasMany(MeetingLinkJob::class);
    }

    public function scheduleChangeLogs(): HasMany
    {
        return $this->hasMany(ScheduleChangeLog::class);
    }

    public function dailyTasks(): HasMany
    {
        return $this->hasMany(DailyTask::class);
    }

    public function discussion(): HasOne
    {
        return $this->hasOne(CourseDiscussion::class, 'batch_id');
    }

    /**
     * Normalize class_days inputs (short or full weekday names Mon-Sun).
     * Returns null if any entry is not a valid day of the week.
     */
    public static function normalizeClassDays(array $rawDays): ?array
    {
        $map = [
            'mon' => 'Mon',
            'monday' => 'Mon',
            'tue' => 'Tue',
            'tues' => 'Tue',
            'tuesday' => 'Tue',
            'wed' => 'Wed',
            'wednesday' => 'Wed',
            'thu' => 'Thu',
            'thur' => 'Thu',
            'thurs' => 'Thu',
            'thursday' => 'Thu',
            'fri' => 'Fri',
            'friday' => 'Fri',
            'sat' => 'Sat',
            'saturday' => 'Sat',
            'sun' => 'Sun',
            'sunday' => 'Sun',
        ];

        $normalized = [];
        foreach ($rawDays as $day) {
            $key = strtolower(trim((string) $day));
            if (! isset($map[$key])) {
                return null;
            }
            $normalized[] = $map[$key];
        }

        return array_values(array_unique($normalized));
    }
}
