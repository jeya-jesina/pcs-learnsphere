<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Batch;
use App\Models\CompanyCourseOffering;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\CourseModule;
use App\Models\CourseTrainer;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\LessonProgress;
use App\Models\LiveClass;
use App\Models\Role;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\BatchScheduleConflictService;
use App\Services\CertificateService;
use App\Services\CodeGeneratorService;
use App\Services\MeetingScheduleService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class CourseController extends Controller
{
    public static function courseDurationDays(Course $course): int
    {
        if ($course->total_days !== null && (int) $course->total_days > 0) {
            return (int) $course->total_days;
        }
        if (preg_match('/^(\d+)\s*days?$/i', trim((string) $course->duration), $matches)) {
            return (int) $matches[1];
        }
        return 0;
    }

    public function categories(): JsonResponse
    {
        $categories = CourseCategory::where('is_active', true)
            ->withCount('courses')
            ->withSum('courses', 'total_days')
            ->orderBy('name')
            ->get()
            ->map(function (CourseCategory $category) {
                return [
                    ...$category->toArray(),
                    'modules_count' => (int) $category->courses_count,
                    'total_duration_days' => (int) ($category->courses_sum_total_days ?? 0),
                ];
            });

        return response()->json([
            'categories' => $categories,
        ]);
    }

    public function showCategory(Request $request, CourseCategory $category): JsonResponse
    {
        $user = $request->user()->load('role');

        return response()->json(self::buildCategoryCurriculumData($category, $user));
    }

    public static function buildCategoryCurriculumData(CourseCategory $category, User $user, ?Batch $batch = null): array
    {
        $trainerSelect = $user->isSuperAdmin() ? 'id,user_code,name,email,expertise,company_id' : 'id,user_code,name';
        $instructorSelect = $user->isSuperAdmin() ? 'id,user_code,name,email,expertise' : 'id,user_code,name';
        $coursesQuery = $category->courses()
            ->with([
                'company:id,company_name,company_type',
                'instructor:' . $instructorSelect,
                'trainers:' . $trainerSelect,
                'lessons' => fn ($q) => $q
                    ->orderByRaw('COALESCE(day_number, sort_order, id) ASC')
                    ->orderBy('sort_order')
                    ->orderBy('id'),
                'modules',
            ])
            ->withCount('lessons')
            ->orderBy('id');

        if ($batch === null) {
            if ($user->isOrganization()) {
                $offeredIds = CompanyCourseOffering::where('company_id', $user->company_id)
                    ->where('is_enabled', true)
                    ->pluck('course_id');
                $coursesQuery->where('status', 'published')
                    ->where(fn ($q) => $q->where('is_public', true)
                        ->orWhere('company_id', $user->company_id)
                        ->orWhereIn('id', $offeredIds));
            } elseif ($user->isTrainer()) {
                $coursesQuery->whereIn('id', TenantAccessService::trainerCourseIds($user));
            } elseif ($user->isStudent()) {
                $coursesQuery->whereIn('id', TenantAccessService::studentCourseIds($user));
            }
        }

        $courses = $coursesQuery->get();

        $courseIds = $courses->pluck('id');
        $enrollmentsMap = collect();
        $progressByCourse = collect();
        $completedLessonIds = collect();

        if ($user->isStudent() && $courses->isNotEmpty()) {
            $enrollmentsMap = Enrollment::with('batch:id,name,batch_code,schedule_summary')
                ->where('user_id', $user->id)
                ->when($batch, fn ($q) => $q->where('batch_id', $batch->id))
                ->whereIn('course_id', $courseIds)
                ->get()
                ->keyBy('course_id');

            $progressByCourse = LessonProgress::where('user_id', $user->id)
                ->whereIn('course_id', $courseIds)
                ->get()
                ->groupBy('lesson_id');

            $completedLessonIds = $progressByCourse
                ->filter(fn ($grp) => (bool) ($grp->first()?->is_completed ?? false))
                ->keys()
                ->map(fn ($id) => (int) $id)
                ->values();
        } elseif ($courses->isNotEmpty() && ($user->isTrainer() || $batch !== null)) {
            $trainerBatchIds = TenantAccessService::trainerBatchIds($user);
            $completedLessonIds = LiveClass::whereIn('course_id', $courseIds)
                ->whereNotNull('lesson_id')
                ->where(fn ($q) => $q->where('topic_completed', true)->orWhere('status', 'completed'))
                ->when($batch, fn ($q) => $q->where('batch_id', $batch->id))
                ->when(! $batch && $user->isTrainer(), fn ($q) => $q->where(fn ($sub) => $sub
                    ->where('trainer_id', $user->id)
                    ->orWhere('replacement_trainer_id', $user->id)
                    ->orWhereIn('batch_id', $trainerBatchIds)))
                ->pluck('lesson_id')
                ->unique()
                ->map(fn ($id) => (int) $id)
                ->values();
        }

        $hasCategoryAccess = ! $user->isStudent() || $batch !== null || Enrollment::where('user_id', $user->id)
            ->whereIn('course_id', $courseIds)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->whereNotNull('batch_id')
            ->exists();

        // Sequential day-by-day progression across ALL modules of the category
        $currentActiveLessonId = null;
        $nextUpcomingLessonId = null;
        if ($courses->isNotEmpty() && ($hasCategoryAccess || $user->isTrainer())) {
            foreach ($courses as $cItem) {
                foreach ($cItem->lessons as $lItem) {
                    if (! $completedLessonIds->contains((int) $lItem->id)) {
                        if ($currentActiveLessonId === null) {
                            $currentActiveLessonId = (int) $lItem->id;
                        } elseif ($nextUpcomingLessonId === null) {
                            $nextUpcomingLessonId = (int) $lItem->id;
                            break 2;
                        }
                    }
                }
            }
        }

        $fallbackEnrollment = $enrollmentsMap->first(fn ($en) => in_array($en->status, TenantAccessService::ACTIVE_ENROLLMENT_STATUSES, true) && ! empty($en->batch_id));

        $modules = $courses->values()->map(function (Course $course, int $idx) use (
            $user,
            $enrollmentsMap,
            $fallbackEnrollment,
            $hasCategoryAccess,
            $progressByCourse,
            $completedLessonIds,
            $currentActiveLessonId,
            $nextUpcomingLessonId
        ) {
            $enrollment = $enrollmentsMap[$course->id] ?? $fallbackEnrollment;
            $rawLessons = $course->lessons;

            $lessons = $rawLessons->values()->map(function (Lesson $lesson) use (
                $user,
                $hasCategoryAccess,
                $progressByCourse,
                $completedLessonIds,
                $currentActiveLessonId,
                $nextUpcomingLessonId
            ) {
                $prog = $progressByCourse->get($lesson->id)?->first();
                $isCompleted = $completedLessonIds->contains((int) $lesson->id);

                if ($user->isStudent()) {
                    if (! $hasCategoryAccess && ! $lesson->is_preview) {
                        $lessonStatus = 'locked';
                        $canViewLesson = false;
                    } elseif ($isCompleted) {
                        $lessonStatus = 'completed';
                        $canViewLesson = true;
                    } elseif ((int) $lesson->id === $currentActiveLessonId || $lesson->is_preview) {
                        $lessonStatus = 'in_progress';
                        $canViewLesson = true;
                    } elseif ((int) $lesson->id === $nextUpcomingLessonId) {
                        $lessonStatus = 'upcoming';
                        $canViewLesson = false;
                    } else {
                        $lessonStatus = 'locked';
                        $canViewLesson = false;
                    }
                } else {
                    if ($isCompleted) {
                        $lessonStatus = 'completed';
                    } elseif ((int) $lesson->id === $currentActiveLessonId) {
                        $lessonStatus = 'in_progress';
                    } else {
                        $lessonStatus = 'upcoming';
                    }
                    $canViewLesson = true;
                }

                return [
                    'id' => $lesson->id,
                    'course_id' => $lesson->course_id,
                    'module_id' => $lesson->module_id,
                    'title' => $lesson->title,
                    'lesson_type' => $lesson->lesson_type === 'video' ? 'notes' : $lesson->lesson_type,
                    'duration_minutes' => $lesson->duration_minutes,
                    'sort_order' => $lesson->sort_order,
                    'day_number' => $lesson->day_number,
                    'is_preview' => $lesson->is_preview,
                    'is_mandatory' => $lesson->is_mandatory,
                    'is_completed' => $isCompleted,
                    'completion_source' => $isCompleted ? ($prog?->completion_source ?: 'class_session') : null,
                    'completion_source_label' => ($isCompleted && $prog?->completion_source === 'study_materials')
                        ? 'Completed through Study Materials'
                        : null,
                    'lesson_status' => $lessonStatus,
                    'progress_status' => $lessonStatus,
                    'completed_topics' => $canViewLesson ? ($prog?->completed_topics ?? []) : [],
                    'locked' => ! $canViewLesson,
                    'content' => $canViewLesson ? $lesson->content : null,
                    'notes_content' => $canViewLesson ? ($lesson->notes_content ?? $lesson->content) : null,
                    'topics' => $canViewLesson ? ($lesson->topics ?? []) : [],
                    'subtopics' => $canViewLesson ? ($lesson->subtopics ?? []) : [],
                    'learning_objectives' => $canViewLesson ? $lesson->learning_objectives : null,
                    'expected_completion' => $canViewLesson ? $lesson->expected_completion : null,
                    'external_links' => $canViewLesson ? ($lesson->external_links ?? []) : [],
                    'has_document' => (bool) $lesson->document_path,
                    'document_url' => $canViewLesson && $lesson->document_path ? url('/api/lessons/' . $lesson->id . '/resource') : null,
                ];
            });

            return [
                'module_number' => $idx + 1,
                'id' => $course->id,
                'course_id' => $course->id,
                'title' => $course->title,
                'description' => $course->description,
                'duration' => $course->duration,
                'duration_days' => self::courseDurationDays($course),
                'total_days' => $course->total_days,
                'skill_level' => $course->skill_level,
                'status' => $course->status,
                'thumbnail_url' => $course->thumbnail ? url('/api/storage/' . ltrim($course->thumbnail, '/')) : null,
                'has_full_access' => $hasCategoryAccess,
                'enrollment' => $enrollment,
                'instructor' => $user->isTrainer() ? null : TenantAccessService::sanitizeTrainerForViewer($course->instructor, $user),
                'trainers' => $user->isTrainer() ? [] : TenantAccessService::sanitizeTrainerList($course->trainers, $user),
                'lessons_count' => $lessons->count(),
                'completed_lessons_count' => $lessons->where('is_completed', true)->count(),
                'lessons' => $lessons,
            ];
        });

        return [
            'category' => [
                'id' => $category->id,
                'name' => $category->name,
                'slug' => $category->slug,
                'description' => $category->description,
            ],
            'modules_count' => $modules->count(),
            'total_duration_days' => $modules->sum('duration_days'),
            'total_lessons_count' => $modules->sum('lessons_count'),
            'completed_lessons_count' => $modules->sum('completed_lessons_count'),
            'has_full_access' => $hasCategoryAccess,
            'modules' => $modules,
        ];
    }

    public function index(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $search = $request->string('search')->toString();
        $categoryId = $request->integer('category_id') ?: null;
        $companyId = $request->integer('company_id') ?: null;

        $trainerSelect = $user->isSuperAdmin() ? 'id,user_code,name,email,expertise,company_id' : 'id,user_code,name';
        $instructorSelect = $user->isSuperAdmin() ? 'id,user_code,name,email,expertise' : 'id,user_code,name';
        $query = Course::with([
            'company:id,company_name,company_type',
            'category:id,name',
            'instructor:' . $instructorSelect,
            'trainers:' . $trainerSelect,
            'modules' => fn ($q) => $q->withCount('lessons')->orderBy('sort_order'),
        ])->withCount(['modules', 'lessons', 'enrollments', 'batches']);

        if ($user->isSuperAdmin()) {
            if ($companyId) {
                $query->where('company_id', $companyId);
            }
        } elseif ($user->isOrganization()) {
            $offeredIds = CompanyCourseOffering::where('company_id', $user->company_id)
                ->where('is_enabled', true)
                ->pluck('course_id');
            $query->where('status', 'published')
                ->where(fn ($q) => $q->where('is_public', true)
                    ->orWhere('company_id', $user->company_id)
                    ->orWhereIn('id', $offeredIds));
        } elseif ($user->isTrainer()) {
            $courseIds = TenantAccessService::trainerCourseIds($user);
            $query->whereIn('id', $courseIds);
        } elseif ($user->isStudent()) {
            if ($request->boolean('catalog')) {
                $offeredIds = CompanyCourseOffering::where('company_id', $user->company_id)
                    ->where('is_enabled', true)
                    ->pluck('course_id');
                $query->where('status', 'published')
                    ->where(fn ($q) => $q->where('is_public', true)
                        ->orWhere('company_id', $user->company_id)
                        ->orWhereIn('id', $offeredIds));
            } else {
                $enrolledIds = TenantAccessService::studentCourseIds($user);
                $query->whereIn('id', $enrolledIds);
            }
        }

        $courses = $query
            ->when($categoryId, fn ($q) => $q->where('category_id', $categoryId))
            ->when($search, fn ($q) => $q->where(function ($sub) use ($search) {
                $sub->where('title', 'like', "%{$search}%")
                    ->orWhere('description', 'like', "%{$search}%");
            }))
            ->latest()
            ->get();

        $enrolledMap = [];
        $offeringMap = [];
        if ($user->isStudent() || $user->isOrganization()) {
            $offeringMap = CompanyCourseOffering::where('company_id', $user->company_id)
                ->where('is_enabled', true)
                ->get()
                ->keyBy('course_id');
        }
        $batchCategoryEnrollMap = [];
        if ($user->isStudent()) {
            $studentEnrollments = Enrollment::with(['batch:id,name,batch_code,schedule_summary', 'course:id,category_id'])
                ->where('user_id', $user->id)
                ->get();
            $enrolledMap = $studentEnrollments->keyBy('course_id');
            foreach ($studentEnrollments as $en) {
                if (in_array($en->status, TenantAccessService::ACTIVE_ENROLLMENT_STATUSES, true)
                    && ! empty($en->batch_id)
                    && $en->course?->category_id
                    && ! isset($batchCategoryEnrollMap[$en->course->category_id])) {
                    $batchCategoryEnrollMap[$en->course->category_id] = $en;
                }
            }
        }

        $formatted = $courses->map(function (Course $course) use ($user, $enrolledMap, $batchCategoryEnrollMap, $offeringMap) {
            $enrollment = $enrolledMap[$course->id] ?? ($batchCategoryEnrollMap[$course->category_id] ?? null);
            $offering = $offeringMap[$course->id] ?? null;
            $effectiveFee = $offering && $offering->custom_fee !== null ? $offering->custom_fee : $course->price;

            $moduleTitles = $course->modules
                ->pluck('title')
                ->map(fn ($t) => trim((string) $t))
                ->filter(fn ($t) => $t !== '' && $t !== 'Daily Lesson Plan & Curriculum')
                ->values();

            $courseArr = $course->toArray();
            if ($user->isTrainer()) {
                $courseArr['instructor'] = null;
                $courseArr['trainers'] = [];
                unset($courseArr['enrollments_count']);
            } elseif ($user->isStudent()) {
                $courseArr['instructor'] = TenantAccessService::sanitizeTrainerForViewer($course->instructor, $user);
                $courseArr['trainers'] = TenantAccessService::sanitizeTrainerList($course->trainers, $user);
                unset($courseArr['enrollments_count']);
            } elseif ($user->isOrganization()) {
                $courseArr['instructor'] = TenantAccessService::sanitizeTrainerForViewer($course->instructor, $user);
                $courseArr['trainers'] = TenantAccessService::sanitizeTrainerList($course->trainers, $user);
            }

            return [
                ...$courseArr,
                'module_names' => $moduleTitles->isNotEmpty() ? $moduleTitles->implode(', ') : $course->title,
                'duration_days' => $this->courseDurationDays($course),
                'thumbnail_url' => $course->thumbnail ? url('/api/storage/' . ltrim($course->thumbnail, '/')) : null,
                'offering' => $offering,
                'effective_price' => $effectiveFee,
                'is_enrolled' => $enrollment !== null && in_array($enrollment->status, TenantAccessService::ACTIVE_ENROLLMENT_STATUSES, true),
                'enrollment_status' => $enrollment?->status,
                'enrollment' => $enrollment,
            ];
        });

        $coursesByCategory = $formatted->groupBy('category_id');
        $activeCategories = CourseCategory::where('is_active', true)
            ->when($categoryId, fn ($q) => $q->where('id', $categoryId))
            ->orderBy('name')
            ->get();

        $categoryGroups = $activeCategories
            ->map(function (CourseCategory $cat) use ($coursesByCategory) {
                $catCourses = $coursesByCategory->get($cat->id, collect())->values();

                return [
                    'id' => $cat->id,
                    'name' => $cat->name,
                    'slug' => $cat->slug,
                    'description' => $cat->description,
                    'modules_count' => $catCourses->count(),
                    'total_duration_days' => $catCourses->sum(fn (array $c) => (int) ($c['duration_days'] ?? 0)),
                    'courses' => $catCourses,
                ];
            })
            ->filter(function (array $group) use ($user, $search) {
                if ($search !== '') {
                    return $group['modules_count'] > 0;
                }
                return $user->isSuperAdmin() || $group['modules_count'] > 0;
            })
            ->values();

        return response()->json([
            'courses' => $formatted,
            'category_groups' => $categoryGroups,
        ]);
    }

    public function show(Request $request, Course $course): JsonResponse
    {
        $user = $request->user()->load('role');

        if (! TenantAccessService::canAccessCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden: you do not have access to this course.'], 403);
        }

        $trainerSelect = $user->isSuperAdmin() ? 'id,user_code,name,email,expertise,company_id' : 'id,user_code,name';
        $instructorSelect = $user->isSuperAdmin() ? 'id,user_code,name,email,expertise' : 'id,user_code,name';
        $batchTrainerSelect = $user->isSuperAdmin() ? 'id,user_code,name,email' : 'id,user_code,name';
        $course->load([
            'company:id,company_name,company_type',
            'category:id,name,description',
            'instructor:' . $instructorSelect,
            'trainers:' . $trainerSelect,
            'modules' => fn ($q) => $q->orderBy('sort_order')->orderBy('id'),
            'modules.lessons' => fn ($q) => $q
                ->orderByRaw('COALESCE(day_number, sort_order, id) ASC')
                ->orderBy('sort_order')
                ->orderBy('id'),
            'quizzes.questions',
            'assignments',
            'liveClasses',
            'dailyTasks',
            'batches' => fn ($q) => $q->with('trainers:' . $batchTrainerSelect),
        ]);

        $enrollment = null;
        $progressMap = collect();
        $hasFullAccess = ! $user->isStudent();

        if ($user->isStudent()) {
            $enrollment = Enrollment::with('batch:id,name,batch_code,schedule_summary')
                ->where('user_id', $user->id)
                ->where('course_id', $course->id)
                ->first();

            $hasBatchAccess = $enrollment !== null
                && in_array($enrollment->status, TenantAccessService::ACTIVE_ENROLLMENT_STATUSES, true)
                && ! empty($enrollment->batch_id);

            // Resolve active batch enrollment via batch.course_id or sibling course in the same category
            if (! $hasBatchAccess && TenantAccessService::studentCourseIds($user)->contains($course->id)) {
                $batchEnrollment = Enrollment::with('batch:id,name,batch_code,schedule_summary')
                    ->where('user_id', $user->id)
                    ->whereNotNull('batch_id')
                    ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                    ->where(function ($q) use ($course) {
                        $q->whereHas('batch', fn ($bq) => $bq->where('course_id', $course->id));
                        if ($course->category_id) {
                            $q->orWhereHas('course', fn ($cq) => $cq->where('category_id', $course->category_id));
                        }
                    })
                    ->first();

                if ($batchEnrollment) {
                    $enrollment = $batchEnrollment;
                    $hasBatchAccess = true;
                }
            }

            $hasFullAccess = $hasBatchAccess;

            if ($hasFullAccess) {
                $progressMap = LessonProgress::where('user_id', $user->id)
                    ->where('course_id', $course->id)
                    ->get()
                    ->keyBy('lesson_id');
            }
        }

        $offering = CompanyCourseOffering::where('company_id', $user->company_id)
            ->where('course_id', $course->id)
            ->where('is_enabled', true)
            ->first();

        // Sequential daily lesson unlock logic for students:
        // Before Day 1 is completed, Day 1 is in_progress (unlocked), Day 2 is upcoming, Day 3+ are locked.
        $orderedLessonIds = $course->modules
            ->flatMap(fn (CourseModule $m) => $m->lessons)
            ->sortBy(fn (Lesson $l) => [(int) ($l->day_number ?? $l->sort_order ?? 9999), (int) $l->sort_order, (int) $l->id])
            ->pluck('id')
            ->values();

        $currentActiveLessonId = null;
        $nextUpcomingLessonId = null;
        if ($user->isStudent() && $hasFullAccess) {
            foreach ($orderedLessonIds as $lid) {
                $prog = $progressMap[$lid] ?? null;
                if (! $prog || ! $prog->is_completed) {
                    if ($currentActiveLessonId === null) {
                        $currentActiveLessonId = $lid;
                    } elseif ($nextUpcomingLessonId === null) {
                        $nextUpcomingLessonId = $lid;
                        break;
                    }
                }
            }
        }

        $modules = $course->modules->values()->map(function (CourseModule $module, int $idx) use ($user, $hasFullAccess, $progressMap, $currentActiveLessonId, $nextUpcomingLessonId) {
            $sortedLessons = $module->lessons
                ->sortBy(fn (Lesson $l) => [(int) ($l->day_number ?? $l->sort_order ?? 9999), (int) $l->sort_order, (int) $l->id])
                ->values();

            $lessons = $sortedLessons->map(function (Lesson $lesson) use ($user, $hasFullAccess, $progressMap, $currentActiveLessonId, $nextUpcomingLessonId) {
                $progress = $progressMap[$lesson->id] ?? null;
                $isCompleted = (bool) ($progress?->is_completed ?? false);

                if ($user->isStudent()) {
                    if (! $hasFullAccess && ! $lesson->is_preview) {
                        $lessonStatus = 'locked';
                        $canViewLesson = false;
                    } elseif ($isCompleted) {
                        $lessonStatus = 'completed';
                        $canViewLesson = true;
                    } elseif ($lesson->id === $currentActiveLessonId || $lesson->is_preview) {
                        $lessonStatus = 'in_progress';
                        $canViewLesson = true;
                    } elseif ($lesson->id === $nextUpcomingLessonId) {
                        $lessonStatus = 'upcoming';
                        $canViewLesson = false;
                    } else {
                        $lessonStatus = 'locked';
                        $canViewLesson = false;
                    }
                } else {
                    $lessonStatus = $isCompleted ? 'completed' : 'in_progress';
                    $canViewLesson = true;
                }

                return [
                    'id' => $lesson->id,
                    'course_id' => $lesson->course_id,
                    'module_id' => $lesson->module_id,
                    'title' => $lesson->title,
                    'lesson_type' => $lesson->lesson_type === 'video' ? 'notes' : $lesson->lesson_type,
                    'duration_minutes' => $lesson->duration_minutes,
                    'sort_order' => $lesson->sort_order,
                    'day_number' => $lesson->day_number,
                    'is_preview' => $lesson->is_preview,
                    'is_mandatory' => $lesson->is_mandatory,
                    'is_completed' => $isCompleted,
                    'completion_source' => $isCompleted ? ($progress?->completion_source ?: 'class_session') : null,
                    'completion_source_label' => ($isCompleted && $progress?->completion_source === 'study_materials')
                        ? 'Completed through Study Materials'
                        : null,
                    'lesson_status' => $lessonStatus,
                    'progress_status' => $lessonStatus,
                    'completed_topics' => $canViewLesson ? ($progress?->completed_topics ?? []) : [],
                    'locked' => ! $canViewLesson,
                    'content' => $canViewLesson ? $lesson->content : null,
                    'notes_content' => $canViewLesson ? ($lesson->notes_content ?? $lesson->content) : null,
                    'topics' => $canViewLesson ? ($lesson->topics ?? []) : [],
                    'subtopics' => $canViewLesson ? ($lesson->subtopics ?? []) : [],
                    'learning_objectives' => $canViewLesson ? $lesson->learning_objectives : null,
                    'expected_completion' => $canViewLesson ? $lesson->expected_completion : null,
                    'external_links' => $canViewLesson ? ($lesson->external_links ?? []) : [],
                    'has_document' => (bool) $lesson->document_path,
                    'document_url' => $canViewLesson && $lesson->document_path ? url('/api/lessons/' . $lesson->id . '/resource') : null,
                ];
            });

            return [
                'module_number' => $idx + 1,
                'id' => $module->id,
                'course_id' => $module->course_id,
                'title' => $module->title,
                'description' => $module->description,
                'sort_order' => $module->sort_order,
                'unlock_rule' => $module->unlock_rule ?? 'always',
                'duration_days' => $lessons->count(),
                'lessons_count' => $lessons->count(),
                'completed_lessons_count' => $lessons->where('is_completed', true)->count(),
                'lessons' => $lessons,
            ];
        });

        $totalLessonsCount = $modules->sum('lessons_count');
        $totalDurationDays = $this->courseDurationDays($course) ?: $totalLessonsCount;

        $visibleBatches = $course->batches;
        if ($user->isStudent()) {
            $studentBatchIds = Enrollment::where('user_id', $user->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->whereNotNull('batch_id')
                ->pluck('batch_id');
            $visibleBatches = $course->batches
                ->whereIn('id', $studentBatchIds)
                ->map(function ($b) use ($user) {
                    $arr = $b->toArray();
                    $arr['trainers'] = TenantAccessService::sanitizeTrainerList($b->trainers, $user);
                    return $arr;
                })
                ->values();
        } elseif ($user->isOrganization()) {
            $orgBatchIds = Batch::where(fn ($q) => $q
                ->where('owner_company_id', $user->company_id)
                ->orWhereHas('participatingCompanies', fn ($sub) => $sub->where('companies.id', $user->company_id)))
                ->pluck('id');
            $visibleBatches = $course->batches
                ->whereIn('id', $orgBatchIds)
                ->map(function ($b) use ($user) {
                    $arr = $b->toArray();
                    $arr['trainers'] = TenantAccessService::sanitizeTrainerList($b->trainers, $user);
                    return $arr;
                })
                ->values();
        } elseif ($user->isTrainer()) {
            $trainerBatchIds = TenantAccessService::trainerBatchIds($user);
            $visibleBatches = $course->batches
                ->whereIn('id', $trainerBatchIds)
                ->map(fn ($b) => tap($b, fn ($batchModel) => $batchModel->setRelation('trainers', collect())))
                ->values();
        }

        return response()->json([
            'course' => [
                ...$course->only([
                    'id', 'company_id', 'category_id', 'instructor_id', 'title', 'slug', 'course_code',
                    'description', 'prerequisites', 'learning_objectives', 'syllabus',
                    'duration', 'total_days', 'total_hours', 'price', 'skill_level', 'status', 'is_public',
                    'completion_rules', 'requires_approval', 'feedback_enabled', 'certificate_enabled',
                    'start_date', 'end_date', 'created_at', 'updated_at',
                ]),
                'duration_days' => $totalDurationDays,
                'modules_count' => $modules->count(),
                'total_lessons_count' => $totalLessonsCount,
                'completed_lessons_count' => $modules->sum('completed_lessons_count'),
                'thumbnail_url' => $course->thumbnail ? url('/api/storage/' . ltrim($course->thumbnail, '/')) : null,
                'effective_price' => $offering && $offering->custom_fee !== null ? $offering->custom_fee : $course->price,
                'offering' => $offering,
                'company' => $course->company,
                'category' => $course->category,
                'instructor' => $user->isTrainer() ? null : TenantAccessService::sanitizeTrainerForViewer($course->instructor, $user),
                'trainers' => $user->isTrainer() ? [] : TenantAccessService::sanitizeTrainerList($course->trainers, $user),
                'batches' => $visibleBatches,
                'modules' => $modules,
                'quizzes' => $hasFullAccess ? $course->quizzes : [],
                'assignments' => $hasFullAccess ? $course->assignments : [],
                'daily_tasks' => $hasFullAccess ? $course->dailyTasks : [],
                'live_classes' => $hasFullAccess
                    ? $course->liveClasses
                        ->when($user->isStudent() && $enrollment?->batch_id, fn ($c) => $c->where('batch_id', $enrollment->batch_id))
                        ->values()
                        ->map(function ($lc) use ($user) {
                            $arr = $lc->toArray();
                            $access = $lc->accessState();
                            $arr['access_state'] = $access;
                            $arr['meeting_status'] = $access['meeting_status'];
                            if (! $user->isSuperAdmin() && ! $access['can_join']) {
                                $arr['meeting_url'] = null;
                            }
                            return $arr;
                        })
                    : [],
            ],
            'has_full_access' => $hasFullAccess,
            'enrollment' => $enrollment,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user()->load(['role', 'company']);
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can create or manage courses.'], 403);
        }

        $data = $request->validate([
            'title' => ['required_without:modules', 'nullable', 'string', 'max:255'],
            'course_code' => ['nullable', 'string', 'max:40', 'unique:courses,course_code'],
            'description' => ['required_without:modules', 'nullable', 'string'],
            'prerequisites' => ['nullable', 'string'],
            'learning_objectives' => ['nullable', 'array'],
            'syllabus' => ['nullable', 'string'],
            'category_id' => ['nullable', 'integer', 'exists:course_categories,id'],
            'duration' => ['sometimes', 'nullable', 'string', 'max:60'],
            'total_days' => ['nullable', 'integer', 'min:1', 'max:730'],
            'total_hours' => ['nullable', 'integer', 'min:1', 'max:5000'],
            'price' => ['nullable', 'numeric', 'min:0'],
            'skill_level' => ['sometimes', 'nullable', Rule::in(['beginner', 'intermediate', 'advanced'])],
            'status' => ['sometimes', Rule::in(['draft', 'published', 'archived'])],
            'is_public' => ['sometimes', 'boolean'],
            'requires_approval' => ['sometimes', 'boolean'],
            'feedback_enabled' => ['sometimes', 'boolean'],
            'certificate_enabled' => ['sometimes', 'boolean'],
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date', 'after_or_equal:start_date'],
            'completion_rules' => ['nullable', 'array'],
            'instructor_id' => ['nullable', 'integer', 'exists:users,id'],
            'trainer_ids' => ['nullable', 'array'],
            'trainer_ids.*' => ['integer', 'exists:users,id'],
            'offered_company_ids' => ['nullable', 'array'],
            'offered_company_ids.*' => ['integer', 'exists:companies,id'],
            'modules' => ['nullable', 'array'],
            'modules.*.title' => ['required', 'string', 'max:255'],
            'modules.*.description' => ['nullable', 'string'],
            'modules.*.unlock_rule' => ['nullable', Rule::in(['always', 'previous_module'])],
            'modules.*.lessons' => ['nullable', 'array'],
            'modules.*.lessons.*.day_number' => ['nullable', 'integer', 'min:1', 'max:730'],
            'modules.*.lessons.*.topic' => ['nullable', 'string', 'max:255'],
            'modules.*.lessons.*.title' => ['nullable', 'string', 'max:255'],
            'modules.*.lessons.*.notes_content' => ['nullable', 'string'],
            'modules.*.lessons.*.content' => ['nullable', 'string'],
            'modules.*.lessons.*.subtopics_text' => ['nullable', 'string'],
            'modules.*.lessons.*.duration_minutes' => ['nullable', 'integer', 'min:1', 'max:600'],
            'daily_plan' => ['nullable', 'array'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'thumbnail' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp', 'max:3072'],
        ]);

        $modulesInput = $data['modules'] ?? [];
        $resolvedTitle = trim((string) ($data['title'] ?? ''));
        if ($resolvedTitle === '' && ! empty($modulesInput)) {
            $resolvedTitle = collect($modulesInput)
                ->pluck('title')
                ->map(fn ($t) => trim((string) $t))
                ->filter()
                ->implode(', ');
        }
        if ($resolvedTitle === '') {
            return response()->json([
                'message' => 'Please enter at least one course/module name.',
                'errors' => ['title' => ['At least one course/module name is required.']],
            ], 422);
        }
        $data['title'] = $resolvedTitle;

        $resolvedDescription = trim((string) ($data['description'] ?? ''));
        if ($resolvedDescription === '' && ! empty($modulesInput)) {
            $resolvedDescription = collect($modulesInput)
                ->pluck('description')
                ->map(fn ($d) => trim((string) $d))
                ->filter()
                ->implode("\n\n");
        }
        if ($resolvedDescription === '') {
            return response()->json([
                'message' => 'Module description is required.',
                'errors' => ['description' => ['Module description is required.']],
            ], 422);
        }
        $data['description'] = $resolvedDescription;

        foreach ($modulesInput as $mIdx => $mod) {
            foreach (($mod['lessons'] ?? []) as $lIdx => $lessonRow) {
                $lessonTopic = trim((string) ($lessonRow['topic'] ?? $lessonRow['title'] ?? ''));
                if ($lessonTopic === '') {
                    $dayNum = $lIdx + 1;
                    return response()->json([
                        'message' => "Day {$dayNum}: Lesson topic is required.",
                        'errors' => [
                            "modules.{$mIdx}.lessons.{$lIdx}.topic" => ["Day {$dayNum}: Lesson topic is required."],
                        ],
                    ], 422);
                }
            }
        }

        $companyId = $user->isSuperAdmin() && ! empty($data['company_id'])
            ? (int) $data['company_id']
            : (int) $user->company_id;

        $isPublic = $user->isSuperAdmin() ? (bool) ($data['is_public'] ?? true) : false;

        $instructorId = $user->id;
        if (! empty($data['instructor_id'])) {
            $candidate = User::with('role')->findOrFail($data['instructor_id']);
            if (! $user->isSuperAdmin() && (int) $candidate->company_id !== $companyId) {
                return response()->json(['message' => 'Instructor must belong to your company.'], 403);
            }
            $instructorId = $candidate->id;
        }

        $thumbnailPath = null;
        if ($request->hasFile('thumbnail')) {
            $thumbnailPath = $request->file('thumbnail')->store('course_thumbnails', 'public');
        }

        $dailyPlan = $data['daily_plan'] ?? [];
        $moduleLessonsCount = collect($modulesInput)->sum(fn ($m) => collect($m['lessons'] ?? [])->filter(fn ($l) => trim((string) ($l['topic'] ?? $l['title'] ?? '')) !== '')->count());
        $totalDays = $data['total_days'] ?? ($moduleLessonsCount > 0 ? $moduleLessonsCount : (! empty($dailyPlan) ? count($dailyPlan) : null));
        $duration = ! empty($data['duration'])
            ? trim((string) $data['duration'])
            : ($totalDays ? "{$totalDays} Days" : 'Online / Offline');

        $course = DB::transaction(function () use ($data, $companyId, $instructorId, $thumbnailPath, $isPublic, $user, $dailyPlan, $totalDays, $duration) {
            $categoryId = ! empty($data['category_id']) ? (int) $data['category_id'] : null;
            if (! $categoryId) {
                $existingCategory = CourseCategory::where('is_active', true)
                    ->whereRaw('LOWER(name) = ?', [mb_strtolower($data['title'])])
                    ->first();

                if (! $existingCategory) {
                    $baseSlug = Str::slug($data['title']) ?: 'course';
                    $existingCategory = CourseCategory::create([
                        'company_id' => $companyId,
                        'name' => $data['title'],
                        'slug' => $baseSlug . '-' . Str::random(4),
                        'description' => $data['description'],
                        'icon' => 'BookOpen',
                        'is_active' => true,
                    ]);
                }

                $categoryId = $existingCategory->id;
            }

            $course = Course::create([
                'company_id' => $companyId,
                'category_id' => $categoryId,
                'instructor_id' => $instructorId,
                'title' => $data['title'],
                'slug' => Str::slug($data['title']) . '-' . Str::random(5),
                'course_code' => ! empty($data['course_code']) ? strtoupper(trim($data['course_code'])) : CodeGeneratorService::courseCode($data['title']),
                'description' => $data['description'],
                'prerequisites' => $data['prerequisites'] ?? null,
                'learning_objectives' => $data['learning_objectives'] ?? null,
                'syllabus' => $data['syllabus'] ?? null,
                'thumbnail' => $thumbnailPath,
                'duration' => $duration,
                'total_days' => $totalDays,
                'total_hours' => $data['total_hours'] ?? null,
                'price' => $data['price'] ?? 0,
                'skill_level' => $data['skill_level'] ?? 'intermediate',
                'status' => $data['status'] ?? 'published',
                'is_public' => $isPublic,
                'requires_approval' => $data['requires_approval'] ?? true,
                'feedback_enabled' => $data['feedback_enabled'] ?? true,
                'certificate_enabled' => $data['certificate_enabled'] ?? true,
                'start_date' => $data['start_date'] ?? null,
                'end_date' => $data['end_date'] ?? null,
                'completion_rules' => $data['completion_rules'] ?? [
                    'require_all_lessons' => true,
                    'require_quizzes_pass' => false,
                    'require_assignments' => false,
                    'require_daily_tasks' => false,
                    'min_attendance_percent' => 0,
                ],
            ]);

            $trainerIds = collect($data['trainer_ids'] ?? []);
            if ($trainerIds->isEmpty() && User::find($instructorId)?->isTrainer()) {
                $trainerIds->push($instructorId);
            }
            foreach ($trainerIds->unique()->filter() as $idx => $tid) {
                $course->trainers()->syncWithoutDetaching([
                    (int) $tid => [
                        'role_type' => ($idx === 0 || (int) $tid === (int) $instructorId) ? 'lead' : 'co_trainer',
                        'assigned_by' => $user->id,
                    ],
                ]);
            }

            if ($user->isSuperAdmin() && ! empty($data['offered_company_ids'])) {
                foreach ($data['offered_company_ids'] as $cid) {
                    CompanyCourseOffering::firstOrCreate(
                        ['company_id' => (int) $cid, 'course_id' => $course->id],
                        ['requires_approval' => true, 'is_enabled' => true]
                    );
                }
            }

            $this->syncInitialCurriculum($course, $data['modules'] ?? [], $dailyPlan);

            return $course;
        });

        AuditLogService::record('course.created', "Course '{$course->title}' ({$course->course_code}) created.", $user->id, $companyId, Course::class, $course->id, [], $request);

        return response()->json([
            'message' => 'Course created successfully.',
            'course' => $course->load(['category', 'instructor:id,name', 'trainers:id,user_code,name,email', 'modules.lessons', 'company:id,company_name']),
        ], 201);
    }

    public function update(Request $request, Course $course): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can edit courses.'], 403);
        }

        $data = $request->validate([
            'title' => ['sometimes', 'required', 'string', 'max:255'],
            'course_code' => ['nullable', 'string', 'max:40', Rule::unique('courses', 'course_code')->ignore($course->id)],
            'description' => ['sometimes', 'required', 'string'],
            'prerequisites' => ['nullable', 'string'],
            'learning_objectives' => ['nullable', 'array'],
            'syllabus' => ['nullable', 'string'],
            'category_id' => ['sometimes', 'integer', 'exists:course_categories,id'],
            'duration' => ['sometimes', 'string', 'max:60'],
            'total_days' => ['nullable', 'integer', 'min:1', 'max:730'],
            'total_hours' => ['nullable', 'integer', 'min:1', 'max:5000'],
            'price' => ['sometimes', 'numeric', 'min:0'],
            'skill_level' => ['sometimes', Rule::in(['beginner', 'intermediate', 'advanced'])],
            'status' => ['sometimes', Rule::in(['draft', 'published', 'archived'])],
            'is_public' => ['sometimes', 'boolean'],
            'requires_approval' => ['sometimes', 'boolean'],
            'feedback_enabled' => ['sometimes', 'boolean'],
            'certificate_enabled' => ['sometimes', 'boolean'],
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date'],
            'completion_rules' => ['nullable', 'array'],
            'trainer_ids' => ['nullable', 'array'],
            'trainer_ids.*' => ['integer', 'exists:users,id'],
            'offered_company_ids' => ['nullable', 'array'],
            'offered_company_ids.*' => ['integer', 'exists:companies,id'],
            'sync_modules' => ['sometimes', 'boolean'],
            'modules' => ['nullable', 'array'],
            'modules.*.id' => ['nullable', 'integer'],
            'modules.*.title' => ['required', 'string', 'max:255'],
            'modules.*.description' => ['nullable', 'string'],
            'modules.*.unlock_rule' => ['nullable', Rule::in(['always', 'previous_module'])],
            'modules.*.lessons' => ['nullable', 'array'],
            'modules.*.lessons.*.id' => ['nullable', 'integer'],
            'modules.*.lessons.*.day_number' => ['nullable', 'integer', 'min:1', 'max:730'],
            'modules.*.lessons.*.topic' => ['nullable', 'string', 'max:255'],
            'modules.*.lessons.*.title' => ['nullable', 'string', 'max:255'],
            'modules.*.lessons.*.notes_content' => ['nullable', 'string'],
            'modules.*.lessons.*.content' => ['nullable', 'string'],
            'modules.*.lessons.*.duration_minutes' => ['nullable', 'integer', 'min:1', 'max:600'],
            'daily_plan' => ['nullable', 'array'],
            'thumbnail' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp', 'max:3072'],
        ]);

        if (! $user->isSuperAdmin()) {
            unset($data['is_public'], $data['offered_company_ids']);
        }

        $syncModules = (bool) ($data['sync_modules'] ?? false);
        $modulesInput = $data['modules'] ?? null;

        if ($syncModules && is_array($modulesInput)) {
            if (empty($modulesInput)) {
                return response()->json([
                    'message' => 'A course must have at least one module.',
                    'errors' => ['modules' => ['At least one module is required.']],
                ], 422);
            }
            foreach ($modulesInput as $mIdx => $mod) {
                foreach (($mod['lessons'] ?? []) as $lIdx => $lessonRow) {
                    $lessonTopic = trim((string) ($lessonRow['topic'] ?? $lessonRow['title'] ?? ''));
                    if ($lessonTopic === '') {
                        $dayNum = $lIdx + 1;
                        return response()->json([
                            'message' => "Day {$dayNum}: Lesson topic is required.",
                            'errors' => [
                                "modules.{$mIdx}.lessons.{$lIdx}.topic" => ["Day {$dayNum}: Lesson topic is required."],
                            ],
                        ], 422);
                    }
                }
            }
        }

        if ($request->hasFile('thumbnail')) {
            $data['thumbnail'] = $request->file('thumbnail')->store('course_thumbnails', 'public');
        }

        $trainerIds = $data['trainer_ids'] ?? null;
        $offeredCompanyIds = $data['offered_company_ids'] ?? null;
        $dailyPlan = $data['daily_plan'] ?? null;
        unset($data['trainer_ids'], $data['offered_company_ids'], $data['daily_plan'], $data['modules'], $data['sync_modules']);

        DB::transaction(function () use ($course, $data, $trainerIds, $offeredCompanyIds, $dailyPlan, $modulesInput, $syncModules, $user) {
            if (! empty($data)) {
                $course->update($data);
            }

            if (is_array($trainerIds)) {
                $syncData = [];
                foreach ($trainerIds as $idx => $tid) {
                    $syncData[(int) $tid] = [
                        'role_type' => $idx === 0 ? 'lead' : 'co_trainer',
                        'assigned_by' => $user->id,
                    ];
                }
                $course->trainers()->sync($syncData);
            }

            if ($user->isSuperAdmin() && is_array($offeredCompanyIds)) {
                foreach ($offeredCompanyIds as $cid) {
                    CompanyCourseOffering::firstOrCreate(
                        ['company_id' => (int) $cid, 'course_id' => $course->id],
                        ['requires_approval' => true, 'is_enabled' => true]
                    );
                }
            }

            if ($syncModules && is_array($modulesInput)) {
                $keptModuleIds = [];
                foreach ($modulesInput as $mIdx => $modData) {
                    $modId = ! empty($modData['id']) ? (int) $modData['id'] : null;
                    $module = $modId
                        ? CourseModule::where('course_id', $course->id)->where('id', $modId)->first()
                        : null;

                    if ($module) {
                        $module->update([
                            'title' => trim((string) $modData['title']),
                            'description' => array_key_exists('description', $modData)
                                ? (trim((string) ($modData['description'] ?? '')) ?: null)
                                : $module->description,
                            'sort_order' => $mIdx + 1,
                            'unlock_rule' => $modData['unlock_rule'] ?? $module->unlock_rule ?? 'always',
                        ]);
                    } else {
                        $module = CourseModule::create([
                            'company_id' => $course->company_id,
                            'course_id' => $course->id,
                            'title' => trim((string) $modData['title']),
                            'description' => trim((string) ($modData['description'] ?? '')) ?: null,
                            'sort_order' => $mIdx + 1,
                            'unlock_rule' => $modData['unlock_rule'] ?? 'always',
                        ]);
                    }
                    $keptModuleIds[] = $module->id;

                    if (array_key_exists('lessons', $modData)) {
                        $keptLessonIds = [];
                        foreach (($modData['lessons'] ?? []) as $lIdx => $lData) {
                            $lessonId = ! empty($lData['id']) ? (int) $lData['id'] : null;
                            $lesson = $lessonId
                                ? Lesson::where('course_id', $course->id)->where('id', $lessonId)->first()
                                : null;

                            $lessonTitle = trim((string) ($lData['topic'] ?? $lData['title'] ?? ''));
                            $notes = array_key_exists('notes_content', $lData)
                                ? (string) ($lData['notes_content'] ?? '')
                                : (array_key_exists('content', $lData) ? (string) ($lData['content'] ?? '') : '');
                            $dayNumber = isset($lData['day_number']) && $lData['day_number'] !== ''
                                ? (int) $lData['day_number']
                                : ($lIdx + 1);
                            $durationMinutes = isset($lData['duration_minutes']) && $lData['duration_minutes'] !== ''
                                ? max(1, (int) $lData['duration_minutes'])
                                : ($lesson?->duration_minutes ?? 60);

                            if ($lesson) {
                                $lesson->update([
                                    'module_id' => $module->id,
                                    'title' => $lessonTitle,
                                    'day_number' => $dayNumber,
                                    'notes_content' => $notes,
                                    'content' => $lData['content'] ?? $notes,
                                    'duration_minutes' => $durationMinutes,
                                    'sort_order' => $lIdx + 1,
                                ]);
                            } else {
                                $lesson = Lesson::create([
                                    'company_id' => $course->company_id,
                                    'course_id' => $course->id,
                                    'module_id' => $module->id,
                                    'title' => $lessonTitle,
                                    'day_number' => $dayNumber,
                                    'topics' => [],
                                    'subtopics' => [],
                                    'notes_content' => $notes,
                                    'content' => $lData['content'] ?? $notes,
                                    'lesson_type' => 'notes',
                                    'duration_minutes' => $durationMinutes,
                                    'sort_order' => $lIdx + 1,
                                    'is_mandatory' => true,
                                ]);
                            }
                            $keptLessonIds[] = $lesson->id;
                        }

                        Lesson::where('module_id', $module->id)
                            ->when(! empty($keptLessonIds), fn ($q) => $q->whereNotIn('id', $keptLessonIds))
                            ->delete();
                    }
                }

                CourseModule::where('course_id', $course->id)
                    ->whereNotIn('id', $keptModuleIds)
                    ->delete();

                $this->recalculateCourseDays($course);
            } elseif (is_array($dailyPlan) && ! empty($dailyPlan)) {
                $this->syncInitialCurriculum($course, [], $dailyPlan);
                $this->recalculateCourseDays($course);
            }
        });

        AuditLogService::record('course.updated', "Course '{$course->title}' updated.", $user->id, $course->company_id, Course::class, $course->id, [], $request);

        return response()->json([
            'message' => 'Course updated.',
            'course' => $course->fresh(['category', 'instructor:id,name', 'trainers:id,user_code,name,email', 'modules.lessons', 'company:id,company_name']),
        ]);
    }

    public function destroy(Request $request, Course $course): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can delete courses.'], 403);
        }

        AuditLogService::record('course.deleted', "Course '{$course->title}' deleted.", $user->id, $course->company_id, Course::class, $course->id, [], $request);
        $course->delete();

        return response()->json(['message' => 'Course deleted.']);
    }

    public function storeModule(Request $request, Course $course): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can manage course modules.'], 403);
        }

        $data = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'sort_order' => ['nullable', 'integer', 'min:0'],
            'unlock_rule' => ['nullable', Rule::in(['always', 'previous_module'])],
        ]);

        $module = CourseModule::create([
            'company_id' => $course->company_id,
            'course_id' => $course->id,
            'title' => trim($data['title']),
            'description' => isset($data['description']) ? (trim((string) $data['description']) ?: null) : null,
            'sort_order' => $data['sort_order'] ?? ($course->modules()->count() + 1),
            'unlock_rule' => $data['unlock_rule'] ?? 'always',
        ]);

        return response()->json(['message' => 'Module added.', 'module' => $module], 201);
    }

    public function updateModule(Request $request, CourseModule $module): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can manage course modules.'], 403);
        }

        $data = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'sort_order' => ['nullable', 'integer', 'min:0'],
            'unlock_rule' => ['nullable', Rule::in(['always', 'previous_module'])],
        ]);

        $module->update([
            'title' => trim($data['title']),
            'description' => array_key_exists('description', $data)
                ? (trim((string) ($data['description'] ?? '')) ?: null)
                : $module->description,
            'sort_order' => $data['sort_order'] ?? $module->sort_order,
            'unlock_rule' => $data['unlock_rule'] ?? $module->unlock_rule,
        ]);

        return response()->json(['message' => 'Module updated.', 'module' => $module->fresh('lessons')]);
    }

    public function destroyModule(Request $request, CourseModule $module): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can manage course modules.'], 403);
        }

        $course = $module->course;
        if ($course && $course->modules()->count() <= 1) {
            return response()->json(['message' => 'A course must keep at least one module.'], 422);
        }

        DB::transaction(function () use ($module, $course) {
            $module->delete();

            if ($course) {
                $remainingModules = $course->modules()->orderBy('sort_order')->orderBy('id')->get();
                foreach ($remainingModules->values() as $idx => $mod) {
                    if ((int) $mod->sort_order !== $idx + 1) {
                        $mod->update(['sort_order' => $idx + 1]);
                    }
                }
                $this->recalculateCourseDays($course);
            }
        });

        return response()->json(['message' => 'Module deleted.']);
    }

    private function validateLessonRequest(Request $request, bool $isUpdate = false): array
    {
        return $request->validate([
            'title' => $isUpdate ? ['sometimes', 'required', 'string', 'max:255'] : ['required', 'string', 'max:255'],
            'day_number' => ['nullable', 'integer', 'min:1', 'max:730'],
            'content' => ['nullable', 'string'],
            'notes_content' => ['nullable', 'string'],
            'topics' => ['nullable', 'array'],
            'topics.*' => ['string', 'max:255'],
            'subtopics' => ['nullable', 'array'],
            'subtopics.*' => ['string', 'max:255'],
            'learning_objectives' => ['nullable', 'string'],
            'expected_completion' => ['nullable', 'string', 'max:255'],
            'external_links' => ['nullable', 'array'],
            'lesson_type' => [$isUpdate ? 'sometimes' : 'nullable', Rule::in(['text', 'notes', 'document', 'link', 'task', 'quiz'])],
            'document_file' => ['nullable', 'file', 'mimes:pdf,doc,docx,ppt,pptx,txt,png,jpg,jpeg', 'max:20480'],
            'duration_minutes' => ['nullable', 'integer', 'min:1', 'max:600'],
            'is_preview' => ['sometimes', 'boolean'],
            'is_mandatory' => ['sometimes', 'boolean'],
        ]);
    }

    private function createLessonInModule(Request $request, Course $course, CourseModule $module, array $data): Lesson
    {
        $documentPath = null;
        if ($request->hasFile('document_file')) {
            $documentPath = $request->file('document_file')->store('lesson_documents', 'local');
        }

        $nextDay = $module->lessons()->count() + 1;
        $notes = $data['notes_content'] ?? $data['content'] ?? null;

        return Lesson::create([
            'company_id' => $course->company_id,
            'course_id' => $course->id,
            'module_id' => $module->id,
            'title' => trim((string) $data['title']),
            'day_number' => $data['day_number'] ?? $nextDay,
            'content' => $data['content'] ?? $notes,
            'notes_content' => $notes,
            'topics' => $data['topics'] ?? [],
            'subtopics' => $data['subtopics'] ?? [],
            'learning_objectives' => $data['learning_objectives'] ?? null,
            'expected_completion' => $data['expected_completion'] ?? null,
            'external_links' => $data['external_links'] ?? [],
            'lesson_type' => $data['lesson_type'] ?? 'notes',
            'document_path' => $documentPath,
            'duration_minutes' => $data['duration_minutes'] ?? 60,
            'sort_order' => $nextDay,
            'is_preview' => $data['is_preview'] ?? false,
            'is_mandatory' => $data['is_mandatory'] ?? true,
        ]);
    }

    public function storeCourseLesson(Request $request, Course $course): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can manage course lessons.'], 403);
        }

        $data = $this->validateLessonRequest($request);

        $lesson = DB::transaction(function () use ($request, $course, $data) {
            $module = $course->modules()->first() ?? CourseModule::create([
                'company_id' => $course->company_id,
                'course_id' => $course->id,
                'title' => $course->title,
                'description' => $course->description,
                'sort_order' => 1,
                'unlock_rule' => 'always',
            ]);

            $created = $this->createLessonInModule($request, $course, $module, $data);
            $this->recalculateCourseDays($course);
            return $created;
        });

        return response()->json(['message' => 'Lesson added.', 'lesson' => $lesson->fresh()], 201);
    }

    public function storeLesson(Request $request, CourseModule $module): JsonResponse
    {
        $course = $module->course;
        $user = $request->user()->load('role');

        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can manage course lessons.'], 403);
        }

        $data = $this->validateLessonRequest($request);
        $lesson = DB::transaction(function () use ($request, $course, $module, $data) {
            $created = $this->createLessonInModule($request, $course, $module, $data);
            $this->recalculateCourseDays($course);
            return $created;
        });

        return response()->json(['message' => 'Lesson added.', 'lesson' => $lesson->fresh()], 201);
    }

    public function updateLesson(Request $request, Lesson $lesson): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can manage course lessons.'], 403);
        }

        $data = $this->validateLessonRequest($request, true);

        $documentPath = $lesson->document_path;
        if ($request->hasFile('document_file')) {
            $documentPath = $request->file('document_file')->store('lesson_documents', 'local');
        }

        $updatedLesson = DB::transaction(function () use ($lesson, $data, $documentPath) {
            $resolvedNotes = array_key_exists('notes_content', $data)
                ? ($data['notes_content'] ?? $data['content'] ?? '')
                : (array_key_exists('content', $data) ? $data['content'] : $lesson->notes_content);

            $lesson->update([
                'title' => array_key_exists('title', $data) ? trim((string) $data['title']) : $lesson->title,
                'day_number' => array_key_exists('day_number', $data) ? $data['day_number'] : $lesson->day_number,
                'content' => array_key_exists('content', $data) ? ($data['content'] ?? $resolvedNotes) : $resolvedNotes,
                'notes_content' => $resolvedNotes,
                'topics' => array_key_exists('topics', $data) ? ($data['topics'] ?? []) : $lesson->topics,
                'subtopics' => array_key_exists('subtopics', $data) ? ($data['subtopics'] ?? []) : $lesson->subtopics,
                'learning_objectives' => array_key_exists('learning_objectives', $data) ? $data['learning_objectives'] : $lesson->learning_objectives,
                'expected_completion' => array_key_exists('expected_completion', $data) ? $data['expected_completion'] : $lesson->expected_completion,
                'external_links' => array_key_exists('external_links', $data) ? ($data['external_links'] ?? []) : $lesson->external_links,
                'lesson_type' => $data['lesson_type'] ?? $lesson->lesson_type,
                'document_path' => $documentPath,
                'duration_minutes' => $data['duration_minutes'] ?? $lesson->duration_minutes,
                'is_preview' => array_key_exists('is_preview', $data) ? (bool) $data['is_preview'] : $lesson->is_preview,
                'is_mandatory' => array_key_exists('is_mandatory', $data) ? (bool) $data['is_mandatory'] : $lesson->is_mandatory,
            ]);

            if ($lesson->course) {
                $this->recalculateCourseDays($lesson->course);
            }

            return $lesson->fresh();
        });

        return response()->json(['message' => 'Lesson updated.', 'lesson' => $updatedLesson]);
    }

    public function destroyLesson(Request $request, Lesson $lesson): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can manage course lessons.'], 403);
        }

        $course = $lesson->course;
        $module = $lesson->module;

        DB::transaction(function () use ($lesson, $module, $course) {
            $lesson->delete();

            if ($module) {
                $this->resequenceModuleLessons($module);
            }
            if ($course) {
                $this->recalculateCourseDays($course);
            }
        });

        return response()->json(['message' => 'Lesson deleted.']);
    }

    public function viewLessonResource(Request $request, Lesson $lesson): BinaryFileResponse|JsonResponse
    {
        $user = $request->user()->load('role');
        $course = $lesson->course;

        if (! TenantAccessService::canAccessCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if ($user->isStudent() && ! $lesson->is_preview) {
            $hasAccess = Enrollment::where('user_id', $user->id)
                ->where('course_id', $course->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->exists() || TenantAccessService::studentCourseIds($user)->contains($course->id);
            if (! $hasAccess) {
                return response()->json(['message' => 'Enrollment required to access protected lesson material.'], 403);
            }
        }

        if (! $lesson->document_path) {
            return response()->json(['message' => 'Resource not found.'], 404);
        }

        $disk = Storage::disk('local')->exists($lesson->document_path) ? 'local' : 'public';
        if (! Storage::disk($disk)->exists($lesson->document_path)) {
            return response()->json(['message' => 'File not found.'], 404);
        }

        return response()->file(Storage::disk($disk)->path($lesson->document_path), [
            'Content-Disposition' => 'inline; filename="' . basename($lesson->document_path) . '"',
            'Cache-Control' => 'private, no-store, max-age=0',
        ]);
    }

    public function toggleTopic(Request $request, Lesson $lesson): JsonResponse
    {
        $user = $request->user();
        $course = $lesson->course;

        $enrollment = Enrollment::where('user_id', $user->id)
            ->where('course_id', $course->id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->first();

        if (! $enrollment && TenantAccessService::studentCourseIds($user)->contains($course->id) && $course->category_id) {
            $siblingEnrollment = Enrollment::where('user_id', $user->id)
                ->whereNotNull('batch_id')
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->whereHas('course', fn ($q) => $q->where('category_id', $course->category_id))
                ->first();
            if ($siblingEnrollment) {
                $enrollment = Enrollment::firstOrCreate(
                    ['user_id' => $user->id, 'course_id' => $course->id],
                    [
                        'company_id' => $siblingEnrollment->company_id,
                        'batch_id' => $siblingEnrollment->batch_id,
                        'status' => 'active',
                        'reviewed_by' => $siblingEnrollment->reviewed_by,
                        'reviewed_at' => $siblingEnrollment->reviewed_at,
                        'enrolled_at' => $siblingEnrollment->enrolled_at ?? now(),
                    ]
                );
            }
        }

        if (! $enrollment) {
            return response()->json(['message' => 'You must be enrolled in this course to track progress.'], 403);
        }

        $data = $request->validate([
            'topic' => ['required', 'string', 'max:255'],
        ]);

        $progress = LessonProgress::firstOrCreate(
            ['user_id' => $user->id, 'lesson_id' => $lesson->id],
            [
                'company_id' => $enrollment->company_id,
                'course_id' => $course->id,
                'status' => 'in_progress',
                'is_completed' => false,
                'started_at' => now(),
                'completed_topics' => [],
            ]
        );

        $topics = collect($progress->completed_topics ?? []);
        if ($topics->contains($data['topic'])) {
            $topics = $topics->reject(fn ($t) => $t === $data['topic'])->values();
        } else {
            $topics->push($data['topic']);
        }

        $progress->update([
            'completed_topics' => $topics->all(),
            'status' => $progress->is_completed ? 'completed' : 'in_progress',
            'started_at' => $progress->started_at ?? now(),
        ]);

        return response()->json(['progress' => $progress->fresh()]);
    }

    public function completeLesson(Request $request, Lesson $lesson): JsonResponse
    {
        return response()->json([
            'message' => 'Students cannot mark lessons completed themselves. Lesson completion is updated only after the Trainer submits and the authorized workflow confirms the class session.',
        ], 403);
    }

    public function instructors(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }
        $categoryId = $request->integer('category_id') ?: null;
        $courseId = $request->integer('course_id') ?: null;

        if ($categoryId || $courseId) {
            $mappedIds = collect();
            if ($categoryId) {
                $catCourses = Course::with(['trainers', 'instructor.role'])
                    ->where('category_id', $categoryId)
                    ->get();
                $mappedIds = $catCourses->flatMap(function (Course $c) {
                    $ids = $c->trainers->pluck('id');
                    if ($c->instructor?->isTrainer()) {
                        $ids = $ids->push($c->instructor_id);
                    }
                    return $ids;
                })->unique()->values();
            } elseif ($courseId) {
                $course = Course::with(['trainers', 'instructor.role'])->findOrFail($courseId);
                $mappedIds = $course->trainers->pluck('id')->unique()->values();
                if ($mappedIds->isEmpty() && $course->instructor?->isTrainer()) {
                    $mappedIds = collect([$course->instructor_id]);
                }
            }

            $eligibleQuery = User::with('company:id,company_name,organization_number,organization_code,vendor_code')
                ->whereHas('role', fn ($q) => $q->where('name', Role::TRAINER))
                ->whereIn('status', $user->isSuperAdmin() ? ['active', 'pending'] : ['active']);

            if ($mappedIds->isNotEmpty()) {
                $eligibleQuery->whereIn('id', $mappedIds);
            } elseif (! $user->isSuperAdmin()) {
                $eligibleQuery->where('company_id', $user->company_id);
            }

            $eligible = $eligibleQuery->get(['id', 'user_code', 'name', 'email', 'company_id', 'expertise', 'availability_notes', 'status', 'trainer_allocated_at']);

            $eligible = $this->attachTrainerConflictFlags($eligible, $request);

            return response()->json([
                'instructors' => $eligible,
                'filtered_by_category' => $categoryId,
                'filtered_by_course' => $courseId,
            ]);
        }

        $query = User::with('company:id,company_name,organization_number,organization_code,vendor_code')
            ->whereHas('role', fn ($q) => $q->where('name', Role::TRAINER))
            ->whereIn('status', $user->isSuperAdmin() ? ['active', 'pending'] : ['active']);

        if (! $user->isSuperAdmin()) {
            $query->where('company_id', $user->company_id);
        }

        $instructors = $this->attachTrainerConflictFlags(
            $query->get(['id', 'user_code', 'name', 'email', 'company_id', 'expertise', 'availability_notes', 'status', 'trainer_allocated_at']),
            $request
        );

        return response()->json(['instructors' => $instructors]);
    }

    private function attachTrainerConflictFlags($instructors, Request $request)
    {
        $startTime = $request->input('start_time');
        $startDate = $request->input('start_date');
        $excludeBatchId = $request->integer('exclude_batch_id') ?: null;

        if (! $startTime && ! $excludeBatchId) {
            return $instructors;
        }

        $candidateSchedule = null;
        if ($excludeBatchId && ! $startTime) {
            $batch = Batch::find($excludeBatchId);
            if ($batch) {
                $candidateSchedule = $batch;
            }
        } else {
            $rawDays = $request->input('class_days', []);
            if (is_string($rawDays)) {
                $rawDays = array_filter(array_map('trim', explode(',', $rawDays)));
            }
            $candidateSchedule = [
                'status' => 'active',
                'start_date' => $startDate ?: now()->toDateString(),
                'end_date' => $request->input('end_date') ?: null,
                'class_days' => is_array($rawDays) ? $rawDays : [],
                'start_time' => $startTime,
                'end_time' => $request->input('end_time') ?: null,
                'timezone' => $request->input('timezone') ?: 'Asia/Kolkata',
            ];
        }

        if (! $candidateSchedule) {
            return $instructors;
        }

        return $instructors->map(function ($trainer) use ($candidateSchedule, $excludeBatchId) {
            $conflict = BatchScheduleConflictService::findTrainerConflict((int) $trainer->id, $candidateSchedule, $excludeBatchId);
            $arr = $trainer->toArray();
            $arr['has_schedule_conflict'] = $conflict !== null;
            $arr['conflict_message'] = $conflict
                ? BatchScheduleConflictService::formatTrainerConflictMessage($trainer, $conflict)
                : null;
            return $arr;
        });
    }

    private function recalculateCourseDays(Course $course): void
    {
        $totalLessons = $course->lessons()->count();
        $course->update([
            'total_days' => $totalLessons > 0 ? $totalLessons : null,
            'duration' => $totalLessons > 0 ? "{$totalLessons} Days" : 'Online / Offline',
        ]);
    }

    private function resequenceModuleLessons(CourseModule $module): void
    {
        $remaining = $module->lessons()
            ->orderByRaw('COALESCE(day_number, sort_order, id) ASC')
            ->orderBy('sort_order')
            ->orderBy('id')
            ->get();

        foreach ($remaining->values() as $idx => $item) {
            $nextDay = $idx + 1;
            if ((int) $item->day_number !== $nextDay || (int) $item->sort_order !== $nextDay) {
                $item->update([
                    'day_number' => $nextDay,
                    'sort_order' => $nextDay,
                ]);
            }
        }
    }

    private function syncInitialCurriculum(Course $course, array $modules, array $dailyPlan): void
    {
        foreach ($modules as $idx => $mod) {
            if (empty($mod['title'])) {
                continue;
            }
            $module = CourseModule::create([
                'company_id' => $course->company_id,
                'course_id' => $course->id,
                'title' => trim((string) $mod['title']),
                'description' => $mod['description'] ?? null,
                'sort_order' => $idx + 1,
                'unlock_rule' => $mod['unlock_rule'] ?? 'always',
            ]);

            foreach (($mod['lessons'] ?? []) as $lIdx => $l) {
                $lessonTitle = trim((string) ($l['title'] ?? $l['topic'] ?? ''));
                if ($lessonTitle === '') {
                    continue;
                }
                $subtopics = is_array($l['subtopics'] ?? null)
                    ? $l['subtopics']
                    : array_values(array_filter(array_map('trim', explode(',', (string) ($l['subtopics_text'] ?? '')))));
                $notes = $l['notes_content'] ?? $l['notes'] ?? $l['content'] ?? null;

                Lesson::create([
                    'company_id' => $course->company_id,
                    'course_id' => $course->id,
                    'module_id' => $module->id,
                    'title' => $lessonTitle,
                    'day_number' => isset($l['day_number']) && $l['day_number'] !== '' ? (int) $l['day_number'] : ($lIdx + 1),
                    'topics' => is_array($l['topics'] ?? null) ? $l['topics'] : [],
                    'subtopics' => $subtopics,
                    'learning_objectives' => $l['learning_objectives'] ?? null,
                    'expected_completion' => $l['expected_completion'] ?? null,
                    'notes_content' => $notes,
                    'content' => $l['content'] ?? $notes,
                    'lesson_type' => $l['lesson_type'] ?? 'notes',
                    'duration_minutes' => (int) ($l['duration_minutes'] ?? 60),
                    'sort_order' => $lIdx + 1,
                    'is_mandatory' => $l['is_mandatory'] ?? true,
                ]);
            }
        }

        if (! empty($dailyPlan)) {
            $defaultModule = $course->modules()->first() ?? CourseModule::create([
                'company_id' => $course->company_id,
                'course_id' => $course->id,
                'title' => 'Daily Lesson Plan & Curriculum',
                'description' => 'Structured day-by-day training plan',
                'sort_order' => 1,
                'unlock_rule' => 'always',
            ]);

            foreach ($dailyPlan as $idx => $dayItem) {
                $topicTitle = trim((string) ($dayItem['topic'] ?? $dayItem['title'] ?? ''));
                if ($topicTitle === '') {
                    continue;
                }
                Lesson::create([
                    'company_id' => $course->company_id,
                    'course_id' => $course->id,
                    'module_id' => $defaultModule->id,
                    'title' => $topicTitle,
                    'day_number' => (int) ($dayItem['day_number'] ?? ($idx + 1)),
                    'topics' => is_array($dayItem['topics'] ?? null) ? $dayItem['topics'] : [],
                    'subtopics' => is_array($dayItem['subtopics'] ?? null)
                        ? $dayItem['subtopics']
                        : array_values(array_filter(array_map('trim', explode(',', (string) ($dayItem['subtopics_text'] ?? ''))))),
                    'learning_objectives' => $dayItem['learning_objectives'] ?? null,
                    'expected_completion' => $dayItem['expected_completion'] ?? null,
                    'notes_content' => $dayItem['notes'] ?? $dayItem['notes_content'] ?? null,
                    'content' => $dayItem['notes'] ?? $dayItem['notes_content'] ?? null,
                    'lesson_type' => 'notes',
                    'duration_minutes' => (int) ($dayItem['duration_minutes'] ?? 60),
                    'sort_order' => $defaultModule->lessons()->count() + 1,
                    'is_mandatory' => true,
                ]);
            }
        }
    }
}
