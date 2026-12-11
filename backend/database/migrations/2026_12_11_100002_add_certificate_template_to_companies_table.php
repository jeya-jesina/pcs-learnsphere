<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('companies', 'certificate_template')) {
            Schema::table('companies', function (Blueprint $table) {
                $table->json('certificate_template')->nullable()->after('brand_color');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('companies', 'certificate_template')) {
            Schema::table('companies', function (Blueprint $table) {
                $table->dropColumn('certificate_template');
            });
        }
    }
};
