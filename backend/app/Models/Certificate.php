<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Certificate extends Model
{
    public const PURPOSES = ['Internship', 'Course', 'Project'];

    public const SOURCES = ['auto', 'manual', 'bulk_upload'];

    protected $fillable = [
        'company_id',
        'user_id',
        'course_id',
        'enrollment_id',
        'batch_id',
        'certificate_number',
        'display_sequence',
        'recipient_name',
        'recipient_email',
        'purpose_of_joining',
        'course_name',
        'generation_source',
        'bulk_batch_id',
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
        'sent_to_student_at',
        'sent_by',
        'sent_email_at',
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
            'sent_to_student_at' => 'datetime',
            'sent_email_at' => 'datetime',
            'shared_by_vendor_at' => 'datetime',
        ];
    }

    public function getDisplayCertificateNoAttribute(): string
    {
        $issued = $this->issued_at ?? now();
        $year = (int) $issued->format('Y');
        $month = (int) $issued->format('n');
        $startFy = $month >= 4 ? $year : ($year - 1);
        $fyLabel = substr((string) $startFy, -2) . '-' . substr((string) ($startFy + 1), -2);

        return "PCS-COC-{$fyLabel}/{$this->certificate_number}";
    }

    public function sharedByOrganization(): BelongsTo
    {
        return $this->belongsTo(User::class, 'shared_by_vendor_id');
    }

    public function sender(): BelongsTo
    {
        return $this->belongsTo(User::class, 'sent_by');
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
