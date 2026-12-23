<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Certificate;
use App\Models\Company;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\CourseDiscussion;
use App\Models\CourseModule;
use App\Models\DiscussionMessage;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\LessonProgress;
use App\Models\LiveClass;
use App\Models\Role;
use App\Models\ScheduleChangeLog;
use App\Models\User;
use App\Services\CertificateService;
use App\Services\ChatPiiProtectionService;
use Carbon\Carbon;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class FinalAuditFixesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_student_dashboard_returns_next_six_valid_upcoming_classes_after_excluding_tombstones(): void
    {
        $owner = Company::where('company_type', 'owner')->firstOrFail();
        $trainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $student = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();
        $category = CourseCategory::create([
            'company_id' => $owner->id,
            'name' => 'Audit Rolling 6 Track',
            'slug' => 'audit-rolling-6-track',
            'is_active' => true,
        ]);
        $course = Course::create([
            'company_id' => $owner->id,
            'category_id' => $category->id,
            'instructor_id' => $trainer->id,
            'title' => 'Rolling Schedule Course',
            'slug' => 'rolling-schedule-course',
            'course_code' => 'RSC-101',
            'description' => 'Course for verifying rolling next-six upcoming classes.',
            'status' => 'published',
            'is_public' => true,
            'duration' => '10 Days',
            'total_days' => 10,
        ]);
        $batch = Batch::create([
            'course_id' => $course->id,
            'owner_company_id' => $owner->id,
            'batch_code' => 'BAT-AUD-R6',
            'name' => 'Rolling 6 Batch',
            'batch_type' => 'single_company',
            'class_days' => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
            'start_time' => '10:00',
            'end_time' => '11:00',
            'timezone' => 'Asia/Kolkata',
            'start_date' => now('Asia/Kolkata')->toDateString(),
            'end_date' => now('Asia/Kolkata')->addDays(20)->toDateString(),
            'status' => 'active',
        ]);
        $batch->trainers()->attach($trainer->id, ['is_primary' => true]);
        Enrollment::create([
            'company_id' => $student->company_id,
            'user_id' => $student->id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'status' => 'active',
            'enrolled_at' => now(),
        ]);

        // Create 1 completed session, 2 cancelled moved tombstones, and 8 valid upcoming sessions.
        $base = Carbon::now('Asia/Kolkata')->addDay()->setTime(10, 0);
        LiveClass::create([
            'company_id' => $owner->id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'trainer_id' => $trainer->id,
            'title' => 'Completed Session',
            'scheduled_at' => $base->copy()->subDays(2)->utc(),
            'end_time' => $base->copy()->subDays(2)->addHour()->utc(),
            'status' => 'completed',
        ]);

        for ($t = 0; $t < 2; $t++) {
            $tombstone = LiveClass::create([
                'company_id' => $owner->id,
                'course_id' => $course->id,
                'batch_id' => $batch->id,
                'trainer_id' => $trainer->id,
                'title' => "Moved Tombstone {$t}",
                'scheduled_at' => $base->copy()->addMinutes($t)->utc(),
                'end_time' => $base->copy()->addMinutes($t)->addHour()->utc(),
                'status' => 'cancelled',
                'cancellation_reason' => 'Rescheduled to 2026-12-30',
            ]);
            ScheduleChangeLog::create([
                'batch_id' => $batch->id,
                'live_class_id' => $tombstone->id,
                'trainer_id' => $trainer->id,
                'changed_by' => $trainer->id,
                'change_type' => 'one_day_date_move',
                'source' => 'super_admin',
                'class_date' => $base->toDateString(),
                'new_status' => 'cancelled',
                'metadata' => ['moved_from_live_class_id' => $tombstone->id],
                'modified_at' => now(),
            ]);
        }

        $expectedTitles = [];
        for ($i = 1; $i <= 8; $i++) {
            $title = "Valid Upcoming {$i}";
            if ($i <= 6) {
                $expectedTitles[] = $title;
            }
            LiveClass::create([
                'company_id' => $owner->id,
                'course_id' => $course->id,
                'batch_id' => $batch->id,
                'trainer_id' => $trainer->id,
                'title' => $title,
                'scheduled_at' => $base->copy()->addDays($i)->utc(),
                'end_time' => $base->copy()->addDays($i)->addHour()->utc(),
                'status' => 'scheduled',
            ]);
        }

        // Create an unrelated unenrolled batch session that must NOT appear on this student's dashboard.
        $otherBatch = Batch::create([
            'course_id' => $course->id,
            'owner_company_id' => $owner->id,
            'batch_code' => 'BAT-AUD-OTHER',
            'name' => 'Unenrolled Batch',
            'batch_type' => 'single_company',
            'start_date' => now('Asia/Kolkata')->toDateString(),
            'status' => 'active',
        ]);
        LiveClass::create([
            'company_id' => $owner->id,
            'course_id' => $course->id,
            'batch_id' => $otherBatch->id,
            'trainer_id' => $trainer->id,
            'title' => 'Unenrolled Batch Session',
            'scheduled_at' => $base->copy()->addMinutes(5)->utc(),
            'end_time' => $base->copy()->addMinutes(65)->utc(),
            'status' => 'scheduled',
        ]);

        Sanctum::actingAs($student);
        $res = $this->getJson('/api/student/dashboard')->assertOk();
        $titles = collect($res->json('upcoming_classes'))->pluck('title')->all();

        $this->assertCount(6, $titles);
        $this->assertSame($expectedTitles, $titles);
        $this->assertSame(6, $res->json('stats.upcoming_classes'));
    }

    public function test_category_certificate_waits_until_all_enrolled_category_courses_are_completed_without_duplicates(): void
    {
        Mail::fake();
        Storage::fake('local');

        $owner = Company::where('company_type', 'owner')->firstOrFail();
        $trainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();
        $student = User::create([
            'role_id' => $studentRole->id,
            'company_id' => $owner->id,
            'name' => 'Category Cert Learner',
            'user_code' => 'STD-AUD-CERT',
            'email' => 'catcert@example.com',
            'phone' => '9876511122',
            'password' => Hash::make('Password@123'),
            'status' => 'active',
        ]);

        $category = CourseCategory::create([
            'company_id' => $owner->id,
            'name' => 'Full Audit Program',
            'slug' => 'full-audit-program',
            'is_active' => true,
        ]);

        $course1 = Course::create([
            'company_id' => $owner->id,
            'category_id' => $category->id,
            'instructor_id' => $trainer->id,
            'title' => 'Module 1 Foundations',
            'slug' => 'module-1-foundations',
            'course_code' => 'FAP-101',
            'description' => 'Foundations module for multi-course category program.',
            'status' => 'published',
            'certificate_enabled' => true,
            'feedback_enabled' => false,
            'duration' => '1 Day',
            'total_days' => 1,
        ]);
        $course2 = Course::create([
            'company_id' => $owner->id,
            'category_id' => $category->id,
            'instructor_id' => $trainer->id,
            'title' => 'Module 2 Advanced',
            'slug' => 'module-2-advanced',
            'course_code' => 'FAP-102',
            'description' => 'Advanced module for multi-course category program.',
            'status' => 'published',
            'certificate_enabled' => true,
            'feedback_enabled' => false,
            'duration' => '1 Day',
            'total_days' => 1,
        ]);

        $mod1 = CourseModule::create(['company_id' => $owner->id, 'course_id' => $course1->id, 'title' => 'M1', 'sort_order' => 1]);
        $lesson1 = Lesson::create(['company_id' => $owner->id, 'course_id' => $course1->id, 'module_id' => $mod1->id, 'title' => 'L1', 'day_number' => 1, 'sort_order' => 1, 'is_mandatory' => true]);
        $mod2 = CourseModule::create(['company_id' => $owner->id, 'course_id' => $course2->id, 'title' => 'M2', 'sort_order' => 1]);
        $lesson2 = Lesson::create(['company_id' => $owner->id, 'course_id' => $course2->id, 'module_id' => $mod2->id, 'title' => 'L2', 'day_number' => 1, 'sort_order' => 1, 'is_mandatory' => true]);

        $batch = Batch::create([
            'course_id' => $course1->id,
            'owner_company_id' => $owner->id,
            'batch_code' => 'BAT-AUD-CAT',
            'name' => 'Category Cert Batch',
            'batch_type' => 'single_company',
            'start_date' => now()->toDateString(),
            'status' => 'active',
        ]);

        $enroll1 = Enrollment::create([
            'company_id' => $owner->id,
            'user_id' => $student->id,
            'course_id' => $course1->id,
            'batch_id' => $batch->id,
            'status' => 'active',
            'enrolled_at' => now(),
        ]);
        $enroll2 = Enrollment::create([
            'company_id' => $owner->id,
            'user_id' => $student->id,
            'course_id' => $course2->id,
            'batch_id' => $batch->id,
            'status' => 'active',
            'enrolled_at' => now(),
        ]);

        // Complete ONLY Course 1 -> No category certificate yet, batch remains active.
        LessonProgress::create([
            'company_id' => $owner->id,
            'user_id' => $student->id,
            'course_id' => $course1->id,
            'lesson_id' => $lesson1->id,
            'status' => 'completed',
            'is_completed' => true,
            'completed_at' => now(),
        ]);

        $firstEval = CertificateService::evaluateAndIssue($student, $course1, $enroll1);
        $this->assertTrue($firstEval['course_eligible']);
        $this->assertFalse($firstEval['certificate_eligible']);
        $this->assertNull($firstEval['certificate']);
        $this->assertSame(0, Certificate::where('user_id', $student->id)->count());
        $this->assertSame('active', $batch->fresh()->status);

        // Complete Course 2 -> Single category certificate issued with category name.
        LessonProgress::create([
            'company_id' => $owner->id,
            'user_id' => $student->id,
            'course_id' => $course2->id,
            'lesson_id' => $lesson2->id,
            'status' => 'completed',
            'is_completed' => true,
            'completed_at' => now(),
        ]);

        $secondEval = CertificateService::evaluateAndIssue($student, $course2, $enroll2);
        $this->assertTrue($secondEval['certificate_eligible']);
        $this->assertNotNull($secondEval['certificate']);
        $this->assertSame('Full Audit Program', $secondEval['certificate']->course_name);
        $this->assertSame(1, Certificate::where('user_id', $student->id)->count());

        // Re-running evaluation for Course 1 must NOT create a duplicate certificate.
        CertificateService::evaluateAndIssue($student, $course1, $enroll1->fresh());
        $this->assertSame(1, Certificate::where('user_id', $student->id)->count());
    }

    public function test_individual_single_course_batch_issues_course_certificate(): void
    {
        Mail::fake();
        Storage::fake('local');

        $owner = Company::where('company_type', 'owner')->firstOrFail();
        $trainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();
        $student = User::create([
            'role_id' => $studentRole->id,
            'company_id' => $owner->id,
            'name' => 'Single Course Learner',
            'user_code' => 'STD-AUD-SGL',
            'email' => 'singlecert@example.com',
            'phone' => '9876511133',
            'password' => Hash::make('Password@123'),
            'status' => 'active',
        ]);

        $category = CourseCategory::create([
            'company_id' => $owner->id,
            'name' => 'Shared Category',
            'slug' => 'shared-category',
            'is_active' => true,
        ]);

        $courseA = Course::create([
            'company_id' => $owner->id,
            'category_id' => $category->id,
            'instructor_id' => $trainer->id,
            'title' => 'Standalone Track A',
            'slug' => 'standalone-track-a',
            'course_code' => 'STA-101',
            'description' => 'Standalone course A inside a shared category.',
            'status' => 'published',
            'certificate_enabled' => true,
            'feedback_enabled' => false,
            'duration' => '1 Day',
            'total_days' => 1,
        ]);
        Course::create([
            'company_id' => $owner->id,
            'category_id' => $category->id,
            'instructor_id' => $trainer->id,
            'title' => 'Standalone Track B',
            'slug' => 'standalone-track-b',
            'course_code' => 'STB-101',
            'description' => 'Standalone course B inside a shared category.',
            'status' => 'published',
            'certificate_enabled' => true,
            'feedback_enabled' => false,
            'duration' => '1 Day',
            'total_days' => 1,
        ]);

        $mod = CourseModule::create(['company_id' => $owner->id, 'course_id' => $courseA->id, 'title' => 'M1', 'sort_order' => 1]);
        $lesson = Lesson::create(['company_id' => $owner->id, 'course_id' => $courseA->id, 'module_id' => $mod->id, 'title' => 'L1', 'day_number' => 1, 'sort_order' => 1, 'is_mandatory' => true]);
        $batch = Batch::create([
            'course_id' => $courseA->id,
            'owner_company_id' => $owner->id,
            'batch_code' => 'BAT-AUD-SGL',
            'name' => 'Single Course Batch',
            'batch_type' => 'single_company',
            'start_date' => now()->toDateString(),
            'status' => 'active',
        ]);
        $enrollment = Enrollment::create([
            'company_id' => $owner->id,
            'user_id' => $student->id,
            'course_id' => $courseA->id,
            'batch_id' => $batch->id,
            'status' => 'active',
            'enrolled_at' => now(),
        ]);

        LessonProgress::create([
            'company_id' => $owner->id,
            'user_id' => $student->id,
            'course_id' => $courseA->id,
            'lesson_id' => $lesson->id,
            'status' => 'completed',
            'is_completed' => true,
            'completed_at' => now(),
        ]);

        $eval = CertificateService::evaluateAndIssue($student, $courseA, $enrollment);
        $this->assertTrue($eval['certificate_eligible']);
        $this->assertNotNull($eval['certificate']);
        $this->assertSame('Standalone Track A', $eval['certificate']->course_name);
    }

    public function test_chatbot_blocks_attachment_filenames_with_pii_for_students_and_trainers(): void
    {
        Storage::fake('local');

        $owner = Company::where('company_type', 'owner')->firstOrFail();
        $trainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $student = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();
        $course = Course::firstOrFail();
        $batch = Batch::create([
            'course_id' => $course->id,
            'owner_company_id' => $owner->id,
            'batch_code' => 'BAT-AUD-PII',
            'name' => 'PII Audit Batch',
            'batch_type' => 'single_company',
            'start_date' => now()->toDateString(),
            'status' => 'active',
        ]);
        $batch->trainers()->attach($trainer->id, ['is_primary' => true]);
        Enrollment::create([
            'company_id' => $student->company_id,
            'user_id' => $student->id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'status' => 'active',
            'enrolled_at' => now(),
        ]);
        $discussion = CourseDiscussion::create([
            'company_id' => $owner->id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'title' => 'PII Test Room',
            'is_locked' => false,
        ]);

        foreach ([$student, $trainer] as $actor) {
            Sanctum::actingAs($actor);

            $piiFile = UploadedFile::fake()->create('contact_98765_43210.pdf', 10, 'application/pdf');
            $this->post("/api/discussions/{$discussion->id}/messages", [
                'body' => 'Here are the class notes',
                'attachment' => $piiFile,
            ])
                ->assertStatus(422)
                ->assertJsonPath('code', ChatPiiProtectionService::ERROR_CODE);
        }

        $this->assertSame(0, DiscussionMessage::where('discussion_id', $discussion->id)->count());
        $this->assertEmpty(Storage::disk('local')->allFiles('discussion_attachments'));

        // Clean filename succeeds
        Sanctum::actingAs($trainer);
        $cleanFile = UploadedFile::fake()->create('Day-1-Topic-Summary.pdf', 10, 'application/pdf');
        $this->post("/api/discussions/{$discussion->id}/messages", [
            'body' => 'Day 1 notes attached',
            'attachment' => $cleanFile,
        ])->assertCreated();

        $this->assertSame(1, DiscussionMessage::where('discussion_id', $discussion->id)->count());
    }
}
