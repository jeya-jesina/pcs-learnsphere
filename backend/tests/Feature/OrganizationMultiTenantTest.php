<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Company;
use App\Models\Course;
use App\Models\LiveClass;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class OrganizationMultiTenantTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
    }

    public function test_sequential_organization_numbering_and_strict_multi_tenant_isolation(): void
    {
        Mail::fake();
        Storage::fake('local');
        Storage::fake('public');

        $superAdmin = User::where('email', 'admin@gmail.com')->firstOrFail();
        $trainerRole = Role::where('name', Role::TRAINER)->firstOrFail();
        $pcsCompany = Company::where('company_type', 'owner')->firstOrFail();

        Sanctum::actingAs($superAdmin);

        // Create a trainer & course + category so batches and students can be tested cleanly
        $catRes = $this->postJson('/api/super-admin/categories', [
            'name' => 'Full Stack Development',
            'description' => 'Web and backend engineering',
        ])->assertCreated();
        $catId = $catRes->json('category.id');

        $trainer = User::create([
            'company_id' => $pcsCompany->id,
            'role_id' => $trainerRole->id,
            'user_code' => 'TRN-2026-90001',
            'name' => 'Lead PCS Trainer',
            'email' => 'lead.trainer@pcs.test',
            'password' => bcrypt('Password@123'),
            'status' => 'active',
        ]);

        $courseRes = $this->postJson('/api/courses', [
            'title' => 'Enterprise Multi-Tenant Engineering',
            'description' => 'Architecture and cloud deployment.',
            'category_id' => $catId,
            'total_days' => 2,
            'trainer_ids' => [$trainer->id],
        ])->assertCreated();
        $courseId = $courseRes->json('course.id');

        // 1. Only Super Admin can create organizations; non-super-admins are rejected
        // Create 1st Institution -> Organization 1
        $org1Res = $this->postJson('/api/super-admin/institutions', [
            'institution_type' => 'institution',
            'company_name' => 'Alpha Technical Institution',
            'name' => 'Dr. Arun',
            'contact_email' => 'arun@alphatech.edu',
            'phone' => '+91 98400 11111',
            'gst_number' => '33AABCA1234F1Z5',
        ])->assertCreated()
            ->assertJsonPath('institution.organization_number', 1)
            ->assertJsonPath('institution.organization_code', 'ORG-001')
            ->assertJsonPath('institution.organization_label', 'Organization 1');

        // 2. Create 2nd College Management -> Organization 2
        $org2Res = $this->post('/api/super-admin/institutions', [
            'institution_type' => 'college_management',
            'college_name' => 'Beta College of Engineering',
            'contact_person' => 'Prof. Meera',
            'contact_email' => 'meera@betacollege.edu',
            'phone' => '+91 98400 22222',
            'id_proof' => UploadedFile::fake()->create('beta-id.pdf', 80, 'application/pdf'),
        ], ['Accept' => 'application/json'])
            ->assertCreated()
            ->assertJsonPath('institution.organization_number', 2)
            ->assertJsonPath('institution.organization_code', 'ORG-002')
            ->assertJsonPath('institution.organization_label', 'Organization 2');

        // 3. Create 3rd Institution directly via Organizations endpoint -> Organization 3
        $org3Res = $this->postJson('/api/super-admin/organizations', [
            'company_name' => 'Gamma Polytechnic Institute',
            'organization_type' => 'Institution',
            'company_email' => 'admin@gammapoly.edu',
            'contact_person' => 'Dr. Suresh',
            'phone' => '+91 98400 33333',
            'address' => 'Madurai, Tamil Nadu',
        ])->assertCreated()
            ->assertJsonPath('company.organization_number', 3)
            ->assertJsonPath('company.organization_code', 'ORG-003')
            ->assertJsonPath('company.organization_label', 'Organization 3');

        $org1CompanyId = $org1Res->json('institution.company_id');
        $org2CompanyId = $org2Res->json('institution.company_id');
        $org3CompanyId = $org3Res->json('company.id');

        $this->assertCount(3, array_unique([$org1CompanyId, $org2CompanyId, $org3CompanyId]));

        $org1Admin = User::where('company_id', $org1CompanyId)->whereHas('role', fn ($q) => $q->where('name', Role::ORGANIZATION))->firstOrFail();
        $org2Admin = User::where('company_id', $org2CompanyId)->whereHas('role', fn ($q) => $q->where('name', Role::ORGANIZATION))->firstOrFail();

        // Non-Super-Admin organization admin cannot create another organization
        Sanctum::actingAs($org1Admin);
        $this->postJson('/api/super-admin/organizations', [
            'company_name' => 'Unauthorized Org',
            'company_email' => 'unauth@org.test',
            'contact_person' => 'Fake Admin',
            'phone' => '+91 98400 44444',
            'address' => 'Nowhere',
        ])->assertForbidden();

        // Org 1 creates its student
        $org1StudentRes = $this->postJson('/api/organization/users', [
            'role' => 'student',
            'name' => 'Org One Student',
            'college_name' => 'Alpha Technical Institution',
            'email' => 's1@alphatech.edu',
            'phone' => '+91 98400 55551',
            'degree' => 'B.E. CSE',
            'course_id' => $courseId,
            'purpose_of_joining' => 'Internship',
        ])->assertCreated();
        $org1StudentId = $org1StudentRes->json('user.id');

        // Org 2 creates its student
        Sanctum::actingAs($org2Admin);
        $org2StudentRes = $this->postJson('/api/organization/users', [
            'role' => 'student',
            'name' => 'Org Two Secret Student',
            'college_name' => 'Beta College of Engineering',
            'email' => 's2@betacollege.edu',
            'phone' => '+91 98400 55552',
            'degree' => 'B.Tech IT',
            'course_id' => $courseId,
            'purpose_of_joining' => 'Project',
        ])->assertCreated();
        $org2StudentId = $org2StudentRes->json('user.id');

        // Super Admin allocates separate batches & live classes for Org 1 and Org 2
        Sanctum::actingAs($superAdmin);
        $org1BatchRes = $this->postJson('/api/batches', [
            'course_id' => $courseId,
            'owner_company_id' => $org1CompanyId,
            'name' => 'Organization 1 Dedicated Batch',
            'batch_type' => 'single_company',
            'start_date' => now()->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'trainer_ids' => [$trainer->id],
            'student_ids' => [$org1StudentId],
        ])->assertCreated();
        $org1BatchId = $org1BatchRes->json('batch.id');

        $org2BatchRes = $this->postJson('/api/batches', [
            'course_id' => $courseId,
            'owner_company_id' => $org2CompanyId,
            'name' => 'Organization 2 Secret Batch',
            'batch_type' => 'single_company',
            'start_date' => now()->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'trainer_ids' => [$trainer->id],
            'student_ids' => [$org2StudentId],
        ])->assertCreated();
        $org2BatchId = $org2BatchRes->json('batch.id');

        LiveClass::create([
            'company_id' => $org2CompanyId,
            'course_id' => $courseId,
            'batch_id' => $org2BatchId,
            'trainer_id' => $trainer->id,
            'title' => 'Org 2 Confidential Session',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/org-twos-ecs',
            'scheduled_at' => now()->addDay(),
            'duration_minutes' => 60,
            'status' => 'scheduled',
        ]);

        // 4. Verify Organization 1 cannot access Organization 2's students, batches, live classes, or reports
        Sanctum::actingAs($org1Admin);

        $org1StudentsList = $this->getJson('/api/organization/users?role=student')->assertOk()->json('users');
        $this->assertCount(1, $org1StudentsList);
        $this->assertSame($org1StudentId, $org1StudentsList[0]['id']);

        $this->getJson("/api/organization/users/{$org2StudentId}")->assertForbidden();
        $this->putJson("/api/organization/users/{$org2StudentId}", ['name' => 'Tampered'])->assertForbidden();
        $this->patchJson("/api/organization/users/{$org2StudentId}/status", ['status' => 'inactive'])->assertForbidden();

        $org1Batches = $this->getJson('/api/batches')->assertOk()->json('batches');
        $this->assertCount(1, $org1Batches);
        $this->assertSame($org1BatchId, $org1Batches[0]['id']);
        $this->getJson("/api/batches/{$org2BatchId}")->assertForbidden();

        $org1LiveClasses = $this->getJson('/api/live-classes')->assertOk()->json('live_classes');
        $this->assertFalse(collect($org1LiveClasses)->contains('title', 'Org 2 Confidential Session'));

        $org1Report = $this->getJson('/api/organization/reports')->assertOk();
        $this->assertSame(1, (int) $org1Report->json('total_enrollments'));

        // 5. Super Admin can access and manage both organizations, their students, and batches
        Sanctum::actingAs($superAdmin);
        $allOrgs = $this->getJson('/api/super-admin/organizations')->assertOk()->json('companies');
        $orgLabels = collect($allOrgs)->pluck('organization_label')->filter()->values()->all();
        $this->assertContains('Organization 1', $orgLabels);
        $this->assertContains('Organization 2', $orgLabels);
        $this->assertContains('Organization 3', $orgLabels);

        $this->getJson("/api/batches/{$org1BatchId}")->assertOk();
        $this->getJson("/api/batches/{$org2BatchId}")->assertOk();
        $saUsers = $this->getJson('/api/super-admin/users?role=student')->assertOk()->json('users');
        $this->assertContains($org1StudentId, collect($saUsers)->pluck('id')->all());
        $this->assertContains($org2StudentId, collect($saUsers)->pluck('id')->all());
    }
}
