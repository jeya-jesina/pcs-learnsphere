<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class CompanyCourseOffering extends Model
{
    protected $fillable = [
        'company_id',
        'course_id',
        'custom_fee',
        'schedule_summary',
        'requires_approval',
        'is_enabled',
        'max_seats',
        'starts_at',
        'ends_at',
    ];

    protected function casts(): array
    {
        return [
            'custom_fee' => 'decimal:2',
            'requires_approval' => 'boolean',
            'is_enabled' => 'boolean',
            'starts_at' => 'date',
            'ends_at' => 'date',
        ];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function course(): BelongsTo
    {
        return $this->belongsTo(Course::class);
    }

    public function batches(): HasMany
    {
        return $this->hasMany(Batch::class, 'offering_id');
    }
}
