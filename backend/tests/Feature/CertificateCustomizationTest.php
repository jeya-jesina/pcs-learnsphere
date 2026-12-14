<?php

namespace Tests\Feature;

use App\Models\Certificate;
use App\Models\Company;
use App\Models\Course;
use App\Models\Enrollment;
use App\Models\Role;
use App\Models\User;
use App\Services\CertificateService;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class CertificateCustomizationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_certificate_customization_is_optional_and_customizes_and_resets_pdfs(): void
    {
        Storage::fake('local');
        Storage::fake('public');

        $organizationRole = Role::where('name', Role::ORGANIZATION)->firstOrFail();
        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();

        $company = Company::create([
            'organization_number' => 101,
            'organization_code' => 'ORG-CERT-01',
            'company_name' => 'Apex University',
            'company_email' => 'cert@apex.test',
            'company_type' => 'organization',
            'subscription_status' => 'active',
            'status' => 'active',
            'contact_person' => 'Dr. Meera',
            'phone' => '+91 98400 99887',
            'address' => 'Chennai',
        ]);

        $orgAdmin = User::create([
            'user_code' => 'ORG-CERT-01-ADM',
            'company_id' => $company->id,
            'role_id' => $organizationRole->id,
            'name' => 'Dr. Meera',
            'email' => 'cert@apex.test',
            'password' => Hash::make('Secret@123'),
            'status' => 'active',
            'must_change_password' => false,
        ]);

        $student = User::create([
            'user_code' => 'STD-CERT-01',
            'company_id' => $company->id,
            'role_id' => $studentRole->id,
            'name' => 'Karthik Raja',
            'email' => 'karthik@apex.test',
            'password' => Hash::make('Secret@123'),
            'status' => 'active',
            'must_change_password' => false,
        ]);

        $course = Course::firstOrFail();
        $enrollment = Enrollment::create([
            'company_id' => $company->id,
            'user_id' => $student->id,
            'course_id' => $course->id,
            'status' => 'completed',
            'progress_percent' => 100,
        ]);

        $cert = Certificate::create([
            'company_id' => $company->id,
            'user_id' => $student->id,
            'course_id' => $course->id,
            'enrollment_id' => $enrollment->id,
            'certificate_number' => 'PCS-CERT-TEST-001',
            'verification_hash' => hash('sha256', 'PCS-CERT-TEST-001'),
            'status' => 'valid',
            'released_to_student' => true,
            'issued_at' => now(),
        ]);

        // Without customization configured, default certificate PDF generates cleanly
        $path = CertificateService::generateAndStorePdf($cert);
        $defaultPdf = Storage::disk('local')->get($path);
        $this->assertStringContainsString('CERTIFICATE OF COURSE COMPLETION', $defaultPdf);
        $this->assertStringContainsString('Director, Pavitha Consultancy Services', $defaultPdf);

        Sanctum::actingAs($orgAdmin);

        $this->getJson('/api/organization/certificate-template')
            ->assertOk()
            ->assertJsonPath('certificate_template.enabled', false);

        // Customize optional fields
        $this->putJson('/api/organization/certificate-template', [
            'enabled' => true,
            'issuer_name' => 'Apex University Academy',
            'title' => 'Certificate of Excellence',
            'subtitle' => 'completed the honors curriculum in',
            'signatory_name' => 'Dr. Meera',
            'signatory_title' => 'Academic Dean',
            'accent_color' => '#047857',
            'footer_text' => 'Apex Verified Credential',
            'show_company_name' => true,
        ])->assertOk()
            ->assertJsonPath('certificate_template.enabled', true)
            ->assertJsonPath('certificate_template.title', 'Certificate of Excellence');

        $customPdf = Storage::disk('local')->get($path);
        $this->assertStringContainsString('APEX UNIVERSITY ACADEMY', $customPdf);
        $this->assertStringContainsString('CERTIFICATE OF EXCELLENCE', $customPdf);
        $this->assertStringContainsString('Dr. Meera, Academic Dean', $customPdf);

        // Certificate listing returns company.certificate_template for UI rendering
        $this->getJson('/api/certificates')
            ->assertOk()
            ->assertJsonPath('certificates.0.company.certificate_template.title', 'Certificate of Excellence');

        // Custom Organization Certificate mode with custom background and logo upload via POST
        $postRes = $this->post('/api/organization/certificate-template', [
            'enabled' => '1',
            'mode' => 'custom',
            'issuer_name' => 'Apex Branded Corp',
            'title' => 'Apex Honors',
            'subtitle' => 'certified by company',
            'accent_color' => '#2638A8',
            'hide_pcs_branding' => '1',
            'custom_background' => UploadedFile::fake()->image('cert-bg.png', 1200, 800),
            'custom_logo' => UploadedFile::fake()->image('cert-logo.png', 300, 120),
        ])->assertOk()
            ->assertJsonPath('certificate_template.mode', 'custom')
            ->assertJsonPath('certificate_template.hide_pcs_branding', true);

        $this->assertNotNull($postRes->json('certificate_template.custom_background_url'));
        $this->assertNotNull($postRes->json('certificate_template.custom_logo_url'));

        $customModePdf = Storage::disk('local')->get($path);
        $this->assertStringContainsString('APEX BRANDED CORP', $customModePdf);
        $this->assertStringNotContainsString('Pavitha Consultancy Services', $customModePdf);

        // Reset back to default
        $this->deleteJson('/api/organization/certificate-template')
            ->assertOk()
            ->assertJsonPath('certificate_template', null);

        $resetPdf = Storage::disk('local')->get($path);
        $this->assertStringContainsString('CERTIFICATE OF COURSE COMPLETION', $resetPdf);
    }
}
