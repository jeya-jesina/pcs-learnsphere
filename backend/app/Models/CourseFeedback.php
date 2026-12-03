<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CourseFeedback extends Model
{
    protected $table = 'course_feedback';

    protected $fillable = [
        'company_id',
        'course_id',
        'batch_id',
        'trainer_id',
        'student_id',
        'course_rating',
        'trainer_rating',
        'experience_rating',
        'comments',
        'feedback_requested_at',
        'submitted_at',
    ];

    protected function casts(): array
    {
        return [
            'feedback_requested_at' => 'datetime',
            'submitted_at' => 'datetime',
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

    public function trainer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'trainer_id');
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(User::class, 'student_id');
    }
}
