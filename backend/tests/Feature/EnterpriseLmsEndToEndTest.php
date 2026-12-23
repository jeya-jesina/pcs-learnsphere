<?php

namespace Tests\Feature;

use App\Mail\PlatformNotificationMail;
use App\Models\AuditLog;
use App\Models\Batch;
use App\Models\Certificate;
use App\Models\Company;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\CourseDiscussion;
use App\Models\CourseFeedback;
use App\Models\DailyTask;
use App\Models\EmailLog;
use App\Models\Enrollment;
use App\Models\Institution;
use App\Models\Lesson;
use App\Models\LiveClass;
use App\Models\Role;
use App\Models\TrainerRequest;
use App\Models\User;
use App\Services\EmailDeliveryService;
use Carbon\Carbon;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class EnterpriseLmsEndToEndTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DemoDataSeeder::class);
    }

    public function test_organization_trainer_student_provisioning_id_only_login_and_email_retry(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();

        Sanctum::actingAs($superAdmin);

        // 1 & 2. Super Admin creates Organization -> automatically active & credential email queued/sent synchronously
        $orgRes = $this->postJson('/api/super-admin/organizations', [
            'company_name' => 'Apex Global Tech',
            'organization_type' => 'Institution',
            'company_email' => 'ops@apexglobal.test',
            'contact_person' => 'Karthik Raj',
            'phone' => '9840012345',
            'address' => 'Anna Salai, Chennai',
        ])->assertCreated()
            ->assertJsonPath('company.status', 'active')
            ->assertJsonPath('email_delivery.sent', true);

        $orgIdCode = $orgRes->json('company.organization_code');
        $orgCompanyId = $orgRes->json('company.id');
        $orgAdmin = User::findOrFail($orgRes->json('organization_admin.id'));

        $this->assertStringStartsWith('ORG-', $orgIdCode);
        $this->assertGreaterThan(0, (int) $orgRes->json('company.organization_number'));
        $this->assertTrue((bool) $orgAdmin->must_change_password);
        Mail::assertSent(PlatformNotificationMail::class, fn (PlatformNotificationMail $m) => $m->hasTo('ops@apexglobal.test'));

        $orgEmailLog = EmailLog::where('recipient_user_id', $orgAdmin->id)->latest()->firstOrFail();
        $this->assertSame('sent', $orgEmailLog->status);
        $this->assertStringNotContainsString($orgAdmin->password, json_encode($orgEmailLog->payload));

        // 3. Extract temp password via EmailLog resend (also verifies failed email retry flow safely rotating password)
        $orgEmailLog->update(['status' => 'failed', 'error_message' => 'Simulated SMTP timeout']);

        $capturedTempPassword = null;
        Mail::assertNothingQueued();

        // Resend rotates temp password cleanly without reusing old plaintext
        $oldHash = $orgAdmin->fresh()->password;
        $this->postJson("/api/super-admin/email-logs/{$orgEmailLog->id}/resend")
            ->assertOk()
            ->assertJsonPath('email_delivery.sent', true)
            ->assertJsonPath('email_delivery.status', 'sent');

        $this->assertNotEquals($oldHash, $orgAdmin->fresh()->password);

        // Set a known password directly for login assertion & check forced password change behavior
        Mail::sent(PlatformNotificationMail::class, function (PlatformNotificationMail $mail) use (&$capturedTempPassword) {
            if ($mail->hasTo('ops@apexglobal.test') && preg_match('/Temporary Password:\s*(\S+)/', (string) $mail->highlightBox, $m)) {
                $capturedTempPassword = $m[1];
            }
            return true;
        });
        $this->assertNotEmpty($capturedTempPassword);

        // Organization CANNOT log in by email
        $this->postJson('/api/auth/login', [
            'login_id' => 'ops@apexglobal.test',
            'role' => 'organization',
            'password' => $capturedTempPassword,
        ])->assertStatus(422);

        // Organization CAN log in by Organization ID
        $this->postJson('/api/auth/login', [
            'login_id' => $orgIdCode,
            'role' => 'organization',
            'password' => $capturedTempPassword,
        ])->assertOk()
            ->assertJsonPath('user.role', 'organization')
            ->assertJsonPath('user.must_change_password', true);

        // Direct profile/password change endpoint is blocked for Organization, Trainer, Student; first-login uses /setup-first-password
        Sanctum::actingAs($orgAdmin->fresh());
        $this->putJson('/api/auth/password', [
            'current_password' => $capturedTempPassword,
            'password' => 'OrgStrong@2026',
            'password_confirmation' => 'OrgStrong@2026',
        ])->assertForbidden();

        $this->postJson('/api/auth/setup-first-password', [
            'current_password' => $capturedTempPassword,
            'password' => 'OrgStrong@2026',
            'password_confirmation' => 'OrgStrong@2026',
        ])->assertOk();
        $this->assertFalse((bool) $orgAdmin->fresh()->must_change_password);

        // 4. Organization CANNOT create Trainers (403); ONLY Super Admin creates Trainers (TRN-)
        $course = Course::firstOrFail();
        $this->postJson('/api/organization/users', [
            'name' => 'Blocked Organization Trainer',
            'email' => 'meera.trainer@apexglobal.test',
            'role' => 'trainer',
        ])->assertForbidden();

        Sanctum::actingAs($superAdmin);
        $pcsCompany = Company::where('company_type', 'owner')->firstOrFail();
        $trainerRes = $this->postJson('/api/super-admin/users', [
            'company_id' => $pcsCompany->id,
            'name' => 'Meera Krishnan',
            'email' => 'meera.trainer@pcs.test',
            'role' => 'trainer',
            'expertise' => 'Full-Stack Laravel & React',
            'eligible_course_ids' => [$course->id],
        ])->assertCreated()
            ->assertJsonPath('email_delivery.sent', false)
            ->assertJsonPath('user.status', 'pending')
            ->assertJsonPath('user.is_trainer_allocated', false);

        $trainerId = $trainerRes->json('user.id');
        $trainerCode = $trainerRes->json('user.user_code');
        $this->assertStringStartsWith('TRN-', $trainerCode);
        Mail::assertNotSent(PlatformNotificationMail::class, fn (PlatformNotificationMail $mail) => $mail->hasTo('meera.trainer@pcs.test'));

        $this->postJson("/api/super-admin/users/{$trainerId}/allocate-trainer")
            ->assertOk()
            ->assertJsonPath('email_delivery.sent', true)
            ->assertJsonPath('user.status', 'active')
            ->assertJsonPath('user.is_trainer_allocated', true);

        Sanctum::actingAs($orgAdmin->fresh());
        $studentRes = $this->postJson('/api/organization/users', [
            'name' => 'Surya Narayanan',
            'college_name' => 'Anna University, Chennai',
            'email' => 'surya.student@apexglobal.test',
            'phone' => '9840055112',
            'degree' => 'B.E. Computer Science',
            'course_id' => $course->id,
            'purpose_of_joining' => 'Internship',
            'role' => 'student',
        ])->assertCreated()
            ->assertJsonPath('email_delivery.sent', true);

        $studentCode = $studentRes->json('user.user_code');
        $this->assertStringStartsWith('STD-', $studentCode);

        // Extract Trainer & Student passwords from faked Mailables
        $trainerPass = null;
        $studentPass = null;
        Mail::sent(PlatformNotificationMail::class, function (PlatformNotificationMail $mail) use (&$trainerPass, &$studentPass) {
            if ($mail->hasTo('meera.trainer@pcs.test') && preg_match('/(?:Temporary )?Password:\s*(\S+)/', (string) $mail->highlightBox, $m)) {
                $trainerPass = $m[1];
            }
            if ($mail->hasTo('surya.student@apexglobal.test') && preg_match('/(?:Temporary )?Password:\s*(\S+)/', (string) $mail->highlightBox, $m)) {
                $studentPass = $m[1];
            }
            return true;
        });

        // 5. Trainer & Student email login rejected, ID login succeeds directly without forced password change
        $this->postJson('/api/auth/login', [
            'login_id' => 'meera.trainer@pcs.test',
            'role' => 'trainer',
            'password' => $trainerPass,
        ])->assertStatus(422);

        $this->postJson('/api/auth/login', [
            'login_id' => $trainerCode,
            'role' => 'trainer',
            'password' => $trainerPass,
        ])->assertOk()
            ->assertJsonPath('user.role', 'trainer')
            ->assertJsonPath('user.must_change_password', false)
            ->assertJsonPath('redirect_to', '/trainer/dashboard');

        $this->postJson('/api/auth/login', [
            'login_id' => 'surya.student@apexglobal.test',
            'role' => 'student',
            'password' => $studentPass,
        ])->assertStatus(422);

        $this->postJson('/api/auth/login', [
            'login_id' => $studentCode,
            'role' => 'student',
            'password' => $studentPass,
        ])->assertOk()
            ->assertJsonPath('user.role', 'student')
            ->assertJsonPath('user.must_change_password', false)
            ->assertJsonPath('redirect_to', '/student/dashboard');

        $this->assertSame($orgCompanyId, User::where('user_code', $studentCode)->value('company_id'));
    }

    public function test_super_admin_only_courses_no_subscriptions_or_payments_and_no_self_enrollment(): void
    {
        Mail::fake();
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $abcOrg = User::where('email', 'org@abc.gmail.com')->firstOrFail();
        $arunTrainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $abcStudent = User::where('email', 'abcstudent@gmail.com')->firstOrFail();
        $category = CourseCategory::firstOrFail();
        $pcsCourse = Course::where('slug', 'enterprise-laravel-react-architecture')->firstOrFail();
        $pcsCourse->load('modules');
        $firstModule = $pcsCourse->modules->firstOrFail();

        // 1. All removed subscription & payment routes return 404 Not Found
        Sanctum::actingAs($superAdmin);
        $this->getJson('/api/public/subscription-plans')->assertNotFound();
        $this->getJson('/api/super-admin/plans')->assertNotFound();
        $this->postJson('/api/super-admin/plans', ['name' => 'Blocked'])->assertNotFound();
        $this->getJson('/api/super-admin/payments')->assertNotFound();

        Sanctum::actingAs($abcOrg);
        $this->getJson('/api/organization/subscriptions')->assertNotFound();
        $this->postJson('/api/organization/subscriptions/checkout', ['subscription_plan_id' => 1])->assertNotFound();
        $this->getJson('/api/organization/payments')->assertNotFound();

        Sanctum::actingAs($abcStudent);
        $this->getJson('/api/payments')->assertNotFound();
        $this->postJson('/api/payments/course-order', ['course_id' => $pcsCourse->id])->assertNotFound();
        $this->postJson('/api/payments/course-verify', ['payment_id' => 'FAKE'])->assertNotFound();
        $this->postJson("/api/courses/{$pcsCourse->id}/enroll")->assertNotFound();

        // 2. Only Super Admin can create, edit, delete courses or add modules/lessons (Organizations & Trainers get 403)
        foreach ([$abcOrg, $arunTrainer, $abcStudent] as $nonAdmin) {
            Sanctum::actingAs($nonAdmin);
            $this->postJson('/api/courses', [
                'title' => 'Blocked Non-Admin Course',
                'description' => 'Must be rejected',
                'category_id' => $category->id,
                'duration' => '2 Weeks',
                'skill_level' => 'beginner',
            ])->assertForbidden();

            $this->putJson("/api/courses/{$pcsCourse->id}", ['title' => 'Hacked Title'])->assertForbidden();
            $this->deleteJson("/api/courses/{$pcsCourse->id}")->assertForbidden();
            $this->postJson("/api/courses/{$pcsCourse->id}/modules", ['title' => 'Blocked Module'])->assertForbidden();
            $this->postJson("/api/modules/{$firstModule->id}/lessons", ['title' => 'Blocked Lesson'])->assertForbidden();
        }

        // 3. Organization is blocked from creating Trainers, and can provision multiple Students cleanly with dynamic course_id
        Sanctum::actingAs($abcOrg);
        $this->postJson('/api/organization/users', [
            'name' => 'Blocked Trainer 1',
            'email' => 'ut1@abc.gmail.com',
            'role' => 'trainer',
        ])->assertForbidden();
        $this->postJson('/api/organization/users', [
            'name' => 'Unlimited Student 1',
            'college_name' => 'PSG College of Technology',
            'email' => 'us1@abc.gmail.com',
            'phone' => '9840066111',
            'degree' => 'B.Tech IT',
            'course_id' => $pcsCourse->id,
            'purpose_of_joining' => 'Internship',
            'role' => 'student',
        ])->assertCreated();
        $this->postJson('/api/organization/users', [
            'name' => 'Unlimited Student 2',
            'college_name' => 'NIT Trichy',
            'email' => 'us2@abc.gmail.com',
            'phone' => '9840066222',
            'degree' => 'MCA',
            'course_id' => $pcsCourse->id,
            'purpose_of_joining' => 'Project',
            'role' => 'student',
        ])->assertCreated();

        // 4. Dashboards reflect updated stats without payment/subscription keys
        Sanctum::actingAs($superAdmin);
        $saDash = $this->getJson('/api/super-admin/dashboard')->assertOk();
        $this->assertArrayNotHasKey('total_revenue', $saDash->json('stats'));
        $this->assertArrayNotHasKey('active_subscriptions', $saDash->json('stats'));
        $this->assertArrayHasKey('institutions_count', $saDash->json('stats'));
        $this->assertArrayHasKey('active_batches', $saDash->json('stats'));

        Sanctum::actingAs($abcOrg);
        $orgDash = $this->getJson('/api/organization/dashboard')->assertOk();
        $this->assertArrayNotHasKey('total_payments', $orgDash->json('stats'));
        $this->assertNotEmpty($orgDash->json('available_courses'));
    }

    public function test_course_daily_plan_company_catalog_scoping_and_trainer_allocation(): void
    {
        Mail::fake();
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $category = CourseCategory::firstOrFail();
        $abcCompany = Company::where('company_email', 'admin@abc.gmail.com')->firstOrFail();
        $xyzCompany = Company::where('company_email', 'admin@xyz.gmail.com')->firstOrFail();
        $abcOrg = User::where('email', 'org@abc.gmail.com')->firstOrFail();
        $abcStudent = User::where('email', 'abcstudent@gmail.com')->firstOrFail();
        $xyzStudent = User::where('email', 'xyzstudent@gmail.com')->firstOrFail();
        $arunTrainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $divyaTrainer = User::where('email', 'divyapcs@gmail.com')->firstOrFail();

        // 7 & 8. Super Admin creates private PCS course offered ONLY to ABC Company (not XYZ), with ONLY Arun eligible
        Sanctum::actingAs($superAdmin);
        $courseRes = $this->postJson('/api/courses', [
            'title' => 'Enterprise Cloud Security Track',
            'course_code' => 'CRS-SEC-901',
            'description' => 'Zero-trust architecture and Kubernetes security.',
            'category_id' => $category->id,
            'duration' => '10 Days',
            'total_days' => 2,
            'total_hours' => 6,
            'price' => 15000,
            'skill_level' => 'advanced',
            'status' => 'published',
            'is_public' => false,
            'trainer_ids' => [$arunTrainer->id],
            'offered_company_ids' => [$abcCompany->id],
            'daily_plan' => [
                [
                    'day_number' => 1,
                    'title' => 'Identity & IAM Hardening',
                    'subtopics' => ['OAuth2 Flows', 'RBAC Matrices'],
                    'learning_objectives' => 'Configure least-privilege IAM',
                    'expected_completion' => 'Day 1',
                    'duration_minutes' => 90,
                ],
                [
                    'day_number' => 2,
                    'title' => 'Cluster Network Policies',
                    'subtopics' => ['Cilium Policies', 'mTLS Mesh'],
                    'learning_objectives' => 'Isolate pod workloads',
                    'expected_completion' => 'Day 2',
                    'duration_minutes' => 90,
                ],
            ],
        ])->assertCreated()
            ->assertJsonPath('course.course_code', 'CRS-SEC-901');

        $courseId = $courseRes->json('course.id');
        $this->assertDatabaseHas('lessons', ['course_id' => $courseId, 'day_number' => 1, 'title' => 'Identity & IAM Hardening']);

        // 9. ABC Student sees course in catalog; XYZ Student does NOT
        Sanctum::actingAs($abcStudent);
        $abcCatalog = $this->getJson('/api/courses?catalog=1')->assertOk();
        $this->assertTrue(collect($abcCatalog->json('courses'))->contains('id', $courseId));

        Sanctum::actingAs($xyzStudent);
        $xyzCatalog = $this->getJson('/api/courses?catalog=1')->assertOk();
        $this->assertFalse(collect($xyzCatalog->json('courses'))->contains('id', $courseId));

        // 10. Super Admin sees ONLY course-eligible trainers & Sat/Sun schedule enforcement
        Sanctum::actingAs($superAdmin);
        $eligible = $this->getJson("/api/instructors?course_id={$courseId}")->assertOk();
        $eligibleIds = collect($eligible->json('instructors'))->pluck('id')->all();
        $this->assertContains($arunTrainer->id, $eligibleIds);
        $this->assertNotContains($divyaTrainer->id, $eligibleIds);

        // Ineligible trainer Divya OR weekday Mon/Wed/Fri must be rejected on Batch creation
        $this->postJson('/api/batches', [
            'course_id' => $courseId,
            'name' => 'Invalid Trainer Batch',
            'batch_type' => 'single_company',
            'owner_company_id' => $abcCompany->id,
            'start_date' => now()->addDays(2)->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'trainer_ids' => [$divyaTrainer->id],
            'student_ids' => [$abcStudent->id],
        ])->assertStatus(422);

        $this->postJson('/api/batches', [
            'course_id' => $courseId,
            'name' => 'Invalid Day Batch',
            'batch_type' => 'single_company',
            'owner_company_id' => $abcCompany->id,
            'start_date' => now()->addDays(2)->toDateString(),
            'class_days' => ['Funday'],
            'trainer_ids' => [$arunTrainer->id],
            'student_ids' => [$abcStudent->id],
        ])->assertStatus(422);

        $sat = Carbon::now('Asia/Kolkata')->next(Carbon::SATURDAY)->setTime(10, 0);
        $abcStudent->update(['course_id' => $courseId]);

        // Monday-to-Sunday multiple class days are permitted
        $weekdayBatchRes = $this->postJson('/api/batches', [
            'course_id' => $courseId,
            'name' => 'ABC Weekday-Weekend Cohort',
            'owner_company_id' => $abcCompany->id,
            'start_date' => now()->addDays(2)->toDateString(),
            'class_days' => ['Mon', 'Wed', 'Fri', 'Sat', 'Sun'],
            'trainer_ids' => [$arunTrainer->id],
            'student_ids' => [$abcStudent->id],
        ])->assertCreated();
        $this->assertEquals(['Mon', 'Wed', 'Fri', 'Sat', 'Sun'], $weekdayBatchRes->json('batch.class_days'));

        $batchRes = $this->postJson('/api/batches', [
            'course_id' => $courseId,
            'name' => 'ABC Security Cohort 1',
            'batch_type' => 'single_company',
            'owner_company_id' => $abcCompany->id,
            'start_date' => $sat->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'start_time' => '14:00',
            'end_time' => '16:00',
            'timezone' => 'Asia/Kolkata',
            'trainer_ids' => [$arunTrainer->id],
            'student_ids' => [$abcStudent->id],
        ])->assertCreated();

        $batchId = $batchRes->json('batch.id');
        $this->assertDatabaseHas('enrollments', ['user_id' => $abcStudent->id, 'batch_id' => $batchId, 'status' => 'active']);
        Mail::assertSent(PlatformNotificationMail::class, fn (PlatformNotificationMail $m) => $m->hasTo($abcStudent->email));
        Mail::assertSent(PlatformNotificationMail::class, fn (PlatformNotificationMail $m) => $m->hasTo($arunTrainer->email));
    }

    public function test_cross_company_batch_isolation_notes_chat_and_tasks(): void
    {
        Mail::fake();
        Storage::fake('local');

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $abcOrg = User::where('email', 'org@abc.gmail.com')->firstOrFail();
        $abcStudent = User::where('email', 'abcstudent@gmail.com')->firstOrFail();
        $xyzStudent = User::where('email', 'xyzstudent@gmail.com')->firstOrFail();
        $pcsStudent = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();
        $arunTrainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();

        $course = Course::whereHas('trainers', fn ($q) => $q->where('users.id', $arunTrainer->id))->firstOrFail();

        // Ensure Arun is mapped eligible on course
        $course->trainers()->syncWithoutDetaching([$arunTrainer->id => ['role_type' => 'lead', 'assigned_by' => $superAdmin->id]]);

        // 12. Super Admin creates Cross-Company Batch containing ABC & XYZ students (Sat/Sun only)
        Sanctum::actingAs($superAdmin);
        $batchRes = $this->postJson('/api/batches', [
            'course_id' => $course->id,
            'name' => 'Cross-Company DevOps Batch',
            'batch_type' => 'cross_company',
            'start_date' => now()->toDateString(),
            'end_date' => now()->addDays(30)->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'start_time' => '14:00',
            'end_time' => '16:00',
            'timezone' => 'Asia/Kolkata',
            'trainer_ids' => [$arunTrainer->id],
            'student_ids' => [$abcStudent->id, $xyzStudent->id],
        ])->assertCreated();

        $batchId = $batchRes->json('batch.id');

        // Trainer privacy check: Trainers see assigned Student Name + ID + total count ONLY (no PII or co-trainers)
        Sanctum::actingAs($arunTrainer);
        $trBatchDetail = $this->getJson("/api/batches/{$batchId}")->assertOk();
        $trBatchDetail->assertJsonCount(2, 'enrollments')
            ->assertJsonCount(2, 'student_breakdown')
            ->assertJsonCount(0, 'batch.trainers');
        foreach ($trBatchDetail->json('enrollments') as $enRow) {
            $this->assertSame(['id', 'user_code', 'name'], array_keys($enRow['user']));
        }
        $this->assertSame(2, $trBatchDetail->json('batch.visible_students_count'));

        // ABC Organization can view Batch details, and sees ABC students (tenant-safe isolation check)
        Sanctum::actingAs($abcOrg);
        $batchDetail = $this->getJson("/api/batches/{$batchId}")->assertOk();
        $visibleStudentIds = collect($batchDetail->json('enrollments'))->pluck('user_id')->all();
        $this->assertContains($abcStudent->id, $visibleStudentIds);
        $this->assertNotContains($xyzStudent->id, $visibleStudentIds);

        // 13. Batch Chat Isolation: ABC & XYZ students can chat inside batch room; PCS outsider cannot!
        $room = CourseDiscussion::where('batch_id', $batchId)->firstOrFail();
        Sanctum::actingAs($abcStudent);
        $this->postJson("/api/discussions/{$room->id}/messages", [
            'body' => 'Hello batchmates from ABC!',
        ])->assertCreated();

        Sanctum::actingAs($xyzStudent);
        $this->getJson("/api/discussions/{$room->id}/messages")->assertOk()
            ->assertJsonFragment(['body' => 'Hello batchmates from ABC!']);

        // Unenrolled PCS Student is blocked from accessing this Batch's group chat
        Sanctum::actingAs($pcsStudent);
        $this->getJson("/api/discussions/{$room->id}/messages")->assertForbidden();

        // 14. View-only protected Batch Note (`Content-Disposition: inline`)
        Sanctum::actingAs($arunTrainer);
        $pdf = UploadedFile::fake()->create('module1-slides.pdf', 120, 'application/pdf');
        $noteRes = $this->post('/api/batch-notes', [
            'batch_id' => $batchId,
            'title' => 'Protected Day 1 Handout',
            'content' => 'Read-only study material.',
            'file' => $pdf,
        ])->assertCreated();
        $noteId = $noteRes->json('note.id');

        Sanctum::actingAs($abcStudent);
        $viewRes = $this->get("/api/batch-notes/{$noteId}/view")->assertOk();
        $this->assertStringContainsString('inline;', (string) $viewRes->headers->get('Content-Disposition'));

        // 17 & 18. Individual Student Task Assignment & Tracking
        Sanctum::actingAs($arunTrainer);
        $taskRes = $this->postJson('/api/daily-tasks', [
            'course_id' => $course->id,
            'batch_id' => $batchId,
            'assigned_student_ids' => [$abcStudent->id],
            'title' => 'ABC Specific Pipeline Task',
            'description' => 'Configure multi-stage build pipeline.',
            'submission_type' => 'text',
            'max_marks' => 100,
        ])->assertCreated();
        $taskId = $taskRes->json('daily_task.id');

        // XYZ student cannot submit task assigned exclusively to ABC student
        Sanctum::actingAs($xyzStudent);
        $this->postJson("/api/daily-tasks/{$taskId}/submit", [
            'submission_text' => 'Unauthorized submission attempt',
        ])->assertForbidden();

        // ABC student submits & trainer grades
        Sanctum::actingAs($abcStudent);
        $subRes = $this->postJson("/api/daily-tasks/{$taskId}/submit", [
            'submission_text' => 'Pipeline YAML tested with caching.',
        ])->assertCreated();
        $subId = $subRes->json('submission.id');

        Sanctum::actingAs($arunTrainer);
        $this->postJson("/api/daily-task-submissions/{$subId}/grade", [
            'marks' => 92,
            'status' => 'completed',
            'feedback' => 'Clean pipeline design.',
        ])->assertOk()
            ->assertJsonPath('submission.marks', 92);
    }

    public function test_reminders_holiday_join_leaves_trainer_replacement_and_session_completion(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $arunTrainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $divyaTrainer = User::where('email', 'divyapcs@gmail.com')->firstOrFail();
        $pcsStudent = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();

        $category = CourseCategory::firstOrFail();
        $pcsCompany = Company::where('company_type', 'owner')->firstOrFail();

        // Course with both Arun & Divya mapped as eligible trainers
        Sanctum::actingAs($superAdmin);
        $courseRes = $this->postJson('/api/courses', [
            'title' => 'Automated Operations Bootcamp',
            'description' => 'Testing session automation, leaves, and replacements.',
            'category_id' => $category->id,
            'duration' => '5 Days',
            'total_days' => 1,
            'price' => 0,
            'skill_level' => 'intermediate',
            'status' => 'published',
            'is_public' => true,
            'trainer_ids' => [$arunTrainer->id, $divyaTrainer->id],
            'offered_company_ids' => [$pcsCompany->id],
            'daily_plan' => [
                ['day_number' => 1, 'title' => 'Day 1 Automation'],
            ],
        ])->assertCreated();
        $courseId = $courseRes->json('course.id');
        $lessonId = Lesson::where('course_id', $courseId)->firstOrFail()->id;

        $sat = Carbon::now('Asia/Kolkata')->next(Carbon::SATURDAY)->setTime(10, 0);
        $this->travelTo($sat->copy()->setTime(9, 50));
        $pcsStudent->update(['course_id' => $courseId]);

        $batchRes = $this->postJson('/api/batches', [
            'course_id' => $courseId,
            'name' => 'Ops Cohort Alpha',
            'batch_type' => 'single_company',
            'start_date' => $sat->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'trainer_ids' => [$arunTrainer->id],
            'student_ids' => [$pcsStudent->id],
        ])->assertCreated();
        $batchId = $batchRes->json('batch.id');

        // Super Admin schedules upcoming Saturday session at 10:00 (within 15-min reminder window at 09:50)
        $lcRes = $this->postJson('/api/live-classes', [
            'course_id' => $courseId,
            'batch_id' => $batchId,
            'lesson_id' => $lessonId,
            'trainer_id' => $arunTrainer->id,
            'title' => 'Morning Automation Live',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/abc-defg-hij',
            'scheduled_at' => $sat->format('Y-m-d H:i:s'),
            'timezone' => 'Asia/Kolkata',
            'duration_minutes' => 60,
            'reminder_minutes_before' => 15,
        ])->assertCreated();
        $liveClassId = $lcRes->json('live_class.id');

        // 15. Reminder command sends once, never duplicates on re-run
        Artisan::call('lms:send-class-reminders');
        $firstReminderCount = EmailLog::where('event_type', 'class_reminder')->count();
        $this->assertGreaterThanOrEqual(2, $firstReminderCount); // Student + Trainer

        Artisan::call('lms:send-class-reminders');
        $this->assertSame($firstReminderCount, EmailLog::where('event_type', 'class_reminder')->count());

        // 16. Time-window gating: student CANNOT join before 10:00 AM, CAN join at 10:05 AM
        Sanctum::actingAs($pcsStudent);
        $this->postJson("/api/live-classes/{$liveClassId}/join")->assertForbidden();

        $this->travelTo($sat->copy()->setTime(10, 5));
        $this->postJson("/api/live-classes/{$liveClassId}/join")
            ->assertOk()
            ->assertJsonPath('join_status', 'joined_clicked');

        $this->assertDatabaseHas('attendance', [
            'live_class_id' => $liveClassId,
            'student_id' => $pcsStudent->id,
            'status' => 'joined_pending',
            'join_status' => 'joined_clicked',
        ]);

        // 19. Student Leave Request -> Trainer approves -> future session attendance marked approved_leave
        $nextSunday = $sat->copy()->addDay();
        $leaveRes = $this->postJson('/api/student-leaves', [
            'batch_id' => $batchId,
            'from_date' => $nextSunday->toDateString(),
            'to_date' => $nextSunday->toDateString(),
            'reason' => 'Medical appointment',
        ])->assertCreated();
        $leaveId = $leaveRes->json('student_leave.id');

        Sanctum::actingAs($arunTrainer);
        $futureSession = LiveClass::create([
            'company_id' => $pcsCompany->id,
            'course_id' => $courseId,
            'batch_id' => $batchId,
            'trainer_id' => $arunTrainer->id,
            'title' => 'Leave Coverage Check Session',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/lve-cvg-chk1',
            'scheduled_at' => $nextSunday->copy()->setTime(10, 0),
            'end_time' => $nextSunday->copy()->setTime(11, 0),
            'timezone' => 'Asia/Kolkata',
            'duration_minutes' => 60,
            'status' => 'scheduled',
        ]);

        $this->patchJson("/api/student-leaves/{$leaveId}/review", [
            'status' => 'approved',
            'response_reason' => 'Approved, watch session notes later.',
        ])->assertOk();

        $this->assertDatabaseHas('attendance', [
            'live_class_id' => $futureSession->id,
            'student_id' => $pcsStudent->id,
            'status' => 'approved_leave',
        ]);

        // 20. Holiday / Cancellation + optional Sat/Sun makeup session blocks joining and avoids false completion
        $followingSat = $sat->copy()->addWeek();
        $cancelRes = $this->patchJson("/api/live-classes/{$futureSession->id}/status", [
            'status' => 'holiday',
            'cancellation_reason' => 'Public Holiday',
            'replacement_scheduled_at' => $followingSat->copy()->setTime(10, 0)->format('Y-m-d H:i:s'),
            'replacement_meeting_url' => 'https://meet.google.com/mkp-ses-001',
        ])->assertOk();
        $this->assertNotNull($cancelRes->json('replacement_session.id'));

        Sanctum::actingAs($pcsStudent);
        $this->postJson("/api/live-classes/{$futureSession->id}/join")->assertStatus(422);

        // 21. Trainer Leave + Course-Eligible Temporary Trainer Replacement (keeps original trainer intact)
        Sanctum::actingAs($arunTrainer);
        $tLeave = $this->postJson('/api/trainer-leaves', [
            'batch_id' => $batchId,
            'from_date' => now()->addDays(4)->toDateString(),
            'to_date' => now()->addDays(6)->toDateString(),
            'reason' => 'Technical conference travel',
        ])->assertCreated();
        $trainerLeaveId = $tLeave->json('trainer_leave.id');

        Sanctum::actingAs($superAdmin);
        $this->patchJson("/api/trainer-leaves/{$trainerLeaveId}/review", [
            'status' => 'approved',
        ])->assertOk();

        $makeupId = $cancelRes->json('replacement_session.id');
        $this->postJson('/api/trainer-replacements', [
            'batch_id' => $batchId,
            'live_class_id' => $makeupId,
            'original_trainer_id' => $arunTrainer->id,
            'replacement_trainer_id' => $divyaTrainer->id,
            'reason' => 'Covering conference travel',
        ])->assertCreated()
            ->assertJsonPath('replacement.replacement_trainer.id', $divyaTrainer->id);

        // Original permanent trainer remains intact on live class & batch, replacement_trainer_id set
        $this->assertDatabaseHas('live_classes', [
            'id' => $makeupId,
            'trainer_id' => $arunTrainer->id,
            'replacement_trainer_id' => $divyaTrainer->id,
        ]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'trainer.replaced']);
    }

    public function test_session_completion_certificate_qr_verification_and_feedback(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $arunTrainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $pcsStudent = User::where('email', 'pcsstudent@gmail.com')->firstOrFail();
        $category = CourseCategory::firstOrFail();
        $pcsCompany = Company::where('company_type', 'owner')->firstOrFail();

        Sanctum::actingAs($superAdmin);
        $courseRes = $this->postJson('/api/courses', [
            'title' => 'Certifiable Full-Stack Track',
            'description' => '1-day express certifiable bootcamp.',
            'category_id' => $category->id,
            'duration' => '1 Day',
            'total_days' => 1,
            'price' => 0,
            'skill_level' => 'beginner',
            'status' => 'published',
            'is_public' => true,
            'feedback_enabled' => true,
            'certificate_enabled' => true,
            'trainer_ids' => [$arunTrainer->id],
            'offered_company_ids' => [$pcsCompany->id],
            'daily_plan' => [
                ['day_number' => 1, 'title' => 'Core Architecture'],
            ],
        ])->assertCreated();

        $courseId = $courseRes->json('course.id');
        $lessonId = Lesson::where('course_id', $courseId)->firstOrFail()->id;

        $sat = Carbon::now('Asia/Kolkata')->next(Carbon::SATURDAY)->setTime(10, 0);
        $this->travelTo($sat);
        $pcsStudent->update(['course_id' => $courseId]);

        $batchRes = $this->postJson('/api/batches', [
            'course_id' => $courseId,
            'name' => 'Certifiable Batch 1',
            'batch_type' => 'single_company',
            'start_date' => $sat->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'trainer_ids' => [$arunTrainer->id],
            'student_ids' => [$pcsStudent->id],
        ])->assertCreated();
        $batchId = $batchRes->json('batch.id');

        $lcRes = $this->postJson('/api/live-classes', [
            'course_id' => $courseId,
            'batch_id' => $batchId,
            'lesson_id' => $lessonId,
            'trainer_id' => $arunTrainer->id,
            'title' => 'Day 1 Final Live Session',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/crt-live-001',
            'scheduled_at' => $sat->format('Y-m-d H:i:s'),
            'timezone' => 'Asia/Kolkata',
            'duration_minutes' => 60,
        ])->assertCreated();
        $liveClassId = $lcRes->json('live_class.id');

        // 22 & 23 & 24. Trainer submits Class Completion Update after class ends -> Super Admin confirms -> Certificate auto-issued
        $this->travelTo($sat->copy()->addMinutes(65));
        Sanctum::actingAs($arunTrainer);
        $updRes = $this->postJson("/api/live-classes/{$liveClassId}/complete-session", [
            'records' => [
                ['student_id' => $pcsStudent->id, 'status' => 'present'],
            ],
            'mark_topic_completed' => true,
            'topics_covered' => 'Core Architecture',
            'session_notes' => 'All concepts demonstrated.',
            'note_title' => 'Day 1 Summary Note',
            'note_content' => 'Core patterns recap.',
            'task_title' => 'Post-Class Challenge',
            'task_description' => 'Submit architecture diagram.',
        ])->assertOk();
        $updateId = $updRes->json('class_update.id');

        // Progress updates only after Super Admin confirms class update
        Sanctum::actingAs($superAdmin);
        $this->patchJson("/api/super-admin/class-updates/{$updateId}/confirm", [
            'action' => 'confirm',
            'mark_topic_completed' => true,
        ])
            ->assertOk()
            ->assertJsonPath('class_update.review_status', 'confirmed');

        $this->assertDatabaseHas('batch_notes', ['batch_id' => $batchId, 'title' => 'Day 1 Summary Note']);
        $this->assertDatabaseHas('daily_tasks', ['batch_id' => $batchId, 'title' => 'Post-Class Challenge']);
        $this->assertDatabaseHas('enrollments', ['user_id' => $pcsStudent->id, 'course_id' => $courseId, 'status' => 'completed']);

        $cert = Certificate::where('user_id', $pcsStudent->id)->where('course_id', $courseId)->firstOrFail();

        // 25. Public QR Certificate verification + PDF download
        $this->getJson("/api/public/certificates/verify/{$cert->certificate_number}")
            ->assertOk()
            ->assertJsonPath('valid', true)
            ->assertJsonPath('certificate.student_code', $pcsStudent->user_code);

        // Unreleased auto-generated certificate must be blocked from student PDF download until Super Admin sends/releases it.
        $this->assertFalse((bool) $cert->released_to_student);
        Sanctum::actingAs($pcsStudent);
        $this->get("/api/certificates/{$cert->id}/pdf")->assertStatus(403);

        Sanctum::actingAs($superAdmin);
        $this->postJson("/api/super-admin/certificates/{$cert->id}/send")
            ->assertOk()
            ->assertJsonPath('certificate.released_to_student', true);

        Sanctum::actingAs($pcsStudent);
        $this->get("/api/certificates/{$cert->id}/pdf")->assertOk();

        // 26. Post-completion Course Feedback requested automatically, Student submits once, duplicate rejected
        $this->assertDatabaseHas('course_feedback', ['course_id' => $courseId, 'student_id' => $pcsStudent->id]);

        $this->postJson('/api/course-feedback', [
            'course_id' => $courseId,
            'batch_id' => $batchId,
            'course_rating' => 5,
            'trainer_rating' => 5,
            'experience_rating' => 5,
            'comments' => 'Clear hands-on training and live walkthrough!',
        ])->assertCreated();

        $this->postJson('/api/course-feedback', [
            'course_id' => $courseId,
            'batch_id' => $batchId,
            'course_rating' => 4,
            'trainer_rating' => 4,
            'experience_rating' => 4,
        ])->assertStatus(422);

        // Super Admin Reports & Feedback Summaries
        Sanctum::actingAs($superAdmin);
        $this->getJson('/api/course-feedback')
            ->assertOk()
            ->assertJsonPath('averages.submitted_count', 1)
            ->assertJsonPath('averages.course_rating', 5);

        $this->getJson('/api/super-admin/reports')
            ->assertOk()
            ->assertJsonStructure([
                'company_breakdown',
                'enrollment_report',
                'batch_report',
                'attendance_breakdown',
                'task_stats',
                'leave_report',
                'replacement_report',
                'certificates_report',
                'email_delivery_stats',
                'certificates_issued',
                'active_batches',
            ]);
    }

    public function test_organization_trainer_request_to_qualified_assignment_and_schedule(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $abcCompany = Company::where('company_email', 'admin@abc.gmail.com')->firstOrFail();
        $abcOrg = User::where('email', 'org@abc.gmail.com')->firstOrFail();
        $arunTrainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $divyaTrainer = User::where('email', 'divyapcs@gmail.com')->firstOrFail();
        $category = CourseCategory::firstOrFail();

        // Super Admin publishes course with ONLY Arun qualified (Divya unqualified)
        Sanctum::actingAs($superAdmin);
        $courseRes = $this->postJson('/api/courses', [
            'title' => 'Microservices with Kubernetes',
            'course_code' => 'CRS-K8S-301',
            'description' => 'Distributed systems & container orchestration.',
            'category_id' => $category->id,
            'duration' => '4 Weeks',
            'total_days' => 12,
            'total_hours' => 36,
            'skill_level' => 'advanced',
            'status' => 'published',
            'is_public' => true,
            'trainer_ids' => [$arunTrainer->id],
            'offered_company_ids' => [$abcCompany->id],
        ])->assertCreated();
        $courseId = $courseRes->json('course.id');

        // Organizations cannot request trainers independently or manage offerings; Super Admin directly allocates qualified PCS trainers to Batches
        Sanctum::actingAs($abcOrg);
        $this->postJson('/api/organization/course-offerings', ['course_id' => $courseId])->assertNotFound();
        $this->postJson('/api/trainer-requests', ['course_id' => $courseId])->assertNotFound();

        Sanctum::actingAs($superAdmin);
        $sat = Carbon::now('Asia/Kolkata')->next(Carbon::SATURDAY)->setTime(10, 0);

        // Super Admin rejects unqualified trainer Divya (422) and accepts Arun
        $this->postJson('/api/batches', [
            'course_id' => $courseId,
            'name' => 'ABC K8S Weekend Cohort',
            'batch_type' => 'single_company',
            'owner_company_id' => $abcCompany->id,
            'start_date' => $sat->toDateString(),
            'end_date' => $sat->copy()->addDays(28)->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'start_time' => '10:00',
            'end_time' => '12:00',
            'timezone' => 'Asia/Kolkata',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/k8s-coh-001',
            'trainer_ids' => [$divyaTrainer->id],
        ])->assertStatus(422);

        $batchRes = $this->postJson('/api/batches', [
            'course_id' => $courseId,
            'name' => 'ABC K8S Weekend Cohort',
            'batch_type' => 'single_company',
            'owner_company_id' => $abcCompany->id,
            'start_date' => $sat->toDateString(),
            'end_date' => $sat->copy()->addDays(28)->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'start_time' => '14:00',
            'end_time' => '16:00',
            'timezone' => 'Asia/Kolkata',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/k8s-coh-001',
            'trainer_ids' => [$arunTrainer->id],
        ])->assertCreated();

        $batchId = $batchRes->json('batch.id');
        $this->assertDatabaseHas('batches', ['id' => $batchId, 'course_id' => $courseId, 'owner_company_id' => $abcCompany->id]);
        $this->assertDatabaseHas('live_classes', ['batch_id' => $batchId, 'trainer_id' => $arunTrainer->id]);

        // Trainer sees upcoming batch
        Sanctum::actingAs($arunTrainer);
        $this->getJson('/api/trainer/dashboard')
            ->assertOk()
            ->assertJsonFragment(['id' => $batchId]);
    }

    public function test_super_admin_institution_students_bulk_creation_and_batch_isolation(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $arunTrainer = User::where('email', 'arunpcs@gmail.com')->firstOrFail();
        $course = Course::where('slug', 'enterprise-laravel-react-architecture')->firstOrFail();
        $course->trainers()->syncWithoutDetaching([$arunTrainer->id => ['role_type' => 'lead', 'assigned_by' => $superAdmin->id]]);

        Sanctum::actingAs($superAdmin);

        // 1. Create College / Internship Institution
        $instRes = $this->postJson('/api/super-admin/institutions', [
            'name' => 'Anna University Winter Internship',
            'institution_type' => 'internship',
            'contact_person' => 'Dr. Selvam',
            'contact_email' => 'placement@au.edu',
            'city' => 'Chennai',
        ])->assertCreated()
            ->assertJsonPath('institution.institution_type', 'internship');

        $institutionId = $instRes->json('institution.id');
        $this->assertStringStartsWith('INS-', $instRes->json('institution.institution_code'));

        // 2. Bulk create Institution / Internship Students directly into a Batch (no Vendor ownership forced)
        $bulkRes = $this->postJson('/api/super-admin/students/bulk', [
            'institution_id' => $institutionId,
            'management_type' => 'institution',
            'course_id' => $course->id,
            'batch_name' => 'AU Internship Batch Dec-2026',
            'trainer_id' => $arunTrainer->id,
            'start_date' => now()->toDateString(),
            'end_date' => now()->addDays(45)->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'start_time' => '14:00',
            'end_time' => '16:00',
            'timezone' => 'Asia/Kolkata',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/xyz-abcd-efg',
            'students' => [
                ['name' => 'Kavya S', 'email' => 'kavya.au@edu.test'],
                ['name' => 'Vikram R', 'email' => 'vikram.au@edu.test'],
            ],
        ])->assertCreated()
            ->assertJsonPath('created_count', 2)
            ->assertJsonPath('institution.id', $institutionId);

        $batchId = $bulkRes->json('batch.id');
        $this->assertNotNull($batchId);

        $kavya = User::where('email', 'kavya.au@edu.test')->firstOrFail();
        $this->assertEquals('institution', $kavya->management_type);
        $this->assertEquals($institutionId, $kavya->institution_id);
        $this->assertStringStartsWith('STD-', $kavya->user_code);

        // Both students received credential + batch welcome emails
        Mail::assertSent(PlatformNotificationMail::class, fn (PlatformNotificationMail $m) => $m->hasTo('kavya.au@edu.test'));
        Mail::assertSent(PlatformNotificationMail::class, fn (PlatformNotificationMail $m) => $m->hasTo('vikram.au@edu.test'));

        // Enrollment is active in the created institution batch
        $this->assertDatabaseHas('enrollments', [
            'user_id' => $kavya->id,
            'course_id' => $course->id,
            'batch_id' => $batchId,
            'status' => 'active',
        ]);

        // Kavya can access her Student Dashboard & assigned batch course materials
        Sanctum::actingAs($kavya);
        $this->getJson('/api/student/dashboard')
            ->assertOk()
            ->assertJsonFragment(['id' => $course->id]);

        $this->getJson("/api/courses/{$course->id}")
            ->assertOk()
            ->assertJsonPath('has_full_access', true);
    }

    public function test_super_admin_can_create_institution_and_college_management_records(): void
    {
        Mail::fake();
        Storage::fake('public');
        Storage::fake('local');

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        Sanctum::actingAs($superAdmin);

        // 1. Institution with company_name, name, email, phone, gst_number, optional logo_image
        $instRes = $this->post('/api/super-admin/institutions', [
            'institution_type' => 'institution',
            'company_name' => 'Acme Tech Academy Pvt Ltd',
            'name' => 'Karthik Rajan',
            'contact_email' => 'karthik@acmetech.in',
            'phone' => '9840011223',
            'gst_number' => '33AABCU9603R1ZM',
            'logo_image' => UploadedFile::fake()->image('logo.png', 100, 100),
        ], ['Accept' => 'application/json'])
            ->assertCreated()
            ->assertJsonPath('institution.institution_type', 'institution')
            ->assertJsonPath('institution.company_name', 'Acme Tech Academy Pvt Ltd')
            ->assertJsonPath('institution.gst_number', '33AABCU9603R1ZM');

        $this->assertNotNull($instRes->json('institution.logo_url'));
        $instUserCode = $instRes->json('institution.user_code');
        $this->assertMatchesRegularExpression('/^INS-\d{4}-\d{4}$/', $instUserCode);

        $instPassword = null;
        Mail::assertSent(PlatformNotificationMail::class, function (PlatformNotificationMail $mail) use (&$instPassword, $instUserCode) {
            if (! $mail->hasTo('karthik@acmetech.in')) {
                return false;
            }
            $this->assertStringContainsString("User ID: {$instUserCode}", (string) $mail->highlightBox);
            if (preg_match('/Password:\s*(Acme@\d{4})/', (string) $mail->highlightBox, $m)) {
                $instPassword = $m[1];
                return true;
            }
            return false;
        });
        $this->assertNotNull($instPassword);

        // 2. College Management requires college work ID proof
        $this->post('/api/super-admin/institutions', [
            'institution_type' => 'college_management',
            'college_name' => 'Sri Krishna College of Engineering',
            'contact_person' => 'Dr. Meenakshi',
            'contact_email' => 'hod@skce.edu.in',
            'phone' => '9443055667',
        ], ['Accept' => 'application/json'])->assertStatus(422);

        $collegeRes = $this->post('/api/super-admin/institutions', [
            'institution_type' => 'college_management',
            'college_name' => 'Sri Krishna College of Engineering',
            'contact_person' => 'Dr. Meenakshi',
            'contact_email' => 'hod@skce.edu.in',
            'phone' => '9443055667',
            'id_proof' => UploadedFile::fake()->create('faculty-id.pdf', 120, 'application/pdf'),
        ], ['Accept' => 'application/json'])
            ->assertCreated()
            ->assertJsonPath('institution.institution_type', 'college_management')
            ->assertJsonPath('institution.college_name', 'Sri Krishna College of Engineering')
            ->assertJsonPath('institution.has_id_proof', true);

        $collegeId = $collegeRes->json('institution.id');
        $collegeUserCode = $collegeRes->json('institution.user_code');
        $this->assertMatchesRegularExpression('/^CLG-\d{4}-\d{4}$/', $collegeUserCode);

        $collegePassword = null;
        Mail::assertSent(PlatformNotificationMail::class, function (PlatformNotificationMail $mail) use (&$collegePassword, $collegeUserCode) {
            if (! $mail->hasTo('hod@skce.edu.in')) {
                return false;
            }
            $this->assertStringContainsString("User ID: {$collegeUserCode}", (string) $mail->highlightBox);
            if (preg_match('/Password:\s*(SriKrishna@\d{4})/', (string) $mail->highlightBox, $m)) {
                $collegePassword = $m[1];
                return true;
            }
            return false;
        });
        $this->assertNotNull($collegePassword);

        $this->getJson('/api/super-admin/institutions')
            ->assertOk()
            ->assertJsonFragment(['company_name' => 'Acme Tech Academy Pvt Ltd'])
            ->assertJsonFragment(['college_name' => 'Sri Krishna College of Engineering']);

        $this->get("/api/super-admin/institutions/{$collegeId}/id-proof")
            ->assertOk();

        // 3. Both accounts can sign in using their emailed User ID & proper Password
        $this->postJson('/api/auth/login', [
            'login_id' => $instUserCode,
            'role' => 'organization',
            'password' => $instPassword,
        ])->assertOk()->assertJsonPath('redirect_to', '/organization/dashboard');

        $this->postJson('/api/auth/login', [
            'login_id' => $collegeUserCode,
            'role' => 'organization',
            'password' => $collegePassword,
        ])->assertOk()->assertJsonPath('redirect_to', '/organization/dashboard');
    }

    public function test_super_admin_can_create_and_update_institution_with_pan_or_license_number(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        Sanctum::actingAs($superAdmin);

        // Create with PAN number (no GST)
        $panRes = $this->postJson('/api/super-admin/institutions', [
            'institution_type' => 'institution',
            'company_name' => 'SkillSpark Academy',
            'name' => 'Divya Bharathi',
            'contact_email' => 'divya@skillspark.in',
            'phone' => '9840077889',
            'registration_type' => 'pan',
            'pan_number' => 'aabcs1234f',
        ])
            ->assertCreated()
            ->assertJsonPath('institution.registration_type', 'pan')
            ->assertJsonPath('institution.pan_number', 'AABCS1234F')
            ->assertJsonPath('institution.gst_number', null);

        $panInstId = $panRes->json('institution.id');

        // Missing selected license_number returns 422
        $this->postJson('/api/super-admin/institutions', [
            'institution_type' => 'institution',
            'company_name' => 'Missing Id Org',
            'name' => 'Test User',
            'contact_email' => 'missing@org.in',
            'phone' => '9840000001',
            'registration_type' => 'license',
            'license_number' => '',
        ])->assertStatus(422)->assertJsonValidationErrors(['license_number']);

        // Update PAN institution to License number
        $this->postJson("/api/super-admin/institutions/{$panInstId}", [
            'registration_type' => 'license',
            'license_number' => 'tn/edu/2026/9012',
        ])
            ->assertOk()
            ->assertJsonPath('institution.registration_type', 'license')
            ->assertJsonPath('institution.license_number', 'TN/EDU/2026/9012')
            ->assertJsonPath('institution.pan_number', null)
            ->assertJsonPath('institution.gst_number', null);
    }

    public function test_super_admin_can_create_trainer_with_employment_type_resume_and_emailed_credentials(): void
    {
        Mail::fake();
        Storage::fake('local');

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        Sanctum::actingAs($superAdmin);

        $res = $this->post('/api/super-admin/users', [
            'role' => 'trainer',
            'name' => 'Prakash Raj',
            'email' => 'prakash.trainer@pcs.test',
            'phone' => '9840077889',
            'employment_type' => 'part_time',
            'expertise' => 'Python, Django, AWS',
            'resume' => UploadedFile::fake()->create('prakash-resume.pdf', 150, 'application/pdf'),
        ], ['Accept' => 'application/json'])
            ->assertCreated()
            ->assertJsonPath('user.employment_type', 'part_time')
            ->assertJsonPath('user.has_resume', true);

        $trainerId = $res->json('user.id');
        $trainerCode = $res->json('user.user_code');
        $this->assertMatchesRegularExpression('/^TRN-\d{4}-\d{5}$/', $trainerCode);

        // No email is sent until trainer is allocated
        Mail::assertNothingSent();

        // Resume endpoint works for Super Admin
        $this->get("/api/super-admin/users/{$trainerId}/resume")->assertOk();

        // Update trainer employment type via POST while pending
        $this->post("/api/super-admin/users/{$trainerId}", [
            'name' => 'Prakash Raj',
            'email' => 'prakash.trainer@pcs.test',
            'employment_type' => 'full_time',
            'expertise' => 'Python, Django, AWS, Docker',
        ], ['Accept' => 'application/json'])
            ->assertOk()
            ->assertJsonPath('user.employment_type', 'full_time');

        Mail::assertNothingSent();

        // Allocate as Trainer -> sends credential email and activates login
        $this->postJson("/api/super-admin/users/{$trainerId}/allocate-trainer")
            ->assertOk()
            ->assertJsonPath('email_delivery.sent', true)
            ->assertJsonPath('user.is_trainer_allocated', true);

        $trainerPassword = null;
        Mail::assertSent(PlatformNotificationMail::class, function (PlatformNotificationMail $mail) use (&$trainerPassword, $trainerCode) {
            if (! $mail->hasTo('prakash.trainer@pcs.test')) {
                return false;
            }
            $this->assertStringContainsString("Trainer ID: {$trainerCode}", (string) $mail->highlightBox);
            if (preg_match('/(?:Temporary )?Password:\s*(Prakash@\d{4})/', (string) $mail->highlightBox, $m)) {
                $trainerPassword = $m[1];
                return true;
            }
            return false;
        });
        $this->assertNotNull($trainerPassword);

        // Trainer can sign in with Trainer ID & proper Password
        $this->postJson('/api/auth/login', [
            'login_id' => $trainerCode,
            'role' => 'trainer',
            'password' => $trainerPassword,
        ])->assertOk();
    }

    public function test_super_admin_can_create_course_with_auto_course_code_and_bulk_daily_plan(): void
    {
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $category = CourseCategory::firstOrFail();

        Sanctum::actingAs($superAdmin);

        $res = $this->postJson('/api/courses', [
            'title' => 'Python, Deep Learning, LLMs & GenAI',
            'description' => 'End-to-end GenAI program.',
            'category_id' => $category->id,
            'total_days' => 3,
            'daily_plan' => [
                ['day_number' => 1, 'topic' => 'Python Foundations', 'subtopics_text' => 'Syntax, Variables', 'duration_minutes' => 60, 'notes_content' => 'Day 1 notes'],
                ['day_number' => 2, 'topic' => 'Neural Networks', 'subtopics_text' => 'Perceptron, Backprop', 'duration_minutes' => 90, 'notes_content' => 'Day 2 notes'],
                ['day_number' => 3, 'topic' => 'LLMs & Prompting', 'subtopics_text' => 'Transformers, RAG', 'duration_minutes' => 120, 'notes_content' => 'Day 3 notes'],
            ],
        ])->assertCreated()
            ->assertJsonPath('course.title', 'Python, Deep Learning, LLMs & GenAI')
            ->assertJsonPath('course.status', 'published')
            ->assertJsonPath('course.skill_level', 'intermediate');

        $courseCode = $res->json('course.course_code');
        $this->assertMatchesRegularExpression('/^CRS-PYTH-\d{3}$/', $courseCode);
        $this->assertCount(3, $res->json('course.modules.0.lessons'));

        $courseId = $res->json('course.id');
        $trainer = User::whereHas('role', fn ($q) => $q->where('name', Role::TRAINER))
            ->where('status', 'active')
            ->first();
        if (! $trainer) {
            $trainerRole = Role::where('name', Role::TRAINER)->firstOrFail();
            $company = Company::firstOrFail();
            $trainer = User::create([
                'company_id' => $company->id,
                'role_id' => $trainerRole->id,
                'user_code' => 'TRN-UNMAP-001',
                'name' => 'Fallback Eligible Trainer',
                'email' => 'fallback.trainer@example.com',
                'password' => bcrypt('Pass@12345'),
                'status' => 'active',
            ]);
        }

        // Courses created without explicit trainer_ids should allow active trainers in batch scheduling
        $instructorsRes = $this->getJson("/api/instructors?course_id={$courseId}")->assertOk();
        $this->assertContains($trainer->id, collect($instructorsRes->json('instructors'))->pluck('id')->all());

        $this->postJson('/api/batches', [
            'course_id' => $courseId,
            'name' => 'GenAI Weekend Batch Unmapped',
            'start_date' => '2026-06-06',
            'end_date' => '2026-06-28',
            'class_days' => ['Sat', 'Sun'],
            'trainer_ids' => [$trainer->id],
        ])->assertCreated()
            ->assertJsonPath('batch.batch_type', 'single_company');
    }

    public function test_category_based_course_grouping_and_category_curriculum_workflow(): void
    {
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        Sanctum::actingAs($superAdmin);

        // 1. Create Artificial Intelligence category
        $catRes = $this->postJson('/api/super-admin/categories', [
            'name' => 'Artificial Intelligence Demo',
            'description' => 'AI & ML engineering track',
        ])->assertCreated();
        $aiCategoryId = $catRes->json('category.id');

        // Empty category initially shows 0 modules and 0 days
        $emptyListRes = $this->getJson('/api/courses')->assertOk();
        $emptyGroup = collect($emptyListRes->json('category_groups'))->firstWhere('id', $aiCategoryId);
        $this->assertNotNull($emptyGroup);
        $this->assertSame(0, $emptyGroup['modules_count']);
        $this->assertSame(0, $emptyGroup['total_duration_days']);

        // 2. Create Python (3 Days), Deep Learning (5 Days), Machine Learning (10 Days)
        $pythonCourse = $this->postJson('/api/courses', [
            'title' => 'Python',
            'description' => 'Python fundamentals',
            'category_id' => $aiCategoryId,
            'total_days' => 3,
            'daily_plan' => [
                ['day_number' => 1, 'topic' => 'Introduction to Python', 'duration_minutes' => 45],
                ['day_number' => 2, 'topic' => 'Variables and Data Types', 'duration_minutes' => 60],
                ['day_number' => 3, 'topic' => 'Operators', 'duration_minutes' => 50],
            ],
        ])->assertCreated()->json('course');

        $dlCourse = $this->postJson('/api/courses', [
            'title' => 'Deep Learning',
            'description' => 'Neural network fundamentals',
            'category_id' => $aiCategoryId,
            'total_days' => 5,
            'daily_plan' => [
                ['day_number' => 1, 'topic' => 'Introduction to Deep Learning', 'duration_minutes' => 50],
                ['day_number' => 2, 'topic' => 'Neural Networks', 'duration_minutes' => 70],
                ['day_number' => 3, 'topic' => 'Training Models', 'duration_minutes' => 80],
            ],
        ])->assertCreated()->json('course');

        $mlCourse = $this->postJson('/api/courses', [
            'title' => 'Machine Learning',
            'description' => 'ML algorithms and pipelines',
            'category_id' => $aiCategoryId,
            'total_days' => 10,
            'daily_plan' => [
                ['day_number' => 1, 'topic' => 'Introduction to Machine Learning', 'duration_minutes' => 45],
                ['day_number' => 2, 'topic' => 'Supervised Learning', 'duration_minutes' => 60],
                ['day_number' => 3, 'topic' => 'Unsupervised Learning', 'duration_minutes' => 60],
            ],
        ])->assertCreated()->json('course');

        // 3. Verify Category grouping on /api/courses: 3 Modules, 18 Days
        $listRes = $this->getJson('/api/courses')->assertOk();
        $aiGroup = collect($listRes->json('category_groups'))->firstWhere('id', $aiCategoryId);
        $this->assertNotNull($aiGroup);
        $this->assertSame(3, $aiGroup['modules_count']);
        $this->assertSame(18, $aiGroup['total_duration_days']);
        $this->assertCount(3, $aiGroup['courses']);

        // 4. Verify Category Curriculum endpoint shows 3 isolated Modules
        $currRes = $this->getJson("/api/categories/{$aiCategoryId}")
            ->assertOk()
            ->assertJsonPath('category.name', 'Artificial Intelligence Demo')
            ->assertJsonPath('modules_count', 3)
            ->assertJsonPath('total_duration_days', 18);

        $modules = $currRes->json('modules');
        $this->assertSame(1, $modules[0]['module_number']);
        $this->assertSame('Python', $modules[0]['title']);
        $this->assertSame(
            ['Introduction to Python', 'Variables and Data Types', 'Operators'],
            array_column($modules[0]['lessons'], 'title')
        );

        $this->assertSame(2, $modules[1]['module_number']);
        $this->assertSame('Deep Learning', $modules[1]['title']);
        $this->assertSame(
            ['Introduction to Deep Learning', 'Neural Networks', 'Training Models'],
            array_column($modules[1]['lessons'], 'title')
        );

        $this->assertSame(3, $modules[2]['module_number']);
        $this->assertSame('Machine Learning', $modules[2]['title']);
        $this->assertSame(
            ['Introduction to Machine Learning', 'Supervised Learning', 'Unsupervised Learning'],
            array_column($modules[2]['lessons'], 'title')
        );

        // 5. Add a lesson strictly to Python (Module 1)
        $newLessonRes = $this->postJson("/api/courses/{$pythonCourse['id']}/lessons", [
            'day_number' => 4,
            'title' => 'Functions & Modules in Python',
            'lesson_type' => 'notes',
            'notes_content' => 'Defining reusable Python functions.',
            'duration_minutes' => 55,
        ])->assertCreated();
        $newLessonId = $newLessonRes->json('lesson.id');

        $afterAdd = $this->getJson("/api/categories/{$aiCategoryId}")->assertOk()->json('modules');
        $this->assertCount(4, $afterAdd[0]['lessons']);
        $this->assertSame('Functions & Modules in Python', $afterAdd[0]['lessons'][3]['title']);
        $this->assertCount(3, $afterAdd[1]['lessons']); // Deep Learning untouched
        $this->assertCount(3, $afterAdd[2]['lessons']); // Machine Learning untouched

        // 6. Edit the added lesson and verify only that record updates
        $this->postJson("/api/lessons/{$newLessonId}", [
            'title' => 'Functions, Scope & Modules in Python',
            'duration_minutes' => 65,
        ])->assertOk()
            ->assertJsonPath('lesson.title', 'Functions, Scope & Modules in Python')
            ->assertJsonPath('lesson.duration_minutes', 65);

        $afterEdit = $this->getJson("/api/categories/{$aiCategoryId}")->assertOk()->json('modules');
        $this->assertSame('Functions, Scope & Modules in Python', $afterEdit[0]['lessons'][3]['title']);
        $this->assertSame(65, $afterEdit[0]['lessons'][3]['duration_minutes']);

        // 7. Delete only that lesson
        $this->deleteJson("/api/lessons/{$newLessonId}")->assertOk();
        $afterDelete = $this->getJson("/api/categories/{$aiCategoryId}")->assertOk()->json('modules');
        $this->assertCount(3, $afterDelete[0]['lessons']);

        // 8. Add a 4th course under Artificial Intelligence and verify automatic count & duration updates
        $this->postJson('/api/courses', [
            'title' => 'LLMs & GenAI',
            'description' => 'Large language models',
            'category_id' => $aiCategoryId,
            'total_days' => 4,
        ])->assertCreated();

        $updatedGroup = collect($this->getJson('/api/courses')->assertOk()->json('category_groups'))
            ->firstWhere('id', $aiCategoryId);
        $this->assertSame(4, $updatedGroup['modules_count']);
        $this->assertSame(22, $updatedGroup['total_duration_days']);

        $this->getJson("/api/categories/{$aiCategoryId}")
            ->assertOk()
            ->assertJsonPath('modules_count', 4)
            ->assertJsonPath('total_duration_days', 22);

        // 9. Creating a batch by category enrolls selected student across all courses in that category
        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();
        $company = Company::firstOrFail();
        $pythonCourse = Course::where('category_id', $aiCategoryId)->firstOrFail();
        $catStudent = User::create([
            'company_id' => $company->id,
            'role_id' => $studentRole->id,
            'user_code' => 'STD-CAT-001',
            'name' => 'Category Cohort Student',
            'email' => 'catstudent@example.com',
            'course_id' => $pythonCourse->id,
            'password' => bcrypt('Pass@12345'),
            'status' => 'active',
        ]);

        $eligRes = $this->getJson("/api/batches/eligible-students?category_id={$aiCategoryId}")->assertOk();
        $this->assertContains($catStudent->id, collect($eligRes->json('students'))->pluck('id')->all());

        $catBatchRes = $this->postJson('/api/batches', [
            'category_id' => $aiCategoryId,
            'name' => 'AI Full Category Batch',
            'start_date' => '2026-12-07',
            'class_days' => ['Mon', 'Wed', 'Fri'],
            'student_ids' => [$catStudent->id],
        ])->assertCreated();

        $catBatchId = $catBatchRes->json('batch.id');
        $this->assertSame(4, Enrollment::where('user_id', $catStudent->id)->where('batch_id', $catBatchId)->count());
        $this->getJson("/api/batches/{$catBatchId}")->assertOk()->assertJsonCount(1, 'enrollments');

        // 10. Verify Trainer & Student see ALL 4 category courses, sequential locks, green ticks, and auto chat summary
        $trainer = User::whereHas('role', fn ($q) => $q->where('name', Role::TRAINER))->firstOrFail();
        $absentStudent = User::create([
            'company_id' => $company->id,
            'role_id' => $studentRole->id,
            'user_code' => 'STD-CAT-ABS',
            'name' => 'Absent Cohort Student',
            'email' => 'catabsent@example.com',
            'course_id' => $pythonCourse->id,
            'password' => bcrypt('Pass@12345'),
            'status' => 'active',
        ]);
        $this->postJson("/api/batches/{$catBatchId}/students/bulk", [
            'student_ids' => [$absentStudent->id],
        ])->assertCreated();

        $this->postJson("/api/batches/{$catBatchId}/trainers", [
            'trainer_ids' => [$trainer->id],
        ])->assertOk();

        // Trainer sees all 4 courses in dashboard & category curriculum
        Sanctum::actingAs($trainer);
        $trainerDash = $this->getJson('/api/trainer/dashboard')->assertOk();
        $trainerGroup = collect($trainerDash->json('category_groups'))->firstWhere('id', $aiCategoryId);
        $this->assertNotNull($trainerGroup);
        $this->assertSame(4, $trainerGroup['courses_count']);

        // Student sees all 4 courses, sequential locking across modules (Day 1 open, later lessons locked)
        Sanctum::actingAs($catStudent);
        $studentDash = $this->getJson('/api/student/dashboard')->assertOk();
        $studentGroup = collect($studentDash->json('category_groups'))->firstWhere('id', $aiCategoryId);
        $this->assertNotNull($studentGroup);
        $this->assertSame(4, $studentGroup['courses_count']);

        $catModules = $this->getJson("/api/categories/{$aiCategoryId}")->assertOk()->json('modules');
        $this->assertFalse((bool) $catModules[0]['lessons'][0]['locked']); // Module 1 Day 1 open
        $this->assertTrue((bool) $catModules[0]['lessons'][1]['locked']);  // Module 1 Day 2 locked
        $this->assertTrue((bool) $catModules[1]['lessons'][0]['locked']);  // Module 2 Day 1 locked

        // Super Admin schedules Day 1 session; Trainer submits attendance (catStudent present, absentStudent absent); Super Admin confirms
        $day1LessonId = $catModules[0]['lessons'][0]['id'];
        Sanctum::actingAs($superAdmin);
        $lc = $this->postJson('/api/live-classes', [
            'course_id' => $pythonCourse->id,
            'batch_id' => $catBatchId,
            'lesson_id' => $day1LessonId,
            'trainer_id' => $trainer->id,
            'title' => 'AI Day 1 Live Session',
            'platform' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/ai-cat-day1',
            'scheduled_at' => '2026-12-07 10:00:00',
            'duration_minutes' => 60,
        ])->assertCreated()->json('live_class');

        Sanctum::actingAs($trainer);
        $updateId = $this->postJson("/api/live-classes/{$lc['id']}/class-update", [
            'topic_covered' => 'Introduction to Python',
            'class_summary' => 'Covered Python setup, syntax, and variables.',
            'completion_status' => 'completed',
            'records' => [
                ['student_id' => $catStudent->id, 'status' => 'present'],
                ['student_id' => $absentStudent->id, 'status' => 'absent'],
            ],
        ])->assertOk()->json('class_update.id');

        Sanctum::actingAs($superAdmin);
        $this->patchJson("/api/super-admin/class-updates/{$updateId}/confirm", [
            'action' => 'confirm',
            'mark_topic_completed' => true,
        ])->assertOk();

        // Attending student gets green tick (is_completed) & Day 2 unlocks; absent student stays incomplete; Trainer gets green tick
        Sanctum::actingAs($catStudent);
        $afterStudent = $this->getJson("/api/batches/{$catBatchId}")->assertOk()->json('category_curriculum.modules');
        $this->assertTrue((bool) $afterStudent[0]['lessons'][0]['is_completed']);
        $this->assertFalse((bool) $afterStudent[0]['lessons'][1]['locked']);

        Sanctum::actingAs($absentStudent);
        $afterAbsent = $this->getJson("/api/categories/{$aiCategoryId}")->assertOk()->json('modules');
        $this->assertFalse((bool) $afterAbsent[0]['lessons'][0]['is_completed']);

        Sanctum::actingAs($trainer);
        $afterTrainer = $this->getJson("/api/batches/{$catBatchId}")->assertOk()->json('category_curriculum.modules');
        $this->assertTrue((bool) $afterTrainer[0]['lessons'][0]['is_completed']);

        // Auto summary document shared in Batch Group Chat
        $discussion = CourseDiscussion::where('batch_id', $catBatchId)->firstOrFail();
        $this->assertGreaterThanOrEqual(1, $discussion->messages()->whereNotNull('attachment_path')->count());

        // Live classes include Category, Module, Day & Topics + Batch Notes
        Sanctum::actingAs($catStudent);
        $liveRes = $this->getJson('/api/live-classes')->assertOk();
        $sessionItem = collect($liveRes->json('live_classes'))->firstWhere('id', $lc['id']);
        $this->assertSame('Artificial Intelligence Demo', $sessionItem['category_name']);
        $this->assertSame('Python', $sessionItem['current_module_title']);
        $this->assertSame(1, $sessionItem['current_day_number']);
        $this->assertNotEmpty($sessionItem['batch_notes']);

        // Discussions: Batch room returns participants; only Trainer can create Polls; Student can vote
        $this->postJson("/api/discussions/{$discussion->id}/messages", [
            'message_type' => 'poll',
            'poll_question' => 'Did you understand Python variables?',
            'poll_options' => ['Yes, crystal clear', 'Need more examples'],
        ])->assertForbidden();

        Sanctum::actingAs($trainer);
        $pollMsg = $this->postJson("/api/discussions/{$discussion->id}/messages", [
            'message_type' => 'poll',
            'poll_question' => 'Did you understand Python variables?',
            'poll_options' => ['Yes, crystal clear', 'Need more examples'],
            'day_number' => 1,
            'topic' => 'Introduction to Python',
        ])->assertCreated()->json('message');
        $this->assertSame('Did you understand Python variables?', $pollMsg['poll']['question']);

        Sanctum::actingAs($catStudent);
        $voted = $this->postJson("/api/discussion-messages/{$pollMsg['id']}/vote", [
            'option_id' => 'opt_1',
        ])->assertOk()->json('message');
        $this->assertSame(1, $voted['poll']['total_votes']);
        $this->assertSame('opt_1', $voted['poll']['my_vote_option_id']);

        // Students see assigned Trainer Name + ID only (no peer students or trainer PII); Super Admin retains full roster visibility
        $studentRoomMessages = $this->getJson("/api/discussions/{$discussion->id}/messages")->assertOk();
        $this->assertCount(0, $studentRoomMessages->json('participants.students'));
        $studentTrainers = $studentRoomMessages->json('participants.trainers');
        $this->assertCount(1, $studentTrainers);
        $this->assertArrayHasKey('id', $studentTrainers[0]);
        $this->assertArrayHasKey('name', $studentTrainers[0]);
        $this->assertArrayHasKey('user_code', $studentTrainers[0]);
        $this->assertArrayNotHasKey('email', $studentTrainers[0]);
        $this->assertArrayNotHasKey('phone', $studentTrainers[0]);

        Sanctum::actingAs($superAdmin);
        $roomMessages = $this->getJson("/api/discussions/{$discussion->id}/messages")->assertOk();
        $this->assertGreaterThanOrEqual(2, count($roomMessages->json('participants.students')));
    }
}
