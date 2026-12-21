<?php

namespace Tests\Feature;

use App\Mail\PlatformNotificationMail;
use App\Models\Batch;
use App\Models\Certificate;
use App\Models\Company;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\DailyTask;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\LessonProgress;
use App\Models\LiveClass;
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

class PcsBusinessWorkflowsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_forgot_password_non_enumerating_single_use_and_no_profile_password_change(): void
    {
        Mail::fake();

        $student = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();

        // Non-enumerating: unregistered email returns 200 with identical safe response & no token leak
        $unknownRes = $this->postJson('/api/auth/forgot-password', [
            'email' => 'nonexistent@example.org',
        ])->assertOk();
        $this->assertArrayNotHasKey('reset_token_preview', $unknownRes->json());
        Mail::assertNothingSent();

        // Valid email sends single-use token email
        $validRes = $this->postJson('/api/auth/forgot-password', [
            'email' => $student->email,
        ])->assertOk();
        $this->assertSame($unknownRes->json('message'), $validRes->json('message'));

        $token = null;
        Mail::assertSent(PlatformNotificationMail::class, function (PlatformNotificationMail $mail) use (&$token, $student) {
            if ($mail->hasTo($student->email) && preg_match('/token=([A-Za-z0-9]+)/', (string) $mail->actionUrl, $m)) {
                $token = $m[1];
            }
            return true;
        });
        $this->assertNotEmpty($token);

        // Reset password succeeds once
        $this->postJson('/api/auth/reset-password', [
            'email' => $student->email,
            'token' => $token,
            'password' => 'NewStudent@2026',
            'password_confirmation' => 'NewStudent@2026',
        ])->assertOk();

        // Token cannot be reused a second time
        $this->postJson('/api/auth/reset-password', [
            'email' => $student->email,
            'token' => $token,
            'password' => 'AnotherPass@2026',
            'password_confirmation' => 'AnotherPass@2026',
        ])->assertStatus(422);

        // Login succeeds with new password by Student ID
        $this->postJson('/api/auth/login', [
            'login_id' => $student->user_code,
            'role' => 'student',
            'password' => 'NewStudent@2026',
        ])->assertOk();

        // Student/Trainer/Organization cannot update password on Profile
        foreach (['pcsstudent@gmail.com', 'arunpcs@gmail.com', 'org@abc.gmail.com'] as $email) {
            $u = User::where('email', $email)->firstOrFail();
            Sanctum::actingAs($u);
            $this->putJson('/api/auth/password', [
                'current_password' => 'Password@123',
                'password' => 'Blocked@2026',
                'password_confirmation' => 'Blocked@2026',
            ])->assertForbidden();
        }
    }

    public function test_organization_application_rejection_and_student_credential_resend(): void
    {
        Mail::fake();
        Storage::fake('local');

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();

        $appRes = $this->post('/api/auth/register-organization', [
            'company_name' => 'Incomplete Docs Institute',
            'organization_type' => 'College',
            'company_email' => 'hod@incompletedocs.edu',
            'contact_person' => 'Dr. Kumar',
            'designation' => 'HOD',
            'phone' => '+91 98400 88991',
            'address' => 'Coimbatore',
            'state' => 'Tamil Nadu',
            'district' => 'Coimbatore',
            'registration_number' => 'REG-009911',
            'proof_document' => UploadedFile::fake()->create('college-letter.pdf', 80, 'application/pdf'),
        ])->assertCreated();

        $companyId = $appRes->json('application.id');

        Sanctum::actingAs($superAdmin);
        $this->postJson("/api/super-admin/organization-applications/{$companyId}/reject", [
            'rejection_reason' => 'Uploaded document signature unclear.',
        ])->assertOk()
            ->assertJsonPath('company.status', 'rejected')
            ->assertJsonPath('company.rejection_reason', 'Uploaded document signature unclear.');

        Mail::assertSent(PlatformNotificationMail::class, fn (PlatformNotificationMail $m) => $m->hasTo('hod@incompletedocs.edu'));

        // Organization Student Credential Resend never exposes password hash & sends setup email
        $abcOrg = User::where('email', 'org@abc.gmail.com')->firstOrFail();
        $abcStudent = User::where('email', 'abcstudent@gmail.com')->firstOrFail();
        Sanctum::actingAs($abcOrg);

        $resendRes = $this->postJson("/api/organization/users/{$abcStudent->id}/resend-credentials")
            ->assertOk()
            ->assertJsonPath('email_delivery.sent', true);

        $this->assertArrayNotHasKey('password', $resendRes->json());
        Mail::assertSent(PlatformNotificationMail::class, fn (PlatformNotificationMail $m) => $m->hasTo($abcStudent->email));
    }

    public function test_sequential_daily_lessons_and_meet_link_time_gating_and_uniqueness(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $arunTrainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $pcsStudent = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();
        $category = CourseCategory::firstOrFail();

        $sat = Carbon::now('Asia/Kolkata')->next(Carbon::SATURDAY)->setTime(10, 0);
        $sun = $sat->copy()->addDay()->setTime(10, 0);
        $this->travelTo($sat->copy()->setTime(9, 0));

        Sanctum::actingAs($superAdmin);
        $courseRes = $this->postJson('/api/courses', [
            'title' => 'Two-Day Sequential Track',
            'description' => 'Verifies Day 1 -> Confirmation -> Day 2 unlocking.',
            'category_id' => $category->id,
            'duration' => '2 Days',
            'total_days' => 2,
            'skill_level' => 'intermediate',
            'status' => 'published',
            'is_public' => true,
            'trainer_ids' => [$arunTrainer->id],
            'daily_plan' => [
                ['day_number' => 1, 'title' => 'Day 1 Foundations'],
                ['day_number' => 2, 'title' => 'Day 2 Deployment'],
            ],
        ])->assertCreated();
        $course = Course::findOrFail($courseRes->json('course.id'));
        $pcsStudent->update(['course_id' => $course->id]);
        $lessons = Lesson::where('course_id', $course->id)->orderBy('day_number')->get();
        $day1 = $lessons[0];
        $day2 = $lessons[1];

        $batchRes = $this->postJson('/api/batches', [
            'course_id' => $course->id,
            'name' => 'Sequential Weekend Cohort',
            'batch_type' => 'single_company',
            'start_date' => $sat->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'trainer_ids' => [$arunTrainer->id],
            'student_ids' => [$pcsStudent->id],
        ])->assertCreated();
        $batchId = $batchRes->json('batch.id');

        // Day 1 session at Saturday 10:00-11:00
        $lc1 = $this->postJson('/api/live-classes', [
            'course_id' => $course->id,
            'batch_id' => $batchId,
            'lesson_id' => $day1->id,
            'trainer_id' => $arunTrainer->id,
            'title' => 'Day 1 Foundations Session',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/seq-day1-001',
            'scheduled_at' => $sat->format('Y-m-d H:i:s'),
            'duration_minutes' => 60,
        ])->assertCreated()->json('live_class');

        // Reusing the SAME meeting link on Day 2 must be rejected (422)
        $this->postJson('/api/live-classes', [
            'course_id' => $course->id,
            'batch_id' => $batchId,
            'lesson_id' => $day2->id,
            'trainer_id' => $arunTrainer->id,
            'title' => 'Day 2 Reused Link Attempt',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/seq-day1-001',
            'scheduled_at' => $sun->format('Y-m-d H:i:s'),
        ])->assertStatus(422);

        // Check Student Course Player BEFORE Class Confirmation & BEFORE 10:00 AM join window
        Sanctum::actingAs($pcsStudent);
        $courseView = $this->getJson("/api/courses/{$course->id}")->assertOk();
        $viewLessons = collect($courseView->json('course.modules.0.lessons'));
        $this->assertFalse((bool) $viewLessons->firstWhere('id', $day1->id)['locked']);
        $this->assertTrue((bool) $viewLessons->firstWhere('id', $day2->id)['locked']);
        $this->assertNull($courseView->json('live_classes.0.meeting_url')); // hidden before start time

        // Join attempt at 09:00 -> 403
        $this->postJson("/api/live-classes/{$lc1['id']}/join")->assertForbidden();

        // Trainer cannot complete class before start or while still in progress -> 422
        Sanctum::actingAs($arunTrainer);
        $this->postJson("/api/live-classes/{$lc1['id']}/class-update", [
            'records' => [['student_id' => $pcsStudent->id, 'status' => 'present']],
        ])->assertStatus(422);

        // Join attempt at 10:15 (within window) -> 200 & link exposed
        Sanctum::actingAs($pcsStudent);
        $this->travelTo($sat->copy()->setTime(10, 15));
        $this->postJson("/api/live-classes/{$lc1['id']}/join")
            ->assertOk()
            ->assertJsonPath('meeting_url', 'https://meet.google.com/seq-day1-001');

        // Trainer still cannot complete class while in progress (10:15 < 11:00) -> 422
        Sanctum::actingAs($arunTrainer);
        $this->postJson("/api/live-classes/{$lc1['id']}/class-update", [
            'records' => [['student_id' => $pcsStudent->id, 'status' => 'present']],
        ])->assertStatus(422);

        // Join attempt AFTER 11:00 (at 11:05) -> 403 expired
        Sanctum::actingAs($pcsStudent);
        $this->travelTo($sat->copy()->setTime(11, 5));
        $this->postJson("/api/live-classes/{$lc1['id']}/join")->assertForbidden();

        // Trainer submits Day 1 Class Completion Update -> Day 2 stays LOCKED until Super Admin confirms
        Sanctum::actingAs($arunTrainer);
        $updRes = $this->postJson("/api/live-classes/{$lc1['id']}/class-update", [
            'records' => [['student_id' => $pcsStudent->id, 'status' => 'present']],
            'mark_topic_completed' => true,
            'topics_covered' => 'Day 1 Foundations',
        ])->assertOk()->assertJsonPath('class_update.review_status', 'submitted');
        $updateId = $updRes->json('class_update.id');

        Sanctum::actingAs($pcsStudent);
        $afterSubmit = $this->getJson("/api/courses/{$course->id}")->assertOk();
        $afterLessons = collect($afterSubmit->json('course.modules.0.lessons'));
        $this->assertTrue((bool) $afterLessons->firstWhere('id', $day2->id)['locked']);
        $this->assertSame(0, (int) $afterSubmit->json('enrollment.progress_percent'));

        // Super Admin confirms -> Day 1 becomes completed, Day 2 unlocks, progress becomes 50%
        Sanctum::actingAs($superAdmin);
        $this->patchJson("/api/super-admin/class-updates/{$updateId}/confirm", [
            'action' => 'confirm',
            'mark_topic_completed' => true,
        ])->assertOk()
            ->assertJsonPath('class_update.review_status', 'confirmed');

        Sanctum::actingAs($pcsStudent);
        $afterConfirm = $this->getJson("/api/courses/{$course->id}")->assertOk();
        $confirmLessons = collect($afterConfirm->json('course.modules.0.lessons'));
        $this->assertSame('completed', $confirmLessons->firstWhere('id', $day1->id)['lesson_status']);
        $this->assertFalse((bool) $confirmLessons->firstWhere('id', $day2->id)['locked']);
        $this->assertSame(50, (int) $afterConfirm->json('enrollment.progress_percent'));
    }

    public function test_long_absence_reallocation_preserves_learning_history(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $arunTrainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $divyaTrainer = User::where('email', 'divyapcs@gmail.com')->firstOrFail();
        $pcsStudent = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();
        $category = CourseCategory::firstOrFail();

        $sat = Carbon::now('Asia/Kolkata')->next(Carbon::SATURDAY)->setTime(10, 0);
        $this->travelTo($sat);

        Sanctum::actingAs($superAdmin);
        $courseRes = $this->postJson('/api/courses', [
            'title' => 'Cloud Continuity Track',
            'description' => 'Verifies long absence reallocation.',
            'category_id' => $category->id,
            'duration' => '2 Days',
            'total_days' => 2,
            'skill_level' => 'intermediate',
            'status' => 'published',
            'is_public' => true,
            'trainer_ids' => [$arunTrainer->id, $divyaTrainer->id],
            'daily_plan' => [
                ['day_number' => 1, 'title' => 'Day 1 Cloud Setup'],
                ['day_number' => 2, 'title' => 'Day 2 Scaling'],
            ],
        ])->assertCreated();
        $courseId = $courseRes->json('course.id');
        $pcsStudent->update(['course_id' => $courseId]);
        $day1 = Lesson::where('course_id', $courseId)->where('day_number', 1)->firstOrFail();

        $batchA = $this->postJson('/api/batches', [
            'course_id' => $courseId,
            'name' => 'Cloud Batch Alpha',
            'batch_type' => 'single_company',
            'start_date' => $sat->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'trainer_ids' => [$arunTrainer->id],
            'student_ids' => [$pcsStudent->id],
        ])->assertCreated()->json('batch');

        $batchB = $this->postJson('/api/batches', [
            'course_id' => $courseId,
            'name' => 'Cloud Batch Beta (Makeup)',
            'batch_type' => 'single_company',
            'start_date' => $sat->copy()->addWeeks(2)->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'trainer_ids' => [$divyaTrainer->id],
        ])->assertCreated()->json('batch');

        // Student completes Day 1 in Batch A
        $lc1 = $this->postJson('/api/live-classes', [
            'course_id' => $courseId,
            'batch_id' => $batchA['id'],
            'lesson_id' => $day1->id,
            'trainer_id' => $arunTrainer->id,
            'title' => 'Alpha Day 1',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/alpha-d1-001',
            'scheduled_at' => $sat->format('Y-m-d H:i:s'),
        ])->assertCreated()->json('live_class');

        $this->travelTo($sat->copy()->addMinutes(65));
        Sanctum::actingAs($arunTrainer);
        $upd = $this->postJson("/api/live-classes/{$lc1['id']}/class-update", [
            'records' => [['student_id' => $pcsStudent->id, 'status' => 'present']],
            'mark_topic_completed' => true,
            'topics_covered' => 'Day 1 Cloud Setup',
        ])->assertOk()->json('class_update');

        Sanctum::actingAs($superAdmin);
        $this->patchJson("/api/super-admin/class-updates/{$upd['id']}/confirm", [
            'action' => 'confirm',
            'mark_topic_completed' => true,
        ])->assertOk();

        // Student submits Long Absence Reallocation Request
        Sanctum::actingAs($pcsStudent);
        $reallocRes = $this->postJson('/api/reallocation-requests', [
            'current_batch_id' => $batchA['id'],
            'reason' => 'Long Medical Leave',
            'missed_from_date' => $sat->copy()->addDays(7)->toDateString(),
            'missed_to_date' => $sat->copy()->addDays(21)->toDateString(),
            'request_details' => 'Medical recovery for 3 weeks; need transfer to Batch Beta for remaining Day 2.',
        ])->assertCreated()->assertJsonPath('reallocation_request.status', 'pending');
        $reqId = $reallocRes->json('reallocation_request.id');

        // Super Admin inspects reallocation queue (sees attendance, qualified trainers, suitable batches) & resolves
        Sanctum::actingAs($superAdmin);
        $queueRes = $this->getJson('/api/reallocation-requests')->assertOk();
        $this->assertNotEmpty($queueRes->json('reallocation_requests.0.suitable_batches'));

        $this->postJson("/api/super-admin/reallocation-requests/{$reqId}/resolve", [
            'action' => 'reallocate_batch',
            'target_batch_id' => $batchB['id'],
            'admin_notes' => 'Transferred to Batch Beta while retaining Day 1 completion.',
        ])->assertOk()
            ->assertJsonPath('reallocation_request.status', 'reallocated')
            ->assertJsonPath('reallocation_request.target_batch_id', $batchB['id']);

        // Verify enrollment moved to Batch B while Day 1 progress & attendance history are preserved!
        $this->assertDatabaseHas('enrollments', [
            'user_id' => $pcsStudent->id,
            'course_id' => $courseId,
            'batch_id' => $batchB['id'],
            'progress_percent' => 50,
        ]);
        $this->assertDatabaseHas('lesson_progress', [
            'user_id' => $pcsStudent->id,
            'lesson_id' => $day1->id,
            'is_completed' => true,
        ]);
        $this->assertDatabaseHas('attendance', [
            'student_id' => $pcsStudent->id,
            'live_class_id' => $lc1['id'],
            'status' => 'present',
        ]);
    }
}
