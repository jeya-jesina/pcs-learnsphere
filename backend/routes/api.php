<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\CourseController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\EnrollmentPaymentController;
use App\Http\Controllers\Api\LearningActivityController;
use App\Http\Controllers\Api\SuperAdminController;
use App\Http\Controllers\Api\TrainerSharingController;
use App\Http\Controllers\Api\VendorController;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;

// Public endpoints (Login, Registration, Catalog Metadata)
Route::prefix('auth')->middleware('throttle:auth')->group(function () {
    Route::post('/login', [AuthController::class, 'login']);
    Route::post('/register-vendor', [AuthController::class, 'registerVendor']);
    Route::post('/register-student', [AuthController::class, 'registerStudent']);
    Route::post('/forgot-password', [AuthController::class, 'forgotPassword']);
    Route::post('/reset-password', [AuthController::class, 'resetPassword']);
});

Route::get('/public/companies', [AuthController::class, 'publicCompanies']);
Route::get('/public/subscription-plans', [AuthController::class, 'publicPlans']);

// Reliable uploaded media serving (works cleanly on Windows & Linux)
Route::get('/storage/{path}', function (string $path) {
    $cleanPath = ltrim($path, '/');
    if (str_contains($cleanPath, '..') || ! Storage::disk('public')->exists($cleanPath)) {
        abort(404);
    }
    return response()->file(Storage::disk('public')->path($cleanPath));
})->where('path', '.*');

// Authenticated routes (available even while vendor is pending approval/subscription)
Route::middleware('auth:sanctum')->group(function () {
    Route::get('/auth/me', [AuthController::class, 'me']);
    Route::put('/auth/profile', [AuthController::class, 'updateProfile']);
    Route::put('/auth/password', [AuthController::class, 'updatePassword']);
    Route::post('/auth/logout', [AuthController::class, 'logout']);

    Route::get('/notifications', [LearningActivityController::class, 'notifications']);
    Route::patch('/notifications/{notification}/read', [LearningActivityController::class, 'markNotificationRead']);
    Route::post('/notifications/read-all', [LearningActivityController::class, 'markAllNotificationsRead']);

    // Vendor onboarding & subscription activation endpoints
    Route::middleware('role:vendor')->prefix('vendor')->group(function () {
        Route::get('/company', [VendorController::class, 'company']);
        Route::get('/subscriptions', [VendorController::class, 'subscriptions']);
        Route::post('/subscriptions/checkout', [VendorController::class, 'checkoutSubscription']);
    });

    // Active Company & Active User Protected Routes
    Route::middleware('active.company')->group(function () {
        // Super Admin (PCS Owner)
        Route::middleware('role:super_admin')->prefix('super-admin')->group(function () {
            Route::get('/dashboard', [DashboardController::class, 'superAdmin']);
            Route::get('/companies', [SuperAdminController::class, 'companies']);
            Route::patch('/companies/{company}/status', [SuperAdminController::class, 'updateCompanyStatus']);
            Route::get('/users', [SuperAdminController::class, 'users']);
            Route::post('/users', [SuperAdminController::class, 'storeUser']);
            Route::patch('/users/{user}/status', [SuperAdminController::class, 'updateUserStatus']);
            Route::get('/plans', [SuperAdminController::class, 'plans']);
            Route::post('/plans', [SuperAdminController::class, 'storePlan']);
            Route::put('/plans/{plan}', [SuperAdminController::class, 'updatePlan']);
            Route::get('/categories', [SuperAdminController::class, 'categories']);
            Route::post('/categories', [SuperAdminController::class, 'storeCategory']);
            Route::delete('/categories/{category}', [SuperAdminController::class, 'deleteCategory']);
            Route::get('/payments', [SuperAdminController::class, 'payments']);
            Route::get('/reports', [SuperAdminController::class, 'reports']);
            Route::get('/settings', [SuperAdminController::class, 'settings']);
            Route::put('/settings', [SuperAdminController::class, 'updateSettings']);
        });

        // Vendor Admin (Tenant-Isolated)
        Route::middleware('role:vendor')->prefix('vendor')->group(function () {
            Route::get('/dashboard', [DashboardController::class, 'vendor']);
            Route::post('/company', [VendorController::class, 'updateCompany']);
            Route::put('/company', [VendorController::class, 'updateCompany']);
            Route::get('/users', [VendorController::class, 'users']);
            Route::post('/users', [VendorController::class, 'storeUser']);
            Route::patch('/users/{user}/status', [VendorController::class, 'updateUserStatus']);
            Route::get('/enrollments', [VendorController::class, 'enrollments']);
            Route::post('/enrollments', [VendorController::class, 'enrollStudent']);
            Route::get('/payments', [VendorController::class, 'payments']);
            Route::get('/reports', [VendorController::class, 'reports']);
        });

        // Trainer Dashboard
        Route::middleware('role:trainer')->prefix('trainer')->group(function () {
            Route::get('/dashboard', [DashboardController::class, 'trainer']);
        });

        // Student Dashboard
        Route::middleware('role:student')->prefix('student')->group(function () {
            Route::get('/dashboard', [DashboardController::class, 'student']);
        });

        // Courses, Modules, Lessons
        Route::get('/categories', [CourseController::class, 'categories']);
        Route::get('/instructors', [CourseController::class, 'instructors']);
        Route::get('/courses', [CourseController::class, 'index']);
        Route::get('/courses/{course}', [CourseController::class, 'show']);
        Route::post('/courses', [CourseController::class, 'store'])->middleware('role:super_admin,vendor,trainer');
        Route::put('/courses/{course}', [CourseController::class, 'update'])->middleware('role:super_admin,vendor,trainer');
        Route::post('/courses/{course}', [CourseController::class, 'update'])->middleware('role:super_admin,vendor,trainer');
        Route::delete('/courses/{course}', [CourseController::class, 'destroy'])->middleware('role:super_admin,vendor');

        Route::post('/courses/{course}/modules', [CourseController::class, 'storeModule'])->middleware('role:super_admin,vendor,trainer');
        Route::post('/modules/{module}/lessons', [CourseController::class, 'storeLesson'])->middleware('role:super_admin,vendor,trainer');
        Route::post('/lessons/{lesson}/complete', [CourseController::class, 'completeLesson'])->middleware('role:student');

        // Student Course Enrollment & Payments
        Route::post('/payments/course-order', [EnrollmentPaymentController::class, 'createCourseOrder'])->middleware('role:student');
        Route::post('/payments/course-verify', [EnrollmentPaymentController::class, 'verifyCoursePayment'])->middleware('role:student');
        Route::post('/courses/{course}/enroll', [EnrollmentPaymentController::class, 'enrollFree'])->middleware('role:student');
        Route::get('/payments', [EnrollmentPaymentController::class, 'myPayments']);

        // Trainer Sharing System
        Route::get('/trainer-requests', [TrainerSharingController::class, 'requests'])->middleware('role:super_admin,vendor');
        Route::post('/trainer-requests', [TrainerSharingController::class, 'storeRequest'])->middleware('role:vendor');
        Route::patch('/trainer-requests/{trainerRequest}/review', [TrainerSharingController::class, 'reviewRequest'])->middleware('role:super_admin');
        Route::get('/pcs-trainers/available', [TrainerSharingController::class, 'availablePcsTrainers'])->middleware('role:super_admin');
        Route::get('/trainer-assignments', [TrainerSharingController::class, 'assignments'])->middleware('role:super_admin,vendor,trainer');
        Route::post('/trainer-assignments', [TrainerSharingController::class, 'assignTrainer'])->middleware('role:super_admin');
        Route::patch('/trainer-assignments/{assignment}', [TrainerSharingController::class, 'updateAssignmentStatus'])->middleware('role:super_admin,trainer');
        Route::get('/trainer-availability', [TrainerSharingController::class, 'availability'])->middleware('role:super_admin,trainer');
        Route::post('/trainer-availability', [TrainerSharingController::class, 'storeAvailability'])->middleware('role:super_admin,trainer');
        Route::delete('/trainer-availability/{availability}', [TrainerSharingController::class, 'deleteAvailability'])->middleware('role:super_admin,trainer');

        // Live Classes, Attendance, Assignments, Quizzes, Certificates
        Route::get('/live-classes', [LearningActivityController::class, 'liveClasses']);
        Route::post('/live-classes', [LearningActivityController::class, 'storeLiveClass'])->middleware('role:super_admin,vendor,trainer');
        Route::get('/live-classes/{liveClass}/attendance', [LearningActivityController::class, 'attendanceList'])->middleware('role:super_admin,vendor,trainer');
        Route::post('/live-classes/{liveClass}/attendance', [LearningActivityController::class, 'saveAttendance'])->middleware('role:super_admin,vendor,trainer');

        Route::get('/assignments', [LearningActivityController::class, 'assignments']);
        Route::post('/assignments', [LearningActivityController::class, 'storeAssignment'])->middleware('role:super_admin,vendor,trainer');
        Route::post('/assignments/{assignment}/submit', [LearningActivityController::class, 'submitAssignment'])->middleware('role:student');
        Route::post('/submissions/{submission}/grade', [LearningActivityController::class, 'gradeSubmission'])->middleware('role:super_admin,vendor,trainer');

        Route::get('/quizzes', [LearningActivityController::class, 'quizzes']);
        Route::post('/quizzes', [LearningActivityController::class, 'storeQuiz'])->middleware('role:super_admin,vendor,trainer');
        Route::post('/quizzes/{quiz}/attempt', [LearningActivityController::class, 'submitQuizAttempt'])->middleware('role:student');

        Route::get('/certificates', [LearningActivityController::class, 'certificates']);
    });
});
