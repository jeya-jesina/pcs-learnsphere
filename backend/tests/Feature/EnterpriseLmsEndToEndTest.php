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

    public function test_vendor_trainer_student_provisioning_id_only_login_and_email_retry(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();

        Sanctum::actingAs($superAdmin);

        // 1 & 2. Super Admin creates Vendor -> automatically active & credential email queued/sent synchronously
        $vendorRes = $this->postJson('/api/super-admin/companies', [
            'company_name' => 'Apex Global Tech',
            'company_email' => 'ops@apexglobal.test',
            'contact_person' => 'Karthik Raj',
            'phone' => '+91 98400 12345',
            'address' => 'Anna Salai, Chennai',
        ])->assertCreated()
            ->assertJsonPath('company.status', 'active')
            ->assertJsonPath('email_delivery.sent', true);

        $vendorIdCode = $vendorRes->json('company.vendor_code');
        $vendorCompanyId = $vendorRes->json('company.id');
        $vendorAdmin = User::findOrFail($vendorRes->json('vendor_admin.id'));

        $this->assertStringStartsWith('VND-', $vendorIdCode);
        $this->assertTrue((bool) $vendorAdmin->must_change_password);
        Mail::assertSent(PlatformNotificationMail::class, fn (PlatformNotificationMail $m) => $m->hasTo('ops@apexglobal.test'));

        $vendorEmailLog = EmailLog::where('recipient_user_id', $vendorAdmin->id)->latest()->firstOrFail();
        $this->assertSame('sent', $vendorEmailLog->status);
        $this->assertStringNotContainsString($vendorAdmin->password, json_encode($vendorEmailLog->payload));

        // 3. Extract temp password via EmailLog resend (also verifies failed email retry flow safely rotating password)
        $vendorEmailLog->update(['status' => 'failed', 'error_message' => 'Simulated SMTP timeout']);

        $capturedTempPassword = null;
        Mail::assertNothingQueued();

        // Resend rotates temp password cleanly without reusing old plaintext
        $oldHash = $vendorAdmin->fresh()->password;
        $this->postJson("/api/super-admin/email-logs/{$vendorEmailLog->id}/resend")
            ->assertOk()
            ->assertJsonPath('email_delivery.sent', true)
            ->assertJsonPath('email_delivery.status', 'sent');

        $this->assertNotEquals($oldHash, $vendorAdmin->fresh()->password);

        // Set a known password directly for login assertion & check forced password change behavior
        Mail::sent(PlatformNotificationMail::class, function (PlatformNotificationMail $mail) use (&$capturedTempPassword) {
            if ($mail->hasTo('ops@apexglobal.test') && preg_match('/Temporary Password:\s*(\S+)/', (string) $mail->highlightBox, $m)) {
                $capturedTempPassword = $m[1];
            }
            return true;
        });
        $this->assertNotEmpty($capturedTempPassword);

        // Vendor CANNOT log in by email
        $this->postJson('/api/auth/login', [
            'login_id' => 'ops@apexglobal.test',
            'role' => 'vendor',
            'password' => $capturedTempPassword,
        ])->assertStatus(422);

        // Vendor CAN log in by Vendor ID
        $vendorLogin = $this->postJson('/api/auth/login', [
            'login_id' => $vendorIdCode,
            'role' => 'vendor',
            'password' => $capturedTempPassword,
        ])->assertOk()
            ->assertJsonPath('user.role', 'vendor')
            ->assertJsonPath('user.must_change_password', true);

        // Direct profile/password change endpoint is blocked for Vendor, Trainer, Student; first-login uses /setup-first-password
        Sanctum::actingAs($vendorAdmin->fresh());
        $this->putJson('/api/auth/password', [
            'current_password' => $capturedTempPassword,
            'password' => 'VendorStrong@2026',
            'password_confirmation' => 'VendorStrong@2026',
        ])->assertForbidden();

        $this->postJson('/api/auth/setup-first-password', [
            'current_password' => $capturedTempPassword,
            'password' => 'VendorStrong@2026',
            'password_confirmation' => 'VendorStrong@2026',
        ])->assertOk();
        $this->assertFalse((bool) $vendorAdmin->fresh()->must_change_password);

        // 4. Vendor CANNOT create Trainers (403); ONLY Super Admin creates Trainers (TRN-)
        $course = Course::firstOrFail();
        $this->postJson('/api/vendor/users', [
            'name' => 'Blocked Vendor Trainer',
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
            ->assertJsonPath('email_delivery.sent', true);

        $trainerCode = $trainerRes->json('user.user_code');
        $this->assertStringStartsWith('TRN-', $trainerCode);

        Sanctum::actingAs($vendorAdmin->fresh());
        $studentRes = $this->postJson('/api/vendor/users', [
            'name' => 'Surya Narayanan',
            'college_name' => 'Anna University, Chennai',
            'email' => 'surya.student@apexglobal.test',
            'phone' => '+91 98400 55112',
            'degree' => 'B.E. Computer Science',
            'course_id' => $course->id,
            'purpose_of_joining' => 'Internship',
            'role' => 'student',
        ])->assertCreated()
            ->assertJsonPath('email_delivery.sent', true);

        $studentCode = $studentRes->json('user.user_code');
        $this->assertStringStartsWith('STD-', $studentCode);

        // Extract Trainer & Student temp passwords from faked Mailables
        $trainerPass = null;
        $studentPass = null;
        Mail::sent(PlatformNotificationMail::class, function (PlatformNotificationMail $mail) use (&$trainerPass, &$studentPass) {
            if ($mail->hasTo('meera.trainer@pcs.test') && preg_match('/Temporary Password:\s*(\S+)/', (string) $mail->highlightBox, $m)) {
                $trainerPass = $m[1];
            }
            if ($mail->hasTo('surya.student@apexglobal.test') && preg_match('/Temporary Password:\s*(\S+)/', (string) $mail->highlightBox, $m)) {
                $studentPass = $m[1];
            }
            return true;
        });

        // 5. Trainer & Student email login rejected, ID login succeeds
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
            ->assertJsonPath('user.must_change_password', true);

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
            ->assertJsonPath('user.must_change_password', true);

        $this->assertSame($vendorCompanyId, User::where('user_code', $studentCode)->value('company_id'));
    }

    public function test_super_admin_only_courses_no_subscriptions_or_payments_and_no_self_enrollment(): void
    {
        Mail::fake();
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $abcVendor = User::where('email', 'vendor@abc.gmail.com')->firstOrFail();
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

        Sanctum::actingAs($abcVendor);
        $this->getJson('/api/vendor/subscriptions')->assertNotFound();
        $this->postJson('/api/vendor/subscriptions/checkout', ['subscription_plan_id' => 1])->assertNotFound();
        $this->getJson('/api/vendor/payments')->assertNotFound();

        Sanctum::actingAs($abcStudent);
        $this->getJson('/api/payments')->assertNotFound();
        $this->postJson('/api/payments/course-order', ['course_id' => $pcsCourse->id])->assertNotFound();
        $this->postJson('/api/payments/course-verify', ['payment_id' => 'FAKE'])->assertNotFound();
        $this->postJson("/api/courses/{$pcsCourse->id}/enroll")->assertNotFound();

        // 2. Only Super Admin can create, edit, delete courses or add modules/lessons (Vendors & Trainers get 403)
        foreach ([$abcVendor, $arunTrainer, $abcStudent] as $nonAdmin) {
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

        // 3. Vendor is blocked from creating Trainers, and can provision multiple Students cleanly with dynamic course_id
        Sanctum::actingAs($abcVendor);
        $this->postJson('/api/vendor/users', [
            'name' => 'Blocked Trainer 1',
            'email' => 'ut1@abc.gmail.com',
            'role' => 'trainer',
        ])->assertForbidden();
        $this->postJson('/api/vendor/users', [
            'name' => 'Unlimited Student 1',
            'college_name' => 'PSG College of Technology',
            'email' => 'us1@abc.gmail.com',
            'phone' => '+91 98400 66111',
            'degree' => 'B.Tech IT',
            'course_id' => $pcsCourse->id,
            'purpose_of_joining' => 'Internship',
            'role' => 'student',
        ])->assertCreated();
        $this->postJson('/api/vendor/users', [
            'name' => 'Unlimited Student 2',
            'college_name' => 'NIT Trichy',
            'email' => 'us2@abc.gmail.com',
            'phone' => '+91 98400 66222',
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

        Sanctum::actingAs($abcVendor);
        $vDash = $this->getJson('/api/vendor/dashboard')->assertOk();
        $this->assertArrayNotHasKey('total_payments', $vDash->json('stats'));
        $this->assertNotEmpty($vDash->json('available_courses'));
    }

    public function test_course_daily_plan_company_catalog_scoping_and_trainer_allocation(): void
    {
        Mail::fake();
        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $category = CourseCategory::firstOrFail();
        $abcCompany = Company::where('company_email', 'admin@abc.gmail.com')->firstOrFail();
        $xyzCompany = Company::where('company_email', 'admin@xyz.gmail.com')->firstOrFail();
        $abcVendor = User::where('email', 'vendor@abc.gmail.com')->firstOrFail();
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
            'name' => 'Invalid Weekday Batch',
            'batch_type' => 'single_company',
            'owner_company_id' => $abcCompany->id,
            'start_date' => now()->addDays(2)->toDateString(),
            'class_days' => ['Mon', 'Wed'],
            'trainer_ids' => [$arunTrainer->id],
            'student_ids' => [$abcStudent->id],
        ])->assertStatus(422);

        $sat = Carbon::now('Asia/Kolkata')->next(Carbon::SATURDAY)->setTime(10, 0);
        $abcStudent->update(['course_id' => $courseId]);

        $batchRes = $this->postJson('/api/batches', [
            'course_id' => $courseId,
            'name' => 'ABC Security Cohort 1',
            'batch_type' => 'single_company',
            'owner_company_id' => $abcCompany->id,
            'start_date' => $sat->toDateString(),
            'class_days' => ['Sat', 'Sun'],
            'start_time' => '10:00',
            'end_time' => '12:00',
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
        $abcVendor = User::where('email', 'vendor@abc.gmail.com')->firstOrFail();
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
            'start_time' => '10:00',
            'end_time' => '12:00',
            'timezone' => 'Asia/Kolkata',
            'trainer_ids' => [$arunTrainer->id],
            'student_ids' => [$abcStudent->id, $xyzStudent->id],
        ])->assertCreated();

        $batchId = $batchRes->json('batch.id');

        // Trainer privacy check: sees ONLY Student Name & User ID (NOT email or phone)
        Sanctum::actingAs($arunTrainer);
        $trBatchDetail = $this->getJson("/api/batches/{$batchId}")->assertOk();
        $firstEnrollment = collect($trBatchDetail->json('enrollments'))->first();
        $this->assertNotNull($firstEnrollment['user']['user_code']);
        $this->assertNotNull($firstEnrollment['user']['name']);
        $this->assertArrayNotHasKey('email', $firstEnrollment['user']);
        $this->assertArrayNotHasKey('phone', $firstEnrollment['user']);

        // ABC Vendor can view Batch details, and sees ABC students (tenant-safe isolation check)
        Sanctum::actingAs($abcVendor);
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

        // 22 & 23 & 24. Trainer submits Class Completion Update -> Super Admin confirms -> Certificate auto-issued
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

    public function test_vendor_trainer_request_to_qualified_assignment_and_schedule(): void
    {
        Mail::fake();

        $superAdmin = User::where('email', 'jesipcs@gmail.com')->firstOrFail();
        $abcCompany = Company::where('company_email', 'admin@abc.gmail.com')->firstOrFail();
        $abcVendor = User::where('email', 'vendor@abc.gmail.com')->firstOrFail();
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

        // Vendors cannot request trainers independently or manage offerings; Super Admin directly allocates qualified PCS trainers to Batches
        Sanctum::actingAs($abcVendor);
        $this->postJson('/api/vendor/course-offerings', ['course_id' => $courseId])->assertNotFound();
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
            'start_time' => '10:00',
            'end_time' => '12:00',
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
            'start_time' => '10:00',
            'end_time' => '12:00',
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
}
