<?php

namespace App\Services;

use App\Models\Course;
use App\Models\Notification;
use App\Models\Role;
use App\Models\TrainerAssignment;
use App\Models\User;
use Illuminate\Support\Collection;

class TenantAccessService
{
    public static function notify(
        int $userId,
        string $title,
        string $message,
        string $type = 'info',
        ?string $actionUrl = null,
        ?int $companyId = null
    ): Notification {
        return Notification::create([
            'company_id' => $companyId,
            'user_id' => $userId,
            'title' => $title,
            'message' => $message,
            'type' => $type,
            'action_url' => $actionUrl,
            'is_read' => false,
        ]);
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
     * IDs of courses a trainer is permitted to manage or teach
     * (courses they instruct directly + courses assigned via trainer_assignments).
     */
    public static function trainerCourseIds(User $trainer): Collection
    {
        $direct = Course::where('instructor_id', $trainer->id)->pluck('id');

        $assigned = TrainerAssignment::where('trainer_id', $trainer->id)
            ->whereIn('status', ['assigned', 'active', 'completed'])
            ->whereNotNull('course_id')
            ->pluck('course_id');

        return $direct->merge($assigned)->unique()->values();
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
            return (int) $course->company_id === (int) $user->company_id;
        }

        if ($user->isTrainer()) {
            return (int) $course->instructor_id === (int) $user->id
                || self::trainerCourseIds($user)->contains($course->id);
        }

        // Student can view published public courses or own-company courses,
        // while full lessons require active enrollment (checked separately).
        if ($user->isStudent()) {
            return $course->status === 'published'
                && ($course->is_public || (int) $course->company_id === (int) $user->company_id);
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
}
