<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('users', 'timezone')) {
            Schema::table('users', function (Blueprint $table) {
                $table->string('timezone', 64)->nullable()->after('availability_notes');
            });
        }

        if (! Schema::hasColumn('companies', 'timezone')) {
            Schema::table('companies', function (Blueprint $table) {
                $table->string('timezone', 64)->nullable()->after('district');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('users', 'timezone')) {
            Schema::table('users', function (Blueprint $table) {
                $table->dropColumn('timezone');
            });
        }

        if (Schema::hasColumn('companies', 'timezone')) {
            Schema::table('companies', function (Blueprint $table) {
                $table->dropColumn('timezone');
            });
        }
    }
};
