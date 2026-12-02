<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\SubscriptionPlan;
use App\Models\TrainerRequest;
use App\Models\User;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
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
        $accounts = [
            ['email' => 'jesipcs@gmail.com', 'redirect' => '/super-admin/dashboard', 'role' => 'super_admin'],
            ['email' => 'vendor@abc.gmail.com', 'redirect' => '/vendor/dashboard', 'role' => 'vendor'],
            ['email' => 'arunpcs@gmail.com', 'redirect' => '/trainer/dashboard', 'role' => 'trainer'],
            ['email' => 'pcsstudent@gmail.com', 'redirect' => '/student/dashboard', 'role' => 'student'],
        ];

        foreach ($accounts as $acc) {
            $res = $this->postJson('/api/auth/login', [
                'email' => $acc['email'],
                'password' => 'Password@123',
            ]);

            $res->assertOk()
                ->assertJsonPath('user.role', $acc['role'])
                ->assertJsonPath('redirect_to', $acc['redirect']);
        }
    }

    public function test_vendor_tenant_isolation_prevents_cross_company_access(): void
    {
        $abcVendor = User::where('email', 'vendor@abc.gmail.com')->firstOrFail();
        $xyzStudent = User::where('email', 'xyzstudent@gmail.com')->firstOrFail();
        $xyzCourse = Course::where('slug', 'xyz-modern-react-typescript-sprint')->firstOrFail();

        Sanctum::actingAs($abcVendor);

        // ABC vendor cannot view XYZ private course
        $this->getJson("/api/courses/{$xyzCourse->id}")->assertForbidden();

        // ABC vendor cannot deactivate XYZ student
        $this->patchJson("/api/vendor/users/{$xyzStudent->id}/status", ['status' => 'inactive'])
            ->assertForbidden();

        // ABC vendor cannot enroll XYZ student
        $this->postJson('/api/vendor/enrollments', [
            'user_id' => $xyzStudent->id,
            'course_id' => $xyzCourse->id,
        ])->assertForbidden();

        // ABC vendor dashboard only returns ABC company stats
        $dash = $this->getJson('/api/vendor/dashboard')->assertOk();
        $this->assertEquals('ABC Technologies', $dash->json('company.company_name'));
    }

    public function test_vendor_registration_approval_and_subscription_activation_flow(): void
    {
        $regRes = $this->postJson('/api/auth/register-vendor', [
            'company_name' => 'Nova IT Consulting',
            'company_email' => 'admin@novait.com',
            'contact_person' => 'Ramesh Babu',
            'phone' => '+91 98400 77777',
            'address' => 'OMR, Chennai',
            'password' => 'Password@123',
            'password_confirmation' => 'Password@123',
        ]);

        $regRes->assertCreated()
            ->assertJsonPath('redirect_to', '/vendor/pending-approval')
            ->assertJsonPath('user.company.status', 'pending');

        $novaCompany = Company::where('company_email', 'admin@novait.com')->firstOrFail();
        $novaVendor = User::where('email', 'admin@novait.com')->firstOrFail();

        // Pending vendor cannot access active vendor dashboard yet
        Sanctum::actingAs($novaVendor);
        $this->getJson('/api/vendor/dashboard')->assertForbidden();

        // Super admin approves vendor
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        Sanctum::actingAs($superAdmin);
        $this->patchJson("/api/super-admin/companies/{$novaCompany->id}/status", [
            'status' => 'active',
        ])->assertOk();

        // Vendor selects subscription plan & completes test-mode payment
        $plan = SubscriptionPlan::firstOrFail();
        Sanctum::actingAs($novaVendor);
        $this->postJson('/api/vendor/subscriptions/checkout', [
            'subscription_plan_id' => $plan->id,
        ])->assertCreated()
            ->assertJsonPath('company.subscription_status', 'active');

        // Vendor dashboard now accessible
        $this->getJson('/api/vendor/dashboard')->assertOk();
    }

    public function test_trainer_sharing_request_and_pcs_trainer_assignment_flow(): void
    {
        $xyzVendor = User::where('email', 'vendor@xyz.gmail.com')->firstOrFail();
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $divyaPcs = User::where('email', 'divyapcs@gmail.com')->firstOrFail();

        Sanctum::actingAs($xyzVendor);
        $reqRes = $this->postJson('/api/trainer-requests', [
            'skill_area' => 'AWS & Kubernetes Production Readiness',
            'student_count' => 30,
            'preferred_start_date' => now()->addDays(5)->toDateString(),
            'preferred_end_date' => now()->addDays(25)->toDateString(),
            'notes' => 'Need PCS senior cloud mentor.',
        ])->assertCreated();

        $requestId = $reqRes->json('request.id');

        Sanctum::actingAs($superAdmin);
        $assignRes = $this->postJson('/api/trainer-assignments', [
            'trainer_id' => $divyaPcs->id,
            'company_id' => $xyzVendor->company_id,
            'trainer_request_id' => $requestId,
        ])->assertCreated();

        // PCS trainer stays under PCS while assigned to XYZ Solutions
        $this->assertEquals($divyaPcs->company_id, $assignRes->json('assignment.trainer_company_id'));
        $this->assertEquals($xyzVendor->company_id, $assignRes->json('assignment.company_id'));
        $this->assertEquals('assigned', TrainerRequest::findOrFail($requestId)->status);

        // Trainer sees XYZ Solutions in their assignments
        Sanctum::actingAs($divyaPcs);
        $this->getJson('/api/trainer-assignments')
            ->assertOk()
            ->assertJsonFragment(['company_id' => $xyzVendor->company_id]);
    }

    public function test_student_registration_payment_course_completion_and_certificate(): void
    {
        $regRes = $this->postJson('/api/auth/register-student', [
            'name' => 'Priya Nair',
            'email' => 'priya@example.com',
            'password' => 'Password@123',
            'password_confirmation' => 'Password@123',
        ])->assertCreated();

        $student = User::where('email', 'priya@example.com')->firstOrFail();
        $course = Course::where('slug', 'enterprise-laravel-react-architecture')->firstOrFail();

        Sanctum::actingAs($student);

        // Student cannot complete lesson before enrollment
        $lesson = Lesson::where('course_id', $course->id)->firstOrFail();
        $this->postJson("/api/lessons/{$lesson->id}/complete")->assertForbidden();

        // Create & verify test-mode payment
        $orderRes = $this->postJson('/api/payments/course-order', [
            'course_id' => $course->id,
        ])->assertCreated();

        $this->postJson('/api/payments/course-verify', [
            'payment_id' => $orderRes->json('order.payment_id'),
        ])->assertOk()
            ->assertJsonPath('enrollment.status', 'active');

        // Complete all lessons to earn certificate
        $lessons = Lesson::where('course_id', $course->id)->get();
        foreach ($lessons as $item) {
            $lastRes = $this->postJson("/api/lessons/{$item->id}/complete")->assertOk();
        }

        $this->assertEquals(100, $lastRes->json('progress_percent'));
        $this->assertNotNull($lastRes->json('certificate.certificate_number'));

        $this->getJson('/api/certificates')
            ->assertOk()
            ->assertJsonCount(1, 'certificates');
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

    public function test_super_admin_provision_vendor_and_student_enrollment_approval_with_mixed_batch(): void
    {
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $plan = SubscriptionPlan::firstOrFail();

        Sanctum::actingAs($superAdmin);
        $compRes = $this->postJson('/api/super-admin/companies', [
            'company_name' => 'Vetri Technology',
            'company_email' => 'admin@vetritech.com',
            'contact_person' => 'Vetri Selvan',
            'phone' => '+91 98400 99999',
            'address' => 'Guindy, Chennai',
            'subscription_plan_id' => $plan->id,
        ])->assertCreated();

        $vetriId = $compRes->json('company.id');
        $this->assertNotNull($compRes->json('company.vendor_code'));
        $this->assertNotNull($compRes->json('vendor_admin.user_code'));

        // Create a trainer in Vetri Technology
        $vetriAdmin = User::where('email', 'admin@vetritech.com')->firstOrFail();
        Sanctum::actingAs($vetriAdmin);
        $trRes = $this->postJson('/api/vendor/users', [
            'role' => 'trainer',
            'name' => 'Karthik Python Mentor',
            'email' => 'karthik.py@vetritech.com',
            'expertise' => 'Python, Django, FastAPI',
        ])->assertCreated();

        $vetriTrainerId = $trRes->json('user.id');

        // PCS Super Admin searches marketplace and requests Vetri Tech trainer
        Sanctum::actingAs($superAdmin);
        $mktRes = $this->getJson('/api/trainer-marketplace?skill=Python')->assertOk();
        $this->assertNotEmpty($mktRes->json('trainers'));

        $reqRes = $this->postJson('/api/trainer-requests', [
            'provider_company_id' => $vetriId,
            'requested_trainer_id' => $vetriTrainerId,
            'skill_area' => 'Enterprise Python',
            'student_count' => 15,
            'preferred_start_date' => now()->toDateString(),
            'preferred_end_date' => now()->addDays(20)->toDateString(),
        ])->assertCreated();

        $reqId = $reqRes->json('request.id');

        // Vetri Admin approves and allocates their trainer to PCS
        Sanctum::actingAs($vetriAdmin);
        $this->patchJson("/api/trainer-requests/{$reqId}/review", [
            'status' => 'approved',
        ])->assertOk()->assertJsonPath('request.status', 'assigned');

        // Student-driven enrollment request + admin approval into mixed-company batch
        $abcStudent = User::where('email', 'abcstudent@gmail.com')->firstOrFail();
        $course = Course::where('slug', 'enterprise-laravel-react-architecture')->firstOrFail();
        $batch = \App\Models\Batch::where('batch_code', 'BCH-PCS-2026-01')->firstOrFail();

        Sanctum::actingAs($abcStudent);
        $enReq = $this->postJson('/api/enrollments/request', [
            'course_id' => $course->id,
        ])->assertCreated()->assertJsonPath('enrollment.status', 'pending');

        $enrollmentId = $enReq->json('enrollment.id');

        Sanctum::actingAs($superAdmin);
        $this->patchJson("/api/enrollments/{$enrollmentId}/review", [
            'status' => 'active',
            'batch_id' => $batch->id,
        ])->assertOk()
            ->assertJsonPath('enrollment.status', 'active')
            ->assertJsonPath('enrollment.batch_id', $batch->id);
    }

    public function test_live_class_zoom_meet_validation_daily_tasks_and_group_chat_isolation(): void
    {
        $arunTrainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $pcsStudent = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();
        $xyzStudent = User::where('email', 'xyzstudent@gmail.com')->firstOrFail();
        $course = Course::where('slug', 'enterprise-laravel-react-architecture')->firstOrFail();
        $batch = \App\Models\Batch::where('batch_code', 'BCH-PCS-2026-01')->firstOrFail();

        Sanctum::actingAs($arunTrainer);

        // Non-Zoom/Meet URL must be rejected
        $this->postJson('/api/live-classes', [
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'title' => 'Invalid Session',
            'platform' => 'zoom',
            'meeting_url' => 'https://example.com/fake',
            'scheduled_at' => now()->addDay()->toIso8601String(),
        ])->assertStatus(422);

        // Valid Zoom URL succeeds
        $liveRes = $this->postJson('/api/live-classes', [
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'title' => 'Architecture Deep Dive',
            'platform' => 'zoom',
            'meeting_url' => 'https://zoom.us/j/987654321',
            'scheduled_at' => now()->addDay()->toIso8601String(),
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

    public function test_vendor_quota_enforcement_public_course_restriction_and_certificate_verify(): void
    {
        $abcVendor = User::where('email', 'vendor@abc.gmail.com')->firstOrFail();
        $cat = CourseCategory::firstOrFail();

        // Vendor cannot publish a public global catalog course directly
        Sanctum::actingAs($abcVendor);
        $crsRes = $this->postJson('/api/courses', [
            'title' => 'Vendor Private Course',
            'description' => 'Private training',
            'category_id' => $cat->id,
            'duration' => '10 Hours',
            'price' => 0,
            'skill_level' => 'beginner',
            'is_public' => true,
        ])->assertCreated();

        $this->assertFalse($crsRes->json('course.is_public'));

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
}
