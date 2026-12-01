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
}
