<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Certificate;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\CourseDiscussion;
use App\Models\CourseModule;
use App\Models\DailyTask;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\Notification;
use App\Models\Role;
use App\Models\User;
use Carbon\Carbon;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class StudentPortalAuditTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_student_course_access_sibling_category_and_unauthorized_course_403(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $trainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();

        $categoryA = CourseCategory::create([
            'company_id' => $superAdmin->company_id,
            'name' => 'C Track',
            'slug' => 'c-track-' . uniqid(),
            'is_active' => true,
        ]);
        $categoryB = CourseCategory::create([
            'company_id' => $superAdmin->company_id,
            'name' => 'Growth Track',
            'slug' => 'growth-track-' . uniqid(),
            'is_active' => true,
        ]);

        $coursePrimary = Course::create([
            'company_id' => $superAdmin->company_id,
            'category_id' => $categoryA->id,
            'instructor_id' => $trainer->id,
            'title' => 'C Programming Core',
            'slug' => 'c-core-' . uniqid(),
            'description' => 'Core C course',
            'duration' => '2 Days',
            'skill_level' => 'beginner',
            'status' => 'published',
            'is_public' => true,
        ]);
        $modPrimary = CourseModule::create([
            'company_id' => $superAdmin->company_id,
            'course_id' => $coursePrimary->id,
            'title' => 'Module 1',
            'module_number' => 1,
            'sort_order' => 1,
        ]);
        Lesson::create([
            'company_id' => $superAdmin->company_id,
            'course_id' => $coursePrimary->id,
            'module_id' => $modPrimary->id,
            'title' => 'Intro to C',
            'day_number' => 1,
            'sort_order' => 1,
            'lesson_type' => 'notes',
            'content' => 'Notes',
            'duration_minutes' => 60,
        ]);

        $courseSibling = Course::create([
            'company_id' => $superAdmin->company_id,
            'category_id' => $categoryA->id,
            'instructor_id' => $trainer->id,
            'title' => 'C Programming Pointers',
            'slug' => 'c-pointers-' . uniqid(),
            'description' => 'Sibling course in same category',
            'duration' => '2 Days',
            'skill_level' => 'intermediate',
            'status' => 'published',
            'is_public' => true,
        ]);
        $modSibling = CourseModule::create([
            'company_id' => $superAdmin->company_id,
            'course_id' => $courseSibling->id,
            'title' => 'Pointers Module',
            'module_number' => 1,
            'sort_order' => 1,
        ]);
        Lesson::create([
            'company_id' => $superAdmin->company_id,
            'course_id' => $courseSibling->id,
            'module_id' => $modSibling->id,
            'title' => 'Pointer Basics',
            'day_number' => 1,
            'sort_order' => 1,
            'lesson_type' => 'notes',
            'content' => 'Pointer notes',
            'duration_minutes' => 60,
        ]);

        $unrelatedCourse = Course::create([
            'company_id' => $superAdmin->company_id,
            'category_id' => $categoryB->id,
            'instructor_id' => $trainer->id,
            'title' => 'Digital Marketing & Growth Hacking',
            'slug' => 'digital-marketing-' . uniqid(),
            'description' => 'Unassigned course',
            'duration' => '10 Days',
            'skill_level' => 'beginner',
            'status' => 'published',
            'is_public' => true,
        ]);

        $student = User::create([
            'role_id' => $studentRole->id,
            'company_id' => $superAdmin->company_id,
            'name' => 'Test Batch Student',
            'user_code' => 'STD-TEST-' . uniqid(),
            'email' => 'batch.student.' . uniqid() . '@example.com',
            'password' => Hash::make('Password@123'),
            'status' => 'active',
            'must_change_password' => false,
        ]);

        $startDate = Carbon::now('Asia/Kolkata')->addDays(5)->toDateString();
        $batch = Batch::create([
            'course_id' => $coursePrimary->id,
            'owner_company_id' => $superAdmin->company_id,
            'batch_code' => 'BCH-' . uniqid(),
            'name' => 'C Batch Alpha',
            'batch_type' => 'single_company',
            'start_date' => $startDate,
            'end_date' => Carbon::now('Asia/Kolkata')->addDays(35)->toDateString(),
            'class_days' => ['Mon', 'Wed', 'Fri'],
            'start_time' => '10:00',
            'end_time' => '11:30',
            'timezone' => 'Asia/Kolkata',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/abc-defg-hij',
            'status' => 'active',
        ]);
        $batch->trainers()->sync([$trainer->id => ['is_primary' => true, 'assigned_by' => $superAdmin->id]]);

        // Enrollment exists only on primary course + batch
        Enrollment::create([
            'company_id' => $superAdmin->company_id,
            'user_id' => $student->id,
            'course_id' => $coursePrimary->id,
            'batch_id' => $batch->id,
            'status' => 'active',
            'enrolled_at' => now(),
        ]);

        Sanctum::actingAs($student);

        // Authorized primary and sibling category courses load with full access
        $this->getJson("/api/courses/{$coursePrimary->id}")
            ->assertOk()
            ->assertJsonPath('has_full_access', true);

        $this->getJson("/api/courses/{$courseSibling->id}")
            ->assertOk()
            ->assertJsonPath('has_full_access', true);

        // Unauthorized course must remain 403 Forbidden
        $this->getJson("/api/courses/{$unrelatedCourse->id}")
            ->assertForbidden()
            ->assertJsonPath('message', 'Forbidden: you do not have access to this course.');

        // Batch details exposes has_meeting_url=true while keeping meeting_url gated when >2h away
        $this->getJson("/api/batches/{$batch->id}")
            ->assertOk()
            ->assertJsonPath('batch.has_meeting_url', true)
            ->assertJsonPath('batch.meeting_url', null);
    }

    public function test_student_sidebar_endpoints_certificates_profile_and_logout(): void
    {
        Storage::fake('local');
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $pcsStudent = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();
        $course = Course::where('status', 'published')->firstOrFail();

        $batch = Batch::create([
            'course_id' => $course->id,
            'owner_company_id' => $pcsStudent->company_id,
            'batch_code' => 'BCH-SIDE-' . uniqid(),
            'name' => 'Sidebar Audit Batch',
            'batch_type' => 'single_company',
            'start_date' => now()->toDateString(),
            'end_date' => now()->addMonth()->toDateString(),
            'class_days' => ['Mon', 'Wed'],
            'start_time' => '10:00',
            'end_time' => '11:00',
            'timezone' => 'Asia/Kolkata',
            'status' => 'active',
        ]);

        Enrollment::updateOrCreate(
            ['user_id' => $pcsStudent->id, 'course_id' => $course->id],
            [
                'company_id' => $pcsStudent->company_id,
                'batch_id' => $batch->id,
                'status' => 'active',
                'enrolled_at' => now(),
            ]
        );

        DailyTask::create([
            'company_id' => $pcsStudent->company_id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'trainer_id' => $superAdmin->id,
            'title' => 'Day 1 Practice',
            'description' => 'Complete starter exercises',
            'day_number' => 1,
            'status' => 'published',
        ]);

        $discussion = CourseDiscussion::create([
            'company_id' => $pcsStudent->company_id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'title' => "{$course->title} · {$batch->name}",
            'is_locked' => false,
        ]);

        $releasedCert = Certificate::create([
            'certificate_number' => 'CERT-REL-' . uniqid(),
            'user_id' => $pcsStudent->id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'company_id' => $pcsStudent->company_id,
            'status' => 'valid',
            'released_to_student' => true,
            'issued_at' => now(),
        ]);

        $secondCourse = Course::where('status', 'published')->where('id', '!=', $course->id)->firstOrFail();

        $unreleasedCert = Certificate::create([
            'certificate_number' => 'CERT-UNREL-' . uniqid(),
            'user_id' => $pcsStudent->id,
            'course_id' => $secondCourse->id,
            'batch_id' => $batch->id,
            'company_id' => $pcsStudent->company_id,
            'status' => 'valid',
            'released_to_student' => false,
            'issued_at' => now(),
        ]);

        $notif = Notification::create([
            'user_id' => $pcsStudent->id,
            'company_id' => $pcsStudent->company_id,
            'title' => 'Class update',
            'message' => 'Schedule confirmed.',
            'type' => 'info',
            'action_url' => '/student/batches',
            'is_read' => false,
        ]);

        Sanctum::actingAs($pcsStudent);

        $this->getJson('/api/student/dashboard')->assertOk();
        $this->getJson('/api/batches')->assertOk();
        $this->getJson('/api/courses')->assertOk();
        $this->getJson('/api/live-classes')->assertOk();
        $this->getJson('/api/daily-tasks')->assertOk()->assertJsonCount(1, 'daily_tasks');
        $this->getJson('/api/discussions')->assertOk()->assertJsonFragment(['id' => $discussion->id]);
        $this->getJson("/api/discussions/{$discussion->id}/messages")->assertOk();

        // Certificates endpoint shows released certificate only and supports PDF download
        $this->getJson('/api/certificates')
            ->assertOk()
            ->assertJsonCount(1, 'certificates')
            ->assertJsonPath('certificates.0.id', $releasedCert->id);

        $this->get("/api/certificates/{$releasedCert->id}/pdf")->assertOk();
        $this->getJson("/api/certificates/{$unreleasedCert->id}/pdf")->assertForbidden();

        // Notification mark read
        $this->patchJson("/api/notifications/{$notif->id}/read")->assertOk();
        $this->assertTrue((bool) $notif->fresh()->is_read);

        // Profile update & logout
        $this->putJson('/api/auth/profile', [
            'name' => 'Rohan Verma Updated',
            'phone' => '+91 98400 11223',
        ])->assertOk()->assertJsonPath('user.name', 'Rohan Verma Updated');

        $token = $pcsStudent->createToken('audit-session')->plainTextToken;
        $this->withHeader('Authorization', "Bearer {$token}")
            ->postJson('/api/auth/logout')
            ->assertOk();
    }
}
