<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Attendance extends Model
{
    protected $table = 'attendance';

    protected $fillable = [
        'company_id',
        'live_class_id',
        'course_id',
        'batch_id',
        'student_id',
        'marked_by',
        'status',
        'remarks',
        'attendance_date',
        'join_clicked_at',
        'join_status',
    ];

    protected function casts(): array
    {
        return [
            'attendance_date' => 'date',
            'join_clicked_at' => 'datetime',
        ];
    }

    public function liveClass(): BelongsTo
    {
        return $this->belongsTo(LiveClass::class);
    }

    public function course(): BelongsTo
    {
        return $this->belongsTo(Course::class);
    }

    public function batch(): BelongsTo
    {
        return $this->belongsTo(Batch::class);
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(User::class, 'student_id');
    }
}
