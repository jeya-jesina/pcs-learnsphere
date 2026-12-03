<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class DailyTask extends Model
{
    protected $fillable = [
        'company_id',
        'course_id',
        'batch_id',
        'assigned_student_ids',
        'lesson_id',
        'trainer_id',
        'title',
        'description',
        'instructions',
        'attachment_path',
        'submission_type',
        'start_date',
        'due_date',
        'max_marks',
        'allow_resubmit',
        'status',
    ];

    protected function casts(): array
    {
        return [
            'assigned_student_ids' => 'array',
            'start_date' => 'date',
            'due_date' => 'datetime',
            'allow_resubmit' => 'boolean',
        ];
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

    public function lesson(): BelongsTo
    {
        return $this->belongsTo(Lesson::class);
    }

    public function trainer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'trainer_id');
    }

    public function submissions(): HasMany
    {
        return $this->hasMany(DailyTaskSubmission::class, 'task_id');
    }
}
