<?php

namespace Database\Seeders;

use App\Models\Assignment;
use App\Models\AssignmentSubmission;
use App\Models\Attendance;
use App\Models\AuditLog;
use App\Models\Batch;
use App\Models\BatchNote;
use App\Models\Certificate;
use App\Models\ClassCompletionUpdate;
use App\Models\Company;
use App\Models\CompanyCourseOffering;
use App\Models\Course;
use App\Models\CourseDiscussion;
use App\Models\CourseFeedback;
use App\Models\CourseTrainer;
use App\Models\DailyTask;
use App\Models\DailyTaskSubmission;
use App\Models\DiscussionMessage;
use App\Models\EmailLog;
use App\Models\Enrollment;
use App\Models\Institution;
use App\Models\Lesson;
use App\Models\LessonProgress;
use App\Models\LiveClass;
use App\Models\Notification;
use App\Models\OrganizationSubscription;
use App\Models\Payment;
use App\Models\Quiz;
use App\Models\QuizAttempt;
use App\Models\QuizQuestion;
use App\Models\Role;
use App\Models\ScheduleChangeLog;
use App\Models\StudentLeave;
use App\Models\StudentReallocationRequest;
use App\Models\SubscriptionPlan;
use App\Models\TrainerAssignment;
use App\Models\TrainerAvailability;
use App\Models\TrainerLeave;
use App\Models\TrainerReplacement;
use App\Models\TrainerRequest;
use App\Models\User;
use App\Services\CertificateService;
use App\Services\CodeGeneratorService;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class PlatformRichDataSeeder extends Seeder
{
    public function run(): void
    {
        $pcs = Company::where('company_type', 'owner')->firstOrFail();
        $superAdmin = User::whereHas('role', fn ($q) => $q->where('name', Role::SUPER_ADMIN))->orderBy('id')->firstOrFail();
        $studentRole = Role::where('name', Role::STUDENT)->firstOrFail();
        $trainerRole = Role::where('name', Role::TRAINER)->firstOrFail();

        $zoho = Company::find(11);
        $jpc = Company::find(12);
        $techNova = Company::find(13);

        $orgCompanies = collect([$zoho, $jpc, $techNova])->filter()->values();
        $allCourseIds = Course::orderBy('id')->pluck('id');

        // 1. Ensure all active organizations have offerings across all 9 courses
        foreach ($orgCompanies as $company) {
            foreach ($allCourseIds as $courseId) {
                CompanyCourseOffering::updateOrCreate(
                    ['company_id' => $company->id, 'course_id' => $courseId],
                    [
                        'custom_fee' => 0,
                        'schedule_summary' => 'Weekday / Weekend Flexible Cohort (IST)',
                        'requires_approval' => true,
                        'is_enabled' => true,
                        'max_seats' => 60,
                        'starts_at' => now()->subDays(15)->toDateString(),
                        'ends_at' => now()->addDays(75)->toDateString(),
                    ]
                );
            }
        }

        // 2. Ensure Institutions & Colleges table has rich entries for both Institution and College Management tabs
        $techNovaInst = $techNova
            ? Institution::updateOrCreate(
                ['institution_code' => 'INS-2026-6180'],
                [
                    'company_id' => $techNova->id,
                    'name' => 'TechNova IT Academy',
                    'company_name' => 'TechNova IT Academy',
                    'institution_type' => 'institution',
                    'contact_person' => 'Praveen Rajasekaran',
                    'contact_email' => 'admin@technovait.in',
                    'phone' => '+91 98400 77889',
                    'registration_type' => 'gst',
                    'gst_number' => '33AABCT9021D1Z8',
                    'city' => 'Coimbatore',
                    'notes' => 'Corporate & academic upskilling partner focusing on full-stack and AI engineering.',
                    'status' => 'active',
                    'created_by' => $superAdmin->id,
                ]
            )
            : null;

        Institution::updateOrCreate(
            ['institution_code' => 'INS-2026-7340'],
            [
                'company_id' => $jpc?->id ?? $pcs->id,
                'name' => 'Sri Venkateswara College of Engineering',
                'company_name' => 'Sri Venkateswara Educational Trust',
                'institution_type' => 'college_management',
                'contact_person' => 'Dr. S. Subramanian',
                'contact_email' => 'placement@svce.ac.in',
                'phone' => '+91 94440 55120',
                'registration_type' => 'pan',
                'pan_number' => 'AAATV4821K',
                'college_name' => 'Sri Venkateswara College of Engineering, Sriperumbudur',
                'city' => 'Chennai',
                'notes' => 'Campus placement readiness and semester project mentorship partnership.',
                'status' => 'active',
                'created_by' => $superAdmin->id,
            ]
        );

        // 3. Seed realistic students for TechNova (#13) so TechNova Organization pages are fully populated
        $passwordHash = Hash::make('Password@123');
        $techNovaStudents = [];
        if ($techNova) {
            $studentSpecs = [
                [
                    'email' => 'anitha.technova@technovait.in',
                    'name' => 'Anitha Baskaran',
                    'phone' => '+91 98422 41001',
                    'college_name' => 'Anna University Regional Campus, Coimbatore',
                    'degree' => 'B.E. Electronics & Communication',
                    'purpose_of_joining' => 'Course',
                    'job_title' => 'Junior Backend Trainee',
                ],
                [
                    'email' => 'sanjay.technova@technovait.in',
                    'name' => 'Sanjay Kumar M',
                    'phone' => '+91 98422 41002',
                    'college_name' => 'PSG College of Technology',
                    'degree' => 'B.Tech Information Technology',
                    'purpose_of_joining' => 'Internship',
                    'job_title' => 'Full-Stack Intern',
                ],
                [
                    'email' => 'lavanya.technova@technovait.in',
                    'name' => 'Lavanya Devi R',
                    'phone' => '+91 98422 41003',
                    'college_name' => 'Bharathiar University',
                    'degree' => 'MCA',
                    'purpose_of_joining' => 'Project',
                    'job_title' => 'AI/ML Project Trainee',
                ],
            ];

            foreach ($studentSpecs as $spec) {
                $existing = User::where('email', $spec['email'])->first();
                $techNovaStudents[] = User::updateOrCreate(
                    ['email' => $spec['email']],
                    [
                        'user_code' => $existing?->user_code ?: CodeGeneratorService::studentCode(),
                        'company_id' => $techNova->id,
                        'institution_id' => $techNovaInst?->id,
                        'management_type' => 'organization_managed',
                        'role_id' => $studentRole->id,
                        'name' => $spec['name'],
                        'phone' => $spec['phone'],
                        'college_name' => $spec['college_name'],
                        'degree' => $spec['degree'],
                        'purpose_of_joining' => $spec['purpose_of_joining'],
                        'job_title' => $spec['job_title'],
                        'timezone' => 'Asia/Kolkata',
                        'password' => $existing?->password ?: $passwordHash,
                        'status' => 'active',
                        'must_change_password' => false,
                        'email_verified_at' => $existing?->email_verified_at ?? now(),
                    ]
                );
            }
        }

        // Load all active trainers (#50, #57..#67)
        $activeTrainers = User::where('role_id', $trainerRole->id)
            ->where('status', 'active')
            ->orderBy('id')
            ->get()
            ->keyBy('email');

        $jesiTrainer = $activeTrainers->get('jeyajesina@gmail.com');
        $arun = $activeTrainers->get('arun.trainer@pcslearnsphere.com');
        $divya = $activeTrainers->get('divya.trainer@pcslearnsphere.com');
        $senthil = $activeTrainers->get('senthil.trainer@pcslearnsphere.com');
        $priya = $activeTrainers->get('priya.trainer@pcslearnsphere.com');
        $vignesh = $activeTrainers->get('vignesh.trainer@pcslearnsphere.com');
        $keerthana = $activeTrainers->get('keerthana.trainer@pcslearnsphere.com');
        $rajeshwari = $activeTrainers->get('rajeshwari.trainer@pcslearnsphere.com');
        $harishankar = $activeTrainers->get('harishankar.trainer@pcslearnsphere.com');
        $nandhini = $activeTrainers->get('nandhini.trainer@pcslearnsphere.com');
        $praveen = $activeTrainers->get('praveen.trainer@pcslearnsphere.com');
        $swathi = $activeTrainers->get('swathi.trainer@pcslearnsphere.com');

        // 4. Assign all active trainers to courses (course_trainers) so every active trainer has assigned courses
        $courseTrainerAssignments = [
            1 => [[$arun, 'lead'], [$keerthana, 'co_trainer']],
            2 => [[$nandhini, 'lead'], [$priya, 'co_trainer']],
            3 => [[$priya, 'lead'], [$praveen, 'co_trainer']],
            4 => [[$nandhini, 'lead'], [$rajeshwari, 'co_trainer'], [$jesiTrainer, 'co_trainer']],
            5 => [[$senthil, 'lead'], [$divya, 'co_trainer'], [$vignesh, 'co_trainer']],
            6 => [[$vignesh, 'lead'], [$praveen, 'co_trainer']],
            7 => [[$arun, 'lead'], [$keerthana, 'co_trainer'], [$swathi, 'co_trainer']],
            8 => [[$priya, 'lead'], [$praveen, 'co_trainer']],
            9 => [[$rajeshwari, 'lead'], [$harishankar, 'co_trainer']],
        ];

        foreach ($courseTrainerAssignments as $courseId => $pairs) {
            if (! Course::where('id', $courseId)->exists()) {
                continue;
            }
            foreach ($pairs as [$trainer, $roleType]) {
                if (! $trainer) {
                    continue;
                }
                CourseTrainer::updateOrCreate(
                    ['course_id' => $courseId, 'trainer_id' => $trainer->id],
                    ['role_type' => $roleType, 'assigned_by' => $superAdmin->id]
                );
            }
        }

        // Also attach trainers #60..#67 to existing active Batches 2..5 where appropriate so existing cohorts have full teams
        $existingBatchExtraTrainers = [
            2 => [$keerthana, $swathi],
            3 => [$priya, $praveen],
            4 => [$vignesh, $harishankar],
            5 => [$rajeshwari],
        ];
        foreach ($existingBatchExtraTrainers as $bId => $trs) {
            if (! Batch::where('id', $bId)->exists()) {
                continue;
            }
            foreach ($trs as $tr) {
                if (! $tr) {
                    continue;
                }
                DB::table('batch_trainers')->updateOrInsert(
                    ['batch_id' => $bId, 'trainer_id' => $tr->id],
                    ['is_primary' => 0, 'assigned_by' => $superAdmin->id, 'updated_at' => now(), 'created_at' => now()]
                );
            }
        }

        // Ensure TechNova (#13) also participates in Batch 3 & 4 if present
        if ($techNova) {
            foreach ([3, 4] as $bId) {
                if (Batch::where('id', $bId)->exists()) {
                    DB::table('batch_companies')->updateOrInsert(
                        ['batch_id' => $bId, 'company_id' => $techNova->id],
                        ['updated_at' => now(), 'created_at' => now()]
                    );
                }
            }
        }

        // 5. Create 5 new batches covering courses 4, 5, 7, 8, 9 (with active, completed, upcoming statuses)
        $batchSpecs = [
            [
                'batch_code' => 'BCH-2026-NODE6',
                'course_id' => 4,
                'name' => 'Backend API Engineering Cohort (Node.js)',
                'status' => 'active',
                'class_days' => ['Tue', 'Thu', 'Sat'],
                'start_time' => '10:30',
                'end_time' => '12:00',
                'platform' => 'google_meet',
                'meeting_url' => 'https://meet.google.com/pcs-node-cohort6',
                'start_date' => now()->subDays(18)->toDateString(),
                'end_date' => now()->addDays(42)->toDateString(),
                'companies' => array_values(array_filter([$pcs->id, $zoho?->id, $techNova?->id])),
                'trainers' => array_values(array_filter([$nandhini, $rajeshwari, $jesiTrainer])),
                'institution_id' => $techNovaInst?->id,
            ],
            [
                'batch_code' => 'BCH-2026-PY7',
                'course_id' => 5,
                'name' => 'Python Web & Django Cohort',
                'status' => 'active',
                'class_days' => ['Mon', 'Wed', 'Fri'],
                'start_time' => '14:30',
                'end_time' => '16:00',
                'platform' => 'zoom',
                'meeting_url' => 'https://zoom.us/j/98400556677',
                'start_date' => now()->subDays(14)->toDateString(),
                'end_date' => now()->addDays(46)->toDateString(),
                'companies' => array_values(array_filter([$pcs->id, $jpc?->id, $techNova?->id])),
                'trainers' => array_values(array_filter([$senthil, $divya, $vignesh])),
                'institution_id' => 8,
            ],
            [
                'batch_code' => 'BCH-2026-ML8',
                'course_id' => 7,
                'name' => 'Applied AI & ML Engineering Batch',
                'status' => 'active',
                'class_days' => ['Sat', 'Sun'],
                'start_time' => '09:30',
                'end_time' => '11:30',
                'platform' => 'google_meet',
                'meeting_url' => 'https://meet.google.com/pcs-aiml-batch8',
                'start_date' => now()->subDays(20)->toDateString(),
                'end_date' => now()->addDays(40)->toDateString(),
                'companies' => array_values(array_filter([$pcs->id, $zoho?->id, $jpc?->id, $techNova?->id])),
                'trainers' => array_values(array_filter([$arun, $keerthana, $swathi])),
                'institution_id' => 9,
            ],
            [
                'batch_code' => 'BCH-2026-DM9',
                'course_id' => 8,
                'name' => 'Growth Analytics & Digital Marketing Cohort',
                'status' => 'completed',
                'class_days' => ['Mon', 'Wed', 'Fri'],
                'start_time' => '17:00',
                'end_time' => '18:30',
                'platform' => 'google_meet',
                'meeting_url' => 'https://meet.google.com/pcs-growth-batch9',
                'start_date' => now()->subDays(45)->toDateString(),
                'end_date' => now()->subDays(3)->toDateString(),
                'companies' => array_values(array_filter([$zoho?->id, $jpc?->id, $techNova?->id])),
                'trainers' => array_values(array_filter([$priya, $praveen])),
                'institution_id' => 7,
            ],
            [
                'batch_code' => 'BCH-2026-JAVA10',
                'course_id' => 9,
                'name' => 'Enterprise Java & Spring Boot Cohort',
                'status' => 'upcoming',
                'class_days' => ['Tue', 'Thu', 'Sat'],
                'start_time' => '15:00',
                'end_time' => '16:30',
                'platform' => 'zoom',
                'meeting_url' => 'https://zoom.us/j/98400998877',
                'start_date' => now()->addDays(5)->toDateString(),
                'end_date' => now()->addDays(65)->toDateString(),
                'companies' => array_values(array_filter([$pcs->id, $zoho?->id, $jpc?->id, $techNova?->id])),
                'trainers' => array_values(array_filter([$rajeshwari, $harishankar])),
                'institution_id' => 8,
            ],
        ];

        $createdBatches = [];
        foreach ($batchSpecs as $spec) {
            if (! Course::where('id', $spec['course_id'])->exists()) {
                continue;
            }
            $batch = Batch::updateOrCreate(
                ['batch_code' => $spec['batch_code']],
                [
                    'course_id' => $spec['course_id'],
                    'owner_company_id' => $pcs->id,
                    'institution_id' => $spec['institution_id'],
                    'name' => $spec['name'],
                    'batch_type' => 'cross_company',
                    'schedule_summary' => implode(' / ', $spec['class_days']) . " · {$spec['start_time']} - {$spec['end_time']} (Asia/Kolkata)",
                    'class_days' => $spec['class_days'],
                    'start_time' => $spec['start_time'],
                    'end_time' => $spec['end_time'],
                    'timezone' => 'Asia/Kolkata',
                    'platform' => $spec['platform'],
                    'meeting_url' => $spec['meeting_url'],
                    'start_date' => $spec['start_date'],
                    'end_date' => $spec['end_date'],
                    'max_capacity' => 50,
                    'status' => $spec['status'],
                ]
            );
            $createdBatches[$spec['batch_code']] = $batch;

            foreach ($spec['companies'] as $compId) {
                DB::table('batch_companies')->updateOrInsert(
                    ['batch_id' => $batch->id, 'company_id' => $compId],
                    ['updated_at' => now(), 'created_at' => now()]
                );
            }

            foreach ($spec['trainers'] as $idx => $tr) {
                DB::table('batch_trainers')->updateOrInsert(
                    ['batch_id' => $batch->id, 'trainer_id' => $tr->id],
                    ['is_primary' => $idx === 0 ? 1 : 0, 'assigned_by' => $superAdmin->id, 'updated_at' => now(), 'created_at' => now()]
                );
            }
        }

        // 6. Enroll ALL active students (existing #53-#55, #69-#75 + new TechNova students) into rich cohorts
        $allActiveStudents = User::where('role_id', $studentRole->id)
            ->where('status', 'active')
            ->orderBy('id')
            ->get()
            ->keyBy('email');

        $batchNode = $createdBatches['BCH-2026-NODE6'] ?? null;
        $batchPy = $createdBatches['BCH-2026-PY7'] ?? null;
        $batchMl = $createdBatches['BCH-2026-ML8'] ?? null;
        $batchDm = $createdBatches['BCH-2026-DM9'] ?? null;
        $batchJava = $createdBatches['BCH-2026-JAVA10'] ?? null;

        $enrollmentPlan = [
            // Existing students get additional active/completed courses
            ['email' => 'jesinew870@gmail.com', 'batch' => $batchPy, 'status' => 'in_progress', 'progress' => 65],
            ['email' => 'ram14112003@gmail.com', 'batch' => $batchMl, 'status' => 'in_progress', 'progress' => 58],
            ['email' => 'mathavikanagaraj1@gmail.com', 'batch' => $batchNode, 'status' => 'in_progress', 'progress' => 72],
            ['email' => 'priya.pcs@pcslearnsphere.com', 'batch' => $batchMl, 'status' => 'completed', 'progress' => 100],
            ['email' => 'karthik.pcs@pcslearnsphere.com', 'batch' => $batchNode, 'status' => 'completed', 'progress' => 100],
            ['email' => 'deepika.zoho@zoholearning.in', 'batch' => $batchDm, 'status' => 'completed', 'progress' => 100],
            ['email' => 'vignesh.zoho@zoholearning.in', 'batch' => $batchDm, 'status' => 'completed', 'progress' => 100],
            ['email' => 'gokul.zoho@zoholearning.in', 'batch' => $batchNode, 'status' => 'active', 'progress' => 45],
            ['email' => 'gokul.zoho@zoholearning.in', 'batch' => $batchMl, 'status' => 'completed', 'progress' => 100],
            ['email' => 'kavya.jpc@jpcollege.edu.in', 'batch' => $batchPy, 'status' => 'in_progress', 'progress' => 50],
            ['email' => 'harish.jpc@jpcollege.edu.in', 'batch' => $batchDm, 'status' => 'completed', 'progress' => 100],
            // TechNova students get active, completed, and 1 pending enrollment request
            ['email' => 'anitha.technova@technovait.in', 'batch' => $batchNode, 'status' => 'in_progress', 'progress' => 68],
            ['email' => 'anitha.technova@technovait.in', 'batch' => $batchDm, 'status' => 'completed', 'progress' => 100],
            ['email' => 'sanjay.technova@technovait.in', 'batch' => $batchPy, 'status' => 'in_progress', 'progress' => 55],
            ['email' => 'sanjay.technova@technovait.in', 'batch' => $batchMl, 'status' => 'completed', 'progress' => 100],
            ['email' => 'lavanya.technova@technovait.in', 'batch' => $batchMl, 'status' => 'in_progress', 'progress' => 60],
            ['email' => 'lavanya.technova@technovait.in', 'batch' => $batchDm, 'status' => 'completed', 'progress' => 100],
            ['email' => 'lavanya.technova@technovait.in', 'batch' => $batchJava, 'status' => 'pending', 'progress' => 0],
        ];

        $enrollmentsByBatch = [];
        foreach ($enrollmentPlan as $item) {
            $student = $allActiveStudents->get($item['email']);
            $batch = $item['batch'];
            if (! $student || ! $batch) {
                continue;
            }
            $isPending = $item['status'] === 'pending';
            $enrollment = Enrollment::updateOrCreate(
                ['user_id' => $student->id, 'course_id' => $batch->course_id],
                [
                    'company_id' => $student->company_id,
                    'batch_id' => $isPending ? null : $batch->id,
                    'status' => $item['status'],
                    'progress_percent' => $item['progress'],
                    'requested_at' => now()->subDays(16),
                    'reviewed_by' => $isPending ? null : $superAdmin->id,
                    'reviewed_at' => $isPending ? null : now()->subDays(15),
                    'enrolled_at' => $isPending ? null : now()->subDays(15),
                    'completed_at' => $item['status'] === 'completed' ? now()->subDays(2) : null,
                    'last_accessed_at' => $isPending ? null : now()->subHours(6),
                ]
            );
            if (! $isPending) {
                $enrollmentsByBatch[$batch->id][] = ['student' => $student, 'enrollment' => $enrollment];
            }

            // Seed LessonProgress for active/completed enrollments
            if (! $isPending && $item['progress'] > 0) {
                $lessons = Lesson::where('course_id', $batch->course_id)->orderBy('id')->take(6)->get();
                $completeLimit = $item['status'] === 'completed' ? $lessons->count() : max(2, (int) floor($lessons->count() * 0.6));
                foreach ($lessons->take($completeLimit) as $lesson) {
                    LessonProgress::updateOrCreate(
                        ['user_id' => $student->id, 'lesson_id' => $lesson->id],
                        [
                            'company_id' => $student->company_id,
                            'course_id' => $batch->course_id,
                            'status' => 'completed',
                            'is_completed' => true,
                            'started_at' => now()->subDays(10),
                            'completed_at' => now()->subDays(3),
                            'time_spent_minutes' => 35,
                        ]
                    );
                }
            }
        }

        // 7. Seed Live Classes, Attendance, Class Updates, Batch Notes, Daily Tasks, Assignments, Quizzes, Discussions for each new batch
        foreach ($createdBatches as $code => $batch) {
            $batchTrainers = DB::table('batch_trainers')
                ->where('batch_id', $batch->id)
                ->orderByDesc('is_primary')
                ->pluck('trainer_id')
                ->map(fn ($id) => User::find($id))
                ->filter()
                ->values();

            if ($batchTrainers->isEmpty()) {
                continue;
            }

            $leadTrainer = $batchTrainers->first();
            $secondTrainer = $batchTrainers->get(1) ?? $leadTrainer;
            $courseLessons = Lesson::where('course_id', $batch->course_id)->orderBy('id')->take(4)->get();
            $courseTitle = Course::find($batch->course_id)?->title ?? $batch->name;

            $sessionDefs = $batch->status === 'upcoming'
                ? [
                    ['offsetDays' => 5, 'status' => 'scheduled', 'trainer' => $leadTrainer, 'label' => 'Orientation & Architecture Overview'],
                    ['offsetDays' => 7, 'status' => 'scheduled', 'trainer' => $secondTrainer, 'label' => 'Environment Setup & Core Concepts'],
                ]
                : [
                    ['offsetDays' => -12, 'status' => 'completed', 'trainer' => $leadTrainer, 'label' => 'Foundations & Architecture Lab'],
                    ['offsetDays' => -7, 'status' => 'completed', 'trainer' => $secondTrainer, 'label' => 'Core Implementation & Live Coding'],
                    ['offsetDays' => -3, 'status' => 'completed', 'trainer' => $leadTrainer, 'label' => 'API Integration & Testing Workshop'],
                    ['offsetDays' => 3, 'status' => $batch->status === 'completed' ? 'completed' : 'scheduled', 'trainer' => $secondTrainer, 'label' => 'Capstone Review & Deployment'],
                ];

            $liveClassModels = [];
            foreach ($sessionDefs as $idx => $sdef) {
                $classDate = now()->addDays($sdef['offsetDays'])->toDateString();
                $schedAt = Carbon::parse("{$classDate} {$batch->start_time}:00", $batch->timezone)->utc();
                $endAt = Carbon::parse("{$classDate} {$batch->end_time}:00", $batch->timezone)->utc();
                $lesson = $courseLessons->get($idx);

                $lc = LiveClass::updateOrCreate(
                    ['batch_id' => $batch->id, 'title' => "{$batch->name} — Session " . ($idx + 1)],
                    [
                        'company_id' => $batch->owner_company_id,
                        'course_id' => $batch->course_id,
                        'class_date' => $classDate,
                        'trainer_id' => $sdef['trainer']->id,
                        'lesson_id' => $lesson?->id,
                        'topic_title' => $sdef['label'],
                        'description' => "Hands-on instructor-led session for {$courseTitle}.",
                        'platform' => $batch->platform,
                        'meeting_url' => $batch->meeting_url,
                        'scheduled_at' => $schedAt,
                        'end_time' => $endAt,
                        'activate_at' => $schedAt->copy()->subMinutes(15),
                        'deactivate_at' => $endAt->copy()->addMinutes(15),
                        'timezone' => $batch->timezone,
                        'duration_minutes' => 90,
                        'attendance_required' => true,
                        'status' => $sdef['status'],
                        'meeting_status' => $sdef['status'] === 'completed' ? 'deactivated' : 'scheduled',
                        'topic_completed' => $sdef['status'] === 'completed',
                        'completed_at' => $sdef['status'] === 'completed' ? $endAt : null,
                    ]
                );
                $liveClassModels[] = $lc;

                // Attendance & Class Updates for completed sessions
                if ($sdef['status'] === 'completed') {
                    $noteRelPath = "batch_notes/{$batch->batch_code}-session-" . ($idx + 1) . '.txt';
                    Storage::disk('local')->put(
                        $noteRelPath,
                        "PCS LearnSphere Session Notes\nBatch: {$batch->name} ({$batch->batch_code})\nTopic: {$sdef['label']}\nTrainer: {$sdef['trainer']->name}\n\nKey Takeaways:\n1. Reviewed architectural patterns and hands-on lab workflow.\n2. Completed live debugging exercises.\n"
                    );

                    ClassCompletionUpdate::updateOrCreate(
                        ['live_class_id' => $lc->id],
                        [
                            'company_id' => $batch->owner_company_id,
                            'batch_id' => $batch->id,
                            'course_id' => $batch->course_id,
                            'lesson_id' => $lesson?->id,
                            'trainer_id' => $sdef['trainer']->id,
                            'day_number' => $idx + 1,
                            'class_date' => $classDate,
                            'topic_covered' => $sdef['label'],
                            'actual_start_time' => $batch->start_time,
                            'actual_end_time' => $batch->end_time,
                            'class_summary' => "Completed interactive walkthrough for {$sdef['label']} with live Q&A.",
                            'notes_summary' => 'Uploaded structured reference notes and lab checklist.',
                            'notes_file_path' => $noteRelPath,
                            'notes_file_name' => "{$batch->batch_code}-Day-" . ($idx + 1) . '-Notes.txt',
                            'tasks_assigned' => 'Finish the hands-on exercise and submit before the next session.',
                            'student_participation' => 'Active participation across organizations.',
                            'completion_status' => 'completed',
                            'review_status' => $idx === 0 ? 'confirmed' : 'submitted',
                            'confirmed_by' => $idx === 0 ? $superAdmin->id : null,
                            'confirmed_at' => $idx === 0 ? now()->subDays(1) : null,
                            'review_notes' => $idx === 0 ? 'Verified and confirmed by PCS Super Admin.' : null,
                        ]
                    );

                    BatchNote::updateOrCreate(
                        ['batch_id' => $batch->id, 'title' => "{$sdef['label']} — Study Guide"],
                        [
                            'company_id' => $batch->owner_company_id,
                            'course_id' => $batch->course_id,
                            'lesson_id' => $lesson?->id,
                            'live_class_id' => $lc->id,
                            'trainer_id' => $sdef['trainer']->id,
                            'content' => "Session summary and reference notes for {$sdef['label']} in {$courseTitle}.",
                            'file_path' => $noteRelPath,
                            'file_name' => "{$batch->batch_code}-Day-" . ($idx + 1) . '-Notes.txt',
                            'file_mime' => 'text/plain',
                        ]
                    );

                    foreach ($enrollmentsByBatch[$batch->id] ?? [] as $sIdx => $entry) {
                        $student = $entry['student'];
                        $attStatus = ($idx === 1 && $sIdx % 4 === 3) ? 'late' : 'present';
                        Attendance::updateOrCreate(
                            ['live_class_id' => $lc->id, 'student_id' => $student->id],
                            [
                                'company_id' => $student->company_id,
                                'course_id' => $batch->course_id,
                                'batch_id' => $batch->id,
                                'marked_by' => $sdef['trainer']->id,
                                'status' => $attStatus,
                                'remarks' => $attStatus === 'late' ? 'Joined 10 minutes after start' : 'Attended full live session',
                                'attendance_date' => $classDate,
                                'join_clicked_at' => $schedAt,
                                'join_status' => 'joined',
                            ]
                        );
                    }
                }
            }

            // Daily Task + Submissions
            $task = DailyTask::updateOrCreate(
                ['batch_id' => $batch->id, 'title' => "{$batch->name} — Practical Lab Task"],
                [
                    'company_id' => $batch->owner_company_id,
                    'course_id' => $batch->course_id,
                    'lesson_id' => $courseLessons->first()?->id,
                    'trainer_id' => $leadTrainer->id,
                    'description' => "Build and verify the core module exercises for {$courseTitle}.",
                    'instructions' => 'Submit your implementation notes, code snippet, or repository URL.',
                    'submission_type' => 'text',
                    'start_date' => now()->subDays(10)->toDateString(),
                    'due_date' => now()->addDays(7),
                    'max_marks' => 100,
                    'allow_resubmit' => true,
                    'status' => 'published',
                ]
            );

            foreach ($enrollmentsByBatch[$batch->id] ?? [] as $sIdx => $entry) {
                $student = $entry['student'];
                $isGraded = $sIdx % 2 === 0;
                DailyTaskSubmission::updateOrCreate(
                    ['task_id' => $task->id, 'student_id' => $student->id],
                    [
                        'company_id' => $student->company_id,
                        'submission_text' => "Completed {$courseTitle} lab task exercises and verified edge cases.",
                        'code_snippet' => "// Lab solution by {$student->name}\nconsole.log('Verified lab workflow');",
                        'resource_link' => 'https://github.com/pcs-learnsphere/sample-lab',
                        'marks' => $isGraded ? (84 + ($sIdx * 3) % 14) : null,
                        'feedback' => $isGraded ? 'Clean structure and thorough verification.' : null,
                        'status' => $isGraded ? 'graded' : 'submitted',
                        'attempt_number' => 1,
                        'submitted_at' => now()->subDays(2),
                        'graded_at' => $isGraded ? now()->subDay() : null,
                        'completed_at' => $isGraded ? now()->subDay() : null,
                        'graded_by' => $isGraded ? $leadTrainer->id : null,
                    ]
                );
            }

            // Assignment + Submissions
            $assignment = Assignment::updateOrCreate(
                ['course_id' => $batch->course_id, 'title' => "{$courseTitle} — Capstone Assignment"],
                [
                    'company_id' => $batch->owner_company_id,
                    'trainer_id' => $leadTrainer->id,
                    'description' => "Design, build, and document a mini project demonstrating {$courseTitle}.",
                    'due_date' => now()->addDays(12),
                    'max_score' => 100,
                    'status' => 'published',
                ]
            );

            foreach ($enrollmentsByBatch[$batch->id] ?? [] as $sIdx => $entry) {
                $student = $entry['student'];
                $isGraded = $sIdx % 2 === 0;
                AssignmentSubmission::updateOrCreate(
                    ['assignment_id' => $assignment->id, 'student_id' => $student->id],
                    [
                        'company_id' => $assignment->company_id,
                        'student_company_id' => $student->company_id,
                        'submission_text' => "Implemented full project solution for {$assignment->title} with automated test notes.",
                        'score' => $isGraded ? (86 + ($sIdx * 2) % 12) : null,
                        'feedback' => $isGraded ? 'Well-structured solution and clear documentation.' : null,
                        'status' => $isGraded ? 'graded' : 'submitted',
                        'submitted_at' => now()->subDays(3),
                        'graded_at' => $isGraded ? now()->subDay() : null,
                        'graded_by' => $isGraded ? $leadTrainer->id : null,
                    ]
                );
            }

            // Quiz + Questions + Attempts
            $quiz = Quiz::updateOrCreate(
                ['batch_id' => $batch->id, 'title' => "{$courseTitle} — Module Assessment Quiz"],
                [
                    'company_id' => $batch->owner_company_id,
                    'course_id' => $batch->course_id,
                    'description' => "Timed evaluation covering architecture, core workflows, and best practices in {$courseTitle}.",
                    'time_limit_minutes' => 25,
                    'passing_score' => 60,
                    'max_attempts' => 3,
                    'starts_at' => now()->subDays(12),
                    'ends_at' => now()->addDays(30),
                    'is_published' => true,
                ]
            );

            $q1 = QuizQuestion::updateOrCreate(
                ['quiz_id' => $quiz->id, 'sort_order' => 1],
                [
                    'company_id' => $quiz->company_id,
                    'question_type' => 'mcq',
                    'question_text' => "Which practice best improves maintainability and scalability in {$courseTitle}?",
                    'options' => [
                        'A' => 'Modular separation of concerns and automated testing',
                        'B' => 'Hardcoding environment credentials in source files',
                        'C' => 'Disabling error handling in production',
                        'D' => 'Duplicating business logic across endpoints',
                    ],
                    'correct_option' => 'A',
                    'explanation' => 'Modular code with automated tests keeps systems maintainable and reliable.',
                    'points' => 50,
                ]
            );

            $q2 = QuizQuestion::updateOrCreate(
                ['quiz_id' => $quiz->id, 'sort_order' => 2],
                [
                    'company_id' => $quiz->company_id,
                    'question_type' => 'mcq',
                    'question_text' => 'What is the primary purpose of version control branching during team delivery?',
                    'options' => [
                        'A' => 'Isolate feature work and enable safe code review before merge',
                        'B' => 'Delete production database backups',
                        'C' => 'Bypass continuous integration checks',
                        'D' => 'Prevent multiple engineers from collaborating',
                    ],
                    'correct_option' => 'A',
                    'explanation' => 'Feature branches allow safe parallel development and peer code review.',
                    'points' => 50,
                ]
            );

            foreach ($enrollmentsByBatch[$batch->id] ?? [] as $sIdx => $entry) {
                $student = $entry['student'];
                $score = ($sIdx % 3 === 2) ? 50 : 100;
                QuizAttempt::updateOrCreate(
                    ['quiz_id' => $quiz->id, 'student_id' => $student->id, 'attempt_number' => 1],
                    [
                        'company_id' => $quiz->company_id,
                        'student_company_id' => $student->company_id,
                        'answers' => [$q1->id => 'A', $q2->id => $score === 100 ? 'A' : 'B'],
                        'score' => $score,
                        'total_points' => 100,
                        'percentage' => $score,
                        'passed' => $score >= 60,
                        'started_at' => now()->subDays(2)->subMinutes(15),
                        'completed_at' => now()->subDays(2),
                        'needs_manual_grading' => false,
                        'trainer_feedback' => $score >= 60 ? 'Strong conceptual understanding.' : 'Review module 2 concepts and re-attempt.',
                        'graded_by' => $leadTrainer->id,
                        'graded_at' => now()->subDay(),
                    ]
                );
            }

            // Course Discussion Room + Messages
            $room = CourseDiscussion::updateOrCreate(
                ['batch_id' => $batch->id],
                [
                    'course_id' => $batch->course_id,
                    'company_id' => $batch->owner_company_id,
                    'title' => "{$batch->name} — Batch Group Chat",
                    'is_locked' => false,
                ]
            );

            DiscussionMessage::updateOrCreate(
                ['discussion_id' => $room->id, 'user_id' => $leadTrainer->id, 'is_pinned' => true],
                [
                    'message_type' => 'announcement',
                    'body' => "Welcome to {$batch->name}! All session links, daily tasks, and study notes are posted here. Feel free to ask technical questions anytime.",
                ]
            );

            $firstStudentEntry = ($enrollmentsByBatch[$batch->id] ?? [])[0] ?? null;
            if ($firstStudentEntry) {
                $st = $firstStudentEntry['student'];
                DiscussionMessage::updateOrCreate(
                    ['discussion_id' => $room->id, 'user_id' => $st->id, 'message_type' => 'message'],
                    [
                        'body' => "Thanks {$leadTrainer->name}! Completed the initial lab setup and pushed my verification screenshot.",
                    ]
                );
            }
        }

        // 8. Certificates for completed enrollments across PCS, Zoho, JP College, TechNova
        $completedEnrollments = Enrollment::with(['user', 'course', 'batch'])
            ->where('status', 'completed')
            ->get();

        foreach ($completedEnrollments as $idx => $enr) {
            if (! $enr->user || ! $enr->course) {
                continue;
            }
            $existingCert = Certificate::where('user_id', $enr->user_id)
                ->where('course_id', $enr->course_id)
                ->first();
            if ($existingCert) {
                continue;
            }

            $orgAdmin = User::where('company_id', $enr->company_id)
                ->whereHas('role', fn ($q) => $q->where('name', Role::ORGANIZATION))
                ->first();

            $cert = Certificate::create([
                'company_id' => $enr->company_id,
                'user_id' => $enr->user_id,
                'course_id' => $enr->course_id,
                'enrollment_id' => $enr->id,
                'batch_id' => $enr->batch_id,
                'certificate_number' => 'PCS-CERT-2026-' . strtoupper(Str::random(8)),
                'verification_hash' => hash('sha256', "{$enr->user_id}-{$enr->course_id}-" . Str::uuid()),
                'status' => 'valid',
                'released_to_student' => true,
                'released_at' => now()->subDay(),
                'shared_by_vendor_id' => $orgAdmin?->id,
                'shared_by_vendor_at' => $orgAdmin ? now()->subDay() : null,
                'issued_at' => now()->subDays(2),
                'completion_date' => now()->subDays(2),
                'start_date' => $enr->batch?->start_date ?? now()->subDays(45)->toDateString(),
                'end_date' => $enr->batch?->end_date ?? now()->subDays(2)->toDateString(),
                'duration_label' => $enr->course->duration ?? '8 Weeks',
            ]);
            CertificateService::generateAndStorePdf($cert);
        }

        // 9. Trainer Requests & Trainer Assignments across Organizations (#11 Zoho, #12 JPC, #13 TechNova) and Trainers (#57..#65)
        $trainerAssignmentSpecs = [
            ['company' => $zoho, 'trainer' => $arun, 'batch' => Batch::find(2) ?? $batchMl, 'course_id' => 1, 'status' => 'assigned', 'skill' => 'Python, GenAI & ML Engineering'],
            ['company' => $zoho, 'trainer' => $nandhini, 'batch' => $batchNode, 'course_id' => 4, 'status' => 'assigned', 'skill' => 'Node.js, Express & REST APIs'],
            ['company' => $jpc, 'trainer' => $senthil, 'batch' => $batchPy, 'course_id' => 5, 'status' => 'assigned', 'skill' => 'Python, Django & Backend Systems'],
            ['company' => $jpc, 'trainer' => $divya, 'batch' => Batch::find(3) ?? $batchPy, 'course_id' => 2, 'status' => 'assigned', 'skill' => 'Full-Stack Web & Data Systems'],
            ['company' => $techNova, 'trainer' => $priya, 'batch' => Batch::find(4) ?? $batchDm, 'course_id' => 3, 'status' => 'assigned', 'skill' => 'React Frontend & UI Engineering'],
            ['company' => $techNova, 'trainer' => $rajeshwari, 'batch' => $batchJava, 'course_id' => 9, 'status' => 'assigned', 'skill' => 'Java, Spring Boot & Microservices'],
        ];

        foreach ($trainerAssignmentSpecs as $spec) {
            if (! $spec['company'] || ! $spec['trainer'] || ! $spec['batch']) {
                continue;
            }
            $requester = User::where('company_id', $spec['company']->id)
                ->whereHas('role', fn ($q) => $q->where('name', Role::ORGANIZATION))
                ->first() ?? $superAdmin;

            $req = TrainerRequest::updateOrCreate(
                [
                    'company_id' => $spec['company']->id,
                    'skill_area' => $spec['skill'],
                ],
                [
                    'provider_company_id' => $pcs->id,
                    'requested_by' => $requester->id,
                    'course_id' => $spec['course_id'],
                    'batch_id' => $spec['batch']->id,
                    'requested_trainer_id' => $spec['trainer']->id,
                    'student_count' => 24,
                    'preferred_batch_name' => $spec['batch']->name,
                    'preferred_start_date' => now()->subDays(10)->toDateString(),
                    'preferred_end_date' => now()->addDays(45)->toDateString(),
                    'preferred_class_days' => ['Mon', 'Wed', 'Fri'],
                    'preferred_class_time' => '10:00 AM - 11:30 AM IST',
                    'expected_duration' => '8 Weeks',
                    'notes' => 'Corporate / Campus cohort trainer request.',
                    'status' => $spec['status'],
                    'reviewed_by' => $superAdmin->id,
                    'review_notes' => 'Assigned qualified PCS trainer.',
                    'reviewed_at' => now()->subDays(9),
                ]
            );

            TrainerAssignment::updateOrCreate(
                [
                    'company_id' => $spec['company']->id,
                    'trainer_id' => $spec['trainer']->id,
                    'batch_id' => $spec['batch']->id,
                ],
                [
                    'trainer_company_id' => $pcs->id,
                    'course_id' => $spec['course_id'],
                    'trainer_request_id' => $req->id,
                    'assigned_by' => $superAdmin->id,
                    'start_date' => now()->subDays(10)->toDateString(),
                    'end_date' => now()->addDays(45)->toDateString(),
                    'expires_at' => now()->addDays(50)->toDateString(),
                    'schedule_notes' => 'Active multi-week cohort delivery.',
                    'agreement_notes' => 'Managed under active subscription plan.',
                    'status' => 'assigned',
                ]
            );
        }

        // Add one pending TrainerRequest for TechNova (#13) so Super Admin & TechNova see pending trainer requests too
        if ($techNova) {
            $tnAdmin = User::where('email', 'admin@technovait.in')->first();
            if ($tnAdmin) {
                TrainerRequest::updateOrCreate(
                    ['company_id' => $techNova->id, 'skill_area' => 'Cloud DevOps & Kubernetes Bootcamp'],
                    [
                        'provider_company_id' => $pcs->id,
                        'requested_by' => $tnAdmin->id,
                        'course_id' => 6,
                        'requested_trainer_id' => $vignesh?->id,
                        'student_count' => 30,
                        'preferred_batch_name' => 'TechNova Weekend Cloud Cohort',
                        'preferred_start_date' => now()->addDays(10)->toDateString(),
                        'preferred_end_date' => now()->addDays(55)->toDateString(),
                        'preferred_class_days' => ['Sat', 'Sun'],
                        'preferred_class_time' => '10:00 AM - 12:00 PM IST',
                        'expected_duration' => '6 Weeks',
                        'notes' => 'Need senior cloud trainer for weekend upskilling cohort.',
                        'status' => 'pending',
                    ]
                );
            }
        }

        // 10. Student Leaves, Trainer Leaves, Trainer Replacements & Reallocation Requests
        $studentLeaveSpecs = [
            ['email' => 'anitha.technova@technovait.in', 'batch' => $batchNode, 'trainer' => $nandhini, 'status' => 'pending', 'reason' => 'University semester practical examination.'],
            ['email' => 'sanjay.technova@technovait.in', 'batch' => $batchPy, 'trainer' => $senthil, 'status' => 'approved', 'reason' => 'Medical checkup — will review session recording.'],
            ['email' => 'gokul.zoho@zoholearning.in', 'batch' => $batchNode, 'trainer' => $nandhini, 'status' => 'pending', 'reason' => 'Family function out of town.'],
            ['email' => 'kavya.jpc@jpcollege.edu.in', 'batch' => $batchPy, 'trainer' => $senthil, 'status' => 'approved', 'reason' => 'Inter-college hackathon participation.'],
            ['email' => 'priya.pcs@pcslearnsphere.com', 'batch' => $batchMl, 'trainer' => $arun, 'status' => 'rejected', 'reason' => 'Personal travel; lab review mandatory so requested to attend online.'],
            ['email' => 'mathavikanagaraj1@gmail.com', 'batch' => $batchNode, 'trainer' => $nandhini, 'status' => 'approved', 'reason' => 'Planned leave approved with task completion.'],
            ['email' => 'karthik.pcs@pcslearnsphere.com', 'batch' => $batchNode, 'trainer' => $nandhini, 'status' => 'approved', 'reason' => 'Technical seminar travel — reviewed study guide.'],
            ['email' => 'deepika.zoho@zoholearning.in', 'batch' => $batchDm, 'trainer' => $priya, 'status' => 'approved', 'reason' => 'Attended certification assessment day.'],
            ['email' => 'vignesh.zoho@zoholearning.in', 'batch' => $batchDm, 'trainer' => $priya, 'status' => 'pending', 'reason' => 'Client deployment support window.'],
            ['email' => 'harish.jpc@jpcollege.edu.in', 'batch' => $batchDm, 'trainer' => $priya, 'status' => 'approved', 'reason' => 'University project viva schedule.'],
            ['email' => 'lavanya.technova@technovait.in', 'batch' => $batchMl, 'trainer' => $arun, 'status' => 'pending', 'reason' => 'Medical appointment — will complete weekend lab.'],
        ];

        foreach ($studentLeaveSpecs as $idx => $sl) {
            $st = $allActiveStudents->get($sl['email']);
            if (! $st || ! $sl['batch']) {
                continue;
            }
            $from = now()->addDays(2 + $idx)->toDateString();
            StudentLeave::updateOrCreate(
                ['student_id' => $st->id, 'batch_id' => $sl['batch']->id, 'from_date' => $from],
                [
                    'company_id' => $st->company_id,
                    'trainer_id' => $sl['trainer']?->id,
                    'to_date' => now()->addDays(3 + $idx)->toDateString(),
                    'reason' => $sl['reason'],
                    'status' => $sl['status'],
                    'reviewed_by' => $sl['status'] === 'pending' ? null : ($sl['trainer']?->id ?? $superAdmin->id),
                    'reviewed_at' => $sl['status'] === 'pending' ? null : now()->subHours(12),
                    'response_reason' => $sl['status'] === 'approved' ? 'Approved; please review uploaded batch notes.' : ($sl['status'] === 'rejected' ? 'Reschedule exam prep around live review.' : null),
                ]
            );
        }

        $trainerLeaveSpecs = [
            ['trainer' => $arun, 'batch' => $batchMl, 'status' => 'pending', 'reason' => 'Speaking at Chennai AI Developers Summit.'],
            ['trainer' => $divya, 'batch' => $batchPy, 'status' => 'approved', 'reason' => 'Scheduled family travel — co-trainer Senthil covering.', 'replacement' => $senthil],
            ['trainer' => $priya, 'batch' => Batch::find(4), 'status' => 'approved', 'reason' => 'Design sprint workshop.', 'replacement' => $praveen],
            ['trainer' => $rajeshwari, 'batch' => $batchNode, 'status' => 'pending', 'reason' => 'Personal commitment on Friday afternoon.'],
            ['trainer' => $nandhini, 'batch' => $batchNode, 'status' => 'approved', 'reason' => 'Half-day medical appointment — covered by co-trainer.', 'replacement' => $jesiTrainer],
            ['trainer' => $senthil, 'batch' => $batchPy, 'status' => 'pending', 'reason' => 'Attending Backend Architecture Symposium.'],
            ['trainer' => $vignesh, 'batch' => $batchPy, 'status' => 'approved', 'reason' => 'AWS Certification renewal lab.', 'replacement' => $divya],
            ['trainer' => $keerthana, 'batch' => $batchMl, 'status' => 'pending', 'reason' => 'NLP workshop facilitation day.'],
            ['trainer' => $harishankar, 'batch' => Batch::find(4), 'status' => 'approved', 'reason' => 'Security audit review commitment.', 'replacement' => $priya],
            ['trainer' => $praveen, 'batch' => $batchDm, 'status' => 'pending', 'reason' => 'Family event in Madurai.'],
            ['trainer' => $swathi, 'batch' => $batchMl, 'status' => 'approved', 'reason' => 'Cloud summit panel session.', 'replacement' => $arun],
        ];

        foreach ($trainerLeaveSpecs as $idx => $tl) {
            if (! $tl['trainer'] || ! $tl['batch']) {
                continue;
            }
            $from = now()->addDays(4 + $idx)->toDateString();
            TrainerLeave::updateOrCreate(
                ['trainer_id' => $tl['trainer']->id, 'batch_id' => $tl['batch']->id, 'from_date' => $from],
                [
                    'company_id' => $tl['trainer']->company_id,
                    'to_date' => now()->addDays(5 + $idx)->toDateString(),
                    'reason' => $tl['reason'],
                    'status' => $tl['status'],
                    'reviewed_by' => $tl['status'] === 'pending' ? null : $superAdmin->id,
                    'reviewed_at' => $tl['status'] === 'pending' ? null : now()->subDay(),
                    'response_reason' => $tl['status'] === 'approved' ? 'Approved with replacement trainer assigned.' : null,
                ]
            );

            if ($tl['status'] === 'approved' && ! empty($tl['replacement'])) {
                TrainerReplacement::updateOrCreate(
                    [
                        'batch_id' => $tl['batch']->id,
                        'original_trainer_id' => $tl['trainer']->id,
                        'replacement_trainer_id' => $tl['replacement']->id,
                    ],
                    [
                        'company_id' => $tl['batch']->owner_company_id,
                        'course_id' => $tl['batch']->course_id,
                        'start_date' => $from,
                        'end_date' => now()->addDays(5 + $idx)->toDateString(),
                        'reason' => $tl['reason'],
                        'assigned_by' => $superAdmin->id,
                        'status' => 'active',
                    ]
                );
            }
        }

        // Student Reallocation Requests for #53, #54, #55 + TechNova student
        $reallocationSpecs = [
            ['email' => 'jesinew870@gmail.com', 'current_batch' => Batch::find(4), 'target_batch' => $batchPy, 'trainer' => $senthil, 'status' => 'reallocated', 'reason' => 'Timetable clash with college final-year project lab.', 'absences' => 3],
            ['email' => 'ram14112003@gmail.com', 'current_batch' => Batch::find(2), 'target_batch' => $batchMl, 'trainer' => $arun, 'status' => 'pending', 'reason' => 'Missed 3 sessions due to semester exams; requesting weekend ML cohort.', 'absences' => 3],
            ['email' => 'mathavikanagaraj1@gmail.com', 'current_batch' => Batch::find(3), 'target_batch' => $batchNode, 'trainer' => $nandhini, 'status' => 'trainer_assigned', 'reason' => 'Work shift rotation; assigned 1-on-1 catch-up trainer.', 'absences' => 2],
            ['email' => 'anitha.technova@technovait.in', 'current_batch' => $batchNode, 'target_batch' => $batchJava, 'trainer' => $rajeshwari, 'status' => 'pending', 'reason' => 'Requesting schedule shift to afternoon/weekend cohort.', 'absences' => 2],
            ['email' => 'priya.pcs@pcslearnsphere.com', 'current_batch' => $batchMl, 'target_batch' => $batchPy, 'trainer' => $senthil, 'status' => 'trainer_assigned', 'reason' => 'Missed weekend review due to placement drive; assigned revision mentor.', 'absences' => 2],
            ['email' => 'karthik.pcs@pcslearnsphere.com', 'current_batch' => $batchNode, 'target_batch' => $batchJava, 'trainer' => $rajeshwari, 'status' => 'pending', 'reason' => 'Requesting Java cohort transfer after schedule overlap.', 'absences' => 2],
            ['email' => 'deepika.zoho@zoholearning.in', 'current_batch' => $batchDm, 'target_batch' => $batchNode, 'trainer' => $nandhini, 'status' => 'reallocated', 'reason' => 'Completed growth sprint; shifted to Node.js evening review.', 'absences' => 1],
            ['email' => 'gokul.zoho@zoholearning.in', 'current_batch' => $batchNode, 'target_batch' => $batchMl, 'trainer' => $arun, 'status' => 'pending', 'reason' => 'Sprint release overlap; requesting catch-up session.', 'absences' => 2],
            ['email' => 'kavya.jpc@jpcollege.edu.in', 'current_batch' => $batchPy, 'target_batch' => $batchMl, 'trainer' => $divya, 'status' => 'trainer_assigned', 'reason' => 'Semester symposium absence; assigned co-trainer catch-up.', 'absences' => 2],
            ['email' => 'sanjay.technova@technovait.in', 'current_batch' => $batchPy, 'target_batch' => $batchNode, 'trainer' => $senthil, 'status' => 'pending', 'reason' => 'Internship onboarding clash; requesting weekend review slot.', 'absences' => 2],
            ['email' => 'lavanya.technova@technovait.in', 'current_batch' => $batchMl, 'target_batch' => $batchPy, 'trainer' => $keerthana, 'status' => 'trainer_assigned', 'reason' => 'Medical absence catch-up assigned with NLP mentor.', 'absences' => 2],
        ];

        foreach ($reallocationSpecs as $rr) {
            $st = $allActiveStudents->get($rr['email']);
            if (! $st || ! $rr['current_batch']) {
                continue;
            }
            StudentReallocationRequest::updateOrCreate(
                ['student_id' => $st->id, 'current_batch_id' => $rr['current_batch']->id],
                [
                    'company_id' => $st->company_id,
                    'course_id' => $rr['current_batch']->course_id,
                    'reason' => $rr['reason'],
                    'missed_from_date' => now()->subDays(9)->toDateString(),
                    'missed_to_date' => now()->subDays(4)->toDateString(),
                    'consecutive_absences' => $rr['absences'],
                    'request_details' => $rr['reason'] . ' Requesting catch-up guidance or alternate batch seat.',
                    'status' => $rr['status'],
                    'target_batch_id' => $rr['status'] === 'reallocated' ? $rr['target_batch']?->id : null,
                    'assigned_trainer_id' => $rr['status'] === 'trainer_assigned' ? $rr['trainer']?->id : null,
                    'reviewed_by' => $rr['status'] === 'pending' ? null : $superAdmin->id,
                    'reviewed_at' => $rr['status'] === 'pending' ? null : now()->subDay(),
                    'admin_notes' => $rr['status'] === 'pending' ? null : 'Processed by PCS Super Admin.',
                ]
            );
        }

        // 11. Course Feedback across organizations and trainers
        $feedbackSpecs = [
            ['email' => 'anitha.technova@technovait.in', 'batch' => $batchNode, 'trainer' => $nandhini, 'c' => 5, 't' => 5, 'e' => 5, 'comment' => 'Clear REST API explanations and helpful debugging during live class.'],
            ['email' => 'sanjay.technova@technovait.in', 'batch' => $batchPy, 'trainer' => $senthil, 'c' => 5, 't' => 5, 'e' => 4, 'comment' => 'Django ORM walkthroughs made backend modeling very intuitive.'],
            ['email' => 'gokul.zoho@zoholearning.in', 'batch' => $batchMl, 'trainer' => $arun, 'c' => 5, 't' => 5, 'e' => 5, 'comment' => 'Great hands-on ML pipeline examples and prompt evaluation.'],
            ['email' => 'kavya.jpc@jpcollege.edu.in', 'batch' => $batchPy, 'trainer' => $divya, 'c' => 4, 't' => 5, 'e' => 5, 'comment' => 'Structured assignments helped our whole college group learn quickly.'],
            ['email' => 'ram14112003@gmail.com', 'batch' => $batchMl, 'trainer' => $keerthana, 'c' => 5, 't' => 5, 'e' => 5, 'comment' => 'Excellent interactive doubt-clearing and real project tips.'],
        ];
        foreach ($feedbackSpecs as $fb) {
            $st = $allActiveStudents->get($fb['email']);
            if (! $st || ! $fb['batch'] || ! $fb['trainer']) {
                continue;
            }
            CourseFeedback::updateOrCreate(
                ['student_id' => $st->id, 'course_id' => $fb['batch']->course_id, 'batch_id' => $fb['batch']->id],
                [
                    'company_id' => $st->company_id,
                    'trainer_id' => $fb['trainer']->id,
                    'course_rating' => $fb['c'],
                    'trainer_rating' => $fb['t'],
                    'experience_rating' => $fb['e'],
                    'comments' => $fb['comment'],
                    'feedback_requested_at' => now()->subDays(3),
                    'submitted_at' => now()->subDay(),
                ]
            );
        }

        // 12. Payments, Email Logs, Audit Logs & Schedule Change Logs
        if ($techNova) {
            $tnAdmin = User::where('email', 'admin@technovait.in')->first();
            $starterPlan = SubscriptionPlan::where('slug', 'starter-growth')->first();
            if ($tnAdmin && $starterPlan) {
                $sub = OrganizationSubscription::firstOrCreate(
                    ['company_id' => $techNova->id, 'subscription_plan_id' => $starterPlan->id],
                    [
                        'amount' => $starterPlan->price,
                        'starts_at' => now()->subDays(12),
                        'ends_at' => now()->addMonths(3),
                        'status' => 'active',
                        'payment_reference' => 'RZP_TN_2026_02',
                        'assigned_by' => $superAdmin->id,
                        'notes' => 'Seeded TechNova Starter Growth renewal.',
                    ]
                );
                Payment::updateOrCreate(
                    ['transaction_reference' => 'RZP_TN_2026_02'],
                    [
                        'company_id' => $techNova->id,
                        'user_id' => $tnAdmin->id,
                        'subscription_id' => $sub->id,
                        'payment_type' => 'organization_subscription',
                        'gateway' => 'razorpay',
                        'gateway_order_id' => 'order_technova_2026_02',
                        'amount' => 4999.00,
                        'currency' => 'INR',
                        'status' => 'completed',
                        'paid_at' => now()->subDays(5),
                    ]
                );
            }
        }

        // Additional Email Logs & Audit Logs for Zoho (#11), JPC (#12), TechNova (#13), and PCS (#1)
        $logTargets = [
            [$zoho, User::find(51), 'trainer_assigned', 'PCS Trainer Assigned to Zoho Cohort', 'Arun Kumar and Nandhini Murugan assigned to active Zoho batches.'],
            [$zoho, User::find(51), 'certificate_shared', 'Student Certificate Ready to Share', 'Completion certificates issued for Zoho cohort learners.'],
            [$jpc, User::find(52), 'trainer_assigned', 'Faculty & Trainer Allocation Confirmed', 'Senthil Nathan and Divya Krishnan assigned to JP College batches.'],
            [$jpc, User::find(52), 'batch_updated', 'JP College Batch Schedule Published', 'Python Web & Django Cohort schedule and live class links updated.'],
            [$techNova, User::find(56), 'student_enrolled', 'TechNova Students Enrolled in Live Batches', '3 TechNova learners enrolled across Node.js, Python, and AI/ML cohorts.'],
            [$techNova, User::find(56), 'certificate_issued', 'TechNova Cohort Certificates Issued', 'Completion certificates issued for Growth Analytics and AI/ML cohorts.'],
        ];

        foreach ($logTargets as [$comp, $usr, $event, $subject, $desc]) {
            if (! $comp || ! $usr) {
                continue;
            }
            EmailLog::updateOrCreate(
                ['company_id' => $comp->id, 'recipient_email' => $usr->email, 'event_type' => $event],
                [
                    'recipient_user_id' => $usr->id,
                    'recipient_name' => $usr->name,
                    'subject' => "PCS LearnSphere — {$subject}",
                    'heading' => $subject,
                    'payload' => ['lines' => [$desc]],
                    'status' => 'sent',
                    'mailer' => 'smtp',
                    'attempts' => 1,
                    'sent_at' => now()->subDays(2),
                    'last_attempt_at' => now()->subDays(2),
                ]
            );

            if (! AuditLog::where('company_id', $comp->id)->where('action', $event)->exists()) {
                AuditLog::create([
                    'company_id' => $comp->id,
                    'user_id' => $usr->id,
                    'action' => $event,
                    'auditable_type' => Company::class,
                    'auditable_id' => $comp->id,
                    'description' => $desc,
                    'metadata' => ['seeded' => true],
                    'ip_address' => '127.0.0.1',
                ]);
            }
        }

        // Schedule change log entries for Super Admin
        if ($batchPy && $senthil) {
            ScheduleChangeLog::updateOrCreate(
                ['batch_id' => $batchPy->id, 'change_type' => 'time_adjusted'],
                [
                    'trainer_id' => $senthil->id,
                    'changed_by' => $superAdmin->id,
                    'source' => 'admin_panel',
                    'class_date' => now()->addDays(3)->toDateString(),
                    'previous_status' => 'scheduled',
                    'new_status' => 'rescheduled',
                    'chatbot_message' => 'Adjusted afternoon lab start window by 30 minutes for JP College lab availability.',
                    'modified_at' => now()->subDays(1),
                ]
            );
        }

        // 13. Notifications for ALL active roles/users so bell icon & dashboards never look empty
        $notifyUsers = collect([$superAdmin])
            ->merge(User::whereIn('id', [51, 52, 56])->get())
            ->merge($activeTrainers->values())
            ->merge($allActiveStudents->values())
            ->unique('id');

        foreach ($notifyUsers as $nu) {
            $roleName = $nu->role?->name ?? Role::where('id', $nu->role_id)->value('name');
            [$title, $msg, $url] = match ($roleName) {
                Role::SUPER_ADMIN => ['Cohort & Trainer Activity Updated', 'New batch allocations, class completion updates, and reallocation requests are ready for review.', '/super-admin/dashboard'],
                Role::ORGANIZATION => ['Student Progress & Certificates Updated', 'Your students have completed live classes, tasks, and assessments across active cohorts.', '/organization/reports'],
                Role::TRAINER => ['Upcoming Live Class & Submissions', 'You have active batch sessions, study notes, and student task submissions awaiting evaluation.', '/trainer/dashboard'],
                default => ['Batch Sessions & Tasks Ready', 'Your upcoming live classes, study notes, and daily lab tasks are ready to access.', '/student/dashboard'],
            };

            Notification::updateOrCreate(
                ['user_id' => $nu->id, 'title' => $title],
                [
                    'company_id' => $nu->company_id,
                    'message' => $msg,
                    'type' => 'info',
                    'action_url' => $url,
                    'is_read' => false,
                ]
            );
        }

        // Mark TrainerAvailability for all active trainers if any missed
        foreach ($activeTrainers as $tr) {
            TrainerAvailability::updateOrCreate(
                ['trainer_id' => $tr->id, 'available_from' => now()->toDateString()],
                [
                    'company_id' => $tr->company_id,
                    'available_to' => now()->addDays(60)->toDateString(),
                    'start_time' => '09:30',
                    'end_time' => '18:30',
                    'status' => 'available',
                    'notes' => $tr->availability_notes ?: 'Available for scheduled live cohorts and lab reviews.',
                ]
            );
        }
    }
}
