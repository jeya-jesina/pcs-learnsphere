<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('institutions', function (Blueprint $table) {
            if (! Schema::hasColumn('institutions', 'company_name')) {
                $table->string('company_name')->nullable()->after('name');
            }
            if (! Schema::hasColumn('institutions', 'gst_number')) {
                $table->string('gst_number', 50)->nullable()->after('phone');
            }
            if (! Schema::hasColumn('institutions', 'logo_path')) {
                $table->string('logo_path')->nullable()->after('gst_number');
            }
            if (! Schema::hasColumn('institutions', 'college_name')) {
                $table->string('college_name')->nullable()->after('logo_path');
            }
            if (! Schema::hasColumn('institutions', 'id_proof_path')) {
                $table->string('id_proof_path')->nullable()->after('college_name');
            }
            if (! Schema::hasColumn('institutions', 'id_proof_name')) {
                $table->string('id_proof_name')->nullable()->after('id_proof_path');
            }
        });
    }

    public function down(): void
    {
        Schema::table('institutions', function (Blueprint $table) {
            foreach (['id_proof_name', 'id_proof_path', 'college_name', 'logo_path', 'gst_number', 'company_name'] as $col) {
                if (Schema::hasColumn('institutions', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
