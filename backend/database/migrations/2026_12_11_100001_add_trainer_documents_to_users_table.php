<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            if (! Schema::hasColumn('users', 'aadhaar_card_path')) {
                $table->string('aadhaar_card_path')->nullable()->after('resume_name');
            }
            if (! Schema::hasColumn('users', 'aadhaar_card_name')) {
                $table->string('aadhaar_card_name')->nullable()->after('aadhaar_card_path');
            }
            if (! Schema::hasColumn('users', 'pan_card_path')) {
                $table->string('pan_card_path')->nullable()->after('aadhaar_card_name');
            }
            if (! Schema::hasColumn('users', 'pan_card_name')) {
                $table->string('pan_card_name')->nullable()->after('pan_card_path');
            }
            if (! Schema::hasColumn('users', 'course_certificate_path')) {
                $table->string('course_certificate_path')->nullable()->after('pan_card_name');
            }
            if (! Schema::hasColumn('users', 'course_certificate_name')) {
                $table->string('course_certificate_name')->nullable()->after('course_certificate_path');
            }
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            foreach ([
                'course_certificate_name',
                'course_certificate_path',
                'pan_card_name',
                'pan_card_path',
                'aadhaar_card_name',
                'aadhaar_card_path',
            ] as $col) {
                if (Schema::hasColumn('users', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
