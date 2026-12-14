<?php

namespace Database\Seeders;

use App\Models\Assignment;
use App\Models\AssignmentSubmission;
use App\Models\Attendance;
use App\Models\Certificate;
use App\Models\Company;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\CourseModule;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\LessonProgress;
use App\Models\LiveClass;
use App\Models\Notification;
use App\Models\Payment;
use App\Models\PlatformSetting;
use App\Models\Quiz;
use App\Models\QuizAttempt;
use App\Models\QuizQuestion;
use App\Models\Role;
use App\Models\SubscriptionPlan;
use App\Models\TrainerAssignment;
use App\Models\TrainerAvailability;
use App\Models\TrainerRequest;
use App\Models\User;
use App\Models\OrganizationSubscription;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class DemoDataSeeder extends Seeder
{
    public function run(): void
    {
        $password = Hash::make('Password@123');

        $superAdminRole = Role::updateOrCreate(['name' => Role::SUPER_ADMIN], [
            'display_name' => 'Super Admin',
            'description' => 'PCS Platform Owner with full administrative access across companies, plans, and trainer sharing.',
        ]);
        $organizationRole = Role::updateOrCreate(['name' => Role::ORGANIZATION], [
            'display_name' => 'Organization Admin',
            'description' => 'Organization administrator managing trainers, students, courses, and subscriptions for their tenant.',
        ]);
        $trainerRole = Role::updateOrCreate(['name' => Role::TRAINER], [
            'display_name' => 'Trainer',
            'description' => 'Instructor delivering courses, live classes, quizzes, assignments, and evaluations.',
        ]);
        $studentRole = Role::updateOrCreate(['name' => Role::STUDENT], [
            'display_name' => 'Student',
            'description' => 'Learner enrolled in corporate or public training programs.',
        ]);

        $pcs = Company::updateOrCreate(['company_email' => 'contact@pcslearnsphere.com'], [
            'company_name' => 'Pavitha Consultancy Services (PCS)',
            'company_type' => 'owner',
            'subscription_status' => 'active',
            'subscription_expiry' => now()->addYears(10),
            'status' => 'active',
            'contact_person' => 'Jesi Pavitha',
            'phone' => '+91 98400 10001',
            'address' => 'Tidel Park IT Corridor, Chennai, India',
            'brand_color' => '#11156B',
        ]);

        $abc = Company::updateOrCreate(['company_email' => 'admin@abc.gmail.com'], [
            'company_name' => 'ABC Technologies',
            'company_type' => 'organization',
            'organization_type' => 'Company',
            'organization_number' => 1,
            'organization_code' => 'ORG-001',
            'subscription_status' => 'active',
            'subscription_expiry' => now()->addMonths(9),
            'status' => 'active',
            'contact_person' => 'Sundar Rajan',
            'phone' => '+91 98400 20002',
            'address' => 'Electronic City Phase 1, Bengaluru, India',
            'brand_color' => '#2638A8',
        ]);

        $xyz = Company::updateOrCreate(['company_email' => 'admin@xyz.gmail.com'], [
            'company_name' => 'XYZ Solutions',
            'company_type' => 'organization',
            'organization_type' => 'Company',
            'organization_number' => 2,
            'organization_code' => 'ORG-002',
            'subscription_status' => 'active',
            'subscription_expiry' => now()->addMonths(6),
            'status' => 'active',
            'contact_person' => 'Meera Nair',
            'phone' => '+91 98400 30003',
            'address' => 'HITEC City, Hyderabad, India',
            'brand_color' => '#4F6BED',
        ]);

        $deltaPending = Company::updateOrCreate(['company_email' => 'ops@deltacloud.io'], [
            'company_name' => 'Delta Cloud Systems',
            'company_type' => 'organization',
            'organization_type' => 'Company',
            'designation' => 'Manager',
            'subscription_status' => 'pending',
            'status' => 'pending',
            'contact_person' => 'Karthik Subramanian',
            'phone' => '+91 98400 40004',
            'address' => 'Hinjewadi IT Park, Pune, India',
            'state' => 'Maharashtra',
            'district' => 'Pune',
            'registration_number' => 'REG-MH-2026-4404',
            'brand_color' => '#2638A8',
        ]);

        $starterPlan = SubscriptionPlan::updateOrCreate(['slug' => 'starter-growth'], [
            'name' => 'Starter Growth',
            'description' => 'Built for emerging IT teams launching structured onboarding and upskilling cohorts.',
            'price' => 4999.00,
            'duration_days' => 30,
            'billing_cycle' => 'monthly',
            'max_trainers' => 5,
            'max_students' => 100,
            'max_courses' => 15,
            'features' => [
                'Up to 100 active learners',
                '5 company trainers',
                '15 custom & catalog courses',
                'Live class scheduling & attendance',
                'Standard analytics & certificates',
            ],
            'is_popular' => false,
            'is_active' => true,
        ]);

        $enterprisePro = SubscriptionPlan::updateOrCreate(['slug' => 'enterprise-pro'], [
            'name' => 'Enterprise Pro',
            'description' => 'Full multi-cohort corporate academy with PCS trainer-sharing priority and deep reporting.',
            'price' => 14999.00,
            'duration_days' => 90,
            'billing_cycle' => 'quarterly',
            'max_trainers' => 25,
            'max_students' => 500,
            'max_courses' => 75,
            'features' => [
                'Up to 500 active learners',
                '25 company trainers',
                'Priority PCS Trainer Sharing requests',
                'Custom company branding & logo',
                'Automated quizzes, grading & certificates',
            ],
            'is_popular' => true,
            'is_active' => true,
        ]);

        $superAdmin = User::updateOrCreate(['email' => 'jesipcs@gmail.com'], [
            'company_id' => $pcs->id,
            'role_id' => $superAdminRole->id,
            'name' => 'Jesi Pavitha',
            'phone' => '+91 98400 10001',
            'job_title' => 'Founder & Platform Director',
            'password' => $password,
            'status' => 'active',
            'email_verified_at' => now(),
        ]);

        $arunTrainer = User::updateOrCreate(['email' => 'arunpcs@gmail.com'], [
            'company_id' => $pcs->id,
            'role_id' => $trainerRole->id,
            'name' => 'Arun Kumar',
            'phone' => '+91 98400 10011',
            'job_title' => 'Principal Cloud & Full-Stack Trainer',
            'expertise' => 'Laravel, React, AWS Cloud Architecture, Microservices',
            'password' => $password,
            'status' => 'active',
            'email_verified_at' => now(),
        ]);

        $divyaTrainer = User::updateOrCreate(['email' => 'divyapcs@gmail.com'], [
            'company_id' => $pcs->id,
            'role_id' => $trainerRole->id,
            'name' => 'Divya Krishnan',
            'phone' => '+91 98400 10012',
            'job_title' => 'AI & Data Engineering Lead',
            'expertise' => 'Python, Data Engineering, Machine Learning, SQL',
            'password' => $password,
            'status' => 'active',
            'email_verified_at' => now(),
        ]);

        $pcsStudent = User::updateOrCreate(['email' => 'pcsstudent@gmail.com'], [
            'company_id' => $pcs->id,
            'role_id' => $studentRole->id,
            'name' => 'Rohan Verma',
            'phone' => '+91 98400 10021',
            'college_name' => 'Anna University, Chennai',
            'degree' => 'B.E. Computer Science',
            'purpose_of_joining' => 'Internship',
            'job_title' => 'Associate Software Engineer',
            'password' => $password,
            'status' => 'active',
            'email_verified_at' => now(),
        ]);

        $abcOrganization = User::updateOrCreate(['email' => 'org@abc.gmail.com'], [
            'company_id' => $abc->id,
            'role_id' => $organizationRole->id,
            'name' => 'Sundar Rajan (ABC Admin)',
            'phone' => '+91 98400 20002',
            'job_title' => 'Head of L&D, ABC Technologies',
            'password' => $password,
            'status' => 'active',
            'email_verified_at' => now(),
        ]);

        $abcTrainer = User::updateOrCreate(['email' => 'sundartrainer@abc.gmail.com'], [
            'company_id' => $abc->id,
            'role_id' => $trainerRole->id,
            'name' => 'Sundar Trainer',
            'phone' => '+91 98400 20011',
            'job_title' => 'DevOps & Kubernetes Instructor',
            'expertise' => 'Docker, Kubernetes, CI/CD, Linux Administration',
            'password' => $password,
            'status' => 'active',
            'email_verified_at' => now(),
        ]);

        $abcStudent = User::updateOrCreate(['email' => 'abcstudent@gmail.com'], [
            'company_id' => $abc->id,
            'role_id' => $studentRole->id,
            'name' => 'Ananya Sharma',
            'phone' => '+91 98400 20021',
            'college_name' => 'PSG College of Technology',
            'degree' => 'B.Tech Information Technology',
            'purpose_of_joining' => 'Project',
            'job_title' => 'Cloud Operations Analyst',
            'password' => $password,
            'status' => 'active',
            'email_verified_at' => now(),
        ]);

        $xyzOrganization = User::updateOrCreate(['email' => 'org@xyz.gmail.com'], [
            'company_id' => $xyz->id,
            'role_id' => $organizationRole->id,
            'name' => 'Meera Nair (XYZ Admin)',
            'phone' => '+91 98400 30003',
            'job_title' => 'VP Engineering Enablement, XYZ Solutions',
            'password' => $password,
            'status' => 'active',
            'email_verified_at' => now(),
        ]);

        $xyzStudent = User::updateOrCreate(['email' => 'xyzstudent@gmail.com'], [
            'company_id' => $xyz->id,
            'role_id' => $studentRole->id,
            'name' => 'Vikram Patel',
            'phone' => '+91 98400 30021',
            'college_name' => 'SRM Institute of Science and Technology',
            'degree' => 'MCA',
            'purpose_of_joining' => 'Internship',
            'job_title' => 'Full Stack Developer',
            'password' => $password,
            'status' => 'active',
            'email_verified_at' => now(),
        ]);

        $abcSub = OrganizationSubscription::updateOrCreate(
            ['company_id' => $abc->id, 'payment_reference' => 'RZP_SUB_ABC_001'],
            [
                'subscription_plan_id' => $enterprisePro->id,
                'amount' => $enterprisePro->price,
                'status' => 'active',
                'starts_at' => now()->subDays(15),
                'ends_at' => now()->addDays(75),
            ]
        );

        Payment::updateOrCreate(['transaction_reference' => 'RZP_SUB_ABC_001'], [
            'company_id' => $abc->id,
            'user_id' => $abcOrganization->id,
            'subscription_id' => $abcSub->id,
            'payment_type' => 'organization_subscription',
            'gateway' => 'razorpay',
            'gateway_order_id' => 'order_abc_sub_01',
            'amount' => $enterprisePro->price,
            'currency' => 'INR',
            'status' => 'completed',
            'paid_at' => now()->subDays(15),
        ]);

        $catFullStack = CourseCategory::updateOrCreate(['slug' => 'full-stack-engineering'], [
            'company_id' => $pcs->id,
            'name' => 'Full-Stack Engineering',
            'is_active' => true,
        ]);

        $catCloud = CourseCategory::updateOrCreate(['slug' => 'cloud-devops'], [
            'company_id' => $pcs->id,
            'name' => 'Cloud & DevOps',
            'is_active' => true,
        ]);

        $pcsFullStackCourse = Course::updateOrCreate(['slug' => 'enterprise-laravel-react-architecture'], [
            'company_id' => $pcs->id,
            'category_id' => $catFullStack->id,
            'instructor_id' => $arunTrainer->id,
            'title' => 'Enterprise Laravel & React Multi-Tenant Architecture',
            'description' => 'Master scalable SaaS engineering with Laravel Sanctum and React.',
            'duration' => '32 Hours',
            'price' => 5999.00,
            'skill_level' => 'intermediate',
            'status' => 'published',
            'is_public' => true,
        ]);

        $xyzCloudCourse = Course::updateOrCreate(['slug' => 'xyz-modern-react-typescript-sprint'], [
            'company_id' => $xyz->id,
            'category_id' => $catFullStack->id,
            'instructor_id' => $arunTrainer->id,
            'title' => 'Modern Frontend Engineering Sprint (XYZ Cohort)',
            'description' => 'Dedicated corporate cohort delivered by PCS faculty.',
            'duration' => '18 Hours',
            'price' => 0.00,
            'skill_level' => 'beginner',
            'status' => 'published',
            'is_public' => false,
        ]);

        $mod1 = CourseModule::updateOrCreate(
            ['course_id' => $pcsFullStackCourse->id, 'title' => 'Module 1: Multi-Tenant System Foundations'],
            ['company_id' => $pcs->id, 'sort_order' => 1]
        );

        Lesson::updateOrCreate(
            ['module_id' => $mod1->id, 'title' => 'Tenant Isolation & Company Scoping in Laravel'],
            [
                'company_id' => $pcs->id,
                'course_id' => $pcsFullStackCourse->id,
                'content' => 'Tenant isolation patterns.',
                'lesson_type' => 'text',
                'duration_minutes' => 22,
                'sort_order' => 1,
                'is_preview' => true,
            ]
        );

        TrainerAvailability::updateOrCreate(
            ['trainer_id' => $arunTrainer->id, 'available_from' => now()->toDateString()],
            [
                'company_id' => $pcs->id,
                'available_to' => now()->addDays(45)->toDateString(),
                'status' => 'available',
            ]
        );

        TrainerRequest::updateOrCreate(
            ['company_id' => $xyz->id, 'skill_area' => 'Enterprise AI & Python Data Pipelines'],
            [
                'requested_by' => $xyzOrganization->id,
                'student_count' => 18,
                'preferred_start_date' => now()->addDays(7)->toDateString(),
                'preferred_end_date' => now()->addDays(30)->toDateString(),
                'status' => 'pending',
            ]
        );

        PlatformSetting::updateOrCreate(['key' => 'platform_name'], ['value' => 'PCS LearnSphere', 'group' => 'branding']);

        // Backfill organization_code / vendor_code and user_code safely for active companies without altering existing user passwords
        Company::whereNull('organization_code')->where('status', 'active')->get()->each(function (Company $company) {
            if ($company->company_type === 'owner') {
                $company->update([
                    'vendor_code' => $company->vendor_code ?: 'PCS-OWNER',
                ]);
                return;
            }
            $identity = \App\Services\CodeGeneratorService::allocateNextOrganizationIdentity();
            $company->update([
                'organization_number' => $company->organization_number ?? $identity['organization_number'],
                'organization_code' => $company->organization_code ?? $identity['organization_code'],
                'vendor_code' => $company->vendor_code ?? $identity['organization_code'],
            ]);
        });

        User::with(['company', 'role'])->whereNull('user_code')->get()->each(function (User $u) {
            $prefix = $u->company?->company_type === 'owner' ? 'PCS' : ($u->company?->organization_code ?? $u->company?->vendor_code ?? 'ORG');
            $u->update(['user_code' => \App\Services\CodeGeneratorService::userCode($prefix, $u->role?->name)]);
        });

        User::whereIn('email', ['pcsstudent@gmail.com', 'abcstudent@gmail.com', 'xyzstudent@gmail.com'])
            ->whereNull('course_id')
            ->update(['course_id' => $pcsFullStackCourse->id]);

        // Seed multi-trainer pivot, company course offering, mixed-company batch, discussion & daily task
        $pcsFullStackCourse->trainers()->syncWithoutDetaching([
            $arunTrainer->id => ['role_type' => 'lead', 'assigned_by' => $superAdmin->id],
            $divyaTrainer->id => ['role_type' => 'co_trainer', 'assigned_by' => $superAdmin->id],
        ]);

        \App\Models\CompanyCourseOffering::updateOrCreate(
            ['company_id' => $abc->id, 'course_id' => $pcsFullStackCourse->id],
            [
                'custom_fee' => 4999.00,
                'schedule_summary' => 'Sat / Sun · 10:00 AM IST',
                'requires_approval' => true,
                'is_enabled' => true,
                'max_seats' => 40,
            ]
        );

        $mixedBatch = \App\Models\Batch::updateOrCreate(
            ['batch_code' => 'BCH-PCS-2026-01'],
            [
                'course_id' => $pcsFullStackCourse->id,
                'owner_company_id' => $pcs->id,
                'name' => 'Full-Stack Enterprise Cohort (Mixed Companies)',
                'batch_type' => 'cross_company',
                'class_days' => ['Sat', 'Sun'],
                'start_time' => '10:00',
                'end_time' => '11:30',
                'timezone' => 'Asia/Kolkata',
                'schedule_summary' => 'Sat / Sun · 10:00 - 11:30 (Asia/Kolkata)',
                'start_date' => now()->subDays(5)->toDateString(),
                'end_date' => now()->addDays(45)->toDateString(),
                'max_capacity' => 60,
                'status' => 'active',
            ]
        );
        $mixedBatch->participatingCompanies()->syncWithoutDetaching([$pcs->id, $abc->id, $xyz->id]);
        $mixedBatch->trainers()->syncWithoutDetaching([
            $arunTrainer->id => ['is_primary' => true, 'assigned_by' => $superAdmin->id],
            $divyaTrainer->id => ['is_primary' => false, 'assigned_by' => $superAdmin->id],
        ]);

        \App\Models\CourseDiscussion::firstOrCreate(
            ['course_id' => $pcsFullStackCourse->id, 'batch_id' => $mixedBatch->id],
            ['company_id' => $pcs->id, 'title' => "{$pcsFullStackCourse->title} · {$mixedBatch->name}"]
        );

        \App\Models\DailyTask::updateOrCreate(
            ['course_id' => $pcsFullStackCourse->id, 'title' => 'Day 1 Task: Multi-Tenant Middleware Checklist'],
            [
                'company_id' => $pcs->id,
                'batch_id' => $mixedBatch->id,
                'trainer_id' => $arunTrainer->id,
                'description' => 'Design a tenant-isolated middleware guard and explain how company_id scoping prevents cross-tenant leakage.',
                'instructions' => 'Submit a structured summary or code snippet.',
                'submission_type' => 'text',
                'start_date' => now()->toDateString(),
                'due_date' => now()->addDays(5),
                'max_marks' => 100,
                'allow_resubmit' => true,
                'status' => 'published',
            ]
        );
    }
}
