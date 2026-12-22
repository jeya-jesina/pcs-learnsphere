<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\CourseModule;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\LiveClass;
use App\Models\Role;
use App\Models\User;
use App\Services\MeetingScheduleService;
use Carbon\Carbon;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class StudentLiveClassDaySequenceTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_consecutive_multi_module_holiday_cancelled_and_rescheduled_day_sequence_and_privacy(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $trainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $trainer->update(['status' => 'active']);
        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();

        $category = CourseCategory::create([
            'company_id' => $superAdmin->company_id,
            'name' => 'C Track Sequence',
            'slug' => 'c-track-seq-' . uniqid(),
            'is_active' => true,
        ]);

        $course = Course::create([
            'company_id' => $superAdmin->company_id,
            'category_id' => $category->id,
            'instructor_id' => $trainer->id,
            'title' => 'C Multi-Module Program',
            'slug' => 'c-multi-' . uniqid(),
            'description' => 'Multi-module sequence verification',
            'duration' => '4 Days',
            'skill_level' => 'beginner',
            'status' => 'published',
            'is_public' => true,
        ]);

        $mod1 = CourseModule::create([
            'company_id' => $superAdmin->company_id,
            'course_id' => $course->id,
            'title' => 'Module One Basics',
            'module_number' => 1,
            'sort_order' => 1,
        ]);
        $mod2 = CourseModule::create([
            'company_id' => $superAdmin->company_id,
            'course_id' => $course->id,
            'title' => 'Module Two Pointers',
            'module_number' => 2,
            'sort_order' => 2,
        ]);

        Lesson::create([
            'company_id' => $superAdmin->company_id,
            'course_id' => $course->id,
            'module_id' => $mod1->id,
            'title' => 'Intro & Setup',
            'day_number' => 1,
            'sort_order' => 1,
            'lesson_type' => 'notes',
            'content' => 'Notes 1',
            'duration_minutes' => 60,
        ]);
        Lesson::create([
            'company_id' => $superAdmin->company_id,
            'course_id' => $course->id,
            'module_id' => $mod1->id,
            'title' => 'Variables & Types',
            'day_number' => 2,
            'sort_order' => 2,
            'lesson_type' => 'notes',
            'content' => 'Notes 2',
            'duration_minutes' => 60,
        ]);
        Lesson::create([
            'company_id' => $superAdmin->company_id,
            'course_id' => $course->id,
            'module_id' => $mod2->id,
            'title' => 'Functions & Scope',
            'day_number' => 1,
            'sort_order' => 1,
            'lesson_type' => 'notes',
            'content' => 'Notes 3',
            'duration_minutes' => 60,
        ]);
        Lesson::create([
            'company_id' => $superAdmin->company_id,
            'course_id' => $course->id,
            'module_id' => $mod2->id,
            'title' => 'Pointers Deep Dive',
            'day_number' => 2,
            'sort_order' => 2,
            'lesson_type' => 'notes',
            'content' => 'Notes 4',
            'duration_minutes' => 60,
        ]);

        $student = User::create([
            'role_id' => $studentRole->id,
            'company_id' => $superAdmin->company_id,
            'name' => 'Sequence Student',
            'user_code' => 'STD-SEQ-' . uniqid(),
            'email' => 'seq.student.' . uniqid() . '@example.com',
            'password' => Hash::make('Password@123'),
            'status' => 'active',
        ]);

        // Build 6 consecutive daily classes starting tomorrow, with day 3 as a holiday
        $tz = MeetingScheduleService::DEFAULT_TIMEZONE;
        $startLocal = Carbon::now($tz)->addDay()->startOfDay();
        $holidayDate = $startLocal->copy()->addDays(2)->toDateString();
        $endLocal = $startLocal->copy()->addDays(5);

        $batch = Batch::create([
            'course_id' => $course->id,
            'owner_company_id' => $superAdmin->company_id,
            'batch_code' => 'BCH-SEQ-' . uniqid(),
            'name' => 'Sequence Cohort',
            'batch_type' => 'single_company',
            'start_date' => $startLocal->toDateString(),
            'end_date' => $endLocal->toDateString(),
            'class_days' => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'start_time' => '10:00',
            'end_time' => '11:00',
            'timezone' => $tz,
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/seq-test-01',
            'holidays' => [$holidayDate],
            'status' => 'active',
        ]);
        $batch->trainers()->sync([$trainer->id => ['is_primary' => true, 'assigned_by' => $superAdmin->id]]);
        Enrollment::create([
            'company_id' => $superAdmin->company_id,
            'user_id' => $student->id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'status' => 'active',
            'enrolled_at' => now(),
        ]);

        MeetingScheduleService::syncBatchSchedule($batch);

        // Manually add the holiday row as a marked holiday LiveClass (matching how holiday conversion works)
        [$holStart, $holEnd] = MeetingScheduleService::buildUtcBounds($holidayDate, '10:00', '11:00', $tz);
        LiveClass::create([
            'company_id' => $superAdmin->company_id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'class_date' => $holidayDate,
            'trainer_id' => $trainer->id,
            'title' => 'Public Holiday',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/seq-test-01',
            'scheduled_at' => $holStart,
            'end_time' => $holEnd,
            'timezone' => $tz,
            'duration_minutes' => 60,
            'status' => 'holiday',
            'meeting_status' => LiveClass::MEETING_STATUS_CANCELLED,
            'cancellation_reason' => 'Scheduled holiday',
        ]);

        // 1. Consecutive + multi-module + holiday skipping verification
        Sanctum::actingAs($student);
        $res1 = $this->getJson('/api/live-classes')->assertOk()->json('live_classes');
        // 5 active days + 1 holiday = 6 records
        $this->assertCount(6, $res1);

        $active1 = array_values(array_filter($res1, fn ($c) => $c['status'] !== 'holiday'));
        $holidayItem = collect($res1)->firstWhere('status', 'holiday');
        $this->assertNull($holidayItem['current_day_number']);

        $this->assertSame([1, 2, 3, 4, 5], array_column($active1, 'current_day_number'));
        $this->assertSame('Module One Basics', $active1[0]['current_module_title']);
        $this->assertSame('Intro & Setup', $active1[0]['current_topic_title']);
        $this->assertSame('Module One Basics', $active1[1]['current_module_title']);
        $this->assertSame('Variables & Types', $active1[1]['current_topic_title']);
        $this->assertSame('Module Two Pointers', $active1[2]['current_module_title']);
        $this->assertSame('Functions & Scope', $active1[2]['current_topic_title']);
        $this->assertSame('Module Two Pointers', $active1[3]['current_module_title']);
        $this->assertSame('Pointers Deep Dive', $active1[3]['current_topic_title']);
        // Day 5 beyond the 4 curriculum lessons must still be Day 5, never Day 1
        $this->assertSame(5, $active1[4]['current_day_number']);

        // Students receive ONLY Trainer Name + ID (no email/phone/expertise) on LiveClass cards
        if ($active1[0]['trainer'] !== null) {
            $this->assertSame(['id', 'user_code', 'name'], array_keys($active1[0]['trainer']));
        }
        if ($active1[0]['replacement_trainer'] !== null) {
            $this->assertSame(['id', 'user_code', 'name'], array_keys($active1[0]['replacement_trainer']));
        }

        // 2. Cancel Day 4 session directly via Super Admin -> should not consume a Day number
        Sanctum::actingAs($superAdmin);
        $this->patchJson("/api/super-admin/meeting-schedules/{$active1[3]['id']}", [
            'action' => 'cancel',
            'reason' => 'Instructor workshop',
        ])->assertOk();

        // 3. Cross-date reschedule Day 2 to 10 days later (after Day 5):
        //    - Should NOT duplicate Day 2 card in student list (tombstone suppressed)
        //    - Should preserve Day 2 sequence on the moved session (NOT create Day 6!)
        $movedTargetDate = $startLocal->copy()->addDays(10)->toDateString();
        $reschedRes = $this->patchJson("/api/super-admin/meeting-schedules/{$active1[1]['id']}", [
            'action' => 'reschedule',
            'class_date' => $movedTargetDate,
            'start_time' => '14:00',
            'end_time' => '15:30',
            'reason' => 'Moved to afternoon slot',
        ])->assertOk();
        $movedSessionId = $reschedRes->json('live_class.id');

        Sanctum::actingAs($student);
        $res2 = $this->getJson('/api/live-classes')->assertOk()->json('live_classes');

        // Moved tombstone must NOT appear as a duplicate session:
        // Still 6 sessions total (3 active remaining + 1 moved rescheduled + 1 holiday + 1 cancelled workshop)
        $this->assertCount(6, $res2);
        $this->assertFalse(collect($res2)->contains('id', $active1[1]['id']));

        $movedItem = collect($res2)->firstWhere('id', $movedSessionId);
        $this->assertNotNull($movedItem);
        // Moved item preserves its original Day 2 sequence & topic even though rendered chronologically at the end
        $this->assertSame(2, $movedItem['current_day_number']);
        $this->assertSame('Variables & Types', $movedItem['current_topic_title']);

        // Active items sorted chronologically still have sequence numbers {1, 3, 4, 2} (unique, no extra Day 5!)
        $activeAfter = collect($res2)->reject(fn ($c) => in_array($c['status'], ['cancelled', 'holiday'], true))->values();
        $this->assertSame([1, 3, 4, 2], $activeAfter->pluck('current_day_number')->all());

        // Student Dashboard upcoming_classes matches without duplicates and exposes current_day_number
        $dashUpcoming = $this->getJson('/api/student/dashboard')->assertOk()->json('upcoming_classes');
        $this->assertFalse(collect($dashUpcoming)->contains('id', $active1[1]['id']));
        $dashMoved = collect($dashUpcoming)->firstWhere('id', $movedSessionId);
        $this->assertSame(2, $dashMoved['current_day_number']);
    }
}
