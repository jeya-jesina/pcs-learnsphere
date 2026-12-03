<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('courses', function (Blueprint $table) {
            if (! Schema::hasColumn('courses', 'course_code')) {
                $table->string('course_code', 40)->nullable()->unique()->after('slug');
            }
            if (! Schema::hasColumn('courses', 'total_days')) {
                $table->unsignedInteger('total_days')->nullable()->after('duration');
            }
            if (! Schema::hasColumn('courses', 'total_hours')) {
                $table->unsignedInteger('total_hours')->nullable()->after('total_days');
            }
            if (! Schema::hasColumn('courses', 'feedback_enabled')) {
                $table->boolean('feedback_enabled')->default(true)->after('requires_approval');
            }
            if (! Schema::hasColumn('courses', 'certificate_enabled')) {
                $table->boolean('certificate_enabled')->default(true)->after('feedback_enabled');
            }
        });

        Schema::table('lessons', function (Blueprint $table) {
            if (! Schema::hasColumn('lessons', 'day_number')) {
                $table->unsignedInteger('day_number')->nullable()->after('sort_order');
            }
            if (! Schema::hasColumn('lessons', 'subtopics')) {
                $table->json('subtopics')->nullable()->after('topics');
            }
            if (! Schema::hasColumn('lessons', 'learning_objectives')) {
                $table->text('learning_objectives')->nullable()->after('subtopics');
            }
            if (! Schema::hasColumn('lessons', 'expected_completion')) {
                $table->string('expected_completion')->nullable()->after('learning_objectives');
            }
        });

        Schema::table('batches', function (Blueprint $table) {
            if (! Schema::hasColumn('batches', 'class_days')) {
                $table->json('class_days')->nullable()->after('schedule_summary');
            }
            if (! Schema::hasColumn('batches', 'start_time')) {
                $table->string('start_time', 10)->nullable()->after('class_days');
            }
            if (! Schema::hasColumn('batches', 'end_time')) {
                $table->string('end_time', 10)->nullable()->after('start_time');
            }
            if (! Schema::hasColumn('batches', 'timezone')) {
                $table->string('timezone', 64)->default('Asia/Kolkata')->after('end_time');
            }
            if (! Schema::hasColumn('batches', 'platform')) {
                $table->string('platform', 30)->default('zoom')->after('timezone');
            }
            if (! Schema::hasColumn('batches', 'meeting_url')) {
                $table->string('meeting_url', 500)->nullable()->after('platform');
            }
        });

        Schema::table('live_classes', function (Blueprint $table) {
            if (! Schema::hasColumn('live_classes', 'replacement_trainer_id')) {
                $table->foreignId('replacement_trainer_id')->nullable()->after('trainer_id')->constrained('users')->nullOnDelete();
            }
            if (! Schema::hasColumn('live_classes', 'lesson_id')) {
                $table->foreignId('lesson_id')->nullable()->after('replacement_trainer_id')->constrained('lessons')->nullOnDelete();
            }
            if (! Schema::hasColumn('live_classes', 'topic_title')) {
                $table->string('topic_title')->nullable()->after('lesson_id');
            }
            if (! Schema::hasColumn('live_classes', 'timezone')) {
                $table->string('timezone', 64)->default('Asia/Kolkata')->after('end_time');
            }
            if (! Schema::hasColumn('live_classes', 'reminder_minutes_before')) {
                $table->unsignedInteger('reminder_minutes_before')->default(15)->after('attendance_required');
            }
            if (! Schema::hasColumn('live_classes', 'reminder_sent_at')) {
                $table->timestamp('reminder_sent_at')->nullable()->after('reminder_minutes_before');
            }
            if (! Schema::hasColumn('live_classes', 'topic_completed')) {
                $table->boolean('topic_completed')->default(false)->after('status');
            }
            if (! Schema::hasColumn('live_classes', 'completed_at')) {
                $table->timestamp('completed_at')->nullable()->after('topic_completed');
            }
            if (! Schema::hasColumn('live_classes', 'session_notes')) {
                $table->text('session_notes')->nullable()->after('cancellation_reason');
            }
        });

        Schema::table('attendance', function (Blueprint $table) {
            if (! Schema::hasColumn('attendance', 'join_status')) {
                $table->string('join_status', 30)->nullable()->after('join_clicked_at');
            }
        });

        Schema::table('daily_tasks', function (Blueprint $table) {
            if (! Schema::hasColumn('daily_tasks', 'assigned_student_ids')) {
                $table->json('assigned_student_ids')->nullable()->after('batch_id');
            }
            if (! Schema::hasColumn('daily_tasks', 'attachment_path')) {
                $table->string('attachment_path')->nullable()->after('instructions');
            }
        });

        Schema::table('daily_task_submissions', function (Blueprint $table) {
            if (! Schema::hasColumn('daily_task_submissions', 'completed_at')) {
                $table->timestamp('completed_at')->nullable()->after('graded_at');
            }
        });

        if (! Schema::hasTable('batch_notes')) {
            Schema::create('batch_notes', function (Blueprint $table) {
                $table->id();
                $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete();
                $table->foreignId('batch_id')->constrained('batches')->cascadeOnDelete();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('lesson_id')->nullable()->constrained('lessons')->nullOnDelete();
                $table->foreignId('live_class_id')->nullable()->constrained('live_classes')->nullOnDelete();
                $table->foreignId('trainer_id')->constrained('users')->cascadeOnDelete();
                $table->string('title');
                $table->longText('content')->nullable();
                $table->string('resource_url', 500)->nullable();
                $table->string('file_path')->nullable();
                $table->string('file_name')->nullable();
                $table->string('file_mime', 100)->nullable();
                $table->timestamps();

                $table->index(['batch_id', 'created_at']);
            });
        }

        Schema::table('discussion_messages', function (Blueprint $table) {
            if (! Schema::hasColumn('discussion_messages', 'attachment_path')) {
                $table->string('attachment_path')->nullable()->after('resource_url');
            }
            if (! Schema::hasColumn('discussion_messages', 'attachment_name')) {
                $table->string('attachment_name')->nullable()->after('attachment_path');
            }
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('batch_notes');
    }
};
