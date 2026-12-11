<?php

use App\Models\Role;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            if (! Schema::hasColumn('users', 'trainer_allocated_at')) {
                $table->timestamp('trainer_allocated_at')->nullable()->after('status');
            }
        });

        $trainerRoleId = DB::table('roles')->where('name', Role::TRAINER)->value('id');
        if ($trainerRoleId) {
            DB::table('users')
                ->where('role_id', $trainerRoleId)
                ->where('status', 'active')
                ->whereNull('trainer_allocated_at')
                ->update(['trainer_allocated_at' => DB::raw('COALESCE(created_at, CURRENT_TIMESTAMP)')]);
        }
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            if (Schema::hasColumn('users', 'trainer_allocated_at')) {
                $table->dropColumn('trainer_allocated_at');
            }
        });
    }
};
