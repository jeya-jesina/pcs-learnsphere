<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('student_leaves')) {
            Schema::create('student_leaves', function (Blueprint $table) {
                $table->id();
                $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete();
                $table->foreignId('batch_id')->constrained('batches')->cascadeOnDelete();
                $table->foreignId('student_id')->constrained('users')->cascadeOnDelete();
                $table->foreignId('trainer_id')->nullable()->constrained('users')->nullOnDelete();
                $table->date('from_date');
                $table->date('to_date');
                $table->text('reason');
                $table->string('status', 30)->default('pending')->index(); // pending, approved, rejected
                $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('reviewed_at')->nullable();
                $table->text('response_reason')->nullable();
                $table->timestamps();

                $table->index(['batch_id', 'status']);
                $table->index(['student_id', 'status']);
            });
        }

        if (! Schema::hasTable('trainer_leaves')) {
            Schema::create('trainer_leaves', function (Blueprint $table) {
                $table->id();
                $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete();
                $table->foreignId('batch_id')->nullable()->constrained('batches')->nullOnDelete();
                $table->foreignId('trainer_id')->constrained('users')->cascadeOnDelete();
                $table->date('from_date');
                $table->date('to_date');
                $table->text('reason');
                $table->string('status', 30)->default('pending')->index(); // pending, approved, rejected
                $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('reviewed_at')->nullable();
                $table->text('response_reason')->nullable();
                $table->timestamps();

                $table->index(['company_id', 'status']);
                $table->index(['trainer_id', 'status']);
            });
        }

        if (! Schema::hasTable('trainer_replacements')) {
            Schema::create('trainer_replacements', function (Blueprint $table) {
                $table->id();
                $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('batch_id')->constrained('batches')->cascadeOnDelete();
                $table->foreignId('live_class_id')->nullable()->constrained('live_classes')->nullOnDelete();
                $table->foreignId('original_trainer_id')->constrained('users')->cascadeOnDelete();
                $table->foreignId('replacement_trainer_id')->constrained('users')->cascadeOnDelete();
                $table->date('start_date')->nullable();
                $table->date('end_date')->nullable();
                $table->text('reason')->nullable();
                $table->foreignId('assigned_by')->constrained('users')->cascadeOnDelete();
                $table->string('status', 30)->default('active')->index(); // active, completed, cancelled
                $table->timestamps();

                $table->index(['batch_id', 'status']);
            });
        }

        if (! Schema::hasTable('course_feedback')) {
            Schema::create('course_feedback', function (Blueprint $table) {
                $table->id();
                $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('batch_id')->nullable()->constrained('batches')->nullOnDelete();
                $table->foreignId('trainer_id')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('student_id')->constrained('users')->cascadeOnDelete();
                $table->unsignedTinyInteger('course_rating')->nullable();
                $table->unsignedTinyInteger('trainer_rating')->nullable();
                $table->unsignedTinyInteger('experience_rating')->nullable();
                $table->text('comments')->nullable();
                $table->timestamp('feedback_requested_at')->nullable();
                $table->timestamp('submitted_at')->nullable();
                $table->timestamps();

                $table->unique(['course_id', 'student_id']);
                $table->index(['company_id', 'course_id']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('course_feedback');
        Schema::dropIfExists('trainer_replacements');
        Schema::dropIfExists('trainer_leaves');
        Schema::dropIfExists('student_leaves');
    }
};
