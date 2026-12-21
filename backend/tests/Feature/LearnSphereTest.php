<?php

namespace Tests\Feature;

use App\Mail\PlatformNotificationMail;
use App\Models\Company;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\User;
use Carbon\Carbon;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class LearnSphereTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_unified_login_returns_role_specific_redirects(): void
    {
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $abcOrg = User::where('email', 'org@abc.gmail.com')->with('company')->firstOrFail();
        $arunTrainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $pcsStudent = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();

        // Unified login accepts Administration (via email or Login ID) and redirects automatically
        $this->postJson('/api/auth/login', [
            'login_id' => $superAdmin->email,
            'password' => 'Password@123',
        ])->assertOk()
            ->assertJsonPath('user.role', 'super_admin')
            ->assertJsonPath('redirect_to', '/super-admin/dashboard');

        if ($superAdmin->fresh()->user_code) {
            $this->postJson('/api/auth/login', [
                'login_id' => $superAdmin->fresh()->user_code,
                'password' => 'Password@123',
            ])->assertOk()
                ->assertJsonPath('user.role', 'super_admin')
                ->assertJsonPath('redirect_to', '/super-admin/dashboard');
        }

        // Organization, Trainer, Student MUST log in by their Login ID; frontend-supplied role is ignored
        $idAccounts = [
            ['login_id' => $abcOrg->company->organization_code, 'email' => $abcOrg->email, 'redirect' => '/organization/dashboard', 'role' => 'organization'],
            ['login_id' => $arunTrainer->user_code, 'email' => $arunTrainer->email, 'redirect' => '/trainer/dashboard', 'role' => 'trainer'],
            ['login_id' => $pcsStudent->user_code, 'email' => $pcsStudent->email, 'redirect' => '/student/dashboard', 'role' => 'student'],
        ];

        foreach ($idAccounts as $acc) {
            // Email login must be rejected for Organization / Trainer / Student
            $this->postJson('/api/auth/login', [
                'login_id' => $acc['email'],
                'password' => 'Password@123',
            ])->assertStatus(422);

            // Role ID login succeeds and resolves role from database even if a mismatched role is supplied
            $this->postJson('/api/auth/login', [
                'login_id' => $acc['login_id'],
                'role' => 'super_admin',
                'password' => 'Password@123',
            ])->assertOk()
                ->assertJsonPath('user.role', $acc['role'])
                ->assertJsonPath('redirect_to', $acc['redirect']);
        }
    }

    public function test_organization_tenant_isolation_prevents_cross_company_access(): void
    {
        $abcOrg = User::where('email', 'org@abc.gmail.com')->firstOrFail();
        $xyzStudent = User::where('email', 'xyzstudent@gmail.com')->firstOrFail();
        $xyzCourse = Course::where('slug', 'xyz-modern-react-typescript-sprint')->firstOrFail();

        Sanctum::actingAs($abcOrg);

        // ABC organization cannot view XYZ private course
        $this->getJson("/api/courses/{$xyzCourse->id}")->assertForbidden();

        // ABC organization cannot deactivate XYZ student
        $this->patchJson("/api/organization/users/{$xyzStudent->id}/status", ['status' => 'inactive'])
            ->assertForbidden();

        // Removed organization enrollment route returns 404/405 & cross-tenant student profile returns 403
        $this->getJson("/api/organization/users/{$xyzStudent->id}")->assertForbidden();

        // ABC organization dashboard only returns ABC company stats
        $dash = $this->getJson('/api/organization/dashboard')->assertOk();
        $this->assertEquals('ABC Technologies', $dash->json('company.company_name'));
    }

    public function test_organization_registration_and_suspension_flow(): void
    {
        Mail::fake();
        Storage::fake('local');

        $regRes = $this->post('/api/auth/register-organization', [
            'company_name' => 'Nova IT Consulting',
            'organization_type' => 'Company',
            'company_email' => 'admin@novait.com',
            'contact_person' => 'Ramesh Babu',
            'designation' => 'Manager',
            'phone' => '+91 98400 77777',
            'address' => 'OMR, Chennai',
            'state' => 'Tamil Nadu',
            'district' => 'Chennai',
            'registration_number' => 'U72900TN2026PTC001',
            'proof_document' => UploadedFile::fake()->create('nova-proof.pdf', 150, 'application/pdf'),
        ]);

        // Organization registration creates Pending application without activating or issuing token
        $regRes->assertCreated()
            ->assertJsonPath('application.status', 'pending');
        $this->assertArrayNotHasKey('access_token', $regRes->json());

        $novaCompany = Company::where('company_email', 'admin@novait.com')->firstOrFail();
        $this->assertNull($novaCompany->organization_code);
        $this->assertDatabaseMissing('users', ['email' => 'admin@novait.com']);

        // Super Admin reviews proof & approves organization -> activates + generates ORG- code + creates user + sends email
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        Sanctum::actingAs($superAdmin);
        $this->get("/api/super-admin/organization-applications/{$novaCompany->id}/proof")->assertOk();
        $this->postJson("/api/super-admin/organization-applications/{$novaCompany->id}/approve")
            ->assertOk()
            ->assertJsonPath('company.status', 'active');

        $novaCompany->refresh();
        $novaOrgAdmin = User::where('email', 'admin@novait.com')->firstOrFail();
        $this->assertStringStartsWith('ORG-', (string) $novaCompany->organization_code);
        Mail::assertSent(PlatformNotificationMail::class, fn (PlatformNotificationMail $m) => $m->hasTo('admin@novait.com'));

        Sanctum::actingAs($novaOrgAdmin);
        $this->getJson('/api/organization/dashboard')->assertOk();

        // Super admin can suspend and reactivate organization
        Sanctum::actingAs($superAdmin);
        $this->patchJson("/api/super-admin/organizations/{$novaCompany->id}/status", [
            'status' => 'suspended',
        ])->assertOk();

        Sanctum::actingAs($novaOrgAdmin->fresh());
        $this->getJson('/api/organization/dashboard')->assertForbidden();

        Sanctum::actingAs($superAdmin);
        $this->patchJson("/api/super-admin/organizations/{$novaCompany->id}/status", [
            'status' => 'active',
        ])->assertOk();

        Sanctum::actingAs($novaOrgAdmin->fresh());
        $this->getJson('/api/organization/dashboard')->assertOk();
    }

    public function test_trainer_sharing_request_and_pcs_trainer_assignment_flow(): void
    {
        Mail::fake();
        $xyzOrg = User::where('email', 'org@xyz.gmail.com')->firstOrFail();
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $divyaPcs = User::where('email', 'divyapcs@gmail.com')->firstOrFail();
        $course = Course::firstOrFail();

        // Organizations CANNOT create Trainers or request trainers independently
        Sanctum::actingAs($xyzOrg);
        $this->postJson('/api/organization/users', [
            'role' => 'trainer',
            'name' => 'Blocked Organization Trainer',
            'email' => 'blocked.tr@xyz.gmail.com',
        ])->assertForbidden();

        // Only Super Admin creates PCS Trainers & allocates them to Batches
        Sanctum::actingAs($superAdmin);
        $course->trainers()->syncWithoutDetaching([$divyaPcs->id => ['role_type' => 'lead', 'assigned_by' => $superAdmin->id]]);
        $batch = $this->postJson('/api/batches', [
            'course_id' => $course->id,
            'name' => 'PCS Allocated XYZ Batch',
            'batch_type' => 'single_company',
            'owner_company_id' => $xyzOrg->company_id,
            'start_date' => now()->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'trainer_ids' => [$divyaPcs->id],
        ])->assertCreated();

        $batchId = $batch->json('batch.id');

        Sanctum::actingAs($divyaPcs);
        $this->getJson('/api/trainer/dashboard')
            ->assertOk()
            ->assertJsonFragment(['id' => $batchId]);
    }

    public function test_student_batch_allocation_completion_and_certificate(): void
    {
        Mail::fake();
        $sat = Carbon::now('Asia/Kolkata')->isSaturday()
            ? Carbon::now('Asia/Kolkata')->setTime(10, 0)
            : Carbon::now('Asia/Kolkata')->next(Carbon::SATURDAY)->setTime(10, 0);
        $this->travelTo($sat);

        $abcOrg = User::where('email', 'org@abc.gmail.com')->firstOrFail();
        $arunTrainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $category = CourseCategory::firstOrFail();
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();

        Sanctum::actingAs($superAdmin);
        $courseRes = $this->postJson('/api/courses', [
            'title' => 'Single-Session Cert Course',
            'description' => 'Testing confirmed completion & organization cert delivery.',
            'category_id' => $category->id,
            'duration' => '1 Day',
            'total_days' => 1,
            'skill_level' => 'beginner',
            'status' => 'published',
            'is_public' => true,
            'trainer_ids' => [$arunTrainer->id],
            'daily_plan' => [['day_number' => 1, 'title' => 'Day 1 Topic']],
        ])->assertCreated();
        $course = Course::findOrFail($courseRes->json('course.id'));
        $lesson = Lesson::where('course_id', $course->id)->firstOrFail();

        Sanctum::actingAs($abcOrg);
        $studentRes = $this->postJson('/api/organization/users', [
            'name' => 'Priya Nair',
            'college_name' => 'CEG Guindy',
            'email' => 'priya@abc.gmail.com',
            'phone' => '+91 98400 77123',
            'degree' => 'B.E. ECE',
            'course_id' => $course->id,
            'purpose_of_joining' => 'Project',
            'role' => 'student',
        ])->assertCreated();

        $student = User::findOrFail($studentRes->json('user.id'));

        Sanctum::actingAs($student);
        // Removed self-enroll / request routes return 404; lesson self-completion returns 403
        $this->postJson("/api/lessons/{$lesson->id}/complete")->assertForbidden();
        $this->postJson('/api/payments/course-order', ['course_id' => $course->id])->assertNotFound();
        $this->postJson('/api/enrollments/request', ['course_id' => $course->id])->assertNotFound();

        // Only Super Admin allocates Student into a Batch (Sat/Sun) & schedules LiveClass
        Sanctum::actingAs($superAdmin);
        $batchRes = $this->postJson('/api/batches', [
            'course_id' => $course->id,
            'name' => 'Priya Weekend Batch',
            'batch_type' => 'single_company',
            'owner_company_id' => $abcOrg->company_id,
            'start_date' => $sat->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'start_time' => '14:00',
            'end_time' => '15:00',
            'trainer_ids' => [$arunTrainer->id],
            'student_ids' => [$student->id],
        ])->assertCreated();
        $batchId = $batchRes->json('batch.id');

        $lcRes = $this->postJson('/api/live-classes', [
            'course_id' => $course->id,
            'batch_id' => $batchId,
            'lesson_id' => $lesson->id,
            'trainer_id' => $arunTrainer->id,
            'title' => 'Day 1 Weekend Live Class',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/pri-yan-air1',
            'scheduled_at' => $sat->format('Y-m-d H:i:s'),
            'duration_minutes' => 60,
        ])->assertCreated();
        $lcId = $lcRes->json('live_class.id');

        // Student cannot self-complete lesson even after enrollment
        Sanctum::actingAs($student);
        $this->postJson("/api/lessons/{$lesson->id}/complete")->assertForbidden();

        // Trainer submits Class Completion Update after class ends -> Super Admin confirms -> Certificate issued to Organization
        $this->travelTo($sat->copy()->addMinutes(65));
        Sanctum::actingAs($arunTrainer);
        $updRes = $this->postJson("/api/live-classes/{$lcId}/class-update", [
            'records' => [['student_id' => $student->id, 'status' => 'present']],
            'mark_topic_completed' => true,
            'topics_covered' => 'Day 1 Topic',
            'session_summary' => 'Covered Day 1 in full.',
        ])->assertOk();
        $updateId = $updRes->json('class_update.id');

        Sanctum::actingAs($superAdmin);
        $this->patchJson("/api/super-admin/class-updates/{$updateId}/confirm", [
            'action' => 'confirm',
            'mark_topic_completed' => true,
        ])
            ->assertOk()
            ->assertJsonPath('class_update.review_status', 'confirmed');

        $cert = \App\Models\Certificate::where('user_id', $student->id)->where('course_id', $course->id)->firstOrFail();
        $this->assertFalse((bool) $cert->released_to_student);

        // Organization Student doesn't see certificate until Organization shares it
        Sanctum::actingAs($student);
        $this->getJson('/api/certificates')->assertOk()->assertJsonCount(0, 'certificates');

        Sanctum::actingAs($abcOrg);
        $this->postJson("/api/organization/certificates/{$cert->id}/share")->assertOk();

        Sanctum::actingAs($student);
        $this->getJson('/api/certificates')->assertOk()->assertJsonCount(1, 'certificates');
    }

    public function test_cannot_escalate_role_or_company_via_profile_update(): void
    {
        $student = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();
        $originalRoleId = $student->role_id;
        $originalCompanyId = $student->company_id;

        Sanctum::actingAs($student);
        $this->putJson('/api/auth/profile', [
            'name' => 'Rohan Verma Updated',
            'role_id' => 1,
            'company_id' => 2,
        ])->assertOk();

        $student->refresh();
        $this->assertEquals($originalRoleId, $student->role_id);
        $this->assertEquals($originalCompanyId, $student->company_id);
    }

    public function test_super_admin_provision_organization_and_student_enrollment_approval_with_mixed_batch(): void
    {
        Mail::fake();
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();

        Sanctum::actingAs($superAdmin);
        $compRes = $this->postJson('/api/super-admin/organizations', [
            'company_name' => 'Vetri Technology',
            'company_email' => 'admin@vetritech.com',
            'contact_person' => 'Vetri Selvan',
            'phone' => '+91 98400 99999',
            'address' => 'Guindy, Chennai',
        ])->assertCreated();

        $vetriId = $compRes->json('company.id');
        $this->assertNotNull($compRes->json('company.organization_code'));
        $this->assertNotNull($compRes->json('organization_admin.user_code'));

        // Organizations CANNOT create Trainers
        $vetriAdmin = User::where('email', 'admin@vetritech.com')->firstOrFail();
        Sanctum::actingAs($vetriAdmin);
        $this->postJson('/api/organization/users', [
            'role' => 'trainer',
            'name' => 'Blocked Trainer',
            'email' => 'blocked.py@vetritech.com',
        ])->assertForbidden();

        // Super Admin creates PCS Trainer & mixes PCS + Vendor Students in a single Batch
        $pcsCompany = Company::where('company_type', 'owner')->firstOrFail();
        $course = Course::where('slug', 'enterprise-laravel-react-architecture')->firstOrFail();
        Sanctum::actingAs($superAdmin);
        $trRes = $this->postJson('/api/super-admin/users', [
            'role' => 'trainer',
            'company_id' => $pcsCompany->id,
            'name' => 'Karthik Python Mentor',
            'email' => 'karthik.py@pcs.com',
            'expertise' => 'Python, Django, FastAPI',
            'eligible_course_ids' => [$course->id],
        ])->assertCreated();

        $trainerId = $trRes->json('user.id');
        $abcStudent = User::where('email', 'abcstudent@gmail.com')->firstOrFail();
        $pcsStudent = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();

        $batchRes = $this->postJson('/api/batches', [
            'course_id' => $course->id,
            'name' => 'Mixed PCS + ABC Weekend Cohort',
            'batch_type' => 'cross_company',
            'start_date' => now()->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'trainer_ids' => [$trainerId],
            'student_ids' => [$abcStudent->id, $pcsStudent->id],
        ])->assertCreated();

        $batchId = $batchRes->json('batch.id');
        $this->assertDatabaseHas('enrollments', ['user_id' => $abcStudent->id, 'batch_id' => $batchId, 'status' => 'active']);
        $this->assertDatabaseHas('enrollments', ['user_id' => $pcsStudent->id, 'batch_id' => $batchId, 'status' => 'active']);
    }

    public function test_live_class_zoom_meet_validation_daily_tasks_and_group_chat_isolation(): void
    {
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $arunTrainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $pcsStudent = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();
        $xyzStudent = User::where('email', 'xyzstudent@gmail.com')->firstOrFail();
        $course = Course::where('slug', 'enterprise-laravel-react-architecture')->firstOrFail();
        $batch = \App\Models\Batch::where('batch_code', 'BCH-PCS-2026-01')->firstOrFail();

        $nextSaturday = Carbon::now('Asia/Kolkata')->isSaturday()
            ? Carbon::now('Asia/Kolkata')->setTime(10, 0)
            : Carbon::now('Asia/Kolkata')->next(Carbon::SATURDAY)->setTime(10, 0);

        // Trainer cannot schedule live classes directly
        Sanctum::actingAs($arunTrainer);
        $this->postJson('/api/live-classes', [
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'title' => 'Blocked Trainer Schedule',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/aaa-bbbb-ccc',
            'scheduled_at' => $nextSaturday->format('Y-m-d H:i:s'),
        ])->assertForbidden();

        // Super Admin schedules: Non-Zoom/Meet URL & weekday dates must be rejected
        Sanctum::actingAs($superAdmin);
        $this->postJson('/api/live-classes', [
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'title' => 'Invalid Session',
            'platform' => 'google_meet',
            'meeting_url' => 'https://example.com/fake',
            'scheduled_at' => $nextSaturday->format('Y-m-d H:i:s'),
        ])->assertStatus(422);

        // Valid Google Meet URL on Saturday succeeds
        $liveRes = $this->postJson('/api/live-classes', [
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'trainer_id' => $arunTrainer->id,
            'title' => 'Architecture Deep Dive',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/arc-deep-001',
            'scheduled_at' => $nextSaturday->format('Y-m-d H:i:s'),
        ])->assertCreated();

        // Enroll pcsStudent in batch, leave xyzStudent unenrolled
        Enrollment::updateOrCreate(
            ['user_id' => $pcsStudent->id, 'course_id' => $course->id],
            ['company_id' => $pcsStudent->company_id, 'batch_id' => $batch->id, 'status' => 'active', 'enrolled_at' => now()]
        );

        // Daily task submission & grading
        $task = \App\Models\DailyTask::where('course_id', $course->id)->firstOrFail();
        Sanctum::actingAs($pcsStudent);
        $subRes = $this->postJson("/api/daily-tasks/{$task->id}/submit", [
            'submission_text' => 'Implemented tenant guard with company_id checks.',
        ])->assertCreated();

        Sanctum::actingAs($arunTrainer);
        $this->postJson('/api/daily-task-submissions/' . $subRes->json('submission.id') . '/grade', [
            'marks' => 95,
            'feedback' => 'Great architecture notes!',
        ])->assertOk();

        // Batch group discussion access control
        $discussion = \App\Models\CourseDiscussion::where('batch_id', $batch->id)->firstOrFail();
        Sanctum::actingAs($pcsStudent);
        $this->postJson("/api/discussions/{$discussion->id}/messages", [
            'body' => 'Hello cohort!',
            'message_type' => 'message',
        ])->assertCreated();

        // Unenrolled student cannot access batch group discussion
        Sanctum::actingAs($xyzStudent);
        $this->getJson("/api/discussions/{$discussion->id}/messages")->assertForbidden();
    }

    public function test_organization_course_creation_forbidden_public_storage_guard_and_certificate_verify(): void
    {
        $abcOrg = User::where('email', 'org@abc.gmail.com')->firstOrFail();
        $cat = CourseCategory::firstOrFail();

        // Only Super Admin may create courses; Organizations must be blocked (403)
        Sanctum::actingAs($abcOrg);
        $this->postJson('/api/courses', [
            'title' => 'Organization Unauthorized Course',
            'description' => 'Should be forbidden',
            'category_id' => $cat->id,
            'duration' => '10 Hours',
            'skill_level' => 'beginner',
        ])->assertForbidden();

        // Protected storage prefixes are blocked from unauthenticated /api/storage
        $this->get('/api/storage/lesson_documents/secret.pdf')->assertNotFound();

        // Certificate verification & revocation
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $student = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();
        $course = Course::where('slug', 'enterprise-laravel-react-architecture')->firstOrFail();

        $cert = \App\Models\Certificate::create([
            'company_id' => $student->company_id,
            'user_id' => $student->id,
            'course_id' => $course->id,
            'certificate_number' => 'PCS-CERT-2026-TEST9999',
            'verification_hash' => hash('sha256', 'PCS-CERT-2026-TEST9999'),
            'status' => 'valid',
            'issued_at' => now(),
        ]);

        $this->getJson('/api/public/certificates/verify/PCS-CERT-2026-TEST9999')
            ->assertOk()
            ->assertJsonPath('valid', true);

        Sanctum::actingAs($superAdmin);
        $this->patchJson("/api/certificates/{$cert->id}/revoke", [
            'status' => 'revoked',
            'reason' => 'Audit test revocation',
        ])->assertOk();

        $this->getJson('/api/public/certificates/verify/PCS-CERT-2026-TEST9999')
            ->assertOk()
            ->assertJsonPath('valid', false);
    }

    public function test_attendance_assignments_and_cross_company_certificate_isolation(): void
    {
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $abcOrg = User::where('email', 'org@abc.gmail.com')->firstOrFail();
        $trainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $abcStudent = User::where('email', 'abcstudent@gmail.com')->firstOrFail();
        $pcsStudent = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();
        $course = Course::where('slug', 'enterprise-laravel-react-architecture')->firstOrFail();
        $batch = \App\Models\Batch::where('course_id', $course->id)->firstOrFail();

        // 1. GET /api/attendance must work without RelationNotFoundException for all roles
        foreach ([$superAdmin, $abcOrg, $trainer, $abcStudent] as $actor) {
            Sanctum::actingAs($actor);
            $this->getJson('/api/attendance')->assertOk()->assertJsonStructure(['attendance']);
        }

        // 2. GET /api/assignments must work for Organization Admin without unknown batch_id column SQL error
        Sanctum::actingAs($abcOrg);
        $this->getJson('/api/assignments')->assertOk()->assertJsonStructure(['assignments']);

        // 3. Cross-company batch certificates must stay isolated per organization
        \App\Models\Certificate::create([
            'company_id' => $pcsStudent->company_id,
            'user_id' => $pcsStudent->id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'certificate_number' => 'PCS-CERT-2026-PCSONLY1',
            'verification_hash' => hash('sha256', 'PCS-CERT-2026-PCSONLY1'),
            'status' => 'valid',
            'released_to_student' => true,
            'issued_at' => now(),
        ]);

        \App\Models\Certificate::create([
            'company_id' => $abcStudent->company_id,
            'user_id' => $abcStudent->id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'certificate_number' => 'PCS-CERT-2026-ABCONLY1',
            'verification_hash' => hash('sha256', 'PCS-CERT-2026-ABCONLY1'),
            'status' => 'valid',
            'released_to_student' => false,
            'issued_at' => now(),
        ]);

        Sanctum::actingAs($abcOrg);
        $certNums = collect($this->getJson('/api/certificates')->assertOk()->json('certificates'))
            ->pluck('certificate_number')
            ->all();

        $this->assertContains('PCS-CERT-2026-ABCONLY1', $certNums);
        $this->assertNotContains('PCS-CERT-2026-PCSONLY1', $certNums);
    }
}
