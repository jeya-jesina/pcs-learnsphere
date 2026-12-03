<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

class TrainerRequest extends Model
{
    protected $fillable = [
        'company_id',
        'provider_company_id',
        'requested_by',
        'course_id',
        'batch_id',
        'requested_trainer_id',
        'skill_area',
        'student_count',
        'preferred_batch_name',
        'preferred_start_date',
        'preferred_end_date',
        'preferred_class_days',
        'preferred_class_time',
        'expected_duration',
        'notes',
        'status',
        'reviewed_by',
        'review_notes',
        'reviewed_at',
    ];

    protected function casts(): array
    {
        return [
            'preferred_start_date' => 'date',
            'preferred_end_date' => 'date',
            'preferred_class_days' => 'array',
            'reviewed_at' => 'datetime',
        ];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function providerCompany(): BelongsTo
    {
        return $this->belongsTo(Company::class, 'provider_company_id');
    }

    public function requestedTrainer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'requested_trainer_id');
    }

    public function batch(): BelongsTo
    {
        return $this->belongsTo(Batch::class);
    }

    public function requester(): BelongsTo
    {
        return $this->belongsTo(User::class, 'requested_by');
    }

    public function course(): BelongsTo
    {
        return $this->belongsTo(Course::class);
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by');
    }

    public function assignment(): HasOne
    {
        return $this->hasOne(TrainerAssignment::class);
    }
}
