<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ChatbotScheduleContext extends Model
{
    public const STATUS_AWAITING = 'awaiting_clarification';
    public const STATUS_RESOLVED = 'resolved';
    public const STATUS_CANCELLED = 'cancelled';

    protected $fillable = [
        'user_id',
        'batch_id',
        'discussion_id',
        'intent',
        'pending_field',
        'parsed_payload',
        'status',
        'expires_at',
    ];

    protected function casts(): array
    {
        return [
            'parsed_payload' => 'array',
            'expires_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function batch(): BelongsTo
    {
        return $this->belongsTo(Batch::class);
    }

    public function discussion(): BelongsTo
    {
        return $this->belongsTo(CourseDiscussion::class, 'discussion_id');
    }
}
