<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class EmailLog extends Model
{
    protected $fillable = [
        'company_id',
        'recipient_user_id',
        'recipient_email',
        'recipient_name',
        'event_type',
        'subject',
        'heading',
        'payload',
        'action_url',
        'status',
        'mailer',
        'error_message',
        'attempts',
        'related_type',
        'related_id',
        'sent_at',
        'last_attempt_at',
    ];

    protected function casts(): array
    {
        return [
            'payload' => 'array',
            'sent_at' => 'datetime',
            'last_attempt_at' => 'datetime',
        ];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function recipient(): BelongsTo
    {
        return $this->belongsTo(User::class, 'recipient_user_id');
    }
}
