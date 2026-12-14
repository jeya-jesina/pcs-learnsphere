<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class GlobalSearchTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_global_search_returns_role_scoped_results(): void
    {
        $superAdminRole = Role::where('name', Role::SUPER_ADMIN)->firstOrFail();
        $vendorRole = Role::where('name', Role::VENDOR)->firstOrFail();
        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();

        $superAdmin = User::where('role_id', $superAdminRole->id)->firstOrFail();

        $companyA = Company::create([
            'vendor_code' => 'VND-SRCH-A',
            'company_name' => 'Alpha Tech Corp',
            'company_email' => 'alpha@corp.test',
            'company_type' => 'vendor',
            'subscription_status' => 'active',
            'status' => 'active',
            'contact_person' => 'Alice',
            'phone' => '+91 98400 11111',
            'address' => 'Chennai',
        ]);

        $companyB = Company::create([
            'vendor_code' => 'VND-SRCH-B',
            'company_name' => 'Beta Systems Ltd',
            'company_email' => 'beta@corp.test',
            'company_type' => 'vendor',
            'subscription_status' => 'active',
            'status' => 'active',
            'contact_person' => 'Bob',
            'phone' => '+91 98400 22222',
            'address' => 'Coimbatore',
        ]);

        $vendorA = User::create([
            'user_code' => 'VND-A-01',
            'company_id' => $companyA->id,
            'role_id' => $vendorRole->id,
            'name' => 'Vendor Alpha',
            'email' => 'vendora@corp.test',
            'password' => Hash::make('Secret@123'),
            'status' => 'active',
            'must_change_password' => false,
        ]);

        User::create([
            'user_code' => 'STU-A-01',
            'company_id' => $companyA->id,
            'role_id' => $studentRole->id,
            'name' => 'Priya AlphaLearner',
            'email' => 'priya@alpha.test',
            'password' => Hash::make('Secret@123'),
            'status' => 'active',
            'must_change_password' => false,
        ]);

        User::create([
            'user_code' => 'STU-B-01',
            'company_id' => $companyB->id,
            'role_id' => $studentRole->id,
            'name' => 'Rahul SecretBeta',
            'email' => 'rahul@beta.test',
            'password' => Hash::make('Secret@123'),
            'status' => 'active',
            'must_change_password' => false,
        ]);

        // Super Admin can find organizations and students across tenants
        Sanctum::actingAs($superAdmin);
        $this->getJson('/api/search?q=SecretBeta')
            ->assertOk()
            ->assertJsonFragment([
                'category' => 'Students',
                'title' => 'Rahul SecretBeta',
            ]);

        // Vendor A sees its own student, never Vendor B's student
        Sanctum::actingAs($vendorA);
        $this->getJson('/api/search?q=AlphaLearner')
            ->assertOk()
            ->assertJsonFragment([
                'category' => 'Students',
                'title' => 'Priya AlphaLearner',
            ]);

        $this->getJson('/api/search?q=SecretBeta')
            ->assertOk()
            ->assertJsonMissing([
                'title' => 'Rahul SecretBeta',
            ]);

        // Short queries (<2 chars) return empty cleanly
        $this->getJson('/api/search?q=a')
            ->assertOk()
            ->assertExactJson(['results' => []]);
    }
}
