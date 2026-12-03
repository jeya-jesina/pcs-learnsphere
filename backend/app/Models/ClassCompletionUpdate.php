<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ClassCompletionUpdate extends Model
{
    protected $fillable = [
        'company_id',
        'batch_id',
        'course_id',
        'live_class_id',
        'lesson_id',
        'trainer_id',
        'day_number',
        'class_date',
        'topic_covered',
        'actual_start_time',
        'actual_end_time',
        'class_summary',
        'notes_summary',
        'notes_file_path',
        'notes_file_name',
        'tasks_assigned',
        'student_participation',
        'completion_status',
        'additional_remarks',
        'review_status',
        'confirmed_by',
        'confirmed_at',
        'review_notes',
    ];

    protected function casts(): array
    {
        return [
            'class_date' => 'date',
            'confirmed_at' => 'datetime',
        ];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function batch(): BelongsTo
    {
        return $this->belongsTo(Batch::class);
    }

    public function course(): BelongsTo
    {
        return $this->belongsTo(Course::class);
    }

    public function liveClass(): BelongsTo
    {
        return $this->belongsTo(LiveClass::class);
    }

    public function lesson(): BelongsTo
    {
        return $this->belongsTo(Lesson::class);
    }

    public function trainer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'trainer_id');
    }

    public function confirmer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'confirmed_by');
    }
}
