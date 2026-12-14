<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\BatchController;
use App\Http\Controllers\Api\CourseController;
use App\Http\Controllers\Api\DailyTaskController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\DiscussionController;
use App\Http\Controllers\Api\EnrollmentPaymentController;
use App\Http\Controllers\Api\GlobalSearchController;
use App\Http\Controllers\Api\LearningActivityController;
use App\Http\Controllers\Api\LeaveReplacementFeedbackController;
use App\Http\Controllers\Api\MeetingScheduleController;
use App\Http\Controllers\Api\SuperAdminController;
use App\Http\Controllers\Api\TrainerSharingController;
use App\Http\Controllers\Api\VendorController;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;

// Public endpoints (Login, Admin Login, Vendor Registration, Forgot Password, Certificate Verification)
Route::prefix('auth')->middleware('throttle:auth')->group(function () {
    Route::post('/login', [AuthController::class, 'login']);
    Route::post('/admin-login', [AuthController::class, 'adminLogin']);
    Route::post('/register-vendor', [AuthController::class, 'registerVendor']);
    Route::post('/forgot-password', [AuthController::class, 'forgotPassword']);
    Route::post('/reset-password', [AuthController::class, 'resetPassword']);
});

Route::get('/public/companies', [AuthController::class, 'publicCompanies']);
Route::get('/public/certificates/verify/{certificateNumber}', [LearningActivityController::class, 'verifyPublicCertificate']);

// Public media serving ONLY for public branding assets (logos, avatars, course thumbnails)
Route::get('/storage/{path}', function (string $path) {
    $cleanPath = ltrim($path, '/');
    $allowedPrefixes = ['company_logos/', 'institution_logos/', 'course_thumbnails/', 'avatars/', 'certificate_templates/'];
    $allowed = false;
    foreach ($allowedPrefixes as $prefix) {
        if (str_starts_with($cleanPath, $prefix)) {
            $allowed = true;
            break;
        }
    }
    if (! $allowed || str_contains($cleanPath, '..') || ! Storage::disk('public')->exists($cleanPath)) {
        abort(404);
    }
    return response()->file(Storage::disk('public')->path($cleanPath));
})->where('path', '.*');

// Authenticated routes
Route::middleware('auth:sanctum')->group(function () {
    Route::get('/auth/me', [AuthController::class, 'me']);
    Route::put('/auth/profile', [AuthController::class, 'updateProfile']);
    Route::post('/auth/profile', [AuthController::class, 'updateProfile']);
    Route::post('/auth/setup-first-password', [AuthController::class, 'setupFirstPassword']);
    Route::put('/auth/password', [AuthController::class, 'updatePassword']);
    Route::post('/auth/logout', [AuthController::class, 'logout']);

    Route::get('/notifications', [LearningActivityController::class, 'notifications']);
    Route::patch('/notifications/{notification}/read', [LearningActivityController::class, 'markNotificationRead']);
    Route::post('/notifications/read-all', [LearningActivityController::class, 'markAllNotificationsRead']);

    // Active Company & Active User Protected Routes
    Route::middleware('active.company')->group(function () {
        Route::get('/search', GlobalSearchController::class);
        // Super Admin (PCS Owner)
        Route::middleware('role:super_admin')->prefix('super-admin')->group(function () {
            Route::get('/dashboard', [DashboardController::class, 'superAdmin']);
            Route::get('/companies', [SuperAdminController::class, 'companies']);
            Route::post('/companies', [SuperAdminController::class, 'storeCompany']);
            Route::patch('/companies/{company}/status', [SuperAdminController::class, 'updateCompanyStatus']);
            Route::get('/vendor-applications', [SuperAdminController::class, 'vendorApplications']);
            Route::get('/vendor-applications/{company}/proof', [SuperAdminController::class, 'viewVendorProof']);
            Route::post('/vendor-applications/{company}/approve', [SuperAdminController::class, 'approveVendorApplication']);
            Route::post('/vendor-applications/{company}/reject', [SuperAdminController::class, 'rejectVendorApplication']);
            Route::get('/institutions', [SuperAdminController::class, 'institutions']);
            Route::post('/institutions', [SuperAdminController::class, 'storeInstitution']);
            Route::get('/institutions/{institution}/id-proof', [SuperAdminController::class, 'viewInstitutionIdProof']);
            Route::put('/institutions/{institution}', [SuperAdminController::class, 'updateInstitution']);
            Route::post('/institutions/{institution}', [SuperAdminController::class, 'updateInstitution']);
            Route::post('/students/bulk', [SuperAdminController::class, 'bulkCreateInstitutionStudents']);
            Route::get('/users', [SuperAdminController::class, 'users']);
            Route::post('/users', [SuperAdminController::class, 'storeUser']);
            Route::get('/users/{user}', [SuperAdminController::class, 'userDetails']);
            Route::get('/users/{user}/resume', [SuperAdminController::class, 'viewUserResume']);
            Route::get('/users/{user}/documents/{documentType}', [SuperAdminController::class, 'viewUserDocument']);
            Route::put('/users/{user}', [SuperAdminController::class, 'updateUser']);
            Route::post('/users/{user}', [SuperAdminController::class, 'updateUser']);
            Route::patch('/users/{user}/status', [SuperAdminController::class, 'updateUserStatus']);
            Route::post('/users/{user}/allocate-trainer', [SuperAdminController::class, 'allocateTrainer']);
            Route::get('/courses/{course}/monitor', [SuperAdminController::class, 'courseMonitor']);
            Route::get('/categories', [SuperAdminController::class, 'categories']);
            Route::post('/categories', [SuperAdminController::class, 'storeCategory']);
            Route::delete('/categories/{category}', [SuperAdminController::class, 'deleteCategory']);
            Route::patch('/class-updates/{classUpdate}/confirm', [LearningActivityController::class, 'confirmClassUpdate']);
            Route::post('/reallocation-requests/{reallocationRequest}/resolve', [LeaveReplacementFeedbackController::class, 'resolveReallocationRequest']);
            Route::get('/reports', [SuperAdminController::class, 'reports']);
            Route::get('/reports/export', [SuperAdminController::class, 'exportReportCsv']);
            Route::get('/email-logs', [SuperAdminController::class, 'emailLogs']);
            Route::post('/email-logs/{emailLog}/resend', [SuperAdminController::class, 'resendEmailLog']);
            Route::get('/audit-logs', [SuperAdminController::class, 'auditLogs']);
            Route::get('/schedule-change-logs', [MeetingScheduleController::class, 'logs']);
            Route::patch('/meeting-schedules/{liveClass}', [MeetingScheduleController::class, 'superAdminUpdate']);
            Route::get('/settings', [SuperAdminController::class, 'settings']);
            Route::put('/settings', [SuperAdminController::class, 'updateSettings']);
        });

        // Vendor Admin (Tenant-Isolated — Student management, batch/attendance/progress/certificate viewing ONLY)
        Route::middleware('role:vendor')->prefix('vendor')->group(function () {
            Route::get('/dashboard', [DashboardController::class, 'vendor']);
            Route::get('/company', [VendorController::class, 'company']);
            Route::post('/company', [VendorController::class, 'updateCompany']);
            Route::put('/company', [VendorController::class, 'updateCompany']);
            Route::get('/users', [VendorController::class, 'users']);
            Route::post('/users', [VendorController::class, 'storeUser']);
            Route::get('/users/{user}', [VendorController::class, 'userDetails']);
            Route::put('/users/{user}', [VendorController::class, 'updateUser']);
            Route::post('/users/{user}/resend-credentials', [VendorController::class, 'resendCredentials']);
            Route::post('/users/bulk-import', [VendorController::class, 'bulkImportUsers']);
            Route::patch('/users/{user}/status', [VendorController::class, 'updateUserStatus']);
            Route::get('/enrollments', [VendorController::class, 'enrollments']);
            Route::get('/certificate-template', [VendorController::class, 'certificateTemplate']);
            Route::put('/certificate-template', [VendorController::class, 'updateCertificateTemplate']);
            Route::post('/certificate-template', [VendorController::class, 'updateCertificateTemplate']);
            Route::delete('/certificate-template', [VendorController::class, 'resetCertificateTemplate']);
            Route::post('/certificates/{certificate}/share', [VendorController::class, 'shareCertificate']);
            Route::get('/reports', [VendorController::class, 'reports']);
            Route::get('/reports/export', [VendorController::class, 'exportReportCsv']);
            Route::get('/email-logs', [VendorController::class, 'emailLogs']);
            Route::post('/email-logs/{emailLog}/resend', [VendorController::class, 'resendEmailLog']);
            Route::get('/audit-logs', [VendorController::class, 'auditLogs']);
        });

        // Trainer Dashboard
        Route::middleware('role:trainer')->prefix('trainer')->group(function () {
            Route::get('/dashboard', [DashboardController::class, 'trainer']);
        });

        // Student Dashboard
        Route::middleware('role:student')->prefix('student')->group(function () {
            Route::get('/dashboard', [DashboardController::class, 'student']);
        });

        // Courses, Modules, Lessons & Protected Resource Viewing (Super Admin manages Curriculum ONLY)
        Route::get('/categories', [CourseController::class, 'categories']);
        Route::get('/categories/{category}', [CourseController::class, 'showCategory']);
        Route::get('/instructors', [CourseController::class, 'instructors']);
        Route::get('/courses', [CourseController::class, 'index']);
        Route::get('/courses/{course}', [CourseController::class, 'show']);
        Route::post('/courses', [CourseController::class, 'store'])->middleware('role:super_admin');
        Route::put('/courses/{course}', [CourseController::class, 'update'])->middleware('role:super_admin');
        Route::post('/courses/{course}', [CourseController::class, 'update'])->middleware('role:super_admin');
        Route::delete('/courses/{course}', [CourseController::class, 'destroy'])->middleware('role:super_admin');

        Route::post('/courses/{course}/modules', [CourseController::class, 'storeModule'])->middleware('role:super_admin');
        Route::put('/modules/{module}', [CourseController::class, 'updateModule'])->middleware('role:super_admin');
        Route::post('/modules/{module}', [CourseController::class, 'updateModule'])->middleware('role:super_admin');
        Route::delete('/modules/{module}', [CourseController::class, 'destroyModule'])->middleware('role:super_admin');
        Route::post('/courses/{course}/lessons', [CourseController::class, 'storeCourseLesson'])->middleware('role:super_admin');
        Route::post('/modules/{module}/lessons', [CourseController::class, 'storeLesson'])->middleware('role:super_admin');
        Route::put('/lessons/{lesson}', [CourseController::class, 'updateLesson'])->middleware('role:super_admin');
        Route::post('/lessons/{lesson}', [CourseController::class, 'updateLesson'])->middleware('role:super_admin');
        Route::delete('/lessons/{lesson}', [CourseController::class, 'destroyLesson'])->middleware('role:super_admin');
        Route::get('/lessons/{lesson}/resource', [CourseController::class, 'viewLessonResource']);
        Route::post('/lessons/{lesson}/topics', [CourseController::class, 'toggleTopic'])->middleware('role:student');
        Route::post('/lessons/{lesson}/complete', [CourseController::class, 'completeLesson'])->middleware('role:student');

        // Batch Management (Super Admin creates & allocates batches ONLY)
        Route::get('/batches', [BatchController::class, 'index']);
        Route::get('/batches/eligible-students', [BatchController::class, 'eligibleStudents'])->middleware('role:super_admin');
        Route::post('/batches', [BatchController::class, 'store'])->middleware('role:super_admin');
        Route::get('/batches/{batch}', [BatchController::class, 'show']);
        Route::put('/batches/{batch}', [BatchController::class, 'update'])->middleware('role:super_admin');
        Route::patch('/batches/{batch}', [BatchController::class, 'update'])->middleware('role:super_admin');
        Route::delete('/batches/{batch}', [BatchController::class, 'destroy'])->middleware('role:super_admin');
        Route::post('/batches/{batch}/trainers', [BatchController::class, 'assignTrainers'])->middleware('role:super_admin');
        Route::post('/batches/{batch}/students', [BatchController::class, 'addStudent'])->middleware('role:super_admin');
        Route::post('/batches/{batch}/students/bulk', [BatchController::class, 'addStudents'])->middleware('role:super_admin');
        Route::get('/batches/{batch}/meeting-schedules', [MeetingScheduleController::class, 'index']);
        Route::post('/chatbot/schedule', [MeetingScheduleController::class, 'chatbot']);

        // Super Admin Batch / Trainer Allocation Requests & Availability
        Route::get('/enrollments/requests', [EnrollmentPaymentController::class, 'enrollmentRequests'])->middleware('role:super_admin,vendor');
        Route::post('/enrollments/{enrollment}/allocate', [EnrollmentPaymentController::class, 'allocateEnrollment'])->middleware('role:super_admin');
        Route::get('/pcs-trainers/available', [TrainerSharingController::class, 'availablePcsTrainers'])->middleware('role:super_admin');
        Route::get('/trainer-assignments', [TrainerSharingController::class, 'assignments'])->middleware('role:super_admin,trainer');
        Route::get('/trainer-availability', [TrainerSharingController::class, 'availability'])->middleware('role:super_admin,trainer');
        Route::post('/trainer-availability', [TrainerSharingController::class, 'storeAvailability'])->middleware('role:super_admin,trainer');
        Route::delete('/trainer-availability/{availability}', [TrainerSharingController::class, 'deleteAvailability'])->middleware('role:super_admin,trainer');

        // Live Classes (Saturday/Sunday Only, Time-Gated Meet Links), Completion Reports & Attendance
        Route::get('/live-classes', [LearningActivityController::class, 'liveClasses']);
        Route::post('/live-classes', [LearningActivityController::class, 'storeLiveClass'])->middleware('role:super_admin');
        Route::post('/live-classes/send-reminders', [LearningActivityController::class, 'triggerReminders'])->middleware('role:super_admin');
        Route::patch('/live-classes/{liveClass}/status', [LearningActivityController::class, 'updateLiveClassStatus'])->middleware('role:super_admin,trainer');
        Route::post('/live-classes/{liveClass}/join', [LearningActivityController::class, 'joinLiveClass']);
        Route::post('/live-classes/{liveClass}/complete-session', [LearningActivityController::class, 'completeSession'])->middleware('role:super_admin,trainer');
        Route::post('/live-classes/{liveClass}/class-update', [LearningActivityController::class, 'completeSession'])->middleware('role:super_admin,trainer');
        Route::get('/class-updates', [LearningActivityController::class, 'classUpdates'])->middleware('role:super_admin,vendor,trainer');
        Route::get('/attendance', [LearningActivityController::class, 'attendanceHistory']);
        Route::get('/live-classes/{liveClass}/attendance', [LearningActivityController::class, 'attendanceList'])->middleware('role:super_admin,trainer');
        Route::post('/live-classes/{liveClass}/attendance', [LearningActivityController::class, 'saveAttendance'])->middleware('role:super_admin,trainer');

        // Daily Tasks
        Route::get('/daily-tasks', [DailyTaskController::class, 'index']);
        Route::post('/daily-tasks', [DailyTaskController::class, 'store'])->middleware('role:super_admin,trainer');
        Route::get('/daily-tasks/{dailyTask}/attachment', [DailyTaskController::class, 'viewTaskAttachment']);
        Route::post('/daily-tasks/{dailyTask}/submit', [DailyTaskController::class, 'submit'])->middleware('role:student');
        Route::post('/daily-task-submissions/{submission}/grade', [DailyTaskController::class, 'grade'])->middleware('role:super_admin,trainer');
        Route::get('/daily-task-submissions/{submission}/file', [DailyTaskController::class, 'downloadFile']);

        // Batch Notes & Protected Resources (Inline viewing, View-only, No Download button for students)
        Route::get('/batch-notes', [LeaveReplacementFeedbackController::class, 'batchNotes']);
        Route::post('/batch-notes', [LeaveReplacementFeedbackController::class, 'storeBatchNote'])->middleware('role:super_admin,trainer');
        Route::get('/batch-notes/{batchNote}/view', [LeaveReplacementFeedbackController::class, 'viewBatchNoteFile']);

        // Student Leaves, Trainer Leaves, Replacement Trainers & Long-Absence Reallocation Requests
        Route::get('/student-leaves', [LeaveReplacementFeedbackController::class, 'studentLeaves']);
        Route::post('/student-leaves', [LeaveReplacementFeedbackController::class, 'storeStudentLeave'])->middleware('role:student');
        Route::patch('/student-leaves/{studentLeave}/review', [LeaveReplacementFeedbackController::class, 'reviewStudentLeave'])->middleware('role:super_admin,trainer');

        Route::get('/trainer-leaves', [LeaveReplacementFeedbackController::class, 'trainerLeaves']);
        Route::post('/trainer-leaves', [LeaveReplacementFeedbackController::class, 'storeTrainerLeave'])->middleware('role:trainer');
        Route::patch('/trainer-leaves/{trainerLeave}/review', [LeaveReplacementFeedbackController::class, 'reviewTrainerLeave'])->middleware('role:super_admin');

        Route::get('/trainer-replacements', [LeaveReplacementFeedbackController::class, 'trainerReplacements']);
        Route::post('/trainer-replacements', [LeaveReplacementFeedbackController::class, 'storeTrainerReplacement'])->middleware('role:super_admin');

        Route::get('/reallocation-requests', [LeaveReplacementFeedbackController::class, 'reallocationRequests']);
        Route::post('/reallocation-requests', [LeaveReplacementFeedbackController::class, 'storeReallocationRequest'])->middleware('role:student');

        // Course Feedback
        Route::get('/course-feedback', [LeaveReplacementFeedbackController::class, 'feedbackIndex']);
        Route::post('/course-feedback', [LeaveReplacementFeedbackController::class, 'storeFeedback'])->middleware('role:student');

        // Assignments & Quizzes
        Route::get('/assignments', [LearningActivityController::class, 'assignments']);
        Route::post('/assignments', [LearningActivityController::class, 'storeAssignment'])->middleware('role:super_admin,trainer');
        Route::post('/assignments/{assignment}/submit', [LearningActivityController::class, 'submitAssignment'])->middleware('role:student');
        Route::get('/submissions/{submission}/file', [LearningActivityController::class, 'downloadSubmissionFile']);
        Route::post('/submissions/{submission}/grade', [LearningActivityController::class, 'gradeSubmission'])->middleware('role:super_admin,trainer');

        Route::get('/quizzes', [LearningActivityController::class, 'quizzes']);
        Route::post('/quizzes', [LearningActivityController::class, 'storeQuiz'])->middleware('role:super_admin,trainer');
        Route::post('/quizzes/{quiz}/start', [LearningActivityController::class, 'startQuiz'])->middleware('role:student');
        Route::post('/quizzes/{quiz}/attempt', [LearningActivityController::class, 'submitQuizAttempt'])->middleware('role:student');
        Route::post('/quiz-attempts/{attempt}/grade', [LearningActivityController::class, 'gradeQuizAttempt'])->middleware('role:super_admin,trainer');

        // Batch Group Chat (No personal 1-to-1 chat)
        Route::get('/discussions', [DiscussionController::class, 'rooms']);
        Route::get('/discussions/{discussion}/messages', [DiscussionController::class, 'messages']);
        Route::post('/discussions/{discussion}/messages', [DiscussionController::class, 'sendMessage']);
        Route::get('/discussion-messages/{message}/attachment', [DiscussionController::class, 'attachmentView']);
        Route::post('/discussion-messages/{message}/vote', [DiscussionController::class, 'votePoll']);
        Route::patch('/discussion-messages/{message}', [DiscussionController::class, 'editMessage']);
        Route::delete('/discussion-messages/{message}', [DiscussionController::class, 'deleteMessage']);
        Route::post('/discussion-messages/{message}/react', [DiscussionController::class, 'reactMessage']);
        Route::patch('/discussion-messages/{message}/pin', [DiscussionController::class, 'togglePin']);

        // Certificates
        Route::get('/certificates', [LearningActivityController::class, 'certificates']);
        Route::get('/certificates/{certificate}/pdf', [LearningActivityController::class, 'downloadCertificatePdf']);
        Route::patch('/certificates/{certificate}/revoke', [LearningActivityController::class, 'revokeCertificate'])->middleware('role:super_admin');
    });
});
