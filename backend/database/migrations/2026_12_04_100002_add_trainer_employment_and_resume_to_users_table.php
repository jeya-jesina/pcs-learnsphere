<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            if (! Schema::hasColumn('users', 'employment_type')) {
                $table->string('employment_type', 30)->nullable()->after('job_title');
            }
            if (! Schema::hasColumn('users', 'resume_path')) {
                $table->string('resume_path')->nullable()->after('employment_type');
            }
            if (! Schema::hasColumn('users', 'resume_name')) {
                $table->string('resume_name')->nullable()->after('resume_path');
            }
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            foreach (['resume_name', 'resume_path', 'employment_type'] as $col) {
                if (Schema::hasColumn('users', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
