<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\ChatbotScheduleContext;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\CourseDiscussion;
use App\Models\LiveClass;
use App\Models\MeetingLinkJob;
use App\Models\Notification;
use App\Models\ScheduleChangeLog;
use App\Models\User;
use App\Services\MeetingScheduleService;
use Carbon\Carbon;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class SmartMeetingLinkSchedulingTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    private function createTestBatch(array $overrides = []): array
    {
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $trainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $student = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();
        $category = CourseCategory::firstOrFail();

        Sanctum::actingAs($superAdmin);
        $courseRes = $this->postJson('/api/courses', [
            'title' => 'Automated Meeting Track',
            'description' => 'Smart automated meeting link scheduling test course.',
            'category_id' => $category->id,
            'duration' => '14 Days',
            'total_days' => 14,
            'skill_level' => 'intermediate',
            'status' => 'published',
            'is_public' => true,
            'trainer_ids' => [$trainer->id],
            'daily_plan' => [
                ['day_number' => 1, 'title' => 'Day 1 Kickoff'],
            ],
        ])->assertCreated();

        $course = Course::findOrFail($courseRes->json('course.id'));
        $student->update(['course_id' => $course->id]);

        $payload = array_merge([
            'course_id' => $course->id,
            'name' => 'Smart Morning Batch',
            'batch_type' => 'single_company',
            'start_date' => Carbon::now('Asia/Kolkata')->toDateString(),
            'end_date' => Carbon::now('Asia/Kolkata')->addDays(6)->toDateString(),
            'class_days' => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
            'start_time' => '10:00',
            'end_time' => '11:00',
            'timezone' => 'Asia/Kolkata',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/smart-batch-001',
            'trainer_ids' => [$trainer->id],
            'student_ids' => [$student->id],
        ], $overrides);

        $batchRes = $this->postJson('/api/batches', $payload)->assertCreated();
        $batch = Batch::findOrFail($batchRes->json('batch.id'));
        $discussion = CourseDiscussion::where('batch_id', $batch->id)->firstOrFail();

        return compact('superAdmin', 'trainer', 'student', 'course', 'batch', 'discussion');
    }

    public function test_scenarios_1_2_10_normal_10am_class_activates_at_8am_deactivates_at_12pm_and_blocks_outside_window(): void
    {
        Mail::fake();
        $monday = Carbon::now('Asia/Kolkata')->next(Carbon::MONDAY);
        $this->travelTo($monday->copy()->setTime(7, 0));

        $ctx = $this->createTestBatch([
            'start_date' => $monday->toDateString(),
            'end_date' => $monday->toDateString(),
            'class_days' => ['Mon'],
            'start_time' => '10:00',
            'end_time' => '11:00',
        ]);

        $session = LiveClass::where('batch_id', $ctx['batch']->id)->firstOrFail();
        $this->assertSame('scheduled', $session->meeting_status);
        $this->assertSame('08:00', $session->activate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('12:00', $session->deactivate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));

        // Before 8:00 AM (at 07:30): student and trainer cannot see link or join
        $this->travelTo($monday->copy()->setTime(7, 30));
        Artisan::call('lms:process-meeting-links');
        $this->assertSame('scheduled', $session->fresh()->meeting_status);

        Sanctum::actingAs($ctx['student']);
        $studentClasses = $this->getJson('/api/live-classes')->assertOk();
        $item = collect($studentClasses->json('live_classes'))->firstWhere('id', $session->id);
        $this->assertNull($item['meeting_url']);
        $this->assertSame('scheduled', $item['meeting_status']);
        $this->postJson("/api/live-classes/{$session->id}/join")->assertForbidden();

        Sanctum::actingAs($ctx['trainer']);
        $trainerClasses = $this->getJson('/api/live-classes')->assertOk();
        $tItem = collect($trainerClasses->json('live_classes'))->firstWhere('id', $session->id);
        $this->assertNull($tItem['meeting_url']);
        $this->postJson("/api/live-classes/{$session->id}/join")->assertForbidden();

        // At 08:00 AM (exactly 2 hours before 10:00 AM): link activates automatically
        $this->travelTo($monday->copy()->setTime(8, 0));
        Artisan::call('lms:process-meeting-links');
        $this->assertSame('active', $session->fresh()->meeting_status);

        Sanctum::actingAs($ctx['student']);
        $this->postJson("/api/live-classes/{$session->id}/join")
            ->assertOk()
            ->assertJsonPath('meeting_url', 'https://meet.google.com/smart-batch-001');

        Sanctum::actingAs($ctx['trainer']);
        $this->postJson("/api/live-classes/{$session->id}/join")
            ->assertOk()
            ->assertJsonPath('meeting_url', 'https://meet.google.com/smart-batch-001');

        // At 11:45 AM (still within 1 hour post-class buffer): still active
        $this->travelTo($monday->copy()->setTime(11, 45));
        Sanctum::actingAs($ctx['student']);
        $this->postJson("/api/live-classes/{$session->id}/join")->assertOk();

        // At 12:01 PM (after 1 hour post-class end): deactivates automatically and blocks access
        $this->travelTo($monday->copy()->setTime(12, 1));
        Artisan::call('lms:process-meeting-links');
        $this->assertSame('inactive', $session->fresh()->meeting_status);

        Sanctum::actingAs($ctx['student']);
        $afterDeactivate = $this->getJson('/api/live-classes')->assertOk();
        $sAfter = collect($afterDeactivate->json('live_classes'))->firstWhere('id', $session->id);
        $this->assertNull($sAfter['meeting_url']);
        $this->assertSame('inactive', $sAfter['meeting_status']);
        $this->postJson("/api/live-classes/{$session->id}/join")->assertForbidden();

        Sanctum::actingAs($ctx['trainer']);
        $this->postJson("/api/live-classes/{$session->id}/join")->assertForbidden();
    }

    public function test_scenario_3_recurring_classes_handle_class_days_weekends_and_holidays(): void
    {
        Mail::fake();
        $monday = Carbon::now('Asia/Kolkata')->next(Carbon::MONDAY);
        $wednesday = $monday->copy()->addDays(2);
        $thursday = $monday->copy()->addDays(3);
        $saturday = $monday->copy()->addDays(5);
        $sunday = $monday->copy()->addDays(6);

        $this->travelTo($monday->copy()->setTime(6, 0));

        // Mon/Tue/Wed with Wednesday marked as holiday -> Mon & Tue created, Wed skipped/holiday, Thu/Sat/Sun never created
        $ctx = $this->createTestBatch([
            'start_date' => $monday->toDateString(),
            'end_date' => $sunday->toDateString(),
            'class_days' => ['Mon', 'Tue', 'Wed'],
            'holidays' => [$wednesday->toDateString()],
            'start_time' => '10:00',
            'end_time' => '11:00',
        ]);

        $dates = LiveClass::where('batch_id', $ctx['batch']->id)
            ->orderBy('class_date')
            ->pluck('class_date')
            ->map(fn ($d) => $d->toDateString())
            ->all();

        $this->assertSame([$monday->toDateString(), $monday->copy()->addDay()->toDateString()], $dates);
        $this->assertNotContains($wednesday->toDateString(), $dates);
        $this->assertNotContains($thursday->toDateString(), $dates);
        $this->assertNotContains($saturday->toDateString(), $dates);
        $this->assertNotContains($sunday->toDateString(), $dates);

        // Day 1 activates at 8 AM
        $this->travelTo($monday->copy()->setTime(8, 0));
        Artisan::call('lms:process-meeting-links');
        $monSession = MeetingScheduleService::findBatchSessionForDate($ctx['batch']->id, $monday->toDateString());
        $tueSession = MeetingScheduleService::findBatchSessionForDate($ctx['batch']->id, $monday->copy()->addDay()->toDateString());
        $this->assertSame('active', $monSession->meeting_status);
        $this->assertSame('scheduled', $tueSession->meeting_status);

        // Day 1 deactivates at 12:01 PM, Day 2 activates next morning at 8 AM
        $this->travelTo($monday->copy()->setTime(12, 1));
        Artisan::call('lms:process-meeting-links');
        $this->assertSame('inactive', $monSession->fresh()->meeting_status);

        $this->travelTo($monday->copy()->addDay()->setTime(8, 0));
        Artisan::call('lms:process-meeting-links');
        $this->assertSame('active', $tueSession->fresh()->meeting_status);
    }

    public function test_scenarios_4_5_trainer_changes_today_10am_to_1pm_via_chatbot_preserving_tomorrow(): void
    {
        Mail::fake();
        $monday = Carbon::now('Asia/Kolkata')->next(Carbon::MONDAY);
        $tuesday = $monday->copy()->addDay();
        $this->travelTo($monday->copy()->setTime(7, 30));

        $ctx = $this->createTestBatch([
            'start_date' => $monday->toDateString(),
            'end_date' => $tuesday->toDateString(),
            'class_days' => ['Mon', 'Tue'],
            'start_time' => '10:00',
            'end_time' => '11:00',
        ]);

        Sanctum::actingAs($ctx['trainer']);
        $chatRes = $this->postJson("/api/discussions/{$ctx['discussion']->id}/messages", [
            'body' => 'Today my class is at 1 PM instead of 10 AM.',
            'message_type' => 'message',
        ])->assertCreated();

        $this->assertTrue((bool) $chatRes->json('schedule_updated'));
        $this->assertNotNull($chatRes->json('bot_message.id'));

        $todaySession = MeetingScheduleService::findBatchSessionForDate($ctx['batch']->id, $monday->toDateString());
        $tomorrowSession = MeetingScheduleService::findBatchSessionForDate($ctx['batch']->id, $tuesday->toDateString());

        // Today updated to 1:00 PM - 2:00 PM => activate 11:00 AM, deactivate 3:00 PM
        $this->assertSame('13:00', $todaySession->scheduled_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('14:00', $todaySession->end_time->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('11:00', $todaySession->activate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('15:00', $todaySession->deactivate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertTrue((bool) $todaySession->is_one_day_override);

        // Recurring batch & tomorrow's class remain 10:00 AM - 11:00 AM (activate 08:00, deactivate 12:00)
        $this->assertSame('10:00', $ctx['batch']->fresh()->start_time);
        $this->assertSame('10:00', $tomorrowSession->scheduled_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('08:00', $tomorrowSession->activate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('12:00', $tomorrowSession->deactivate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));

        // At 08:30 AM today (which WAS old activation time): link MUST NOT activate!
        $this->travelTo($monday->copy()->setTime(8, 30));
        Artisan::call('lms:process-meeting-links');
        $this->assertSame('scheduled', $todaySession->fresh()->meeting_status);

        // At 11:00 AM today: link activates
        $this->travelTo($monday->copy()->setTime(11, 0));
        Artisan::call('lms:process-meeting-links');
        $this->assertSame('active', $todaySession->fresh()->meeting_status);

        // At 15:01 PM today: link deactivates
        $this->travelTo($monday->copy()->setTime(15, 1));
        Artisan::call('lms:process-meeting-links');
        $this->assertSame('inactive', $todaySession->fresh()->meeting_status);

        // Audit log recorded with original, updated, trainer, chatbot message
        $this->assertDatabaseHas('schedule_change_logs', [
            'batch_id' => $ctx['batch']->id,
            'live_class_id' => $todaySession->id,
            'trainer_id' => $ctx['trainer']->id,
            'change_type' => 'one_day_time_change',
            'source' => 'chatbot',
            'chatbot_message' => 'Today my class is at 1 PM instead of 10 AM.',
        ]);
    }

    public function test_scenario_6_trainer_leave_cancels_today_without_activating_link_or_affecting_future(): void
    {
        Mail::fake();
        $monday = Carbon::now('Asia/Kolkata')->next(Carbon::MONDAY);
        $tuesday = $monday->copy()->addDay();
        $this->travelTo($monday->copy()->setTime(7, 0));

        $ctx = $this->createTestBatch([
            'start_date' => $monday->toDateString(),
            'end_date' => $tuesday->toDateString(),
            'class_days' => ['Mon', 'Tue'],
            'start_time' => '10:00',
            'end_time' => '11:00',
        ]);

        Sanctum::actingAs($ctx['trainer']);
        $res = $this->postJson("/api/discussions/{$ctx['discussion']->id}/messages", [
            'body' => 'I am on leave today. No class for my batch.',
        ])->assertCreated();

        $this->assertTrue((bool) $res->json('schedule_updated'));

        $todaySession = MeetingScheduleService::findBatchSessionForDate($ctx['batch']->id, $monday->toDateString());
        $tomorrowSession = MeetingScheduleService::findBatchSessionForDate($ctx['batch']->id, $tuesday->toDateString());

        $this->assertSame('cancelled', $todaySession->status);
        $this->assertSame('cancelled', $todaySession->meeting_status);

        // Advance to 08:00 and 10:15: link NEVER activates and student cannot join
        $this->travelTo($monday->copy()->setTime(10, 15));
        Artisan::call('lms:process-meeting-links');
        $this->assertSame('cancelled', $todaySession->fresh()->meeting_status);

        Sanctum::actingAs($ctx['student']);
        $this->postJson("/api/live-classes/{$todaySession->id}/join")->assertStatus(422);

        // Tomorrow's class activates normally at 08:00 AM next day
        $this->travelTo($tuesday->copy()->setTime(8, 0));
        Artisan::call('lms:process-meeting-links');
        $this->assertSame('active', $tomorrowSession->fresh()->meeting_status);
    }

    public function test_scenario_7_postponed_class_asks_clarification_for_end_time_before_updating(): void
    {
        Mail::fake();
        $monday = Carbon::now('Asia/Kolkata')->next(Carbon::MONDAY);
        $this->travelTo($monday->copy()->setTime(7, 0));

        $ctx = $this->createTestBatch([
            'start_date' => $monday->toDateString(),
            'end_date' => $monday->toDateString(),
            'class_days' => ['Mon'],
            'start_time' => '10:00',
            'end_time' => '11:00',
        ]);

        Sanctum::actingAs($ctx['trainer']);

        // Turn 1: Missing end time -> asks clarification, does NOT modify schedule yet
        $turn1 = $this->postJson("/api/discussions/{$ctx['discussion']->id}/messages", [
            'body' => "Today's class is postponed to 3 PM.",
        ])->assertCreated();

        $this->assertFalse((bool) $turn1->json('schedule_updated'));
        $this->assertTrue((bool) $turn1->json('needs_clarification'));
        $this->assertDatabaseHas('chatbot_schedule_contexts', [
            'user_id' => $ctx['trainer']->id,
            'pending_field' => 'end_time',
            'status' => ChatbotScheduleContext::STATUS_AWAITING,
        ]);

        $sessionBefore = MeetingScheduleService::findBatchSessionForDate($ctx['batch']->id, $monday->toDateString());
        $this->assertSame('10:00', $sessionBefore->scheduled_at->copy()->timezone('Asia/Kolkata')->format('H:i'));

        // Turn 2: Trainer provides end time "4:30 PM" -> updates schedule and recalculates activation (1:30 PM) & deactivation (5:30 PM)
        $turn2 = $this->postJson("/api/discussions/{$ctx['discussion']->id}/messages", [
            'body' => '4:30 PM',
        ])->assertCreated();

        $this->assertTrue((bool) $turn2->json('schedule_updated'));
        $sessionAfter = $sessionBefore->fresh();
        $this->assertSame('15:00', $sessionAfter->scheduled_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('16:30', $sessionAfter->end_time->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('13:00', $sessionAfter->activate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('17:30', $sessionAfter->deactivate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
    }

    public function test_scenarios_8_9_restart_persistence_no_duplicate_jobs_and_security_validation(): void
    {
        Mail::fake();
        $monday = Carbon::now('Asia/Kolkata')->next(Carbon::MONDAY);
        $this->travelTo($monday->copy()->setTime(7, 0));

        $ctx = $this->createTestBatch([
            'start_date' => $monday->toDateString(),
            'end_date' => $monday->toDateString(),
            'class_days' => ['Mon'],
            'start_time' => '10:00',
            'end_time' => '11:00',
        ]);

        $session = MeetingScheduleService::findBatchSessionForDate($ctx['batch']->id, $monday->toDateString());

        // Re-syncing multiple times (e.g., server restart / repeated cron) never creates duplicate jobs
        MeetingScheduleService::syncBatchSchedule($ctx['batch']->fresh());
        MeetingScheduleService::syncBatchSchedule($ctx['batch']->fresh());
        Artisan::call('lms:process-meeting-links');

        $this->assertSame(2, MeetingLinkJob::where('live_class_id', $session->id)->count());
        $this->assertSame(1, MeetingLinkJob::where('live_class_id', $session->id)->where('action', 'activate')->count());
        $this->assertSame(1, MeetingLinkJob::where('live_class_id', $session->id)->where('action', 'deactivate')->count());

        // Simulate server downtime across activation time (8:00 AM): server comes back at 09:30 AM -> activates accurately
        $this->travelTo($monday->copy()->setTime(9, 30));
        Artisan::call('lms:process-meeting-links');
        $this->assertSame('active', $session->fresh()->meeting_status);

        // Unauthorized student cannot modify schedule via chatbot
        Sanctum::actingAs($ctx['student']);
        $this->postJson('/api/chatbot/schedule', [
            'message' => 'Today my class is at 1 PM instead of 10 AM.',
            'batch_id' => $ctx['batch']->id,
        ])->assertForbidden();

        // Ambiguous "next week" & uncertain "maybe" never modify schedule
        Sanctum::actingAs($ctx['trainer']);
        $ambig = $this->postJson('/api/chatbot/schedule', [
            'message' => 'Move next week class to 2 PM.',
            'batch_id' => $ctx['batch']->id,
        ])->assertOk();
        $this->assertFalse((bool) $ambig->json('schedule_updated'));
        $this->assertTrue((bool) $ambig->json('needs_clarification'));

        $uncertain = $this->postJson('/api/chatbot/schedule', [
            'message' => 'Maybe I might postpone today class to 4 PM.',
            'batch_id' => $ctx['batch']->id,
        ])->assertOk();
        $this->assertFalse((bool) $uncertain->json('schedule_updated'));
        $this->assertTrue((bool) $uncertain->json('needs_clarification'));

        // Special class on Saturday (non-class day)
        $special = $this->postJson('/api/chatbot/schedule', [
            'message' => 'Schedule a special class on Saturday from 2 PM to 3 PM.',
            'batch_id' => $ctx['batch']->id,
        ])->assertOk();
        $this->assertTrue((bool) $special->json('schedule_updated'));
        $this->assertSame('special_class', $special->json('intent'));

        // Super Admin can view schedule change logs and manage overrides
        Sanctum::actingAs($ctx['superAdmin']);
        $logsRes = $this->getJson('/api/super-admin/schedule-change-logs')->assertOk();
        $this->assertNotEmpty($logsRes->json('schedule_change_logs'));

        $this->patchJson("/api/super-admin/meeting-schedules/{$session->id}", [
            'action' => 'reschedule',
            'class_date' => $monday->toDateString(),
            'start_time' => '16:00',
            'end_time' => '17:30',
            'reason' => 'Super Admin evening shift',
        ])->assertOk();

        $overridden = $session->fresh();
        $this->assertSame('14:00', $overridden->activate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('18:30', $overridden->deactivate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
    }

    public function test_super_admin_reschedule_date_move_cancel_restore_notifications_and_dedup(): void
    {
        Mail::fake();
        $monday = Carbon::now('Asia/Kolkata')->next(Carbon::MONDAY);
        $wednesday = $monday->copy()->addDays(2);
        $thursday = $monday->copy()->addDays(3);
        $this->travelTo($monday->copy()->setTime(6, 0));

        $ctx = $this->createTestBatch([
            'start_date' => $monday->toDateString(),
            'end_date' => $thursday->toDateString(),
            'class_days' => ['Mon', 'Wed'],
            'start_time' => '10:00',
            'end_time' => '11:00',
        ]);

        $monSession = MeetingScheduleService::findBatchSessionForDate($ctx['batch']->id, $monday->toDateString());
        $wedSession = MeetingScheduleService::findBatchSessionForDate($ctx['batch']->id, $wednesday->toDateString());
        $this->assertNotNull($monSession);
        $this->assertNotNull($wedSession);

        Notification::query()->delete();
        Sanctum::actingAs($ctx['superAdmin']);

        // 1. One-day time reschedule (same date) notifies trainer and students with updated date, time & link
        $this->patchJson("/api/super-admin/meeting-schedules/{$wedSession->id}", [
            'action' => 'reschedule',
            'class_date' => $wednesday->toDateString(),
            'start_time' => '14:00',
            'end_time' => '15:30',
            'reason' => 'Afternoon lab shift',
        ])->assertOk()->assertJsonPath('changed', true);

        $wedUpdated = $wedSession->fresh();
        $this->assertSame('12:00', $wedUpdated->activate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('16:30', $wedUpdated->deactivate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));

        $trainerReschedNotif = Notification::where('user_id', $ctx['trainer']->id)->where('type', 'class_rescheduled')->first();
        $studentReschedNotif = Notification::where('user_id', $ctx['student']->id)->where('type', 'class_rescheduled')->first();
        $this->assertNotNull($trainerReschedNotif);
        $this->assertNotNull($studentReschedNotif);
        $this->assertStringContainsString('02:00 PM', $trainerReschedNotif->message);
        $this->assertStringContainsString('https://meet.google.com/smart-batch-001', $studentReschedNotif->message);

        // Repeat identical reschedule call -> changed: false, zero duplicate notifications
        $this->patchJson("/api/super-admin/meeting-schedules/{$wedSession->id}", [
            'action' => 'reschedule',
            'class_date' => $wednesday->toDateString(),
            'start_time' => '14:00',
            'end_time' => '15:30',
        ])->assertOk()->assertJsonPath('changed', false);
        $this->assertSame(1, Notification::where('user_id', $ctx['student']->id)->where('type', 'class_rescheduled')->count());

        // 2. Cross-date move: Move Monday -> Thursday; syncBatchSchedule MUST NOT recreate Monday!
        $moveRes = $this->patchJson("/api/super-admin/meeting-schedules/{$monSession->id}", [
            'action' => 'reschedule',
            'class_date' => $thursday->toDateString(),
            'start_time' => '16:00',
            'end_time' => '17:00',
            'reason' => 'Shifted to Thursday',
        ])->assertOk()
            ->assertJsonPath('moved', true)
            ->assertJsonPath('changed', true);

        $movedSessionId = $moveRes->json('live_class.id');
        $this->assertNotSame($monSession->id, $movedSessionId);
        $this->assertSame('cancelled', $monSession->fresh()->status);
        $this->assertSame('cancelled', $monSession->fresh()->meeting_status);
        $this->assertTrue((bool) $monSession->fresh()->is_one_day_override);
        $this->assertSame(0, MeetingLinkJob::where('live_class_id', $monSession->id)->where('status', 'pending')->count());

        $thuSession = LiveClass::findOrFail($movedSessionId);
        $this->assertSame($thursday->toDateString(), $thuSession->class_date->toDateString());
        $this->assertSame('rescheduled', $thuSession->status);
        $this->assertSame('14:00', $thuSession->activate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('18:00', $thuSession->deactivate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame(2, MeetingLinkJob::where('live_class_id', $thuSession->id)->where('status', 'pending')->count());

        // Run rolling scheduler sync & command -> Monday MUST remain cancelled (never recreated), Wednesday untouched
        MeetingScheduleService::syncBatchSchedule($ctx['batch']->fresh());
        Artisan::call('lms:process-meeting-links');
        $this->assertSame(1, LiveClass::where('batch_id', $ctx['batch']->id)->whereDate('class_date', $monday->toDateString())->count());
        $this->assertSame('cancelled', $monSession->fresh()->status);
        $this->assertSame('14:00', $wedSession->fresh()->scheduled_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame(['Mon', 'Wed'], $ctx['batch']->fresh()->class_days);

        // 3. Cancellation and restoration on Wednesday
        $this->patchJson("/api/super-admin/meeting-schedules/{$wedSession->id}", [
            'action' => 'cancel',
            'reason' => 'Venue maintenance',
        ])->assertOk()->assertJsonPath('changed', true);
        $this->assertSame('cancelled', $wedSession->fresh()->status);
        $this->assertSame(0, MeetingLinkJob::where('live_class_id', $wedSession->id)->where('status', 'pending')->count());
        $this->assertSame(1, Notification::where('user_id', $ctx['student']->id)->where('type', 'class_cancelled')->count());

        // Duplicate cancel is a no-op
        $this->patchJson("/api/super-admin/meeting-schedules/{$wedSession->id}", [
            'action' => 'cancel',
        ])->assertOk()->assertJsonPath('changed', false);
        $this->assertSame(1, Notification::where('user_id', $ctx['student']->id)->where('type', 'class_cancelled')->count());

        // Restore Wednesday -> original 10:00-11:00 timing, pending jobs recreated, participants notified
        $this->patchJson("/api/super-admin/meeting-schedules/{$wedSession->id}", [
            'action' => 'restore',
        ])->assertOk()->assertJsonPath('changed', true);
        $wedRestored = $wedSession->fresh();
        $this->assertSame('scheduled', $wedRestored->status);
        $this->assertSame('10:00', $wedRestored->scheduled_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('08:00', $wedRestored->activate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame(2, MeetingLinkJob::where('live_class_id', $wedSession->id)->where('status', 'pending')->count());
        $this->assertSame(1, Notification::where('user_id', $ctx['student']->id)->where('type', 'class_restored')->count());
    }

    public function test_batch_update_syncs_weekdays_timings_status_and_rolling_horizon(): void
    {
        Mail::fake();
        $monday = Carbon::now('Asia/Kolkata')->next(Carbon::MONDAY);
        $wednesday = $monday->copy()->addDays(2);
        $thursday = $monday->copy()->addDays(3);
        $this->travelTo($monday->copy()->setTime(6, 0));

        $ctx = $this->createTestBatch([
            'start_date' => $monday->toDateString(),
            'end_date' => $monday->copy()->addDays(45)->toDateString(),
            'class_days' => ['Mon', 'Wed'],
            'start_time' => '10:00',
            'end_time' => '11:00',
        ]);

        // Rolling 30-day horizon generated at creation; advancing 25 days extends new sessions
        $initialCount = LiveClass::where('batch_id', $ctx['batch']->id)->count();
        $this->assertGreaterThanOrEqual(8, $initialCount);
        $this->travelTo($monday->copy()->addDays(25)->setTime(6, 0));
        Artisan::call('lms:process-meeting-links', ['--horizon' => 30]);
        $extendedCount = LiveClass::where('batch_id', $ctx['batch']->id)->count();
        $this->assertGreaterThan($initialCount, $extendedCount);

        // Travel back to Monday start
        $this->travelTo($monday->copy()->setTime(6, 0));
        $wedSession = MeetingScheduleService::findBatchSessionForDate($ctx['batch']->id, $wednesday->toDateString());
        $this->assertNotNull($wedSession);

        Notification::query()->delete();
        Sanctum::actingAs($ctx['superAdmin']);

        // Update class_days (Mon, Wed -> Mon, Thu), start_time (10:00 -> 15:00), end_time (11:00 -> 16:30), meeting_url
        $this->putJson("/api/batches/{$ctx['batch']->id}", [
            'class_days' => ['Mon', 'Thu'],
            'start_time' => '15:00',
            'end_time' => '16:30',
            'meeting_url' => 'https://meet.google.com/upd-batch-002',
        ])->assertOk();

        // Obsolete Wednesday session cancelled and its pending jobs cancelled
        $this->assertSame('cancelled', $wedSession->fresh()->status);
        $this->assertSame(0, MeetingLinkJob::where('live_class_id', $wedSession->id)->where('status', 'pending')->count());

        // Thursday session created with new timing & link
        $thuSession = MeetingScheduleService::findBatchSessionForDate($ctx['batch']->id, $thursday->toDateString());
        $this->assertNotNull($thuSession);
        $this->assertSame('scheduled', $thuSession->status);
        $this->assertSame('15:00', $thuSession->scheduled_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('13:00', $thuSession->activate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('17:30', $thuSession->deactivate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('https://meet.google.com/upd-batch-002', $thuSession->meeting_url);

        // Trainer & Student notified once with updated link
        $notif = Notification::where('user_id', $ctx['student']->id)->where('type', 'batch_schedule_updated')->first();
        $this->assertNotNull($notif);
        $this->assertStringContainsString('https://meet.google.com/upd-batch-002', $notif->message);

        // Cancelling batch cancels all future unstarted sessions & pending jobs
        $this->putJson("/api/batches/{$ctx['batch']->id}", [
            'status' => 'cancelled',
        ])->assertOk();

        $this->assertSame('cancelled', $thuSession->fresh()->status);
        $this->assertSame(0, MeetingLinkJob::where('batch_id', $ctx['batch']->id)->where('status', 'pending')->count());
        $this->assertNotNull(Notification::where('user_id', $ctx['student']->id)->where('type', 'batch_schedule_cancelled')->first());
    }

    public function test_trainer_leave_and_timezone_midnight_boundary_handling(): void
    {
        Mail::fake();
        $monday = Carbon::now('Asia/Kolkata')->next(Carbon::MONDAY);
        $tuesday = $monday->copy()->addDay();
        $this->travelTo($monday->copy()->setTime(0, 10));

        // 01:00 AM - 02:30 AM IST => UTC date is previous Sunday 19:30 - 21:00!
        $ctx = $this->createTestBatch([
            'start_date' => $monday->toDateString(),
            'end_date' => $tuesday->toDateString(),
            'class_days' => ['Mon', 'Tue'],
            'start_time' => '01:00',
            'end_time' => '02:30',
            'timezone' => 'Asia/Kolkata',
        ]);

        $monSession = MeetingScheduleService::findBatchSessionForDate($ctx['batch']->id, $monday->toDateString());
        $tueSession = MeetingScheduleService::findBatchSessionForDate($ctx['batch']->id, $tuesday->toDateString());
        $this->assertNotNull($monSession);
        $this->assertNotNull($tueSession);

        // UTC date differs from IST class_date; verify IST date & 2h before / 1h after window
        $this->assertSame($monday->toDateString(), $monSession->class_date->toDateString());
        $this->assertNotSame($monSession->class_date->toDateString(), $monSession->scheduled_at->copy()->utc()->toDateString());
        $this->assertSame('23:00', $monSession->activate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));
        $this->assertSame('03:30', $monSession->deactivate_at->copy()->timezone('Asia/Kolkata')->format('H:i'));

        // Trainer requests leave specifically for Monday (using IST date, despite UTC Sunday boundary!)
        Sanctum::actingAs($ctx['trainer']);
        $leaveRes = $this->postJson('/api/trainer-leaves', [
            'batch_id' => $ctx['batch']->id,
            'from_date' => $monday->toDateString(),
            'to_date' => $monday->toDateString(),
            'reason' => 'Personal emergency',
        ])->assertCreated();
        $leaveId = $leaveRes->json('trainer_leave.id');

        Notification::query()->delete();
        Sanctum::actingAs($ctx['superAdmin']);

        // Approving trainer leave cancels only Monday's session, notifies students, and keeps Tuesday untouched
        $this->patchJson("/api/trainer-leaves/{$leaveId}/review", [
            'status' => 'approved',
        ])->assertOk();

        $this->assertSame('cancelled', $monSession->fresh()->status);
        $this->assertSame('cancelled', $monSession->fresh()->meeting_status);
        $this->assertSame(0, MeetingLinkJob::where('live_class_id', $monSession->id)->where('status', 'pending')->count());
        $this->assertSame('scheduled', $tueSession->fresh()->status);
        $this->assertSame(['Mon', 'Tue'], $ctx['batch']->fresh()->class_days);
        $this->assertNotNull(Notification::where('user_id', $ctx['student']->id)->where('type', 'class_cancelled')->first());

        // Assigning substitute trainer for Monday restores the leave-cancelled session with replacement_trainer_id set
        $divyaTrainer = User::where('email', 'divyapcs@gmail.com')->firstOrFail();
        $ctx['course']->trainers()->syncWithoutDetaching([$divyaTrainer->id]);

        $this->postJson('/api/trainer-replacements', [
            'batch_id' => $ctx['batch']->id,
            'original_trainer_id' => $ctx['trainer']->id,
            'replacement_trainer_id' => $divyaTrainer->id,
            'start_date' => $monday->toDateString(),
            'end_date' => $monday->toDateString(),
            'reason' => 'Substitute assigned for Monday leave',
        ])->assertCreated();

        $monRestored = $monSession->fresh();
        $this->assertSame('scheduled', $monRestored->status);
        $this->assertSame($ctx['trainer']->id, $monRestored->trainer_id);
        $this->assertSame($divyaTrainer->id, $monRestored->replacement_trainer_id);
        $this->assertNull($tueSession->fresh()->replacement_trainer_id);
        $this->assertGreaterThan(0, MeetingLinkJob::where('live_class_id', $monSession->id)->where('status', 'pending')->count());
    }
}
