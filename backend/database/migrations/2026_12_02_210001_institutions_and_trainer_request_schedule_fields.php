<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('institutions')) {
            Schema::create('institutions', function (Blueprint $table) {
                $table->id();
                $table->string('institution_code', 40)->unique();
                $table->string('name');
                $table->string('institution_type', 40)->default('college')->index(); // college, internship, campus, program
                $table->string('contact_person')->nullable();
                $table->string('contact_email')->nullable();
                $table->string('phone', 40)->nullable();
                $table->string('city', 120)->nullable();
                $table->text('notes')->nullable();
                $table->string('status', 30)->default('active')->index();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
            });
        }

        Schema::table('users', function (Blueprint $table) {
            if (! Schema::hasColumn('users', 'management_type')) {
                $table->string('management_type', 40)->default('vendor')->after('company_id')->index(); // vendor, super_admin_managed, institution
            }
            if (! Schema::hasColumn('users', 'institution_id')) {
                $table->foreignId('institution_id')->nullable()->after('management_type')->constrained('institutions')->nullOnDelete();
            }
        });

        Schema::table('batches', function (Blueprint $table) {
            if (! Schema::hasColumn('batches', 'institution_id')) {
                $table->foreignId('institution_id')->nullable()->after('owner_company_id')->constrained('institutions')->nullOnDelete();
            }
        });

        Schema::table('trainer_requests', function (Blueprint $table) {
            if (! Schema::hasColumn('trainer_requests', 'preferred_batch_name')) {
                $table->string('preferred_batch_name')->nullable()->after('student_count');
            }
            if (! Schema::hasColumn('trainer_requests', 'preferred_class_days')) {
                $table->json('preferred_class_days')->nullable()->after('preferred_end_date');
            }
            if (! Schema::hasColumn('trainer_requests', 'preferred_class_time')) {
                $table->string('preferred_class_time', 80)->nullable()->after('preferred_class_days');
            }
            if (! Schema::hasColumn('trainer_requests', 'expected_duration')) {
                $table->string('expected_duration', 80)->nullable()->after('preferred_class_time');
            }
        });

        // Mark users under PCS owner company as super_admin_managed by default
        $ownerIds = DB::table('companies')->where('company_type', 'owner')->pluck('id');
        if ($ownerIds->isNotEmpty()) {
            DB::table('users')->whereIn('company_id', $ownerIds)->update(['management_type' => 'super_admin_managed']);
        }
    }

    public function down(): void
    {
        Schema::table('trainer_requests', function (Blueprint $table) {
            foreach (['preferred_batch_name', 'preferred_class_days', 'preferred_class_time', 'expected_duration'] as $col) {
                if (Schema::hasColumn('trainer_requests', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::table('batches', function (Blueprint $table) {
            if (Schema::hasColumn('batches', 'institution_id')) {
                $table->dropConstrainedForeignId('institution_id');
            }
        });

        Schema::table('users', function (Blueprint $table) {
            if (Schema::hasColumn('users', 'institution_id')) {
                $table->dropConstrainedForeignId('institution_id');
            }
            if (Schema::hasColumn('users', 'management_type')) {
                $table->dropColumn('management_type');
            }
        });

        Schema::dropIfExists('institutions');
    }
};
