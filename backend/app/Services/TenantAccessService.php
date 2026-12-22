<?php

namespace App\Services;

use App\Mail\PlatformNotificationMail;
use App\Models\Batch;
use App\Models\Company;
use App\Models\CompanyCourseOffering;
use App\Models\Course;
use App\Models\CourseTrainer;
use App\Models\Enrollment;
use App\Models\Institution;
use App\Models\Notification;
use App\Models\Role;
use App\Models\TrainerAssignment;
use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;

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

        $emailResult = null;
        if ($sendEmail) {
            $user = User::find($userId);
            $emailEnabled = $user?->notification_preferences['email'] ?? true;
            if ($user && $emailEnabled) {
                $emailResult = self::sendMailSafe(
                    $user->email,
                    new PlatformNotificationMail(
                        mailSubject: "PCS LearnSphere: {$title}",
                        recipientName: $user->name,
                        heading: $title,
                        lines: [$message],
                        actionLabel: $actionUrl ? 'Open PCS LearnSphere' : null,
                        actionUrl: $actionUrl ? rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/') . $actionUrl : null
                    ),
                    $type ?: 'notification',
                    [
                        'company_id' => $companyId ?? $user->company_id,
                        'recipient_user_id' => $user->id,
                    ]
                );
            }
        }

        return $notification;
    }

    public static function sendMailSafe(
        string $toEmail,
        PlatformNotificationMail $mailable,
        string $eventType = 'general',
        array $context = []
    ): array {
        return EmailDeliveryService::send($toEmail, $mailable, $eventType, $context);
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

        $batchIds = self::trainerBatchIds($trainer);
        $batchCourseIds = Batch::whereIn('id', $batchIds)->pluck('course_id')->filter();

        $shared = TrainerAssignment::where('trainer_id', $trainer->id)
            ->whereIn('status', ['assigned', 'active', 'completed'])
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhereDate('expires_at', '>=', now()->toDateString()))
            ->whereNotNull('course_id')
            ->pluck('course_id');

        $baseCourseIds = $direct->merge($coAssigned)->merge($batchCourseIds)->merge($shared)->unique()->values();
        $categoryIds = Course::whereIn('id', $batchCourseIds->merge($shared)->unique())->whereNotNull('category_id')->pluck('category_id')->unique();
        $categoryCourses = $categoryIds->isNotEmpty()
            ? Course::whereIn('category_id', $categoryIds)->pluck('id')
            : collect();

        return $baseCourseIds->merge($categoryCourses)->unique()->values();
    }

    /**
     * IDs of courses a student can access via active batch enrollments (including all courses in each enrolled category).
     */
    public static function studentCourseIds(User $student): Collection
    {
        $activeBatchEnrollments = Enrollment::where('user_id', $student->id)
            ->whereIn('status', self::ACTIVE_ENROLLMENT_STATUSES)
            ->whereNotNull('batch_id')
            ->get(['course_id', 'batch_id']);

        $enrolledIds = $activeBatchEnrollments->pluck('course_id')->filter();
        $batchIds = $activeBatchEnrollments->pluck('batch_id')->filter()->unique();
        $batchCourseIds = $batchIds->isNotEmpty()
            ? Batch::whereIn('id', $batchIds)->whereNotNull('course_id')->pluck('course_id')
            : collect();

        $directCourseIds = $enrolledIds->merge($batchCourseIds)->unique()->values();

        $categoryIds = Course::whereIn('id', $directCourseIds)
            ->whereNotNull('category_id')
            ->pluck('category_id')
            ->unique();

        $categoryCourses = $categoryIds->isNotEmpty()
            ? Course::whereIn('category_id', $categoryIds)->where('status', 'published')->pluck('id')
            : collect();

        return $directCourseIds->merge($categoryCourses)->unique()->values();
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

        $replacementBatches = DB::table('trainer_replacements')
            ->where('replacement_trainer_id', $trainer->id)
            ->where('status', 'active')
            ->pluck('batch_id');

        return $pivotBatches->merge($sharedBatches)->merge($replacementBatches)->unique()->values();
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

        if ($user->isOrganization()) {
            if ((int) $course->company_id === (int) $user->company_id) {
                return true;
            }
            if ($course->status !== 'published') {
                return false;
            }
            if ($course->is_public) {
                return true;
            }

            return CompanyCourseOffering::where('course_id', $course->id)
                ->where('company_id', $user->company_id)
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

            return self::studentCourseIds($user)->contains($course->id)
                || (int) $user->course_id === (int) $course->id;
        }

        return false;
    }

    public static function canManageCourse(User $user, Course $course): bool
    {
        return $user->isSuperAdmin();
    }

    /**
     * Checks whether a user can conduct learning activities (live classes, tasks, assignments, quizzes, attendance)
     * for a Course or specific Batch without granting Course CRUD permissions.
     */
    public static function canTeachOrManageActivity(User $user, Course $course, ?Batch $batch = null): bool
    {
        if ($user->isSuperAdmin()) {
            return true;
        }

        if ($batch) {
            return self::canManageBatch($user, $batch);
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

        if ($user->isOrganization()) {
            return (int) $batch->owner_company_id === (int) $user->company_id
                || $batch->participatingCompanies()->where('companies.id', $user->company_id)->exists()
                || Enrollment::where('batch_id', $batch->id)->where('company_id', $user->company_id)->exists();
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

    public static function canManageBatch(User $user, Batch $batch): bool
    {
        if ($user->isSuperAdmin()) {
            return true;
        }

        if ($user->isTrainer()) {
            return self::trainerBatchIds($user)->contains($batch->id);
        }

        return false;
    }

    public static function isOrganizationCompany(?Company $company, ?int $companyId = null): bool
    {
        if ($company) {
            return $company->company_type === 'organization';
        }
        if ($companyId) {
            return Company::where('id', $companyId)->where('company_type', 'organization')->exists();
        }
        return false;
    }

    /**
     * Enforce backend student privacy rules:
     * - Trainers see ONLY Student ID (user_code) and Name (no email, phone, or private info).
     * - Super Admin sees Organization Students' ID, Name, College, Course, Degree, Purpose,
     *   but MUST NOT see Organization Students' Email or Mobile Number.
     */
    public static function sanitizeStudentForViewer(User $student, User $viewer): array
    {
        $student->loadMissing(['company:id,vendor_code,organization_number,organization_code,company_name,company_type,organization_type', 'course:id,title,course_code', 'role:id,name,display_name', 'institution:id,institution_code,name,company_name,college_name,institution_type']);

        if ($viewer->isStudent()) {
            if ((int) $viewer->id !== (int) $student->id) {
                return ['id' => $student->id];
            }
            return [
                'id' => $student->id,
                'user_code' => $student->user_code,
                'name' => $student->name,
                'email' => $student->email,
                'phone' => $student->phone,
            ];
        }

        if ($viewer->isTrainer()) {
            return [
                'id' => $student->id,
                'user_code' => $student->user_code,
                'name' => $student->name,
            ];
        }

        $data = $student->toArray();
        $data['has_resume'] = (bool) $student->resume_path;
        $data['has_aadhaar_card'] = (bool) $student->aadhaar_card_path;
        $data['has_pan_card'] = (bool) $student->pan_card_path;
        $data['has_course_certificate'] = (bool) $student->course_certificate_path;
        $data['is_trainer_allocated'] = $student->isTrainerAllocated();

        if ($viewer->isSuperAdmin() && $student->role?->name === Role::STUDENT && self::isOrganizationCompany($student->company, $student->company_id)) {
            unset($data['email'], $data['phone']);
        }

        return $data;
    }

    public static function sanitizeTrainerForViewer(?User $trainer, User $viewer): ?array
    {
        if (! $trainer) {
            return null;
        }

        if ($viewer->isSuperAdmin()) {
            return $trainer->toArray();
        }

        if ($viewer->isOrganization() || $viewer->isStudent()) {
            $minimal = [
                'id' => $trainer->id,
                'user_code' => $trainer->user_code,
                'name' => $trainer->name,
            ];
            if ($trainer->relationLoaded('pivot') && $trainer->pivot) {
                $minimal['pivot'] = [
                    'is_primary' => (bool) ($trainer->pivot->is_primary ?? false),
                ];
            }
            return $minimal;
        }

        if ($viewer->isTrainer() && (int) $viewer->id === (int) $trainer->id) {
            return [
                'id' => $trainer->id,
                'user_code' => $trainer->user_code,
                'name' => $trainer->name,
            ];
        }

        return null;
    }

    /**
     * Sanitize a collection of trainers strictly according to the viewer's role.
     *
     * @param iterable<User> $trainers
     * @return array<int, array<string, mixed>>
     */
    public static function sanitizeTrainerList(iterable $trainers, User $viewer): array
    {
        $result = [];
        foreach ($trainers as $trainer) {
            $sanitized = self::sanitizeTrainerForViewer($trainer, $viewer);
            if ($sanitized !== null) {
                $result[] = $sanitized;
            }
        }
        return $result;
    }

    /**
     * Allocate a saved trainer candidate as an active Trainer and deliver credentials + notification.
     *
     * @param array<int>|null $eligibleCourseIds
     * @return array<string, mixed>
     */
    public static function allocateTrainerAccount(User $trainer, ?int $actorId = null, ?array $eligibleCourseIds = null): array
    {
        $trainer->loadMissing(['role', 'company', 'institution']);

        if ($trainer->isTrainerAllocated()) {
            return [
                'already_allocated' => true,
                'email_delivery' => null,
                'user' => $trainer,
            ];
        }

        $plainPassword = CodeGeneratorService::properPassword($trainer->name);

        DB::transaction(function () use ($trainer, $plainPassword, $actorId, $eligibleCourseIds) {
            $trainer->update([
                'password' => Hash::make($plainPassword),
                'status' => 'active',
                'trainer_allocated_at' => now(),
                'must_change_password' => false,
            ]);

            if ($eligibleCourseIds !== null) {
                $syncData = [];
                foreach ($eligibleCourseIds as $cid) {
                    $syncData[(int) $cid] = ['role_type' => 'co_trainer', 'assigned_by' => $actorId];
                }
                $trainer->taughtCourses()->sync($syncData);
            }
        });

        $trainer->refresh();
        $orgLabel = $trainer->institution?->name ?: ($trainer->company?->company_name ?? 'PCS LearnSphere');
        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');
        $loginUrl = "{$frontendUrl}/login";

        self::notify(
            $trainer->id,
            'Allocated as Trainer',
            "You have been assigned as a Trainer under {$orgLabel}. Your Trainer ID is {$trainer->user_code}.",
            'trainer_allocated',
            '/trainer/dashboard',
            $trainer->company_id,
            false
        );

        $emailResult = self::sendMailSafe(
            $trainer->email,
            new PlatformNotificationMail(
                mailSubject: 'PCS LearnSphere — Your Trainer ID & Login Credentials',
                recipientName: $trainer->name,
                heading: 'You Have Been Assigned as a Trainer',
                lines: [
                    "You have been allocated as a Trainer under {$orgLabel}.",
                    "Sign in using your Trainer ID ({$trainer->user_code}) and password below. Do NOT use email as your login username.",
                ],
                actionLabel: 'Sign In to PCS LearnSphere',
                actionUrl: $loginUrl,
                highlightBox: "Trainer ID: {$trainer->user_code}\nProgram / Organization: {$orgLabel}\nPassword: {$plainPassword}\nLogin URL: {$loginUrl}"
            ),
            'trainer_allocated',
            [
                'company_id' => $trainer->company_id,
                'recipient_user_id' => $trainer->id,
                'related_type' => User::class,
                'related_id' => $trainer->id,
            ]
        );

        AuditLogService::record(
            'trainer.allocated',
            "Super Admin allocated {$trainer->user_code} as Trainer.",
            $actorId,
            $trainer->company_id,
            User::class,
            $trainer->id,
            ['email_status' => $emailResult['status']]
        );

        return [
            'already_allocated' => false,
            'email_delivery' => $emailResult,
            'user' => $trainer,
        ];
    }

    /**
     * Subscriptions and plan quota limits are removed.
     */
    public static function checkOrganizationQuota(Company $company, string $resource): ?string
    {
        return null;
    }
}
