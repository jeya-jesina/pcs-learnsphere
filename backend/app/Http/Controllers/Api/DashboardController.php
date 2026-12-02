<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Assignment;
use App\Models\AssignmentSubmission;
use App\Models\Attendance;
use App\Models\Batch;
use App\Models\Certificate;
use App\Models\Company;
use App\Models\Course;
use App\Models\DailyTask;
use App\Models\DailyTaskSubmission;
use App\Models\Enrollment;
use App\Models\LessonProgress;
use App\Models\LiveClass;
use App\Models\Payment;
use App\Models\QuizAttempt;
use App\Models\Role;
use App\Models\TrainerAssignment;
use App\Models\TrainerRequest;
use App\Models\User;
use App\Models\VendorSubscription;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DashboardController extends Controller
{
    public function superAdmin(Request $request): JsonResponse
    {
        $trainerRoleId = Role::where('name', Role::TRAINER)->value('id');
        $studentRoleId = Role::where('name', Role::STUDENT)->value('id');

        $companyId = $request->integer('company_id') ?: null;

        $coursesQuery = Course::query();
        $paymentsQuery = Payment::where('status', 'completed');
        $pendingPaymentsQuery = Payment::where('status', 'pending');
        $usersQuery = User::query();
        $enrollmentsQuery = Enrollment::query();
        $batchesQuery = Batch::query();
        $certificatesQuery = Certificate::where('status', 'valid');

        if ($companyId) {
            $coursesQuery->where('company_id', $companyId);
            $paymentsQuery->where('company_id', $companyId);
            $pendingPaymentsQuery->where('company_id', $companyId);
            $usersQuery->where('company_id', $companyId);
            $enrollmentsQuery->where('company_id', $companyId);
            $batchesQuery->where('owner_company_id', $companyId);
            $certificatesQuery->where('company_id', $companyId);
        }

        $totalCompanies = Company::where('company_type', 'vendor')->count();
        $activeVendors = Company::where('company_type', 'vendor')->where('status', 'active')->count();
        $pendingVendors = Company::where('company_type', 'vendor')->where('status', 'pending')->count();
        $totalTrainers = (clone $usersQuery)->where('role_id', $trainerRoleId)->count();
        $totalStudents = (clone $usersQuery)->where('role_id', $studentRoleId)->count();
        $totalCourses = (clone $coursesQuery)->count();
        $activeCourses = (clone $coursesQuery)->where('status', 'published')->count();
        $activeBatches = (clone $batchesQuery)->where('status', 'active')->count();
        $pendingEnrollmentRequests = (clone $enrollmentsQuery)->whereIn('status', ['pending', 'under_review', 'trainer_required'])->count();
        $completedStudents = (clone $enrollmentsQuery)->where('status', 'completed')->count();
        $certificatesIssued = $certificatesQuery->count();
        $totalRevenue = (float) $paymentsQuery->sum('amount');
        $pendingPaymentsAmount = (float) $pendingPaymentsQuery->sum('amount');

        $recentRegistrations = Company::where('company_type', 'vendor')
            ->latest()
            ->take(6)
            ->get(['id', 'vendor_code', 'company_name', 'company_email', 'status', 'subscription_status', 'contact_person', 'created_at']);

        $subscriptionAnalytics = VendorSubscription::with(['company:id,company_name', 'plan:id,name,billing_cycle'])
            ->latest()
            ->take(8)
            ->get();

        $trainerRequestStats = [
            'pending' => TrainerRequest::where('status', 'pending')->count(),
            'approved' => TrainerRequest::where('status', 'approved')->count(),
            'assigned' => TrainerRequest::where('status', 'assigned')->count(),
            'rejected' => TrainerRequest::where('status', 'rejected')->count(),
        ];

        $revenueByCompany = Company::query()
            ->withSum(['payments as revenue' => fn ($q) => $q->where('status', 'completed')], 'amount')
            ->withCount('courses')
            ->withCount(['enrollments as completed_enrollments_count' => fn ($q) => $q->where('status', 'completed')])
            ->get()
            ->map(fn (Company $c) => [
                'name' => strlen($c->company_name) > 18 ? substr($c->company_name, 0, 18) . '...' : $c->company_name,
                'revenue' => (float) ($c->revenue ?? 0),
                'courses' => $c->courses_count,
                'completed' => $c->completed_enrollments_count,
            ]);

        $courseEnrollmentChart = Course::withCount('enrollments')
            ->latest()
            ->take(8)
            ->get()
            ->map(fn (Course $c) => [
                'name' => strlen($c->title) > 18 ? substr($c->title, 0, 18) . '...' : $c->title,
                'enrollments' => $c->enrollments_count,
                'avg_progress' => (int) round(Enrollment::where('course_id', $c->id)->avg('progress_percent') ?? 0),
            ]);

        $recentPayments = Payment::with(['company:id,company_name', 'user:id,name,email', 'course:id,title'])
            ->latest()
            ->take(6)
            ->get();

        return response()->json([
            'stats' => [
                'total_companies' => $totalCompanies,
                'active_vendors' => $activeVendors,
                'pending_vendors' => $pendingVendors,
                'total_trainers' => $totalTrainers,
                'total_students' => $totalStudents,
                'total_courses' => $totalCourses,
                'active_courses' => $activeCourses,
                'active_batches' => $activeBatches,
                'pending_enrollment_requests' => $pendingEnrollmentRequests,
                'completed_students' => $completedStudents,
                'certificates_issued' => $certificatesIssued,
                'total_revenue' => $totalRevenue,
                'pending_payments' => $pendingPaymentsAmount,
                'pending_trainer_requests' => $trainerRequestStats['pending'],
            ],
            'recent_registrations' => $recentRegistrations,
            'subscription_analytics' => $subscriptionAnalytics,
            'trainer_request_analytics' => $trainerRequestStats,
            'revenue_chart' => $revenueByCompany,
            'course_enrollment_chart' => $courseEnrollmentChart,
            'recent_payments' => $recentPayments,
        ]);
    }

    public function vendor(Request $request): JsonResponse
    {
        $user = $request->user()->load('company');
        $companyId = $user->company_id;

        $trainerRoleId = Role::where('name', Role::TRAINER)->value('id');
        $studentRoleId = Role::where('name', Role::STUDENT)->value('id');

        $totalTrainers = User::where('company_id', $companyId)->where('role_id', $trainerRoleId)->count();
        $sharedTrainers = TrainerAssignment::where('company_id', $companyId)->whereIn('status', ['assigned', 'active'])->count();
        $totalStudents = User::where('company_id', $companyId)->where('role_id', $studentRoleId)->count();
        $activeCourses = Course::where('company_id', $companyId)->where('status', 'published')->count();
        $totalCourses = Course::where('company_id', $companyId)->count();
        $activeBatches = Batch::where(fn ($q) => $q->where('owner_company_id', $companyId)->orWhereHas('participatingCompanies', fn ($sub) => $sub->where('companies.id', $companyId)))
            ->where('status', 'active')
            ->count();

        $totalEnrollments = Enrollment::where('company_id', $companyId)->count();
        $pendingEnrollmentRequests = Enrollment::where('company_id', $companyId)->whereIn('status', ['pending', 'under_review', 'trainer_required'])->count();
        $completedEnrollments = Enrollment::where('company_id', $companyId)->where('status', 'completed')->count();
        $avgCompletion = (int) round(Enrollment::where('company_id', $companyId)->avg('progress_percent') ?? 0);

        $activeSubscription = VendorSubscription::with('plan')
            ->where('company_id', $companyId)
            ->where('status', 'active')
            ->latest()
            ->first();

        $trainerRequests = TrainerRequest::where('company_id', $companyId)
            ->orWhere('provider_company_id', $companyId)
            ->latest()
            ->take(5)
            ->get();

        $enrollmentChart = Course::where('company_id', $companyId)
            ->withCount('enrollments')
            ->get()
            ->map(fn (Course $course) => [
                'name' => strlen($course->title) > 20 ? substr($course->title, 0, 20) . '...' : $course->title,
                'enrollments' => $course->enrollments_count,
            ]);

        $recentStudents = User::where('company_id', $companyId)
            ->where('role_id', $studentRoleId)
            ->latest()
            ->take(5)
            ->get(['id', 'user_code', 'name', 'email', 'status', 'created_at']);

        return response()->json([
            'company' => $user->company,
            'stats' => [
                'total_trainers' => $totalTrainers,
                'shared_trainers' => $sharedTrainers,
                'total_students' => $totalStudents,
                'active_courses' => $activeCourses,
                'total_courses' => $totalCourses,
                'active_batches' => $activeBatches,
                'total_enrollments' => $totalEnrollments,
                'pending_enrollment_requests' => $pendingEnrollmentRequests,
                'completed_enrollments' => $completedEnrollments,
                'average_completion' => $avgCompletion,
                'certificates_issued' => Certificate::where('company_id', $companyId)->where('status', 'valid')->count(),
                'total_payments' => (float) Payment::where('company_id', $companyId)->where('status', 'completed')->sum('amount'),
            ],
            'active_subscription' => $activeSubscription,
            'trainer_requests' => $trainerRequests,
            'enrollment_chart' => $enrollmentChart,
            'recent_students' => $recentStudents,
        ]);
    }

    public function trainer(Request $request): JsonResponse
    {
        $trainer = $request->user();
        $companyId = $request->integer('company_id') ?: null;

        $courseIds = TenantAccessService::trainerCourseIds($trainer);
        $batchIds = TenantAccessService::trainerBatchIds($trainer);

        $coursesQuery = Course::with(['company:id,company_name', 'category:id,name'])
            ->withCount(['enrollments', 'modules', 'lessons', 'batches'])
            ->whereIn('id', $courseIds);

        if ($companyId) {
            $coursesQuery->where('company_id', $companyId);
        }

        $courses = $coursesQuery->get();
        $filteredCourseIds = $courses->pluck('id');

        $totalStudents = Enrollment::whereIn('course_id', $filteredCourseIds)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->distinct('user_id')
            ->count('user_id');

        $upcomingClasses = LiveClass::with(['course:id,title', 'batch:id,name,batch_code', 'company:id,company_name'])
            ->where('trainer_id', $trainer->id)
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->where('scheduled_at', '>=', now()->subHours(2))
            ->orderBy('scheduled_at')
            ->take(6)
            ->get();

        $pendingSubmissions = AssignmentSubmission::with(['assignment:id,title,course_id,max_score', 'student:id,name,email'])
            ->whereHas('assignment', fn ($q) => $q->whereIn('course_id', $filteredCourseIds))
            ->where('status', 'submitted')
            ->latest()
            ->take(8)
            ->get();

        $pendingTaskSubmissions = DailyTaskSubmission::whereHas('task', fn ($q) => $q->whereIn('course_id', $filteredCourseIds))
            ->where('status', 'submitted')
            ->count();

        $attendanceSummary = Attendance::whereIn('course_id', $filteredCourseIds)
            ->selectRaw('status, count(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status');

        $assignedCompanies = TrainerAssignment::with(['company:id,company_name,company_logo,brand_color', 'course:id,title', 'batch:id,name,batch_code'])
            ->where('trainer_id', $trainer->id)
            ->whereIn('status', ['assigned', 'active', 'completed'])
            ->get();

        $courseProgressChart = $courses->map(function (Course $course) {
            $avgProgress = (int) round(Enrollment::where('course_id', $course->id)->avg('progress_percent') ?? 0);
            return [
                'name' => strlen($course->title) > 18 ? substr($course->title, 0, 18) . '...' : $course->title,
                'progress' => $avgProgress,
                'students' => $course->enrollments_count,
            ];
        });

        return response()->json([
            'stats' => [
                'assigned_courses' => $courses->count(),
                'assigned_batches' => $batchIds->count(),
                'assigned_companies' => $assignedCompanies->pluck('company_id')->unique()->count(),
                'total_students' => $totalStudents,
                'upcoming_classes' => $upcomingClasses->count(),
                'pending_evaluations' => $pendingSubmissions->count() + $pendingTaskSubmissions,
            ],
            'courses' => $courses,
            'assigned_companies' => $assignedCompanies,
            'upcoming_classes' => $upcomingClasses,
            'pending_submissions' => $pendingSubmissions,
            'attendance_overview' => [
                'present' => (int) ($attendanceSummary['present'] ?? 0),
                'absent' => (int) ($attendanceSummary['absent'] ?? 0),
                'late' => (int) ($attendanceSummary['late'] ?? 0),
                'excused' => (int) ($attendanceSummary['excused'] ?? 0),
            ],
            'course_progress_chart' => $courseProgressChart,
        ]);
    }

    public function student(Request $request): JsonResponse
    {
        $student = $request->user()->load('company');

        $allEnrollments = Enrollment::with([
            'course.category:id,name',
            'course.instructor:id,name',
            'course.company:id,company_name',
            'batch:id,name,batch_code,schedule_summary',
        ])
            ->where('user_id', $student->id)
            ->latest('updated_at')
            ->get();

        $enrollments = $allEnrollments->filter(fn ($e) => in_array($e->status, TenantAccessService::ACTIVE_ENROLLMENT_STATUSES, true))->values();
        $pendingRequests = $allEnrollments->filter(fn ($e) => in_array($e->status, ['pending', 'under_review', 'trainer_required', 'trainer_confirmed', 'awaiting_payment'], true))->values();

        $enrolledCourseIds = $enrollments->pluck('course_id');

        $continueLearning = $enrollments->where('status', '!=', 'completed')->sortByDesc('updated_at')->first();

        $upcomingClasses = LiveClass::with(['course:id,title', 'batch:id,name,batch_code', 'trainer:id,name'])
            ->whereIn('course_id', $enrolledCourseIds)
            ->where('scheduled_at', '>=', now()->subHours(2))
            ->orderBy('scheduled_at')
            ->take(5)
            ->get();

        $submittedIds = AssignmentSubmission::where('student_id', $student->id)->pluck('assignment_id');
        $pendingAssignments = Assignment::with('course:id,title')
            ->whereIn('course_id', $enrolledCourseIds)
            ->whereNotIn('id', $submittedIds)
            ->orderBy('due_date')
            ->take(5)
            ->get();

        $submittedTaskIds = DailyTaskSubmission::where('student_id', $student->id)->pluck('task_id');
        $pendingTasksCount = DailyTask::whereIn('course_id', $enrolledCourseIds)
            ->where('status', 'published')
            ->whereNotIn('id', $submittedTaskIds)
            ->count();

        $certificates = Certificate::with('course:id,title')
            ->where('user_id', $student->id)
            ->where('status', 'valid')
            ->latest('issued_at')
            ->get();

        $quizAttempts = QuizAttempt::with('quiz:id,title,course_id')
            ->where('student_id', $student->id)
            ->latest()
            ->take(5)
            ->get();

        $avgProgress = (int) round($enrollments->avg('progress_percent') ?? 0);
        $learningMinutes = (int) LessonProgress::where('user_id', $student->id)->sum('time_spent_minutes');

        $recentLessons = LessonProgress::with(['lesson:id,title,lesson_type,duration_minutes,module_id', 'lesson.module:id,title', 'lesson.course:id,title'])
            ->where('user_id', $student->id)
            ->latest('updated_at')
            ->take(5)
            ->get();

        return response()->json([
            'stats' => [
                'enrolled_courses' => $enrollments->count(),
                'ongoing_courses' => $enrollments->where('status', '!=', 'completed')->count(),
                'completed_courses' => $enrollments->where('status', 'completed')->count(),
                'pending_requests' => $pendingRequests->count(),
                'average_progress' => $avgProgress,
                'learning_hours' => round($learningMinutes / 60, 1),
                'upcoming_classes' => $upcomingClasses->count(),
                'pending_assignments' => $pendingAssignments->count() + $pendingTasksCount,
                'certificates_count' => $certificates->count(),
            ],
            'continue_learning' => $continueLearning,
            'enrollments' => $enrollments,
            'pending_requests' => $pendingRequests,
            'upcoming_classes' => $upcomingClasses,
            'pending_assignments' => $pendingAssignments,
            'certificates' => $certificates,
            'recent_quiz_attempts' => $quizAttempts,
            'recent_lessons' => $recentLessons,
        ]);
    }
}
