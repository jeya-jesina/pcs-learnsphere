<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            if (! Schema::hasColumn('users', 'college_name')) {
                $table->string('college_name', 255)->nullable()->after('phone');
            }
            if (! Schema::hasColumn('users', 'degree')) {
                $table->string('degree', 120)->nullable()->after('college_name');
            }
            if (! Schema::hasColumn('users', 'purpose_of_joining')) {
                $table->string('purpose_of_joining', 40)->nullable()->after('degree');
            }
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            foreach (['purpose_of_joining', 'degree', 'college_name'] as $col) {
                if (Schema::hasColumn('users', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
