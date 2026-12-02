<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class QuizAttempt extends Model
{
    protected $fillable = [
        'company_id',
        'student_company_id',
        'quiz_id',
        'student_id',
        'answers',
        'score',
        'total_points',
        'percentage',
        'passed',
        'started_at',
        'attempt_number',
        'needs_manual_grading',
        'trainer_feedback',
        'graded_by',
        'graded_at',
        'completed_at',
    ];

    protected function casts(): array
    {
        return [
            'answers' => 'array',
            'percentage' => 'decimal:2',
            'passed' => 'boolean',
            'needs_manual_grading' => 'boolean',
            'started_at' => 'datetime',
            'graded_at' => 'datetime',
            'completed_at' => 'datetime',
        ];
    }

    public function quiz(): BelongsTo
    {
        return $this->belongsTo(Quiz::class);
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(User::class, 'student_id');
    }
}
