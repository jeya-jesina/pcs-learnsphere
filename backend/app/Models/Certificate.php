<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Certificate extends Model
{
    protected $fillable = [
        'company_id',
        'user_id',
        'course_id',
        'enrollment_id',
        'batch_id',
        'certificate_number',
        'verification_hash',
        'status',
        'revoked_at',
        'revocation_reason',
        'pdf_path',
        'completion_date',
        'start_date',
        'end_date',
        'duration_label',
        'issued_at',
        'released_to_student',
        'released_at',
        'shared_by_vendor_id',
        'shared_by_vendor_at',
    ];

    protected function casts(): array
    {
        return [
            'issued_at' => 'datetime',
            'completion_date' => 'datetime',
            'start_date' => 'date',
            'end_date' => 'date',
            'revoked_at' => 'datetime',
            'released_to_student' => 'boolean',
            'released_at' => 'datetime',
            'shared_by_vendor_at' => 'datetime',
        ];
    }

    public function sharedByOrganization(): BelongsTo
    {
        return $this->belongsTo(User::class, 'shared_by_vendor_id');
    }

    public function batch(): BelongsTo
    {
        return $this->belongsTo(Batch::class);
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function course(): BelongsTo
    {
        return $this->belongsTo(Course::class);
    }

    public function enrollment(): BelongsTo
    {
        return $this->belongsTo(Enrollment::class);
    }
}
