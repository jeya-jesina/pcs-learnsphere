<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ScheduleChangeLog extends Model
{
    protected $fillable = [
        'batch_id',
        'live_class_id',
        'trainer_id',
        'changed_by',
        'change_type',
        'source',
        'class_date',
        'original_scheduled_at',
        'original_end_time',
        'updated_scheduled_at',
        'updated_end_time',
        'activate_at',
        'deactivate_at',
        'previous_status',
        'new_status',
        'chatbot_message',
        'cancellation_reason',
        'metadata',
        'modified_at',
    ];

    protected function casts(): array
    {
        return [
            'class_date' => 'date',
            'original_scheduled_at' => 'datetime',
            'original_end_time' => 'datetime',
            'updated_scheduled_at' => 'datetime',
            'updated_end_time' => 'datetime',
            'activate_at' => 'datetime',
            'deactivate_at' => 'datetime',
            'modified_at' => 'datetime',
            'metadata' => 'array',
        ];
    }

    public function batch(): BelongsTo
    {
        return $this->belongsTo(Batch::class);
    }

    public function liveClass(): BelongsTo
    {
        return $this->belongsTo(LiveClass::class);
    }

    public function trainer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'trainer_id');
    }

    public function changer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'changed_by');
    }
}
