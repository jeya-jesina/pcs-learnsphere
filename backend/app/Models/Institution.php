<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Institution extends Model
{
    protected $fillable = [
        'company_id',
        'institution_code',
        'name',
        'company_name',
        'institution_type',
        'contact_person',
        'contact_email',
        'phone',
        'registration_type',
        'gst_number',
        'pan_number',
        'license_number',
        'logo_path',
        'college_name',
        'id_proof_path',
        'id_proof_name',
        'city',
        'notes',
        'status',
        'created_by',
    ];

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function students(): HasMany
    {
        return $this->hasMany(User::class, 'institution_id')
            ->whereHas('role', fn ($q) => $q->where('name', Role::STUDENT));
    }

    public function adminUser(): HasOne
    {
        return $this->hasOne(User::class, 'institution_id')
            ->whereHas('role', fn ($q) => $q->where('name', Role::ORGANIZATION));
    }

    public function batches(): HasMany
    {
        return $this->hasMany(Batch::class, 'institution_id');
    }
}
