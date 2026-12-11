<?php

namespace Tests\Feature;

use App\Models\User;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class TrainerDocumentsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_super_admin_can_upload_update_and_view_trainer_documents(): void
    {
        Mail::fake();
        Storage::fake('local');

        $superAdmin = User::whereHas('role', fn ($q) => $q->where('name', 'super_admin'))->firstOrFail();
        Sanctum::actingAs($superAdmin);

        $createRes = $this->post('/api/super-admin/users', [
            'role' => 'trainer',
            'name' => 'Raghavendra Rao',
            'email' => 'raghav.trainer@pcs.test',
            'phone' => '+91 98400 11223',
            'employment_type' => 'full_time',
            'expertise' => 'Laravel, React',
            'resume' => UploadedFile::fake()->create('raghav-resume.pdf', 120, 'application/pdf'),
            'aadhaar_card' => UploadedFile::fake()->create('raghav-aadhaar.pdf', 90, 'application/pdf'),
            'pan_card' => UploadedFile::fake()->create('raghav-pan.jpg', 80, 'image/jpeg'),
            'course_certificate' => UploadedFile::fake()->create('raghav-cert.png', 100, 'image/png'),
        ])->assertCreated();

        $trainerId = $createRes->json('user.id');
        $trainer = User::findOrFail($trainerId);

        $this->assertSame('raghav-resume.pdf', $trainer->resume_name);
        $this->assertSame('raghav-aadhaar.pdf', $trainer->aadhaar_card_name);
        $this->assertSame('raghav-pan.jpg', $trainer->pan_card_name);
        $this->assertSame('raghav-cert.png', $trainer->course_certificate_name);

        Storage::disk('local')->assertExists($trainer->resume_path);
        Storage::disk('local')->assertExists($trainer->aadhaar_card_path);
        Storage::disk('local')->assertExists($trainer->pan_card_path);
        Storage::disk('local')->assertExists($trainer->course_certificate_path);

        // Verify trainer list and details include document flags and filenames, never paths
        $listRes = $this->getJson('/api/super-admin/users?role=trainer')->assertOk();
        $row = collect($listRes->json('users'))->firstWhere('id', $trainerId);
        $this->assertTrue($row['has_resume']);
        $this->assertTrue($row['has_aadhaar_card']);
        $this->assertTrue($row['has_pan_card']);
        $this->assertTrue($row['has_course_certificate']);
        $this->assertArrayNotHasKey('aadhaar_card_path', $row);
        $this->assertArrayNotHasKey('pan_card_path', $row);
        $this->assertArrayNotHasKey('course_certificate_path', $row);

        $detailRes = $this->getJson("/api/super-admin/users/{$trainerId}")->assertOk();
        $this->assertTrue($detailRes->json('user.has_aadhaar_card'));
        $this->assertTrue($detailRes->json('user.has_pan_card'));
        $this->assertTrue($detailRes->json('user.has_course_certificate'));

        // View each stored document via the unified endpoint
        foreach (['resume', 'aadhaar_card', 'pan_card', 'course_certificate'] as $docType) {
            $this->get("/api/super-admin/users/{$trainerId}/documents/{$docType}")->assertOk();
        }
        $this->get("/api/super-admin/users/{$trainerId}/resume")->assertOk();
        $this->get("/api/super-admin/users/{$trainerId}/documents/unknown_type")->assertNotFound();

        // Update only PAN card and keep existing Aadhaar Card and Course Certificate intact
        $this->post("/api/super-admin/users/{$trainerId}", [
            'name' => 'Raghavendra Rao',
            'email' => 'raghav.trainer@pcs.test',
            'employment_type' => 'part_time',
            'pan_card' => UploadedFile::fake()->create('raghav-pan-updated.pdf', 110, 'application/pdf'),
        ])->assertOk();

        $trainer->refresh();
        $this->assertSame('raghav-aadhaar.pdf', $trainer->aadhaar_card_name);
        $this->assertSame('raghav-pan-updated.pdf', $trainer->pan_card_name);
        $this->assertSame('raghav-cert.png', $trainer->course_certificate_name);
    }
}
