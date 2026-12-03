<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Lesson extends Model
{
    protected $fillable = [
        'company_id',
        'course_id',
        'module_id',
        'title',
        'content',
        'topics',
        'subtopics',
        'learning_objectives',
        'expected_completion',
        'notes_content',
        'external_links',
        'lesson_type',
        'document_path',
        'duration_minutes',
        'sort_order',
        'day_number',
        'is_preview',
        'is_mandatory',
    ];

    protected function casts(): array
    {
        return [
            'is_preview' => 'boolean',
            'is_mandatory' => 'boolean',
            'topics' => 'array',
            'subtopics' => 'array',
            'external_links' => 'array',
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

    public function module(): BelongsTo
    {
        return $this->belongsTo(CourseModule::class, 'module_id');
    }
}
