<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('discussion_messages', function (Blueprint $table) {
            if (! Schema::hasColumn('discussion_messages', 'poll_data')) {
                $table->json('poll_data')->nullable()->after('attachment_name');
            }
        });

        if (! Schema::hasTable('discussion_poll_votes')) {
            Schema::create('discussion_poll_votes', function (Blueprint $table) {
                $table->id();
                $table->foreignId('message_id')->constrained('discussion_messages')->cascadeOnDelete();
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->string('option_id', 60);
                $table->timestamps();

                $table->unique(['message_id', 'user_id']);
                $table->index(['message_id', 'option_id']);
            });
        }

        // Remove implicit MariaDB/MySQL "ON UPDATE CURRENT_TIMESTAMP" on scheduled_at & issued_at
        if (in_array(DB::getDriverName(), ['mysql', 'mariadb'], true)) {
            DB::statement('ALTER TABLE live_classes MODIFY scheduled_at DATETIME NOT NULL');
            DB::statement('ALTER TABLE certificates MODIFY issued_at DATETIME NOT NULL');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('discussion_poll_votes');

        Schema::table('discussion_messages', function (Blueprint $table) {
            if (Schema::hasColumn('discussion_messages', 'poll_data')) {
                $table->dropColumn('poll_data');
            }
        });
    }
};
