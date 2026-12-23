<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TrainerAssignment extends Model
{
    protected $fillable = [
        'company_id',
        'trainer_company_id',
        'trainer_id',
        'course_id',
        'batch_id',
        'trainer_request_id',
        'assigned_by',
        'start_date',
        'end_date',
        'expires_at',
        'class_days',
        'start_time',
        'end_time',
        'timezone',
        'platform',
        'meeting_url',
        'schedule_summary',
        'schedule_notes',
        'agreement_notes',
        'status',
    ];

    protected function casts(): array
    {
        return [
            'start_date' => 'date',
            'end_date' => 'date',
            'expires_at' => 'date',
            'class_days' => 'array',
        ];
    }

    public function batch(): BelongsTo
    {
        return $this->belongsTo(Batch::class);
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class, 'company_id');
    }

    public function trainerCompany(): BelongsTo
    {
        return $this->belongsTo(Company::class, 'trainer_company_id');
    }

    public function trainer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'trainer_id');
    }

    public function course(): BelongsTo
    {
        return $this->belongsTo(Course::class);
    }

    public function trainerRequest(): BelongsTo
    {
        return $this->belongsTo(TrainerRequest::class);
    }

    public function assigner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_by');
    }
}
