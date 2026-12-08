<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('institutions', function (Blueprint $table) {
            if (! Schema::hasColumn('institutions', 'registration_type')) {
                $table->string('registration_type', 20)->nullable()->after('phone');
            }
            if (! Schema::hasColumn('institutions', 'pan_number')) {
                $table->string('pan_number', 50)->nullable()->after('gst_number');
            }
            if (! Schema::hasColumn('institutions', 'license_number')) {
                $table->string('license_number', 100)->nullable()->after('pan_number');
            }
        });
    }

    public function down(): void
    {
        Schema::table('institutions', function (Blueprint $table) {
            foreach (['license_number', 'pan_number', 'registration_type'] as $col) {
                if (Schema::hasColumn('institutions', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
