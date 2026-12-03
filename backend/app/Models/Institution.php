<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Institution extends Model
{
    protected $fillable = [
        'institution_code',
        'name',
        'institution_type',
        'contact_person',
        'contact_email',
        'phone',
        'city',
        'notes',
        'status',
        'created_by',
    ];

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function students(): HasMany
    {
        return $this->hasMany(User::class, 'institution_id');
    }

    public function batches(): HasMany
    {
        return $this->hasMany(Batch::class, 'institution_id');
    }
}
