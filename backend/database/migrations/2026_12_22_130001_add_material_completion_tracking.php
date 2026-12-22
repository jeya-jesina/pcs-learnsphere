<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('lesson_progress', function (Blueprint $table) {
            if (! Schema::hasColumn('lesson_progress', 'completion_source')) {
                $table->string('completion_source', 40)->nullable()->after('is_completed');
            }
        });

        Schema::table('discussion_messages', function (Blueprint $table) {
            if (! Schema::hasColumn('discussion_messages', 'live_class_id')) {
                $table->foreignId('live_class_id')->nullable()->after('lesson_id')->constrained('live_classes')->nullOnDelete();
            }
            if (! Schema::hasColumn('discussion_messages', 'material_metadata')) {
                $table->json('material_metadata')->nullable()->after('bot_metadata');
            }
        });

        if (! Schema::hasTable('discussion_material_views')) {
            Schema::create('discussion_material_views', function (Blueprint $table) {
                $table->id();
                $table->foreignId('discussion_id')->constrained('course_discussions')->cascadeOnDelete();
                $table->foreignId('message_id')->constrained('discussion_messages')->cascadeOnDelete();
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->foreignId('company_id')->nullable()->constrained('companies')->nullOnDelete();
                $table->foreignId('batch_id')->nullable()->constrained('batches')->nullOnDelete();
                $table->foreignId('course_id')->nullable()->constrained('courses')->nullOnDelete();
                $table->foreignId('lesson_id')->nullable()->constrained('lessons')->nullOnDelete();
                $table->foreignId('live_class_id')->nullable()->constrained('live_classes')->nullOnDelete();
                $table->unsignedInteger('view_count')->default(1);
                $table->timestamp('first_viewed_at')->nullable();
                $table->timestamp('last_viewed_at')->nullable();
                $table->timestamps();

                $table->unique(['message_id', 'user_id']);
                $table->index(['user_id', 'lesson_id']);
                $table->index(['batch_id', 'lesson_id']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('discussion_material_views');

        Schema::table('discussion_messages', function (Blueprint $table) {
            if (Schema::hasColumn('discussion_messages', 'live_class_id')) {
                $table->dropConstrainedForeignId('live_class_id');
            }
            if (Schema::hasColumn('discussion_messages', 'material_metadata')) {
                $table->dropColumn('material_metadata');
            }
        });

        Schema::table('lesson_progress', function (Blueprint $table) {
            if (Schema::hasColumn('lesson_progress', 'completion_source')) {
                $table->dropColumn('completion_source');
            }
        });
    }
};
