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
        $orgAdmin = User::whereHas('role', fn ($q) => $q->where('name', Role::ORGANIZATION))->firstOrFail();
        $trainerRole = Role::where('name', Role::TRAINER)->firstOrFail();
        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();

        $trainerPrimary = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $trainerCo = User::where('email', 'divyapcs@gmail.com')->firstOrFail();
        $trainerCo->update(['status' => 'active']);
        if (! $trainerPrimary->phone) {
            $trainerPrimary->update(['phone' => '9876500001']);
        }
        if (! $trainerCo->phone) {
            $trainerCo->update(['phone' => '9876500002']);
        }

        $studentA = User::create([
            'role_id' => $studentRole->id,
            'company_id' => $orgAdmin->company_id,
            'name' => 'Privacy Student Alpha',
            'user_code' => 'STD-PRIV-A',
            'email' => 'priv.alpha@example.com',
            'phone' => '9811100001',
            'college_name' => 'Private College A',
            'degree' => 'B.Tech CS',
            'purpose_of_joining' => 'Internship',
            'password' => Hash::make('Password@123'),
            'status' => 'active',
        ]);

        $studentB = User::create([
            'role_id' => $studentRole->id,
            'company_id' => $orgAdmin->company_id,
            'name' => 'Privacy Student Beta',
            'user_code' => 'STD-PRIV-B',
            'email' => 'priv.beta@example.com',
            'phone' => '9811100002',
            'college_name' => 'Private College B',
            'degree' => 'MCA',
            'purpose_of_joining' => 'Training',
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
            'owner_company_id' => $orgAdmin->company_id,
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
                ['company_id' => $orgAdmin->company_id, 'batch_id' => $batch->id, 'status' => 'active', 'enrolled_at' => now()]
            );
        }

        $liveClass = LiveClass::create([
            'company_id' => $orgAdmin->company_id,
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
            'company_id' => $orgAdmin->company_id,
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
            'company_id' => $orgAdmin->company_id,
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
            'company_id' => $orgAdmin->company_id,
            'student_company_id' => $orgAdmin->company_id,
            'submission_text' => 'Beta submission',
            'status' => 'submitted',
            'submitted_at' => now(),
        ]);

        $discussion = CourseDiscussion::create([
            'company_id' => $orgAdmin->company_id,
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
        $saTrainerEmails = collect($saBatch->json('batch.trainers'))->pluck('email')->all();
        $this->assertContains($trainerPrimary->email, $saTrainerEmails);
        $this->assertContains($trainerCo->email, $saTrainerEmails);
        $this->getJson('/api/instructors')->assertOk();
        $this->getJson("/api/discussions/{$discussion->id}/messages")
            ->assertOk()
            ->assertJsonCount(2, 'participants.students')
            ->assertJsonCount(2, 'participants.trainers');

        // 2. ORGANIZATION PRIVACY CHECK (Trainer Name + ID ONLY; no trainer email/phone/expertise)
        Sanctum::actingAs($orgAdmin);
        $orgBatches = $this->getJson('/api/batches')->assertOk();
        $orgBatchRow = collect($orgBatches->json('batches'))->firstWhere('id', $batch->id);
        $this->assertCount(2, $orgBatchRow['trainers']);
        foreach ($orgBatchRow['trainers'] as $tr) {
            $this->assertArrayHasKey('id', $tr);
            $this->assertArrayHasKey('user_code', $tr);
            $this->assertArrayHasKey('name', $tr);
            $this->assertArrayNotHasKey('email', $tr);
            $this->assertArrayNotHasKey('phone', $tr);
            $this->assertArrayNotHasKey('expertise', $tr);
        }

        $orgDetail = $this->getJson("/api/batches/{$batch->id}")->assertOk();
        $orgDetail->assertJsonCount(2, 'batch.trainers')
            ->assertJsonCount(2, 'enrollments');
        $orgDetailJson = $orgDetail->getContent();
        $this->assertStringNotContainsString($trainerPrimary->email, $orgDetailJson);
        $this->assertStringNotContainsString($trainerPrimary->phone, $orgDetailJson);
        $this->assertStringNotContainsString($trainerCo->email, $orgDetailJson);
        $this->assertStringNotContainsString($trainerCo->phone, $orgDetailJson);
        $this->assertStringContainsString($trainerPrimary->user_code, $orgDetailJson);
        $this->assertStringContainsString($trainerPrimary->name, $orgDetailJson);

        $orgCourseJson = $this->getJson("/api/courses/{$course->id}")->assertOk()->getContent();
        $this->assertStringNotContainsString($trainerPrimary->email, $orgCourseJson);
        $this->assertStringNotContainsString($trainerCo->email, $orgCourseJson);

        $orgDashJson = $this->getJson('/api/organization/dashboard')->assertOk()->getContent();
        $this->assertStringNotContainsString($trainerPrimary->email, $orgDashJson);
        $this->assertStringNotContainsString($trainerCo->email, $orgDashJson);

        $orgLiveJson = $this->getJson('/api/live-classes')->assertOk()->getContent();
        $this->assertStringNotContainsString($trainerPrimary->email, $orgLiveJson);
        $this->assertStringNotContainsString($trainerCo->email, $orgLiveJson);

        $this->getJson('/api/instructors')->assertForbidden();
        $this->getJson('/api/super-admin/users')->assertForbidden();

        // 3. STUDENT PRIVACY CHECK (Trainer Name + ID ONLY; NO peer students or trainer personal details)
        Sanctum::actingAs($studentA);
        $stuBatches = $this->getJson('/api/batches')->assertOk();
        $stuBatchRow = collect($stuBatches->json('batches'))->firstWhere('id', $batch->id);
        $this->assertCount(2, $stuBatchRow['trainers']);
        foreach ($stuBatchRow['trainers'] as $tr) {
            $this->assertArrayHasKey('id', $tr);
            $this->assertArrayHasKey('user_code', $tr);
            $this->assertArrayHasKey('name', $tr);
            $this->assertArrayNotHasKey('email', $tr);
            $this->assertArrayNotHasKey('phone', $tr);
            $this->assertArrayNotHasKey('expertise', $tr);
        }
        $this->assertNull($stuBatchRow['visible_students_count']);
        $this->assertArrayNotHasKey('enrollments_count', $stuBatchRow);

        $stuDetail = $this->getJson("/api/batches/{$batch->id}")->assertOk();
        $stuDetail->assertJsonCount(2, 'batch.trainers')
            ->assertJsonCount(0, 'enrollments')
            ->assertJsonCount(0, 'student_breakdown')
            ->assertJsonCount(0, 'trainer_replacements')
            ->assertJsonCount(0, 'trainer_leaves');
        $stuDetailJson = $stuDetail->getContent();
        $this->assertStringContainsString($trainerPrimary->name, $stuDetailJson);
        $this->assertStringContainsString($trainerPrimary->user_code, $stuDetailJson);
        $this->assertStringNotContainsString($trainerPrimary->email, $stuDetailJson);
        $this->assertStringNotContainsString($trainerPrimary->phone, $stuDetailJson);
        $this->assertStringNotContainsString($trainerCo->email, $stuDetailJson);
        $this->assertStringNotContainsString($trainerCo->phone, $stuDetailJson);
        $this->assertStringNotContainsString($studentB->email, $stuDetailJson);
        $this->assertStringNotContainsString($studentB->phone, $stuDetailJson);
        $this->assertStringNotContainsString($studentB->name, $stuDetailJson);
        $this->assertStringNotContainsString($studentB->user_code, $stuDetailJson);

        $stuDashJson = $this->getJson('/api/student/dashboard')->assertOk()->getContent();
        $this->assertStringNotContainsString($trainerPrimary->email, $stuDashJson);
        $this->assertStringNotContainsString($trainerCo->email, $stuDashJson);
        $this->assertStringNotContainsString($studentB->name, $stuDashJson);

        $stuCourseJson = $this->getJson("/api/courses/{$course->id}")->assertOk()->getContent();
        $this->assertStringNotContainsString($trainerPrimary->email, $stuCourseJson);
        $this->assertStringNotContainsString($trainerCo->email, $stuCourseJson);

        $this->getJson("/api/discussions/{$discussion->id}/messages")
            ->assertOk()
            ->assertJsonCount(0, 'participants.students')
            ->assertJsonCount(2, 'participants.trainers');

        // Student direct API bypass protections
        $this->getJson('/api/instructors')->assertForbidden();
        $this->getJson("/api/trainer-replacements?batch_id={$batch->id}")->assertForbidden();
        $this->getJson('/api/trainer-leaves')->assertForbidden();
        $this->getJson('/api/class-updates')->assertForbidden();
        $this->getJson('/api/super-admin/users')->assertForbidden();

        // Unassigned outsider student cannot access batch
        Sanctum::actingAs($outsiderStudent);
        $this->getJson("/api/batches/{$batch->id}")->assertForbidden();

        // 4. TRAINER PRIVACY CHECK (Student Name + ID + Total Count ONLY; NO student contact info, NO co-trainers)
        Sanctum::actingAs($trainerPrimary);
        $trBatches = $this->getJson('/api/batches')->assertOk();
        $trBatchRow = collect($trBatches->json('batches'))->firstWhere('id', $batch->id);
        $this->assertSame([], $trBatchRow['trainers']);
        $this->assertSame(2, $trBatchRow['visible_students_count']);

        $trDetail = $this->getJson("/api/batches/{$batch->id}")->assertOk();
        $trDetail->assertJsonCount(0, 'batch.trainers')
            ->assertJsonCount(2, 'enrollments')
            ->assertJsonCount(2, 'student_breakdown')
            ->assertJsonCount(0, 'trainer_replacements')
            ->assertJsonCount(0, 'student_leaves')
            ->assertJsonCount(0, 'attendance_records');
        $this->assertSame(2, $trDetail->json('batch.visible_students_count'));
        foreach ($trDetail->json('enrollments') as $enRow) {
            $this->assertSame(['id', 'user_code', 'name'], array_keys($enRow['user']));
        }
        $trDetailJson = $trDetail->getContent();
        $this->assertStringContainsString($studentA->name, $trDetailJson);
        $this->assertStringContainsString($studentA->user_code, $trDetailJson);
        $this->assertStringContainsString($studentB->name, $trDetailJson);
        $this->assertStringContainsString($studentB->user_code, $trDetailJson);
        $this->assertStringNotContainsString($trainerCo->email, $trDetailJson);
        $this->assertStringNotContainsString($trainerCo->user_code, $trDetailJson);
        $this->assertStringNotContainsString($studentA->email, $trDetailJson);
        $this->assertStringNotContainsString($studentA->phone, $trDetailJson);
        $this->assertStringNotContainsString($studentA->college_name, $trDetailJson);
        $this->assertStringNotContainsString($studentB->email, $trDetailJson);
        $this->assertStringNotContainsString($studentB->phone, $trDetailJson);
        $this->assertStringNotContainsString($studentB->college_name, $trDetailJson);

        // Trainer Dashboard pending_submissions shows student Name + ID only (no email/phone)
        $trDashJson = $this->getJson('/api/trainer/dashboard')->assertOk()->getContent();
        $this->assertStringContainsString($studentB->name, $trDashJson);
        $this->assertStringContainsString($studentB->user_code, $trDashJson);
        $this->assertStringNotContainsString($studentB->email, $trDashJson);
        $this->assertStringNotContainsString($studentB->phone, $trDashJson);

        // Trainer replacements with ?batch_id bypass still hides other trainer personal info
        $trReps = $this->getJson("/api/trainer-replacements?batch_id={$batch->id}")->assertOk();
        $this->assertNull($trReps->json('replacements.0.original_trainer'));

        // Trainer discussions show assigned students (Name + ID) and hide co-trainers
        $this->getJson("/api/discussions/{$discussion->id}/messages")
            ->assertOk()
            ->assertJsonCount(2, 'participants.students')
            ->assertJsonCount(0, 'participants.trainers');

        // Trainer direct API bypass protections
        $this->getJson('/api/instructors')->assertForbidden();
        $this->getJson('/api/super-admin/users')->assertForbidden();
        $this->getJson('/api/organization/users')->assertForbidden();
    }
}
