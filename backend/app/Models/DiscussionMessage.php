<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class DiscussionMessage extends Model
{
    use SoftDeletes;

    protected $fillable = [
        'discussion_id',
        'user_id',
        'parent_id',
        'lesson_id',
        'live_class_id',
        'assignment_id',
        'message_type',
        'body',
        'resource_url',
        'attachment_path',
        'attachment_name',
        'poll_data',
        'reactions',
        'is_pinned',
        'is_bot',
        'bot_metadata',
        'material_metadata',
        'edited_at',
    ];

    protected function casts(): array
    {
        return [
            'poll_data' => 'array',
            'reactions' => 'array',
            'bot_metadata' => 'array',
            'material_metadata' => 'array',
            'is_pinned' => 'boolean',
            'is_bot' => 'boolean',
            'edited_at' => 'datetime',
        ];
    }

    public function discussion(): BelongsTo
    {
        return $this->belongsTo(CourseDiscussion::class, 'discussion_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function parent(): BelongsTo
    {
        return $this->belongsTo(DiscussionMessage::class, 'parent_id');
    }

    public function replies(): HasMany
    {
        return $this->hasMany(DiscussionMessage::class, 'parent_id');
    }

    public function lesson(): BelongsTo
    {
        return $this->belongsTo(Lesson::class);
    }

    public function liveClass(): BelongsTo
    {
        return $this->belongsTo(LiveClass::class);
    }

    public function materialViews(): HasMany
    {
        return $this->hasMany(DiscussionMaterialView::class, 'message_id');
    }

    public function assignment(): BelongsTo
    {
        return $this->belongsTo(Assignment::class);
    }

    public function pollVotes(): HasMany
    {
        return $this->hasMany(DiscussionPollVote::class, 'message_id');
    }
}
