<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('student_reallocation_requests', function (Blueprint $table) {
            if (! Schema::hasColumn('student_reallocation_requests', 'catchup_start_date')) {
                $table->date('catchup_start_date')->nullable()->after('assigned_trainer_id');
            }
            if (! Schema::hasColumn('student_reallocation_requests', 'catchup_end_date')) {
                $table->date('catchup_end_date')->nullable()->after('catchup_start_date');
            }
            if (! Schema::hasColumn('student_reallocation_requests', 'catchup_days')) {
                $table->json('catchup_days')->nullable()->after('catchup_end_date');
            }
            if (! Schema::hasColumn('student_reallocation_requests', 'catchup_start_time')) {
                $table->string('catchup_start_time', 10)->nullable()->after('catchup_days');
            }
            if (! Schema::hasColumn('student_reallocation_requests', 'catchup_end_time')) {
                $table->string('catchup_end_time', 10)->nullable()->after('catchup_start_time');
            }
            if (! Schema::hasColumn('student_reallocation_requests', 'catchup_timezone')) {
                $table->string('catchup_timezone', 64)->nullable()->after('catchup_end_time');
            }
            if (! Schema::hasColumn('student_reallocation_requests', 'catchup_platform')) {
                $table->string('catchup_platform', 32)->nullable()->after('catchup_timezone');
            }
            if (! Schema::hasColumn('student_reallocation_requests', 'catchup_meeting_url')) {
                $table->string('catchup_meeting_url', 500)->nullable()->after('catchup_platform');
            }
            if (! Schema::hasColumn('student_reallocation_requests', 'catchup_schedule_summary')) {
                $table->string('catchup_schedule_summary', 255)->nullable()->after('catchup_meeting_url');
            }
        });

        Schema::table('trainer_assignments', function (Blueprint $table) {
            if (! Schema::hasColumn('trainer_assignments', 'class_days')) {
                $table->json('class_days')->nullable()->after('expires_at');
            }
            if (! Schema::hasColumn('trainer_assignments', 'start_time')) {
                $table->string('start_time', 10)->nullable()->after('class_days');
            }
            if (! Schema::hasColumn('trainer_assignments', 'end_time')) {
                $table->string('end_time', 10)->nullable()->after('start_time');
            }
            if (! Schema::hasColumn('trainer_assignments', 'timezone')) {
                $table->string('timezone', 64)->nullable()->after('end_time');
            }
            if (! Schema::hasColumn('trainer_assignments', 'platform')) {
                $table->string('platform', 32)->nullable()->after('timezone');
            }
            if (! Schema::hasColumn('trainer_assignments', 'meeting_url')) {
                $table->string('meeting_url', 500)->nullable()->after('platform');
            }
            if (! Schema::hasColumn('trainer_assignments', 'schedule_summary')) {
                $table->string('schedule_summary', 255)->nullable()->after('meeting_url');
            }
        });
    }

    public function down(): void
    {
        Schema::table('student_reallocation_requests', function (Blueprint $table) {
            $cols = [
                'catchup_start_date',
                'catchup_end_date',
                'catchup_days',
                'catchup_start_time',
                'catchup_end_time',
                'catchup_timezone',
                'catchup_platform',
                'catchup_meeting_url',
                'catchup_schedule_summary',
            ];
            foreach ($cols as $col) {
                if (Schema::hasColumn('student_reallocation_requests', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::table('trainer_assignments', function (Blueprint $table) {
            $cols = [
                'class_days',
                'start_time',
                'end_time',
                'timezone',
                'platform',
                'meeting_url',
                'schedule_summary',
            ];
            foreach ($cols as $col) {
                if (Schema::hasColumn('trainer_assignments', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
