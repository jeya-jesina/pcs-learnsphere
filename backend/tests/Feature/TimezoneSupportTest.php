<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\Course;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class TimezoneSupportTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_company_location_infers_timezone_and_profile_updates_effective_timezone(): void
    {
        $superAdmin = User::whereHas('role', fn ($q) => $q->where('name', Role::SUPER_ADMIN))->firstOrFail();
        Sanctum::actingAs($superAdmin);

        $createRes = $this->postJson('/api/super-admin/organizations', [
            'company_name' => 'Pacific Tech Ltd',
            'company_email' => 'ops@pacifictech.test',
            'contact_person' => 'Maya Lin',
            'phone' => '+1 415 555 0100',
            'address' => '500 Howard St',
            'state' => 'California',
            'district' => 'San Francisco',
        ])->assertCreated();

        $companyId = $createRes->json('company.id');
        $company = Company::findOrFail($companyId);
        $this->assertSame('America/Los_Angeles', $company->timezone);

        $orgAdmin = User::where('company_id', $companyId)->firstOrFail();
        Sanctum::actingAs($orgAdmin);

        $this->getJson('/api/auth/me')
            ->assertOk()
            ->assertJsonPath('user.effective_timezone', 'America/Los_Angeles')
            ->assertJsonPath('user.company.effective_timezone', 'America/Los_Angeles');

        $this->postJson('/api/auth/profile', [
            'name' => $orgAdmin->name,
            'timezone' => 'Europe/London',
        ])->assertOk()
            ->assertJsonPath('user.timezone', 'Europe/London')
            ->assertJsonPath('user.effective_timezone', 'Europe/London');

        Sanctum::actingAs($superAdmin);
        $course = Course::firstOrFail();

        $batchRes = $this->postJson('/api/batches', [
            'course_id' => $course->id,
            'owner_company_id' => $companyId,
            'name' => 'US West Batch',
            'start_date' => now()->addDays(2)->toDateString(),
            'class_days' => ['Mon', 'Wed'],
            'start_time' => '09:00',
            'end_time' => '10:30',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/abc-defg-hij',
        ])->assertCreated();

        $this->assertSame('America/Los_Angeles', $batchRes->json('batch.timezone'));
    }

    public function test_organization_company_update_updates_timezone_when_location_changes(): void
    {
        $organizationRole = Role::where('name', Role::ORGANIZATION)->firstOrFail();
        $company = Company::create([
            'organization_number' => 101,
            'organization_code' => 'ORG-TZ-01',
            'company_name' => 'Global Org',
            'company_email' => 'global@org.test',
            'company_type' => 'organization',
            'subscription_status' => 'active',
            'status' => 'active',
            'contact_person' => 'Alex Smith',
            'phone' => '+44 20 7946 0958',
            'address' => '10 Downing Street, London',
            'state' => 'London',
            'district' => 'Westminster',
        ]);

        $orgAdmin = User::create([
            'user_code' => 'ORG-TZ-01-ADM',
            'company_id' => $company->id,
            'role_id' => $organizationRole->id,
            'name' => 'Alex Smith',
            'email' => 'global@org.test',
            'password' => Hash::make('Secret@123'),
            'status' => 'active',
            'must_change_password' => false,
        ]);

        Sanctum::actingAs($orgAdmin);
        $this->getJson('/api/auth/me')
            ->assertOk()
            ->assertJsonPath('user.effective_timezone', 'Europe/London');

        $this->putJson('/api/organization/company', [
            'company_name' => 'Global Org',
            'contact_person' => 'Alex Smith',
            'phone' => '+65 6123 4567',
            'address' => '1 Marina Bay',
            'state' => 'Singapore',
            'district' => 'Central',
            'timezone' => 'Asia/Singapore',
        ])->assertOk()
            ->assertJsonPath('company.timezone', 'Asia/Singapore');
    }
}
