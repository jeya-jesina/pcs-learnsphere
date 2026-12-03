<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TrainerReplacement extends Model
{
    protected $fillable = [
        'company_id',
        'course_id',
        'batch_id',
        'live_class_id',
        'original_trainer_id',
        'replacement_trainer_id',
        'start_date',
        'end_date',
        'reason',
        'assigned_by',
        'status',
    ];

    protected function casts(): array
    {
        return [
            'start_date' => 'date',
            'end_date' => 'date',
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

    public function liveClass(): BelongsTo
    {
        return $this->belongsTo(LiveClass::class);
    }

    public function originalTrainer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'original_trainer_id');
    }

    public function replacementTrainer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'replacement_trainer_id');
    }

    public function assigner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_by');
    }
}
