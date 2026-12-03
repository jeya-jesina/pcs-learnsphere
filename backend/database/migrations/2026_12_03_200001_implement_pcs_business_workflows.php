<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            if (! Schema::hasColumn('users', 'course_id')) {
                $table->foreignId('course_id')->nullable()->after('purpose_of_joining')->constrained('courses')->nullOnDelete();
            }
        });

        Schema::table('companies', function (Blueprint $table) {
            if (! Schema::hasColumn('companies', 'organization_type')) {
                $table->string('organization_type', 60)->nullable()->after('company_type');
            }
            if (! Schema::hasColumn('companies', 'designation')) {
                $table->string('designation', 80)->nullable()->after('contact_person');
            }
            if (! Schema::hasColumn('companies', 'state')) {
                $table->string('state', 100)->nullable()->after('address');
            }
            if (! Schema::hasColumn('companies', 'district')) {
                $table->string('district', 100)->nullable()->after('state');
            }
            if (! Schema::hasColumn('companies', 'website')) {
                $table->string('website', 255)->nullable()->after('district');
            }
            if (! Schema::hasColumn('companies', 'proof_document_path')) {
                $table->string('proof_document_path', 500)->nullable()->after('gst_number');
            }
            if (! Schema::hasColumn('companies', 'proof_document_name')) {
                $table->string('proof_document_name', 255)->nullable()->after('proof_document_path');
            }
            if (! Schema::hasColumn('companies', 'additional_info')) {
                $table->text('additional_info')->nullable()->after('proof_document_name');
            }
            if (! Schema::hasColumn('companies', 'rejection_reason')) {
                $table->text('rejection_reason')->nullable()->after('status');
            }
            if (! Schema::hasColumn('companies', 'reviewed_by')) {
                $table->foreignId('reviewed_by')->nullable()->after('rejection_reason')->constrained('users')->nullOnDelete();
            }
            if (! Schema::hasColumn('companies', 'reviewed_at')) {
                $table->timestamp('reviewed_at')->nullable()->after('reviewed_by');
            }
        });

        if (! Schema::hasTable('class_completion_updates')) {
            Schema::create('class_completion_updates', function (Blueprint $table) {
                $table->id();
                $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete();
                $table->foreignId('batch_id')->constrained('batches')->cascadeOnDelete();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('live_class_id')->constrained('live_classes')->cascadeOnDelete();
                $table->foreignId('lesson_id')->nullable()->constrained('lessons')->nullOnDelete();
                $table->foreignId('trainer_id')->constrained('users')->cascadeOnDelete();
                $table->unsignedInteger('day_number')->nullable();
                $table->date('class_date');
                $table->string('topic_covered');
                $table->string('actual_start_time', 20)->nullable();
                $table->string('actual_end_time', 20)->nullable();
                $table->text('class_summary');
                $table->text('notes_summary')->nullable();
                $table->string('notes_file_path', 500)->nullable();
                $table->string('notes_file_name', 255)->nullable();
                $table->text('tasks_assigned')->nullable();
                $table->text('student_participation')->nullable();
                $table->string('completion_status', 40)->default('completed');
                $table->text('additional_remarks')->nullable();
                $table->string('review_status', 40)->default('submitted')->index();
                $table->foreignId('confirmed_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('confirmed_at')->nullable();
                $table->text('review_notes')->nullable();
                $table->timestamps();

                $table->unique(['live_class_id']);
                $table->index(['batch_id', 'review_status']);
            });
        }

        if (! Schema::hasTable('student_reallocation_requests')) {
            Schema::create('student_reallocation_requests', function (Blueprint $table) {
                $table->id();
                $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete();
                $table->foreignId('student_id')->constrained('users')->cascadeOnDelete();
                $table->foreignId('current_batch_id')->constrained('batches')->cascadeOnDelete();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->string('reason', 500);
                $table->date('missed_from_date');
                $table->date('missed_to_date');
                $table->unsignedInteger('consecutive_absences')->default(0);
                $table->text('request_details');
                $table->string('status', 40)->default('pending')->index();
                $table->foreignId('target_batch_id')->nullable()->constrained('batches')->nullOnDelete();
                $table->foreignId('assigned_trainer_id')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('reviewed_at')->nullable();
                $table->text('admin_notes')->nullable();
                $table->timestamps();

                $table->index(['student_id', 'status']);
                $table->index(['company_id', 'status']);
            });
        }

        Schema::table('certificates', function (Blueprint $table) {
            if (! Schema::hasColumn('certificates', 'start_date')) {
                $table->date('start_date')->nullable()->after('completion_date');
            }
            if (! Schema::hasColumn('certificates', 'end_date')) {
                $table->date('end_date')->nullable()->after('start_date');
            }
            if (! Schema::hasColumn('certificates', 'duration_label')) {
                $table->string('duration_label', 100)->nullable()->after('end_date');
            }
            if (! Schema::hasColumn('certificates', 'released_to_student')) {
                $table->boolean('released_to_student')->default(false)->after('status');
            }
            if (! Schema::hasColumn('certificates', 'released_at')) {
                $table->timestamp('released_at')->nullable()->after('released_to_student');
            }
            if (! Schema::hasColumn('certificates', 'shared_by_vendor_id')) {
                $table->foreignId('shared_by_vendor_id')->nullable()->after('released_at')->constrained('users')->nullOnDelete();
            }
            if (! Schema::hasColumn('certificates', 'shared_by_vendor_at')) {
                $table->timestamp('shared_by_vendor_at')->nullable()->after('shared_by_vendor_id');
            }
        });

        // Mark pre-existing certificates as released so legacy records remain visible
        if (Schema::hasColumn('certificates', 'released_to_student')) {
            DB::table('certificates')->whereNull('released_at')->update([
                'released_to_student' => true,
                'released_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('student_reallocation_requests');
        Schema::dropIfExists('class_completion_updates');

        Schema::table('certificates', function (Blueprint $table) {
            foreach (['shared_by_vendor_at', 'shared_by_vendor_id', 'released_at', 'released_to_student', 'duration_label', 'end_date', 'start_date'] as $col) {
                if (Schema::hasColumn('certificates', $col)) {
                    if ($col === 'shared_by_vendor_id') {
                        $table->dropConstrainedForeignId($col);
                    } else {
                        $table->dropColumn($col);
                    }
                }
            }
        });

        Schema::table('companies', function (Blueprint $table) {
            foreach ([
                'reviewed_at', 'reviewed_by', 'rejection_reason', 'additional_info',
                'proof_document_name', 'proof_document_path', 'website',
                'district', 'state', 'designation', 'organization_type',
            ] as $col) {
                if (Schema::hasColumn('companies', $col)) {
                    if ($col === 'reviewed_by') {
                        $table->dropConstrainedForeignId($col);
                    } else {
                        $table->dropColumn($col);
                    }
                }
            }
        });

        Schema::table('users', function (Blueprint $table) {
            if (Schema::hasColumn('users', 'course_id')) {
                $table->dropConstrainedForeignId('course_id');
            }
        });
    }
};
