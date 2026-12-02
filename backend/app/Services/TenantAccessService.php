<?php

namespace App\Services;

use App\Mail\PlatformNotificationMail;
use App\Models\Batch;
use App\Models\Company;
use App\Models\CompanyCourseOffering;
use App\Models\Course;
use App\Models\CourseTrainer;
use App\Models\Enrollment;
use App\Models\Notification;
use App\Models\Role;
use App\Models\TrainerAssignment;
use App\Models\User;
use App\Models\VendorSubscription;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

class TenantAccessService
{
    public const ACTIVE_ENROLLMENT_STATUSES = ['active', 'enrolled', 'in_progress', 'completed', 'payment_successful'];

    public static function notify(
        int $userId,
        string $title,
        string $message,
        string $type = 'info',
        ?string $actionUrl = null,
        ?int $companyId = null,
        bool $sendEmail = false
    ): Notification {
        $notification = Notification::create([
            'company_id' => $companyId,
            'user_id' => $userId,
            'title' => $title,
            'message' => $message,
            'type' => $type,
            'action_url' => $actionUrl,
            'is_read' => false,
        ]);

        if ($sendEmail) {
            $user = User::find($userId);
            $emailEnabled = $user?->notification_preferences['email'] ?? true;
            if ($user && $emailEnabled) {
                self::sendMailSafe(
                    $user->email,
                    new PlatformNotificationMail(
                        mailSubject: "PCS LearnSphere: {$title}",
                        recipientName: $user->name,
                        heading: $title,
                        lines: [$message],
                        actionLabel: $actionUrl ? 'Open PCS LearnSphere' : null,
                        actionUrl: $actionUrl ? rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/') . $actionUrl : null
                    )
                );
            }
        }

        return $notification;
    }

    public static function sendMailSafe(string $toEmail, PlatformNotificationMail $mailable): void
    {
        try {
            Mail::to($toEmail)->queue($mailable);
        } catch (\Throwable $e) {
            Log::warning('Mail dispatch skipped or failed: ' . $e->getMessage(), ['to' => $toEmail]);
        }
    }

    public static function notifySuperAdmins(
        string $title,
        string $message,
        string $type = 'info',
        ?string $actionUrl = null
    ): void {
        $superAdminRoleId = Role::where('name', Role::SUPER_ADMIN)->value('id');
        if (! $superAdminRoleId) {
            return;
        }

        User::where('role_id', $superAdminRoleId)
            ->where('status', 'active')
            ->get()
            ->each(function (User $admin) use ($title, $message, $type, $actionUrl) {
                self::notify($admin->id, $title, $message, $type, $actionUrl, $admin->company_id);
            });
    }

    /**
     * IDs of courses a trainer is permitted to manage or teach.
     */
    public static function trainerCourseIds(User $trainer): Collection
    {
        $direct = Course::where('instructor_id', $trainer->id)->pluck('id');

        $coAssigned = CourseTrainer::where('trainer_id', $trainer->id)->pluck('course_id');

        $batchCourses = Batch::whereHas('trainers', fn ($q) => $q->where('users.id', $trainer->id))
            ->pluck('course_id');

        $shared = TrainerAssignment::where('trainer_id', $trainer->id)
            ->whereIn('status', ['assigned', 'active', 'completed'])
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhereDate('expires_at', '>=', now()->toDateString()))
            ->whereNotNull('course_id')
            ->pluck('course_id');

        return $direct->merge($coAssigned)->merge($batchCourses)->merge($shared)->unique()->values();
    }

    /**
     * IDs of batches assigned to a trainer.
     */
    public static function trainerBatchIds(User $trainer): Collection
    {
        $pivotBatches = DB::table('batch_trainers')
            ->where('trainer_id', $trainer->id)
            ->pluck('batch_id');

        $sharedBatches = TrainerAssignment::where('trainer_id', $trainer->id)
            ->whereIn('status', ['assigned', 'active'])
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhereDate('expires_at', '>=', now()->toDateString()))
            ->whereNotNull('batch_id')
            ->pluck('batch_id');

        return $pivotBatches->merge($sharedBatches)->unique()->values();
    }

    /**
     * IDs of companies a trainer is associated with (home company + shared assignments).
     */
    public static function trainerCompanyIds(User $trainer): Collection
    {
        $assigned = TrainerAssignment::where('trainer_id', $trainer->id)
            ->whereIn('status', ['assigned', 'active', 'completed'])
            ->pluck('company_id');

        return collect([$trainer->company_id])->merge($assigned)->unique()->values();
    }

    public static function canAccessCourse(User $user, Course $course): bool
    {
        if ($user->isSuperAdmin()) {
            return true;
        }

        if ($user->isVendor()) {
            return (int) $course->company_id === (int) $user->company_id
                || ($course->status === 'published' && $course->is_public)
                || CompanyCourseOffering::where('company_id', $user->company_id)
                    ->where('course_id', $course->id)
                    ->where('is_enabled', true)
                    ->exists();
        }

        if ($user->isTrainer()) {
            return (int) $course->instructor_id === (int) $user->id
                || self::trainerCourseIds($user)->contains($course->id);
        }

        if ($user->isStudent()) {
            if ($course->status !== 'published') {
                return false;
            }

            $offeredToCompany = CompanyCourseOffering::where('company_id', $user->company_id)
                ->where('course_id', $course->id)
                ->where('is_enabled', true)
                ->exists();

            $enrolled = Enrollment::where('user_id', $user->id)
                ->where('course_id', $course->id)
                ->exists();

            return $course->is_public
                || (int) $course->company_id === (int) $user->company_id
                || $offeredToCompany
                || $enrolled;
        }

        return false;
    }

    public static function canManageCourse(User $user, Course $course): bool
    {
        if ($user->isSuperAdmin()) {
            return true;
        }

        if ($user->isVendor()) {
            return (int) $course->company_id === (int) $user->company_id;
        }

        if ($user->isTrainer()) {
            return (int) $course->instructor_id === (int) $user->id
                || self::trainerCourseIds($user)->contains($course->id);
        }

        return false;
    }

    public static function canAccessBatch(User $user, Batch $batch): bool
    {
        if ($user->isSuperAdmin()) {
            return true;
        }

        if ($user->isVendor()) {
            return (int) $batch->owner_company_id === (int) $user->company_id
                || $batch->participatingCompanies()->where('companies.id', $user->company_id)->exists();
        }

        if ($user->isTrainer()) {
            return self::trainerBatchIds($user)->contains($batch->id)
                || (int) $batch->course?->instructor_id === (int) $user->id;
        }

        if ($user->isStudent()) {
            return Enrollment::where('user_id', $user->id)
                ->where('batch_id', $batch->id)
                ->whereIn('status', self::ACTIVE_ENROLLMENT_STATUSES)
                ->exists();
        }

        return false;
    }

    /**
     * Checks subscription plan quota for vendors before creating trainers, students, or courses.
     */
    public static function checkVendorQuota(Company $company, string $resource): ?string
    {
        if ($company->isOwner()) {
            return null;
        }

        $activeSub = VendorSubscription::with('plan')
            ->where('company_id', $company->id)
            ->where('status', 'active')
            ->latest()
            ->first();

        if (! $activeSub || ! $activeSub->plan) {
            return null;
        }

        $plan = $activeSub->plan;

        if ($resource === 'trainer') {
            $count = User::where('company_id', $company->id)
                ->whereHas('role', fn ($q) => $q->where('name', Role::TRAINER))
                ->count();
            if ($count >= (int) $plan->max_trainers) {
                return "Trainer quota reached ({$count}/{$plan->max_trainers}) on your {$plan->name} plan. Upgrade to add more trainers.";
            }
        }

        if ($resource === 'student') {
            $count = User::where('company_id', $company->id)
                ->whereHas('role', fn ($q) => $q->where('name', Role::STUDENT))
                ->count();
            if ($count >= (int) $plan->max_students) {
                return "Student quota reached ({$count}/{$plan->max_students}) on your {$plan->name} plan. Upgrade to add more students.";
            }
        }

        if ($resource === 'course') {
            $count = Course::where('company_id', $company->id)->count();
            if ($count >= (int) $plan->max_courses) {
                return "Course quota reached ({$count}/{$plan->max_courses}) on your {$plan->name} plan. Upgrade to create more courses.";
            }
        }

        return null;
    }
}
