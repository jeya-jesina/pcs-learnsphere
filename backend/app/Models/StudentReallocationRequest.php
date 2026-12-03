<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StudentReallocationRequest extends Model
{
    protected $fillable = [
        'company_id',
        'student_id',
        'current_batch_id',
        'course_id',
        'reason',
        'missed_from_date',
        'missed_to_date',
        'consecutive_absences',
        'request_details',
        'status',
        'target_batch_id',
        'assigned_trainer_id',
        'reviewed_by',
        'reviewed_at',
        'admin_notes',
    ];

    protected function casts(): array
    {
        return [
            'missed_from_date' => 'date',
            'missed_to_date' => 'date',
            'reviewed_at' => 'datetime',
        ];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(User::class, 'student_id');
    }

    public function currentBatch(): BelongsTo
    {
        return $this->belongsTo(Batch::class, 'current_batch_id');
    }

    public function targetBatch(): BelongsTo
    {
        return $this->belongsTo(Batch::class, 'target_batch_id');
    }

    public function course(): BelongsTo
    {
        return $this->belongsTo(Course::class);
    }

    public function assignedTrainer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_trainer_id');
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by');
    }
}
