<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('companies', function (Blueprint $table) {
            if (! Schema::hasColumn('companies', 'organization_number')) {
                $table->unsignedInteger('organization_number')->nullable()->unique()->after('vendor_code');
            }
            if (! Schema::hasColumn('companies', 'organization_code')) {
                $table->string('organization_code', 64)->nullable()->unique()->after('organization_number');
            }
        });

        Schema::table('institutions', function (Blueprint $table) {
            if (! Schema::hasColumn('institutions', 'company_id')) {
                $table->foreignId('company_id')->nullable()->after('id')->constrained('companies')->nullOnDelete();
            }
        });

        // Rename role 'vendor' -> 'organization' idempotently
        $hasOrgRole = DB::table('roles')->where('name', 'organization')->exists();
        if (! $hasOrgRole) {
            DB::table('roles')
                ->where('name', 'vendor')
                ->update([
                    'name' => 'organization',
                    'display_name' => 'Organization Admin',
                    'description' => 'Organization administrator managing learners, batches, attendance, reports, and certificates for their organization.',
                    'updated_at' => now(),
                ]);
        }

        DB::table('roles')
            ->where('name', 'super_admin')
            ->update([
                'description' => 'PCS Platform Owner with full administrative access across organizations, courses, batches, and trainers.',
                'updated_at' => now(),
            ]);

        // Migrate company_type 'vendor' -> 'organization'
        DB::table('companies')
            ->where('company_type', 'vendor')
            ->update(['company_type' => 'organization']);

        // Migrate users management_type 'vendor' -> 'organization'
        DB::table('users')
            ->where('management_type', 'vendor')
            ->update(['management_type' => 'organization']);

        // Backfill sequential organization_number and organization_code for active/suspended organizations
        $nextNumber = ((int) DB::table('companies')->whereNotNull('organization_number')->max('organization_number')) + 1;
        $orgs = DB::table('companies')
            ->where('company_type', 'organization')
            ->whereNotIn('status', ['pending', 'rejected'])
            ->whereNull('organization_number')
            ->orderBy('id')
            ->get(['id', 'vendor_code', 'organization_code']);

        foreach ($orgs as $org) {
            $orgNumber = $nextNumber++;
            $orgCode = $org->organization_code ?: ('ORG-' . str_pad((string) $orgNumber, 3, '0', STR_PAD_LEFT));
            DB::table('companies')
                ->where('id', $org->id)
                ->update([
                    'organization_number' => $orgNumber,
                    'organization_code' => $orgCode,
                    'vendor_code' => $org->vendor_code ?: $orgCode,
                ]);
        }

        // Backfill institutions.company_id from existing linked users or matching email
        $institutions = DB::table('institutions')->whereNull('company_id')->get(['id', 'contact_email']);
        foreach ($institutions as $inst) {
            $companyId = DB::table('users')
                ->where('institution_id', $inst->id)
                ->whereNotNull('company_id')
                ->value('company_id');

            if (! $companyId && $inst->contact_email) {
                $companyId = DB::table('companies')
                    ->whereRaw('LOWER(company_email) = ?', [strtolower($inst->contact_email)])
                    ->value('id');
            }

            if ($companyId) {
                DB::table('institutions')
                    ->where('id', $inst->id)
                    ->update(['company_id' => $companyId]);
            }
        }
    }

    public function down(): void
    {
        DB::table('users')
            ->where('management_type', 'organization')
            ->update(['management_type' => 'vendor']);

        DB::table('companies')
            ->where('company_type', 'organization')
            ->update(['company_type' => 'vendor']);

        if (! DB::table('roles')->where('name', 'vendor')->exists()) {
            DB::table('roles')
                ->where('name', 'organization')
                ->update([
                    'name' => 'vendor',
                    'display_name' => 'Vendor Admin',
                    'updated_at' => now(),
                ]);
        }

        Schema::table('institutions', function (Blueprint $table) {
            if (Schema::hasColumn('institutions', 'company_id')) {
                $table->dropConstrainedForeignId('company_id');
            }
        });

        Schema::table('companies', function (Blueprint $table) {
            if (Schema::hasColumn('companies', 'organization_code')) {
                $table->dropUnique(['organization_code']);
                $table->dropColumn('organization_code');
            }
            if (Schema::hasColumn('companies', 'organization_number')) {
                $table->dropUnique(['organization_number']);
                $table->dropColumn('organization_number');
            }
        });
    }
};
