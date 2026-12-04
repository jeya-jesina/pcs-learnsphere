<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Course extends Model
{
    use HasFactory;

    protected $fillable = [
        'company_id',
        'category_id',
        'instructor_id',
        'title',
        'slug',
        'course_code',
        'description',
        'prerequisites',
        'learning_objectives',
        'syllabus',
        'thumbnail',
        'duration',
        'total_days',
        'total_hours',
        'price',
        'skill_level',
        'status',
        'is_public',
        'completion_rules',
        'requires_approval',
        'feedback_enabled',
        'certificate_enabled',
        'start_date',
        'end_date',
    ];

    protected function casts(): array
    {
        return [
            'price' => 'decimal:2',
            'is_public' => 'boolean',
            'requires_approval' => 'boolean',
            'feedback_enabled' => 'boolean',
            'certificate_enabled' => 'boolean',
            'learning_objectives' => 'array',
            'completion_rules' => 'array',
            'start_date' => 'date',
            'end_date' => 'date',
        ];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(CourseCategory::class, 'category_id');
    }

    public function instructor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'instructor_id');
    }

    public function modules(): HasMany
    {
        return $this->hasMany(CourseModule::class)->orderBy('sort_order');
    }

    public function lessons(): HasMany
    {
        return $this->hasMany(Lesson::class)
            ->orderByRaw('COALESCE(day_number, sort_order, id) ASC')
            ->orderBy('sort_order')
            ->orderBy('id');
    }

    public function enrollments(): HasMany
    {
        return $this->hasMany(Enrollment::class);
    }

    public function liveClasses(): HasMany
    {
        return $this->hasMany(LiveClass::class);
    }

    public function assignments(): HasMany
    {
        return $this->hasMany(Assignment::class);
    }

    public function quizzes(): HasMany
    {
        return $this->hasMany(Quiz::class);
    }

    public function trainers(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'course_trainers', 'course_id', 'trainer_id')
            ->withPivot(['role_type', 'assigned_by'])
            ->withTimestamps();
    }

    public function offerings(): HasMany
    {
        return $this->hasMany(CompanyCourseOffering::class);
    }

    public function batches(): HasMany
    {
        return $this->hasMany(Batch::class);
    }

    public function dailyTasks(): HasMany
    {
        return $this->hasMany(DailyTask::class);
    }

    public function discussions(): HasMany
    {
        return $this->hasMany(CourseDiscussion::class);
    }
}
