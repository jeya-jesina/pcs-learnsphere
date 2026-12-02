<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('courses', function (Blueprint $table) {
            if (! Schema::hasColumn('courses', 'prerequisites')) {
                $table->text('prerequisites')->nullable()->after('description');
            }
            if (! Schema::hasColumn('courses', 'learning_objectives')) {
                $table->json('learning_objectives')->nullable()->after('prerequisites');
            }
            if (! Schema::hasColumn('courses', 'syllabus')) {
                $table->longText('syllabus')->nullable()->after('learning_objectives');
            }
            if (! Schema::hasColumn('courses', 'completion_rules')) {
                $table->json('completion_rules')->nullable()->after('is_public');
            }
            if (! Schema::hasColumn('courses', 'requires_approval')) {
                $table->boolean('requires_approval')->default(true)->after('completion_rules');
            }
            if (! Schema::hasColumn('courses', 'start_date')) {
                $table->date('start_date')->nullable()->after('requires_approval');
            }
            if (! Schema::hasColumn('courses', 'end_date')) {
                $table->date('end_date')->nullable()->after('start_date');
            }
        });

        Schema::table('course_modules', function (Blueprint $table) {
            if (! Schema::hasColumn('course_modules', 'unlock_rule')) {
                $table->string('unlock_rule', 30)->default('always')->after('sort_order'); // always, previous_module
            }
        });

        Schema::table('lessons', function (Blueprint $table) {
            if (! Schema::hasColumn('lessons', 'topics')) {
                $table->json('topics')->nullable()->after('content');
            }
            if (! Schema::hasColumn('lessons', 'notes_content')) {
                $table->longText('notes_content')->nullable()->after('topics');
            }
            if (! Schema::hasColumn('lessons', 'external_links')) {
                $table->json('external_links')->nullable()->after('notes_content');
            }
            if (! Schema::hasColumn('lessons', 'is_mandatory')) {
                $table->boolean('is_mandatory')->default(true)->after('is_preview');
            }
        });

        if (! Schema::hasTable('company_course_offerings')) {
            Schema::create('company_course_offerings', function (Blueprint $table) {
                $table->id();
                $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->decimal('custom_fee', 10, 2)->nullable();
                $table->string('schedule_summary')->nullable();
                $table->boolean('requires_approval')->default(true);
                $table->boolean('is_enabled')->default(true)->index();
                $table->unsignedInteger('max_seats')->nullable();
                $table->date('starts_at')->nullable();
                $table->date('ends_at')->nullable();
                $table->timestamps();

                $table->unique(['company_id', 'course_id']);
                $table->index(['company_id', 'is_enabled']);
            });
        }

        if (! Schema::hasTable('course_trainers')) {
            Schema::create('course_trainers', function (Blueprint $table) {
                $table->id();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('trainer_id')->constrained('users')->cascadeOnDelete();
                $table->string('role_type', 30)->default('co_trainer'); // lead, co_trainer
                $table->foreignId('assigned_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->unique(['course_id', 'trainer_id']);
            });
        }

        if (! Schema::hasTable('batches')) {
            Schema::create('batches', function (Blueprint $table) {
                $table->id();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('offering_id')->nullable()->constrained('company_course_offerings')->nullOnDelete();
                $table->foreignId('owner_company_id')->constrained('companies')->cascadeOnDelete();
                $table->string('batch_code', 40)->unique();
                $table->string('name');
                $table->string('batch_type', 30)->default('single_company')->index(); // single_company, cross_company
                $table->string('schedule_summary')->nullable();
                $table->date('start_date');
                $table->date('end_date')->nullable();
                $table->unsignedInteger('max_capacity')->default(50);
                $table->string('status', 30)->default('active')->index(); // upcoming, active, completed, cancelled
                $table->timestamps();

                $table->index(['course_id', 'status']);
                $table->index(['owner_company_id', 'status']);
            });
        }

        if (! Schema::hasTable('batch_companies')) {
            Schema::create('batch_companies', function (Blueprint $table) {
                $table->id();
                $table->foreignId('batch_id')->constrained('batches')->cascadeOnDelete();
                $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete();
                $table->timestamps();

                $table->unique(['batch_id', 'company_id']);
            });
        }

        if (! Schema::hasTable('batch_trainers')) {
            Schema::create('batch_trainers', function (Blueprint $table) {
                $table->id();
                $table->foreignId('batch_id')->constrained('batches')->cascadeOnDelete();
                $table->foreignId('trainer_id')->constrained('users')->cascadeOnDelete();
                $table->boolean('is_primary')->default(false);
                $table->foreignId('assigned_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->unique(['batch_id', 'trainer_id']);
            });
        }

        Schema::table('trainer_requests', function (Blueprint $table) {
            if (! Schema::hasColumn('trainer_requests', 'provider_company_id')) {
                $table->foreignId('provider_company_id')->nullable()->after('company_id')->constrained('companies')->nullOnDelete();
            }
            if (! Schema::hasColumn('trainer_requests', 'batch_id')) {
                $table->foreignId('batch_id')->nullable()->after('course_id')->constrained('batches')->nullOnDelete();
            }
            if (! Schema::hasColumn('trainer_requests', 'requested_trainer_id')) {
                $table->foreignId('requested_trainer_id')->nullable()->after('batch_id')->constrained('users')->nullOnDelete();
            }
        });

        Schema::table('trainer_assignments', function (Blueprint $table) {
            if (! Schema::hasColumn('trainer_assignments', 'batch_id')) {
                $table->foreignId('batch_id')->nullable()->after('course_id')->constrained('batches')->nullOnDelete();
            }
            if (! Schema::hasColumn('trainer_assignments', 'agreement_notes')) {
                $table->text('agreement_notes')->nullable()->after('schedule_notes');
            }
            if (! Schema::hasColumn('trainer_assignments', 'expires_at')) {
                $table->date('expires_at')->nullable()->after('end_date');
            }
        });
    }

    public function down(): void
    {
        Schema::table('trainer_assignments', function (Blueprint $table) {
            if (Schema::hasColumn('trainer_assignments', 'batch_id')) {
                $table->dropConstrainedForeignId('batch_id');
            }
            foreach (['agreement_notes', 'expires_at'] as $col) {
                if (Schema::hasColumn('trainer_assignments', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::table('trainer_requests', function (Blueprint $table) {
            foreach (['requested_trainer_id', 'batch_id', 'provider_company_id'] as $col) {
                if (Schema::hasColumn('trainer_requests', $col)) {
                    $table->dropConstrainedForeignId($col);
                }
            }
        });

        Schema::dropIfExists('batch_trainers');
        Schema::dropIfExists('batch_companies');
        Schema::dropIfExists('batches');
        Schema::dropIfExists('course_trainers');
        Schema::dropIfExists('company_course_offerings');

        Schema::table('lessons', function (Blueprint $table) {
            foreach (['is_mandatory', 'external_links', 'notes_content', 'topics'] as $col) {
                if (Schema::hasColumn('lessons', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::table('course_modules', function (Blueprint $table) {
            if (Schema::hasColumn('course_modules', 'unlock_rule')) {
                $table->dropColumn('unlock_rule');
            }
        });

        Schema::table('courses', function (Blueprint $table) {
            foreach (['end_date', 'start_date', 'requires_approval', 'completion_rules', 'syllabus', 'learning_objectives', 'prerequisites'] as $col) {
                if (Schema::hasColumn('courses', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
