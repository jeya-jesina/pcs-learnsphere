<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('batches', function (Blueprint $table) {
            if (! Schema::hasColumn('batches', 'holidays')) {
                $table->json('holidays')->nullable()->after('end_date');
            }
        });

        Schema::table('live_classes', function (Blueprint $table) {
            if (! Schema::hasColumn('live_classes', 'class_date')) {
                $table->date('class_date')->nullable()->after('batch_id')->index();
            }
            if (! Schema::hasColumn('live_classes', 'activate_at')) {
                $table->timestamp('activate_at')->nullable()->after('end_time')->index();
            }
            if (! Schema::hasColumn('live_classes', 'deactivate_at')) {
                $table->timestamp('deactivate_at')->nullable()->after('activate_at')->index();
            }
            if (! Schema::hasColumn('live_classes', 'activated_at')) {
                $table->timestamp('activated_at')->nullable()->after('deactivate_at');
            }
            if (! Schema::hasColumn('live_classes', 'deactivated_at')) {
                $table->timestamp('deactivated_at')->nullable()->after('activated_at');
            }
            if (! Schema::hasColumn('live_classes', 'meeting_status')) {
                $table->string('meeting_status', 30)->default('scheduled')->after('status')->index();
            }
            if (! Schema::hasColumn('live_classes', 'is_auto_scheduled')) {
                $table->boolean('is_auto_scheduled')->default(false)->after('meeting_status');
            }
            if (! Schema::hasColumn('live_classes', 'is_one_day_override')) {
                $table->boolean('is_one_day_override')->default(false)->after('is_auto_scheduled');
            }
            if (! Schema::hasColumn('live_classes', 'is_special_class')) {
                $table->boolean('is_special_class')->default(false)->after('is_one_day_override');
            }
            if (! Schema::hasColumn('live_classes', 'original_scheduled_at')) {
                $table->timestamp('original_scheduled_at')->nullable()->after('is_special_class');
            }
            if (! Schema::hasColumn('live_classes', 'original_end_time')) {
                $table->timestamp('original_end_time')->nullable()->after('original_scheduled_at');
            }

            if (! Schema::hasIndex('live_classes', 'live_classes_batch_date_idx')) {
                $table->index(['batch_id', 'class_date'], 'live_classes_batch_date_idx');
            }
        });

        Schema::table('discussion_messages', function (Blueprint $table) {
            if (! Schema::hasColumn('discussion_messages', 'is_bot')) {
                $table->boolean('is_bot')->default(false)->after('is_pinned');
            }
            if (! Schema::hasColumn('discussion_messages', 'bot_metadata')) {
                $table->json('bot_metadata')->nullable()->after('is_bot');
            }
        });

        if (! Schema::hasTable('meeting_link_jobs')) {
            Schema::create('meeting_link_jobs', function (Blueprint $table) {
                $table->id();
                $table->foreignId('batch_id')->constrained('batches')->cascadeOnDelete();
                $table->foreignId('live_class_id')->constrained('live_classes')->cascadeOnDelete();
                $table->string('action', 20); // activate, deactivate
                $table->timestamp('run_at')->index();
                $table->string('status', 20)->default('pending')->index(); // pending, completed, cancelled, skipped
                $table->timestamp('executed_at')->nullable();
                $table->unsignedInteger('attempts')->default(0);
                $table->text('last_error')->nullable();
                $table->timestamps();

                $table->unique(['live_class_id', 'action']);
                $table->index(['status', 'run_at']);
            });
        }

        if (! Schema::hasTable('schedule_change_logs')) {
            Schema::create('schedule_change_logs', function (Blueprint $table) {
                $table->id();
                $table->foreignId('batch_id')->constrained('batches')->cascadeOnDelete();
                $table->foreignId('live_class_id')->nullable()->constrained('live_classes')->nullOnDelete();
                $table->foreignId('trainer_id')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('changed_by')->constrained('users')->cascadeOnDelete();
                $table->string('change_type', 40); // one_day_time_change, rescheduled, cancelled, leave, special_class, super_admin_override
                $table->string('source', 30)->default('chatbot'); // chatbot, super_admin, system
                $table->date('class_date')->index();
                $table->timestamp('original_scheduled_at')->nullable();
                $table->timestamp('original_end_time')->nullable();
                $table->timestamp('updated_scheduled_at')->nullable();
                $table->timestamp('updated_end_time')->nullable();
                $table->timestamp('activate_at')->nullable();
                $table->timestamp('deactivate_at')->nullable();
                $table->string('previous_status', 30)->nullable();
                $table->string('new_status', 30);
                $table->text('chatbot_message')->nullable();
                $table->text('cancellation_reason')->nullable();
                $table->json('metadata')->nullable();
                $table->timestamp('modified_at')->useCurrent();
                $table->timestamps();

                $table->index(['batch_id', 'class_date']);
            });
        }

        if (! Schema::hasTable('chatbot_schedule_contexts')) {
            Schema::create('chatbot_schedule_contexts', function (Blueprint $table) {
                $table->id();
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->foreignId('batch_id')->nullable()->constrained('batches')->cascadeOnDelete();
                $table->foreignId('discussion_id')->nullable()->constrained('course_discussions')->cascadeOnDelete();
                $table->string('intent', 40);
                $table->string('pending_field', 40);
                $table->json('parsed_payload');
                $table->string('status', 30)->default('awaiting_clarification')->index();
                $table->timestamp('expires_at')->useCurrent();
                $table->timestamps();

                $table->index(['user_id', 'status']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('chatbot_schedule_contexts');
        Schema::dropIfExists('schedule_change_logs');
        Schema::dropIfExists('meeting_link_jobs');

        Schema::table('discussion_messages', function (Blueprint $table) {
            foreach (['bot_metadata', 'is_bot'] as $col) {
                if (Schema::hasColumn('discussion_messages', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::table('live_classes', function (Blueprint $table) {
            $table->dropIndex('live_classes_batch_date_idx');
            foreach ([
                'original_end_time',
                'original_scheduled_at',
                'is_special_class',
                'is_one_day_override',
                'is_auto_scheduled',
                'meeting_status',
                'deactivated_at',
                'activated_at',
                'deactivate_at',
                'activate_at',
                'class_date',
            ] as $col) {
                if (Schema::hasColumn('live_classes', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::table('batches', function (Blueprint $table) {
            if (Schema::hasColumn('batches', 'holidays')) {
                $table->dropColumn('holidays');
            }
        });
    }
};
