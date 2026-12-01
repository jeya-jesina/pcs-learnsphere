<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('trainer_availability', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete();
            $table->foreignId('trainer_id')->constrained('users')->cascadeOnDelete();
            $table->date('available_from');
            $table->date('available_to');
            $table->string('start_time', 20)->nullable();
            $table->string('end_time', 20)->nullable();
            $table->string('status', 30)->default('available')->index(); // available, booked, unavailable
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['trainer_id', 'status']);
        });

        Schema::create('trainer_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete(); // requesting vendor
            $table->foreignId('requested_by')->constrained('users')->cascadeOnDelete();
            $table->foreignId('course_id')->nullable()->constrained('courses')->nullOnDelete();
            $table->string('skill_area');
            $table->unsignedInteger('student_count')->default(10);
            $table->date('preferred_start_date');
            $table->date('preferred_end_date');
            $table->text('notes')->nullable();
            $table->string('status', 30)->default('pending')->index(); // pending, approved, rejected, assigned, completed
            $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('review_notes')->nullable();
            $table->timestamp('reviewed_at')->nullable();
            $table->timestamps();

            $table->index(['company_id', 'status']);
        });

        Schema::create('trainer_assignments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete(); // target company
            $table->foreignId('trainer_company_id')->constrained('companies')->cascadeOnDelete(); // trainer home company (PCS)
            $table->foreignId('trainer_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('course_id')->nullable()->constrained('courses')->nullOnDelete();
            $table->foreignId('trainer_request_id')->nullable()->constrained('trainer_requests')->nullOnDelete();
            $table->foreignId('assigned_by')->constrained('users')->cascadeOnDelete();
            $table->date('start_date')->nullable();
            $table->date('end_date')->nullable();
            $table->text('schedule_notes')->nullable();
            $table->string('status', 30)->default('assigned')->index(); // assigned, active, completed, cancelled
            $table->timestamps();

            $table->index(['trainer_id', 'status']);
            $table->index(['company_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('trainer_assignments');
        Schema::dropIfExists('trainer_requests');
        Schema::dropIfExists('trainer_availability');
    }
};
