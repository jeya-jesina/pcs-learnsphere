<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('quizzes', function (Blueprint $table) {
            if (! Schema::hasColumn('quizzes', 'batch_id')) {
                $table->foreignId('batch_id')->nullable()->after('course_id')->constrained('batches')->nullOnDelete();
            }
            if (! Schema::hasColumn('quizzes', 'max_attempts')) {
                $table->unsignedInteger('max_attempts')->default(3)->after('passing_score');
            }
            if (! Schema::hasColumn('quizzes', 'starts_at')) {
                $table->timestamp('starts_at')->nullable()->after('max_attempts');
            }
            if (! Schema::hasColumn('quizzes', 'ends_at')) {
                $table->timestamp('ends_at')->nullable()->after('starts_at');
            }
            if (! Schema::hasColumn('quizzes', 'shuffle_questions')) {
                $table->boolean('shuffle_questions')->default(false)->after('ends_at');
            }
            if (! Schema::hasColumn('quizzes', 'negative_marking')) {
                $table->decimal('negative_marking', 5, 2)->default(0)->after('shuffle_questions');
            }
        });

        Schema::table('quiz_questions', function (Blueprint $table) {
            if (! Schema::hasColumn('quiz_questions', 'question_type')) {
                $table->string('question_type', 40)->default('mcq')->after('quiz_id');
            }
            if (! Schema::hasColumn('quiz_questions', 'explanation')) {
                $table->text('explanation')->nullable()->after('correct_option');
            }
            if (! Schema::hasColumn('quiz_questions', 'code_snippet')) {
                $table->text('code_snippet')->nullable()->after('question_text');
            }
        });

        Schema::table('quiz_attempts', function (Blueprint $table) {
            if (! Schema::hasColumn('quiz_attempts', 'started_at')) {
                $table->timestamp('started_at')->nullable()->after('passed');
            }
            if (! Schema::hasColumn('quiz_attempts', 'attempt_number')) {
                $table->unsignedInteger('attempt_number')->default(1)->after('started_at');
            }
            if (! Schema::hasColumn('quiz_attempts', 'needs_manual_grading')) {
                $table->boolean('needs_manual_grading')->default(false)->after('attempt_number');
            }
            if (! Schema::hasColumn('quiz_attempts', 'trainer_feedback')) {
                $table->text('trainer_feedback')->nullable()->after('needs_manual_grading');
            }
            if (! Schema::hasColumn('quiz_attempts', 'graded_by')) {
                $table->foreignId('graded_by')->nullable()->after('trainer_feedback')->constrained('users')->nullOnDelete();
            }
            if (! Schema::hasColumn('quiz_attempts', 'graded_at')) {
                $table->timestamp('graded_at')->nullable()->after('graded_by');
            }
        });

        if (! Schema::hasTable('course_discussions')) {
            Schema::create('course_discussions', function (Blueprint $table) {
                $table->id();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('batch_id')->nullable()->constrained('batches')->cascadeOnDelete();
                $table->foreignId('company_id')->nullable()->constrained('companies')->nullOnDelete();
                $table->string('title');
                $table->boolean('is_locked')->default(false);
                $table->timestamps();

                $table->unique(['course_id', 'batch_id']);
            });
        }

        if (! Schema::hasTable('discussion_messages')) {
            Schema::create('discussion_messages', function (Blueprint $table) {
                $table->id();
                $table->foreignId('discussion_id')->constrained('course_discussions')->cascadeOnDelete();
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->foreignId('parent_id')->nullable()->constrained('discussion_messages')->nullOnDelete();
                $table->foreignId('lesson_id')->nullable()->constrained('lessons')->nullOnDelete();
                $table->foreignId('assignment_id')->nullable()->constrained('assignments')->nullOnDelete();
                $table->string('message_type', 30)->default('message'); // message, announcement, doubt, resource
                $table->text('body');
                $table->string('resource_url', 500)->nullable();
                $table->json('reactions')->nullable();
                $table->boolean('is_pinned')->default(false)->index();
                $table->timestamp('edited_at')->nullable();
                $table->softDeletes();
                $table->timestamps();

                $table->index(['discussion_id', 'created_at']);
            });
        }

        if (! Schema::hasTable('discussion_reads')) {
            Schema::create('discussion_reads', function (Blueprint $table) {
                $table->id();
                $table->foreignId('discussion_id')->constrained('course_discussions')->cascadeOnDelete();
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->unsignedBigInteger('last_read_message_id')->nullable();
                $table->timestamp('last_read_at')->nullable();
                $table->timestamps();

                $table->unique(['discussion_id', 'user_id']);
            });
        }

        Schema::table('certificates', function (Blueprint $table) {
            if (! Schema::hasColumn('certificates', 'batch_id')) {
                $table->foreignId('batch_id')->nullable()->after('enrollment_id')->constrained('batches')->nullOnDelete();
            }
            if (! Schema::hasColumn('certificates', 'completion_date')) {
                $table->timestamp('completion_date')->nullable()->after('issued_at');
            }
            if (! Schema::hasColumn('certificates', 'verification_hash')) {
                $table->string('verification_hash', 64)->nullable()->unique()->after('certificate_number');
            }
            if (! Schema::hasColumn('certificates', 'status')) {
                $table->string('status', 30)->default('valid')->index()->after('verification_hash'); // valid, revoked
            }
            if (! Schema::hasColumn('certificates', 'revoked_at')) {
                $table->timestamp('revoked_at')->nullable()->after('status');
            }
            if (! Schema::hasColumn('certificates', 'revocation_reason')) {
                $table->text('revocation_reason')->nullable()->after('revoked_at');
            }
            if (! Schema::hasColumn('certificates', 'pdf_path')) {
                $table->string('pdf_path')->nullable()->after('revocation_reason');
            }
        });
    }

    public function down(): void
    {
        Schema::table('certificates', function (Blueprint $table) {
            if (Schema::hasColumn('certificates', 'batch_id')) {
                $table->dropConstrainedForeignId('batch_id');
            }
            foreach (['pdf_path', 'revocation_reason', 'revoked_at', 'status', 'verification_hash', 'completion_date'] as $col) {
                if (Schema::hasColumn('certificates', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::dropIfExists('discussion_reads');
        Schema::dropIfExists('discussion_messages');
        Schema::dropIfExists('course_discussions');

        Schema::table('quiz_attempts', function (Blueprint $table) {
            if (Schema::hasColumn('quiz_attempts', 'graded_by')) {
                $table->dropConstrainedForeignId('graded_by');
            }
            foreach (['graded_at', 'trainer_feedback', 'needs_manual_grading', 'attempt_number', 'started_at'] as $col) {
                if (Schema::hasColumn('quiz_attempts', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::table('quiz_questions', function (Blueprint $table) {
            foreach (['code_snippet', 'explanation', 'question_type'] as $col) {
                if (Schema::hasColumn('quiz_questions', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::table('quizzes', function (Blueprint $table) {
            if (Schema::hasColumn('quizzes', 'batch_id')) {
                $table->dropConstrainedForeignId('batch_id');
            }
            foreach (['negative_marking', 'shuffle_questions', 'ends_at', 'starts_at', 'max_attempts'] as $col) {
                if (Schema::hasColumn('quizzes', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
