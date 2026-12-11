<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Company extends Model
{
    use HasFactory;

    protected $fillable = [
        'vendor_code',
        'company_name',
        'company_email',
        'company_logo',
        'company_type',
        'organization_type',
        'subscription_status',
        'subscription_expiry',
        'status',
        'rejection_reason',
        'reviewed_by',
        'reviewed_at',
        'contact_person',
        'designation',
        'phone',
        'address',
        'state',
        'district',
        'timezone',
        'website',
        'registration_number',
        'gst_number',
        'proof_document_path',
        'proof_document_name',
        'additional_info',
        'brand_color',
        'certificate_template',
    ];

    protected function casts(): array
    {
        return [
            'subscription_expiry' => 'datetime',
            'reviewed_at' => 'datetime',
            'certificate_template' => 'array',
        ];
    }

    public function reviewer(): \Illuminate\Database\Eloquent\Relations\BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by');
    }

    public function users(): HasMany
    {
        return $this->hasMany(User::class);
    }

    public function courses(): HasMany
    {
        return $this->hasMany(Course::class);
    }

    public function enrollments(): HasMany
    {
        return $this->hasMany(Enrollment::class);
    }

    public function subscriptions(): HasMany
    {
        return $this->hasMany(VendorSubscription::class);
    }

    public function payments(): HasMany
    {
        return $this->hasMany(Payment::class);
    }

    public function trainerRequests(): HasMany
    {
        return $this->hasMany(TrainerRequest::class);
    }

    public function trainerAssignments(): HasMany
    {
        return $this->hasMany(TrainerAssignment::class, 'company_id');
    }

    public function courseOfferings(): HasMany
    {
        return $this->hasMany(CompanyCourseOffering::class);
    }

    public function batches(): HasMany
    {
        return $this->hasMany(Batch::class, 'owner_company_id');
    }

    public function isOwner(): bool
    {
        return $this->company_type === 'owner';
    }
}
