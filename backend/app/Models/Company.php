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
        'subscription_status',
        'subscription_expiry',
        'status',
        'contact_person',
        'phone',
        'address',
        'registration_number',
        'gst_number',
        'brand_color',
    ];

    protected function casts(): array
    {
        return [
            'subscription_expiry' => 'datetime',
        ];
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
