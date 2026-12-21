<?php

namespace Tests\Feature;

use App\Models\Assignment;
use App\Models\AssignmentSubmission;
use App\Models\Batch;
use App\Models\Course;
use App\Models\CourseDiscussion;
use App\Models\CourseModule;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\LiveClass;
use App\Models\Role;
use App\Models\TrainerReplacement;
use App\Models\User;
use Carbon\Carbon;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class RoleBasedPrivacyAndBatchAccessTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_super_admin_trainer_and_student_batch_privacy_and_direct_api_isolation(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $trainerRole = Role::where('name', Role::TRAINER)->firstOrFail();
        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();

        $trainerPrimary = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $trainerCo = User::where('email', 'divyapcs@gmail.com')->firstOrFail();
        $trainerCo->update(['status' => 'active']);

        $studentA = User::create([
            'role_id' => $studentRole->id,
            'company_id' => $superAdmin->company_id,
            'name' => 'Privacy Student Alpha',
            'user_code' => 'STD-PRIV-A',
            'email' => 'priv.alpha@example.com',
            'phone' => '+91 98111 00001',
            'password' => Hash::make('Password@123'),
            'status' => 'active',
        ]);

        $studentB = User::create([
            'role_id' => $studentRole->id,
            'company_id' => $superAdmin->company_id,
            'name' => 'Privacy Student Beta',
            'user_code' => 'STD-PRIV-B',
            'email' => 'priv.beta@example.com',
            'phone' => '+91 98111 00002',
            'password' => Hash::make('Password@123'),
            'status' => 'active',
        ]);

        $outsiderStudent = User::create([
            'role_id' => $studentRole->id,
            'company_id' => $superAdmin->company_id,
            'name' => 'Outsider Student',
            'user_code' => 'STD-PRIV-OUT',
            'email' => 'priv.outsider@example.com',
            'password' => Hash::make('Password@123'),
            'status' => 'active',
        ]);

        $course = Course::where('status', 'published')->firstOrFail();
        $course->trainers()->syncWithoutDetaching([
            $trainerPrimary->id => ['role_type' => 'lead', 'assigned_by' => $superAdmin->id],
            $trainerCo->id => ['role_type' => 'co_trainer', 'assigned_by' => $superAdmin->id],
        ]);
        $mod = CourseModule::firstOrCreate(
            ['course_id' => $course->id, 'title' => 'Privacy Module'],
            ['company_id' => $superAdmin->company_id, 'module_number' => 1, 'sort_order' => 1]
        );
        $lesson = Lesson::firstOrCreate(
            ['course_id' => $course->id, 'module_id' => $mod->id, 'title' => 'Privacy Lesson'],
            ['company_id' => $superAdmin->company_id, 'day_number' => 1, 'sort_order' => 1, 'lesson_type' => 'notes', 'content' => 'Notes', 'duration_minutes' => 60]
        );

        $batch = Batch::create([
            'course_id' => $course->id,
            'owner_company_id' => $superAdmin->company_id,
            'batch_code' => 'BCH-PRIV-01',
            'name' => 'Strict Privacy Cohort',
            'batch_type' => 'single_company',
            'start_date' => Carbon::now('Asia/Kolkata')->addDays(2)->toDateString(),
            'end_date' => Carbon::now('Asia/Kolkata')->addDays(32)->toDateString(),
            'class_days' => ['Mon', 'Wed', 'Fri'],
            'start_time' => '10:00',
            'end_time' => '11:30',
            'timezone' => 'Asia/Kolkata',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/priv-test-01',
            'status' => 'active',
        ]);
        $batch->trainers()->sync([
            $trainerPrimary->id => ['is_primary' => true, 'assigned_by' => $superAdmin->id],
            $trainerCo->id => ['is_primary' => false, 'assigned_by' => $superAdmin->id],
        ]);

        foreach ([$studentA, $studentB] as $stu) {
            Enrollment::updateOrCreate(
                ['user_id' => $stu->id, 'course_id' => $course->id],
                ['company_id' => $superAdmin->company_id, 'batch_id' => $batch->id, 'status' => 'active', 'enrolled_at' => now()]
            );
        }

        $liveClass = LiveClass::create([
            'company_id' => $superAdmin->company_id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'lesson_id' => $lesson->id,
            'trainer_id' => $trainerCo->id,
            'replacement_trainer_id' => $trainerPrimary->id,
            'title' => 'Co-Trainer Live Session',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/priv-test-01',
            'scheduled_at' => Carbon::now('Asia/Kolkata')->addDays(3)->setTime(10, 0),
            'end_time' => Carbon::now('Asia/Kolkata')->addDays(3)->setTime(11, 30),
            'duration_minutes' => 90,
            'timezone' => 'Asia/Kolkata',
            'status' => 'scheduled',
        ]);

        TrainerReplacement::create([
            'company_id' => $superAdmin->company_id,
            'batch_id' => $batch->id,
            'course_id' => $course->id,
            'live_class_id' => $liveClass->id,
            'original_trainer_id' => $trainerCo->id,
            'replacement_trainer_id' => $trainerPrimary->id,
            'assigned_by' => $superAdmin->id,
            'from_date' => now()->toDateString(),
            'to_date' => now()->addDay()->toDateString(),
            'reason' => 'Schedule adjustment',
            'status' => 'active',
        ]);

        $assignment = Assignment::create([
            'company_id' => $superAdmin->company_id,
            'course_id' => $course->id,
            'trainer_id' => $trainerCo->id,
            'title' => 'Privacy Assignment 1',
            'description' => 'Solve worksheet',
            'max_score' => 100,
            'status' => 'published',
        ]);

        AssignmentSubmission::create([
            'assignment_id' => $assignment->id,
            'student_id' => $studentB->id,
            'company_id' => $superAdmin->company_id,
            'student_company_id' => $superAdmin->company_id,
            'submission_text' => 'Beta submission',
            'status' => 'submitted',
            'submitted_at' => now(),
        ]);

        $discussion = CourseDiscussion::create([
            'company_id' => $superAdmin->company_id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'title' => "{$course->title} · {$batch->name}",
            'is_locked' => false,
        ]);

        // 1. SUPER ADMIN RETAINS FULL VISIBILITY
        Sanctum::actingAs($superAdmin);
        $saBatch = $this->getJson("/api/batches/{$batch->id}")->assertOk();
        $saBatch->assertJsonCount(2, 'batch.trainers')
            ->assertJsonCount(2, 'enrollments')
            ->assertJsonCount(2, 'student_breakdown');
        $this->getJson('/api/instructors')->assertOk();
        $this->getJson("/api/discussions/{$discussion->id}/messages")
            ->assertOk()
            ->assertJsonCount(2, 'participants.students')
            ->assertJsonCount(2, 'participants.trainers');

        // 2. STUDENT PRIVACY CHECK (cannot see trainers, peer students, or bypass via API params)
        Sanctum::actingAs($studentA);
        $stuBatches = $this->getJson('/api/batches')->assertOk();
        $stuBatchRow = collect($stuBatches->json('batches'))->firstWhere('id', $batch->id);
        $this->assertSame([], $stuBatchRow['trainers']);
        $this->assertNull($stuBatchRow['visible_students_count']);
        $this->assertArrayNotHasKey('enrollments_count', $stuBatchRow);

        $stuDetail = $this->getJson("/api/batches/{$batch->id}")->assertOk();
        $stuDetail->assertJsonCount(0, 'batch.trainers')
            ->assertJsonCount(0, 'enrollments')
            ->assertJsonCount(0, 'student_breakdown')
            ->assertJsonCount(0, 'trainer_replacements')
            ->assertJsonCount(0, 'trainer_leaves');
        $stuDetailJson = $stuDetail->getContent();
        $this->assertStringNotContainsString($studentB->email, $stuDetailJson);
        $this->assertStringNotContainsString($studentB->phone, $stuDetailJson);
        $this->assertStringNotContainsString($studentB->name, $stuDetailJson);
        $this->assertStringNotContainsString($trainerPrimary->email, $stuDetailJson);
        $this->assertStringNotContainsString($trainerCo->email, $stuDetailJson);

        $stuDashJson = $this->getJson('/api/student/dashboard')->assertOk()->getContent();
        $this->assertStringNotContainsString($trainerPrimary->name, $stuDashJson);
        $this->assertStringNotContainsString($studentB->name, $stuDashJson);

        $stuCourseJson = $this->getJson("/api/courses/{$course->id}")->assertOk()->getContent();
        $this->assertStringNotContainsString($trainerPrimary->email, $stuCourseJson);
        $this->assertStringNotContainsString($trainerCo->email, $stuCourseJson);

        $this->getJson("/api/discussions/{$discussion->id}/messages")
            ->assertOk()
            ->assertJsonCount(0, 'participants.students')
            ->assertJsonCount(0, 'participants.trainers');

        // Student direct API bypass protections
        $this->getJson('/api/instructors')->assertForbidden();
        $this->getJson("/api/trainer-replacements?batch_id={$batch->id}")->assertForbidden();
        $this->getJson('/api/trainer-leaves')->assertForbidden();
        $this->getJson('/api/class-updates')->assertForbidden();
        $this->getJson('/api/super-admin/users')->assertForbidden();

        // Unassigned outsider student cannot access batch
        Sanctum::actingAs($outsiderStudent);
        $this->getJson("/api/batches/{$batch->id}")->assertForbidden();

        // 3. TRAINER PRIVACY CHECK (cannot see co-trainers or student lists/personal details)
        Sanctum::actingAs($trainerPrimary);
        $trBatches = $this->getJson('/api/batches')->assertOk();
        $trBatchRow = collect($trBatches->json('batches'))->firstWhere('id', $batch->id);
        $this->assertSame([], $trBatchRow['trainers']);
        $this->assertNull($trBatchRow['visible_students_count']);

        $trDetail = $this->getJson("/api/batches/{$batch->id}")->assertOk();
        $trDetail->assertJsonCount(0, 'batch.trainers')
            ->assertJsonCount(0, 'enrollments')
            ->assertJsonCount(0, 'student_breakdown')
            ->assertJsonCount(0, 'trainer_replacements')
            ->assertJsonCount(0, 'student_leaves')
            ->assertJsonCount(0, 'attendance_records');
        $trDetailJson = $trDetail->getContent();
        $this->assertStringNotContainsString($trainerCo->email, $trDetailJson);
        $this->assertStringNotContainsString($trainerCo->user_code, $trDetailJson);
        $this->assertStringNotContainsString($studentA->name, $trDetailJson);
        $this->assertStringNotContainsString($studentA->email, $trDetailJson);
        $this->assertStringNotContainsString($studentB->name, $trDetailJson);

        // Trainer Dashboard pending_submissions must not leak student personal details
        $trDashJson = $this->getJson('/api/trainer/dashboard')->assertOk()->getContent();
        $this->assertStringNotContainsString($studentB->name, $trDashJson);
        $this->assertStringNotContainsString($studentB->user_code, $trDashJson);

        // Trainer replacements with ?batch_id bypass still hides other trainer personal info
        $trReps = $this->getJson("/api/trainer-replacements?batch_id={$batch->id}")->assertOk();
        $this->assertNull($trReps->json('replacements.0.original_trainer'));

        // Trainer discussions omit student/trainer lists while keeping chat functional
        $this->getJson("/api/discussions/{$discussion->id}/messages")
            ->assertOk()
            ->assertJsonCount(0, 'participants.students')
            ->assertJsonCount(0, 'participants.trainers');

        // Trainer direct API bypass protections
        $this->getJson('/api/instructors')->assertForbidden();
        $this->getJson('/api/super-admin/users')->assertForbidden();
        $this->getJson('/api/organization/users')->assertForbidden();
    }
}
