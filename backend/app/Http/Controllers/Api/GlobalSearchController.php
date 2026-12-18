<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Batch;
use App\Models\Company;
use App\Models\CompanyCourseOffering;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\Enrollment;
use App\Models\Institution;
use App\Models\Role;
use App\Models\User;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class GlobalSearchController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $query = trim((string) $request->query('q', ''));
        if (mb_strlen($query) < 2) {
            return response()->json(['results' => []]);
        }

        $user = $request->user()->load('role');
        $like = '%' . str_replace(['%', '_'], ['\\%', '\\_'], $query) . '%';
        $role = $user->role?->name;

        $results = [];

        if ($role === Role::SUPER_ADMIN) {
            $results = array_merge(
                $this->searchCoursesForSuperAdmin($like),
                $this->searchCategories($like, '/super-admin'),
                $this->searchBatchesForSuperAdmin($like),
                $this->searchUsersByRole($like, Role::TRAINER, 'Trainers', '/super-admin/trainers'),
                $this->searchUsersByRole($like, Role::STUDENT, 'Students', '/super-admin/students'),
                $this->searchInstitutions($like),
                $this->searchCompanies($like)
            );
        } elseif ($role === Role::ORGANIZATION) {
            $results = array_merge(
                $this->searchUsersByRole($like, Role::STUDENT, 'Students', '/organization/students', (int) $user->company_id),
                $this->searchCoursesForOrganization($like, (int) $user->company_id),
                $this->searchCategories($like, '/organization'),
                $this->searchBatchesForOrganization($like, (int) $user->company_id)
            );
        } elseif ($role === Role::TRAINER) {
            $courseIds = TenantAccessService::trainerCourseIds($user);
            $batchIds = TenantAccessService::trainerBatchIds($user);

            if ($courseIds->isNotEmpty()) {
                $results = array_merge(
                    $results,
                    $this->mapCourses(
                        Course::with('category:id,name')
                            ->whereIn('id', $courseIds)
                            ->where(fn ($q) => $q->where('title', 'like', $like)->orWhere('course_code', 'like', $like))
                            ->limit(5)
                            ->get(['id', 'title', 'course_code', 'category_id']),
                        '/trainer/courses'
                    )
                );
            }

            if ($batchIds->isNotEmpty()) {
                $results = array_merge(
                    $results,
                    $this->mapBatches(
                        Batch::with('course:id,title')
                            ->whereIn('id', $batchIds)
                            ->where(fn ($q) => $q->where('name', 'like', $like)->orWhere('batch_code', 'like', $like))
                            ->limit(5)
                            ->get(['id', 'name', 'batch_code', 'course_id', 'status']),
                        '/trainer/batches'
                    )
                );
            }
        } elseif ($role === Role::STUDENT) {
            $courseIds = TenantAccessService::studentCourseIds($user);
            $batchIds = Enrollment::where('user_id', $user->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->whereNotNull('batch_id')
                ->pluck('batch_id');

            if ($courseIds->isNotEmpty()) {
                $results = array_merge(
                    $results,
                    $this->mapCourses(
                        Course::with('category:id,name')
                            ->whereIn('id', $courseIds)
                            ->where(fn ($q) => $q->where('title', 'like', $like)->orWhere('course_code', 'like', $like))
                            ->limit(5)
                            ->get(['id', 'title', 'course_code', 'category_id']),
                        '/student/courses'
                    )
                );
            }

            if ($batchIds->isNotEmpty()) {
                $results = array_merge(
                    $results,
                    $this->mapBatches(
                        Batch::with('course:id,title')
                            ->whereIn('id', $batchIds)
                            ->where(fn ($q) => $q->where('name', 'like', $like)->orWhere('batch_code', 'like', $like))
                            ->limit(5)
                            ->get(['id', 'name', 'batch_code', 'course_id', 'status']),
                        '/student/batches'
                    )
                );
            }
        }

        return response()->json([
            'results' => array_slice($results, 0, 20),
        ]);
    }

    private function searchCoursesForSuperAdmin(string $like): array
    {
        $courses = Course::with('category:id,name')
            ->where(fn ($q) => $q->where('title', 'like', $like)->orWhere('course_code', 'like', $like))
            ->limit(5)
            ->get(['id', 'title', 'course_code', 'category_id']);

        return $this->mapCourses($courses, '/super-admin/courses');
    }

    private function searchCoursesForOrganization(string $like, int $companyId): array
    {
        $offeredIds = CompanyCourseOffering::where('company_id', $companyId)
            ->where('is_enabled', true)
            ->pluck('course_id');

        $courses = Course::with('category:id,name')
            ->where('status', 'published')
            ->where(fn ($q) => $q->where('is_public', true)
                ->orWhere('company_id', $companyId)
                ->orWhereIn('id', $offeredIds))
            ->where(fn ($q) => $q->where('title', 'like', $like)->orWhere('course_code', 'like', $like))
            ->limit(5)
            ->get(['id', 'title', 'course_code', 'category_id']);

        return $this->mapCourses($courses, '/organization/courses');
    }

    private function mapCourses($courses, string $basePath): array
    {
        return $courses->map(fn (Course $course) => [
            'id' => "course-{$course->id}",
            'category' => 'Courses',
            'title' => $course->title,
            'subtitle' => trim(implode(' · ', array_filter([$course->course_code, $course->category?->name]))),
            'to' => "{$basePath}/{$course->id}",
        ])->all();
    }

    private function searchCategories(string $like, string $rolePrefix): array
    {
        return CourseCategory::where('is_active', true)
            ->where(fn ($q) => $q->where('name', 'like', $like)->orWhere('slug', 'like', $like))
            ->limit(4)
            ->get(['id', 'name', 'description'])
            ->map(fn (CourseCategory $cat) => [
                'id' => "category-{$cat->id}",
                'category' => 'Categories',
                'title' => $cat->name,
                'subtitle' => $cat->description ?: 'Course curriculum category',
                'to' => "{$rolePrefix}/categories/{$cat->id}",
            ])
            ->all();
    }

    private function searchBatchesForSuperAdmin(string $like): array
    {
        $batches = Batch::with('course:id,title')
            ->where(fn ($q) => $q->where('name', 'like', $like)->orWhere('batch_code', 'like', $like))
            ->limit(5)
            ->get(['id', 'name', 'batch_code', 'course_id', 'status']);

        return $this->mapBatches($batches, '/super-admin/batches');
    }

    private function searchBatchesForOrganization(string $like, int $companyId): array
    {
        $batches = Batch::with('course:id,title')
            ->where(fn ($q) => $q->where('owner_company_id', $companyId)
                ->orWhereHas('participatingCompanies', fn ($sub) => $sub->where('companies.id', $companyId)))
            ->where(fn ($q) => $q->where('name', 'like', $like)->orWhere('batch_code', 'like', $like))
            ->limit(5)
            ->get(['id', 'name', 'batch_code', 'course_id', 'status']);

        return $this->mapBatches($batches, '/organization/batches');
    }

    private function mapBatches($batches, string $basePath): array
    {
        return $batches->map(fn (Batch $batch) => [
            'id' => "batch-{$batch->id}",
            'category' => 'Batches',
            'title' => $batch->name,
            'subtitle' => trim(implode(' · ', array_filter([$batch->batch_code, $batch->course?->title, $batch->status]))),
            'to' => "{$basePath}/{$batch->id}",
        ])->all();
    }

    private function searchUsersByRole(
        string $like,
        string $roleName,
        string $categoryLabel,
        string $basePath,
        ?int $companyId = null
    ): array {
        return User::whereHas('role', fn ($q) => $q->where('name', $roleName))
            ->when($companyId !== null, fn ($q) => $q->where('company_id', $companyId))
            ->where(fn ($q) => $q->where('name', 'like', $like)
                ->orWhere('email', 'like', $like)
                ->orWhere('user_code', 'like', $like)
                ->orWhere('college_name', 'like', $like))
            ->limit(5)
            ->get(['id', 'name', 'email', 'user_code', 'status'])
            ->map(fn (User $u) => [
                'id' => "user-{$u->id}",
                'category' => $categoryLabel,
                'title' => $u->name,
                'subtitle' => trim(implode(' · ', array_filter([$u->user_code, $u->email, $u->status]))),
                'to' => "{$basePath}/{$u->id}",
            ])
            ->all();
    }

    private function searchInstitutions(string $like): array
    {
        return Institution::where(fn ($q) => $q->where('name', 'like', $like)
            ->orWhere('company_name', 'like', $like)
            ->orWhere('institution_code', 'like', $like)
            ->orWhere('contact_email', 'like', $like)
            ->orWhere('city', 'like', $like))
            ->limit(4)
            ->get(['id', 'name', 'institution_code', 'city', 'status'])
            ->map(fn (Institution $inst) => [
                'id' => "institution-{$inst->id}",
                'category' => 'Institutions',
                'title' => $inst->name,
                'subtitle' => trim(implode(' · ', array_filter([$inst->institution_code, $inst->city, $inst->status]))),
                'to' => '/super-admin/institutions',
            ])
            ->all();
    }

    private function searchCompanies(string $like): array
    {
        return Company::where(fn ($q) => $q->where('company_name', 'like', $like)
            ->orWhere('organization_code', 'like', $like)
            ->orWhere('vendor_code', 'like', $like)
            ->orWhere('company_email', 'like', $like)
            ->orWhere('contact_person', 'like', $like))
            ->limit(4)
            ->get(['id', 'company_name', 'organization_number', 'organization_code', 'vendor_code', 'company_type', 'organization_type', 'status'])
            ->map(fn (Company $company) => [
                'id' => "company-{$company->id}",
                'category' => 'Organizations',
                'title' => $company->company_name,
                'subtitle' => trim(implode(' · ', array_filter([$company->organization_label, $company->organization_code ?? $company->vendor_code, $company->organization_type ?? $company->company_type, $company->status]))),
                'to' => '/super-admin/institutions',
            ])
            ->all();
    }
}
