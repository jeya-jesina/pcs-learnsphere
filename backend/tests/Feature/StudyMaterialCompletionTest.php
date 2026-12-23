<?php

namespace Tests\Feature;

use App\Models\Attendance;
use App\Models\Batch;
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
use App\Models\User;
use Carbon\Carbon;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class StudyMaterialCompletionTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_absent_student_completes_pending_lesson_via_study_material_without_changing_attendance_or_others(): void
    {
        Mail::fake();
        Storage::fake('local');

        $owner = Company::where('company_type', 'owner')->firstOrFail();
        $trainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();

        $presentStudent = User::create([
            'role_id' => $studentRole->id,
            'company_id' => $owner->id,
            'name' => 'Present Student',
            'user_code' => 'STD-SM-PRE',
            'email' => 'sm.present@example.com',
            'phone' => '9876522201',
            'password' => Hash::make('Password@123'),
            'status' => 'active',
        ]);
        $absentViewer = User::create([
            'role_id' => $studentRole->id,
            'company_id' => $owner->id,
            'name' => 'Absent Viewer',
            'user_code' => 'STD-SM-AB1',
            'email' => 'sm.absent1@example.com',
            'phone' => '9876522202',
            'password' => Hash::make('Password@123'),
            'status' => 'active',
        ]);
        $absentOther = User::create([
            'role_id' => $studentRole->id,
            'company_id' => $owner->id,
            'name' => 'Absent Other',
            'user_code' => 'STD-SM-AB2',
            'email' => 'sm.absent2@example.com',
            'phone' => '9876522203',
            'password' => Hash::make('Password@123'),
            'status' => 'active',
        ]);
        $outsider = User::create([
            'role_id' => $studentRole->id,
            'company_id' => $owner->id,
            'name' => 'Outsider Student',
            'user_code' => 'STD-SM-OUT',
            'email' => 'sm.outsider@example.com',
            'phone' => '9876522204',
            'password' => Hash::make('Password@123'),
            'status' => 'active',
        ]);

        $category = CourseCategory::create([
            'company_id' => $owner->id,
            'name' => 'Study Material Track',
            'slug' => 'study-material-track',
            'is_active' => true,
        ]);
        $course = Course::create([
            'company_id' => $owner->id,
            'category_id' => $category->id,
            'instructor_id' => $trainer->id,
            'title' => 'Study Material Course',
            'slug' => 'study-material-course',
            'course_code' => 'SMC-101',
            'description' => 'Course for verifying study-material lesson completion.',
            'status' => 'published',
            'is_public' => true,
            'certificate_enabled' => false,
            'feedback_enabled' => false,
            'duration' => '2 Days',
            'total_days' => 2,
        ]);
        $module = CourseModule::create(['company_id' => $owner->id, 'course_id' => $course->id, 'title' => 'Module 1', 'sort_order' => 1]);
        $lesson1 = Lesson::create([
            'company_id' => $owner->id,
            'course_id' => $course->id,
            'module_id' => $module->id,
            'title' => 'Variables and Types',
            'day_number' => 1,
            'sort_order' => 1,
            'is_mandatory' => true,
        ]);
        $lesson2 = Lesson::create([
            'company_id' => $owner->id,
            'course_id' => $course->id,
            'module_id' => $module->id,
            'title' => 'Control Flow Loops',
            'day_number' => 2,
            'sort_order' => 2,
            'is_mandatory' => true,
        ]);

        $batch = Batch::create([
            'course_id' => $course->id,
            'owner_company_id' => $owner->id,
            'batch_code' => 'BAT-SM-01',
            'name' => 'Study Material Batch',
            'batch_type' => 'single_company',
            'class_days' => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
            'start_time' => '10:00',
            'end_time' => '11:00',
            'timezone' => 'Asia/Kolkata',
            'start_date' => now('Asia/Kolkata')->subDay()->toDateString(),
            'end_date' => now('Asia/Kolkata')->addDays(10)->toDateString(),
            'status' => 'active',
        ]);
        $batch->trainers()->attach($trainer->id, ['is_primary' => true]);

        foreach ([$presentStudent, $absentViewer, $absentOther] as $enrolled) {
            Enrollment::create([
                'company_id' => $owner->id,
                'user_id' => $enrolled->id,
                'course_id' => $course->id,
                'batch_id' => $batch->id,
                'status' => 'active',
                'enrolled_at' => now(),
            ]);
        }

        $sessionStart = Carbon::now('Asia/Kolkata')->subHours(3)->utc();
        $liveClass = LiveClass::create([
            'company_id' => $owner->id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'lesson_id' => $lesson1->id,
            'trainer_id' => $trainer->id,
            'title' => 'Day 1: Variables and Types',
            'scheduled_at' => $sessionStart,
            'end_time' => $sessionStart->copy()->addHour(),
            'timezone' => 'Asia/Kolkata',
            'duration_minutes' => 60,
            'status' => 'scheduled',
        ]);

        // Trainer submits class update after class ends with one present and two absent students + uploaded Day 1 notes.
        Sanctum::actingAs($trainer);
        $notesFile = UploadedFile::fake()->create('Day-1-Variables-Notes.pdf', 12, 'application/pdf');
        $this->post("/api/live-classes/{$liveClass->id}/class-update", [
            'records' => [
                ['student_id' => $presentStudent->id, 'status' => 'present'],
                ['student_id' => $absentViewer->id, 'status' => 'absent'],
                ['student_id' => $absentOther->id, 'status' => 'absent'],
            ],
            'mark_topic_completed' => true,
            'class_summary' => 'Covered variables and primitive data types.',
            'note_title' => 'Day 1 Notes — Variables and Types',
            'note_content' => 'Complete recap of variables and data types.',
            'notes_file' => $notesFile,
        ])->assertOk();

        // Present student auto-completes Lesson 1; both absent students remain pending.
        $this->assertDatabaseHas('lesson_progress', [
            'user_id' => $presentStudent->id,
            'lesson_id' => $lesson1->id,
            'is_completed' => true,
            'completion_source' => 'class_session',
        ]);
        $this->assertDatabaseMissing('lesson_progress', [
            'user_id' => $absentViewer->id,
            'lesson_id' => $lesson1->id,
            'is_completed' => true,
        ]);
        $this->assertDatabaseMissing('lesson_progress', [
            'user_id' => $absentOther->id,
            'lesson_id' => $lesson1->id,
            'is_completed' => true,
        ]);

        $discussion = CourseDiscussion::where('batch_id', $batch->id)->firstOrFail();
        $materialMsg = DiscussionMessage::where('discussion_id', $discussion->id)
            ->where('lesson_id', $lesson1->id)
            ->whereNotNull('attachment_path')
            ->firstOrFail();

        // Create a regular non-material message in the discussion to verify viewing it does NOT complete a lesson.
        $casualMsg = DiscussionMessage::create([
            'discussion_id' => $discussion->id,
            'user_id' => $trainer->id,
            'message_type' => 'message',
            'body' => 'Welcome to the batch! Remember to check your schedule.',
            'reactions' => [],
        ]);

        // Unrelated regular chat message must NOT complete Lesson 1 or Lesson 2.
        Sanctum::actingAs($absentViewer);
        $this->postJson("/api/discussion-messages/{$casualMsg->id}/view")
            ->assertOk()
            ->assertJsonPath('view_recorded', false)
            ->assertJsonPath('lesson_completed', false);

        $this->assertDatabaseMissing('lesson_progress', [
            'user_id' => $absentViewer->id,
            'lesson_id' => $lesson1->id,
            'is_completed' => true,
        ]);

        // Unauthorized student (not enrolled in batch) is rejected with 403 and gets no completion record.
        Sanctum::actingAs($outsider);
        $this->get("/api/discussion-messages/{$materialMsg->id}/attachment")->assertStatus(403);
        $this->postJson("/api/discussion-messages/{$materialMsg->id}/view")->assertStatus(403);
        $this->assertSame(0, LessonProgress::where('user_id', $outsider->id)->count());

        // Absent viewer views the trainer-shared Day 1 study material -> completes ONLY Lesson 1 for absentViewer.
        // Uses POST /view (JSON) which invokes StudyMaterialCompletionService::recordViewAndMaybeComplete().
        Sanctum::actingAs($absentViewer);
        $this->postJson("/api/discussion-messages/{$materialMsg->id}/view")
            ->assertOk()
            ->assertJsonPath('view_recorded', true)
            ->assertJsonPath('lesson_completed', true)
            ->assertJsonPath('completion_source', 'study_materials');

        $this->assertDatabaseHas('lesson_progress', [
            'user_id' => $absentViewer->id,
            'lesson_id' => $lesson1->id,
            'is_completed' => true,
            'completion_source' => 'study_materials',
        ]);
        // Lesson 2 remains untouched.
        $this->assertDatabaseMissing('lesson_progress', [
            'user_id' => $absentViewer->id,
            'lesson_id' => $lesson2->id,
            'is_completed' => true,
        ]);
        // Other absent student's progress remains unchanged (still pending).
        $this->assertDatabaseMissing('lesson_progress', [
            'user_id' => $absentOther->id,
            'lesson_id' => $lesson1->id,
            'is_completed' => true,
        ]);
        // Absent viewer's attendance MUST remain 'absent' (never changed by viewing notes).
        $this->assertSame(
            'absent',
            Attendance::where('live_class_id', $liveClass->id)
                ->where('student_id', $absentViewer->id)
                ->value('status')
        );
    }
}
