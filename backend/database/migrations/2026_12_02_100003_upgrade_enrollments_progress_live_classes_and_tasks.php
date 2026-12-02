<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('enrollments', function (Blueprint $table) {
            if (! Schema::hasColumn('enrollments', 'offering_id')) {
                $table->foreignId('offering_id')->nullable()->after('course_id')->constrained('company_course_offerings')->nullOnDelete();
            }
            if (! Schema::hasColumn('enrollments', 'batch_id')) {
                $table->foreignId('batch_id')->nullable()->after('offering_id')->constrained('batches')->nullOnDelete();
            }
            if (! Schema::hasColumn('enrollments', 'requested_at')) {
                $table->timestamp('requested_at')->nullable()->after('progress_percent');
            }
            if (! Schema::hasColumn('enrollments', 'reviewed_by')) {
                $table->foreignId('reviewed_by')->nullable()->after('requested_at')->constrained('users')->nullOnDelete();
            }
            if (! Schema::hasColumn('enrollments', 'reviewed_at')) {
                $table->timestamp('reviewed_at')->nullable()->after('reviewed_by');
            }
            if (! Schema::hasColumn('enrollments', 'rejection_reason')) {
                $table->text('rejection_reason')->nullable()->after('reviewed_at');
            }
            if (! Schema::hasColumn('enrollments', 'last_accessed_at')) {
                $table->timestamp('last_accessed_at')->nullable()->after('completed_at');
            }
        });

        Schema::table('lesson_progress', function (Blueprint $table) {
            if (! Schema::hasColumn('lesson_progress', 'status')) {
                $table->string('status', 30)->default('completed')->after('lesson_id'); // not_started, in_progress, completed
            }
            if (! Schema::hasColumn('lesson_progress', 'started_at')) {
                $table->timestamp('started_at')->nullable()->after('is_completed');
            }
            if (! Schema::hasColumn('lesson_progress', 'completed_topics')) {
                $table->json('completed_topics')->nullable()->after('started_at');
            }
            if (! Schema::hasColumn('lesson_progress', 'time_spent_minutes')) {
                $table->unsignedInteger('time_spent_minutes')->default(0)->after('completed_topics');
            }
        });

        Schema::table('live_classes', function (Blueprint $table) {
            if (! Schema::hasColumn('live_classes', 'batch_id')) {
                $table->foreignId('batch_id')->nullable()->after('course_id')->constrained('batches')->nullOnDelete();
            }
            if (! Schema::hasColumn('live_classes', 'platform')) {
                $table->string('platform', 30)->default('zoom')->after('description'); // zoom, google_meet
            }
            if (! Schema::hasColumn('live_classes', 'end_time')) {
                $table->timestamp('end_time')->nullable()->after('scheduled_at');
            }
            if (! Schema::hasColumn('live_classes', 'attendance_required')) {
                $table->boolean('attendance_required')->default(true)->after('duration_minutes');
            }
            if (! Schema::hasColumn('live_classes', 'cancellation_reason')) {
                $table->text('cancellation_reason')->nullable()->after('status');
            }
        });

        Schema::table('attendance', function (Blueprint $table) {
            if (! Schema::hasColumn('attendance', 'batch_id')) {
                $table->foreignId('batch_id')->nullable()->after('course_id')->constrained('batches')->nullOnDelete();
            }
            if (! Schema::hasColumn('attendance', 'join_clicked_at')) {
                $table->timestamp('join_clicked_at')->nullable()->after('attendance_date');
            }
        });

        if (! Schema::hasTable('daily_tasks')) {
            Schema::create('daily_tasks', function (Blueprint $table) {
                $table->id();
                $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('batch_id')->nullable()->constrained('batches')->nullOnDelete();
                $table->foreignId('lesson_id')->nullable()->constrained('lessons')->nullOnDelete();
                $table->foreignId('trainer_id')->constrained('users')->cascadeOnDelete();
                $table->string('title');
                $table->text('description');
                $table->text('instructions')->nullable();
                $table->string('submission_type', 30)->default('text'); // text, code, file, link
                $table->date('start_date')->nullable();
                $table->timestamp('due_date')->nullable();
                $table->unsignedInteger('max_marks')->default(100);
                $table->boolean('allow_resubmit')->default(true);
                $table->string('status', 30)->default('published')->index();
                $table->timestamps();

                $table->index(['course_id', 'batch_id']);
            });
        }

        if (! Schema::hasTable('daily_task_submissions')) {
            Schema::create('daily_task_submissions', function (Blueprint $table) {
                $table->id();
                $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete(); // student company
                $table->foreignId('task_id')->constrained('daily_tasks')->cascadeOnDelete();
                $table->foreignId('student_id')->constrained('users')->cascadeOnDelete();
                $table->longText('submission_text')->nullable();
                $table->longText('code_snippet')->nullable();
                $table->string('file_path')->nullable();
                $table->string('resource_link', 500)->nullable();
                $table->unsignedInteger('marks')->nullable();
                $table->text('feedback')->nullable();
                $table->string('status', 30)->default('submitted')->index(); // submitted, graded, resubmit
                $table->unsignedInteger('attempt_number')->default(1);
                $table->timestamp('submitted_at')->nullable();
                $table->timestamp('graded_at')->nullable();
                $table->foreignId('graded_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->unique(['task_id', 'student_id']);
                $table->index(['company_id', 'status']);
            });
        }

        Schema::table('assignment_submissions', function (Blueprint $table) {
            if (! Schema::hasColumn('assignment_submissions', 'student_company_id')) {
                $table->foreignId('student_company_id')->nullable()->after('company_id')->constrained('companies')->nullOnDelete();
            }
        });

        Schema::table('quiz_attempts', function (Blueprint $table) {
            if (! Schema::hasColumn('quiz_attempts', 'student_company_id')) {
                $table->foreignId('student_company_id')->nullable()->after('company_id')->constrained('companies')->nullOnDelete();
            }
        });
    }

    public function down(): void
    {
        Schema::table('quiz_attempts', function (Blueprint $table) {
            if (Schema::hasColumn('quiz_attempts', 'student_company_id')) {
                $table->dropConstrainedForeignId('student_company_id');
            }
        });

        Schema::table('assignment_submissions', function (Blueprint $table) {
            if (Schema::hasColumn('assignment_submissions', 'student_company_id')) {
                $table->dropConstrainedForeignId('student_company_id');
            }
        });

        Schema::dropIfExists('daily_task_submissions');
        Schema::dropIfExists('daily_tasks');

        Schema::table('attendance', function (Blueprint $table) {
            if (Schema::hasColumn('attendance', 'batch_id')) {
                $table->dropConstrainedForeignId('batch_id');
            }
            if (Schema::hasColumn('attendance', 'join_clicked_at')) {
                $table->dropColumn('join_clicked_at');
            }
        });

        Schema::table('live_classes', function (Blueprint $table) {
            if (Schema::hasColumn('live_classes', 'batch_id')) {
                $table->dropConstrainedForeignId('batch_id');
            }
            foreach (['cancellation_reason', 'attendance_required', 'end_time', 'platform'] as $col) {
                if (Schema::hasColumn('live_classes', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::table('lesson_progress', function (Blueprint $table) {
            foreach (['time_spent_minutes', 'completed_topics', 'started_at', 'status'] as $col) {
                if (Schema::hasColumn('lesson_progress', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::table('enrollments', function (Blueprint $table) {
            foreach (['reviewed_by', 'batch_id', 'offering_id'] as $col) {
                if (Schema::hasColumn('enrollments', $col)) {
                    $table->dropConstrainedForeignId($col);
                }
            }
            foreach (['last_accessed_at', 'rejection_reason', 'reviewed_at', 'requested_at'] as $col) {
                if (Schema::hasColumn('enrollments', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
