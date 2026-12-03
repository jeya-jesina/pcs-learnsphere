<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CompanyCourseOffering;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\CourseModule;
use App\Models\CourseTrainer;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\LessonProgress;
use App\Models\Role;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\CertificateService;
use App\Services\CodeGeneratorService;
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
    public function categories(): JsonResponse
    {
        return response()->json([
            'categories' => CourseCategory::where('is_active', true)->orderBy('name')->get(),
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $search = $request->string('search')->toString();
        $categoryId = $request->integer('category_id') ?: null;
        $companyId = $request->integer('company_id') ?: null;

        $query = Course::with([
            'company:id,company_name,company_type',
            'category:id,name',
            'instructor:id,name,email,expertise',
            'trainers:id,name,email,expertise,company_id',
        ])->withCount(['modules', 'lessons', 'enrollments', 'batches']);

        if ($user->isSuperAdmin()) {
            if ($companyId) {
                $query->where('company_id', $companyId);
            }
        } elseif ($user->isVendor()) {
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
                $enrolledIds = Enrollment::where('user_id', $user->id)
                    ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                    ->whereNotNull('batch_id')
                    ->pluck('course_id');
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
        if ($user->isStudent() || $user->isVendor()) {
            $offeringMap = CompanyCourseOffering::where('company_id', $user->company_id)
                ->where('is_enabled', true)
                ->get()
                ->keyBy('course_id');
        }
        if ($user->isStudent()) {
            $enrolledMap = Enrollment::with('batch:id,name,batch_code,schedule_summary')
                ->where('user_id', $user->id)
                ->get()
                ->keyBy('course_id');
        }

        $formatted = $courses->map(function (Course $course) use ($enrolledMap, $offeringMap) {
            $enrollment = $enrolledMap[$course->id] ?? null;
            $offering = $offeringMap[$course->id] ?? null;
            $effectiveFee = $offering && $offering->custom_fee !== null ? $offering->custom_fee : $course->price;

            return [
                ...$course->toArray(),
                'thumbnail_url' => $course->thumbnail ? url('/api/storage/' . ltrim($course->thumbnail, '/')) : null,
                'offering' => $offering,
                'effective_price' => $effectiveFee,
                'is_enrolled' => $enrollment !== null && in_array($enrollment->status, TenantAccessService::ACTIVE_ENROLLMENT_STATUSES, true),
                'enrollment_status' => $enrollment?->status,
                'enrollment' => $enrollment,
            ];
        });

        return response()->json(['courses' => $formatted]);
    }

    public function show(Request $request, Course $course): JsonResponse
    {
        $user = $request->user()->load('role');

        if (! TenantAccessService::canAccessCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden: you do not have access to this course.'], 403);
        }

        $course->load([
            'company:id,company_name,company_type',
            'category:id,name',
            'instructor:id,name,email,expertise',
            'trainers:id,name,email,expertise,company_id',
            'modules.lessons',
            'quizzes.questions',
            'assignments',
            'liveClasses',
            'dailyTasks',
            'batches' => fn ($q) => $q->with('trainers:id,name,email'),
        ]);

        $enrollment = null;
        $progressMap = collect();
        $hasFullAccess = ! $user->isStudent();

        if ($user->isStudent()) {
            $enrollment = Enrollment::with('batch:id,name,batch_code,schedule_summary')
                ->where('user_id', $user->id)
                ->where('course_id', $course->id)
                ->first();

            $hasFullAccess = $enrollment !== null
                && in_array($enrollment->status, TenantAccessService::ACTIVE_ENROLLMENT_STATUSES, true)
                && ! empty($enrollment->batch_id);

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

        $modules = $course->modules->map(function (CourseModule $module) use ($user, $hasFullAccess, $progressMap, $currentActiveLessonId, $nextUpcomingLessonId) {
            $lessons = $module->lessons->map(function (Lesson $lesson) use ($user, $hasFullAccess, $progressMap, $currentActiveLessonId, $nextUpcomingLessonId) {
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
                    'module_id' => $lesson->module_id,
                    'title' => $lesson->title,
                    'lesson_type' => $lesson->lesson_type === 'video' ? 'notes' : $lesson->lesson_type,
                    'duration_minutes' => $lesson->duration_minutes,
                    'sort_order' => $lesson->sort_order,
                    'day_number' => $lesson->day_number,
                    'is_preview' => $lesson->is_preview,
                    'is_mandatory' => $lesson->is_mandatory,
                    'is_completed' => $isCompleted,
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
                'id' => $module->id,
                'title' => $module->title,
                'description' => $module->description,
                'sort_order' => $module->sort_order,
                'unlock_rule' => $module->unlock_rule ?? 'always',
                'lessons' => $lessons,
            ];
        });

        return response()->json([
            'course' => [
                ...$course->only([
                    'id', 'company_id', 'category_id', 'instructor_id', 'title', 'slug', 'course_code',
                    'description', 'prerequisites', 'learning_objectives', 'syllabus',
                    'duration', 'total_days', 'total_hours', 'price', 'skill_level', 'status', 'is_public',
                    'completion_rules', 'requires_approval', 'feedback_enabled', 'certificate_enabled',
                    'start_date', 'end_date', 'created_at', 'updated_at',
                ]),
                'thumbnail_url' => $course->thumbnail ? url('/api/storage/' . ltrim($course->thumbnail, '/')) : null,
                'effective_price' => $offering && $offering->custom_fee !== null ? $offering->custom_fee : $course->price,
                'offering' => $offering,
                'company' => $course->company,
                'category' => $course->category,
                'instructor' => $course->instructor,
                'trainers' => $course->trainers,
                'batches' => $course->batches,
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
                            if ($user->isStudent() && ! $access['can_join']) {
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
            'title' => ['required', 'string', 'max:255'],
            'course_code' => ['nullable', 'string', 'max:40', 'unique:courses,course_code'],
            'description' => ['required', 'string'],
            'prerequisites' => ['nullable', 'string'],
            'learning_objectives' => ['nullable', 'array'],
            'syllabus' => ['nullable', 'string'],
            'category_id' => ['required', 'integer', 'exists:course_categories,id'],
            'duration' => ['required', 'string', 'max:60'],
            'total_days' => ['nullable', 'integer', 'min:1', 'max:730'],
            'total_hours' => ['nullable', 'integer', 'min:1', 'max:5000'],
            'price' => ['nullable', 'numeric', 'min:0'],
            'skill_level' => ['required', Rule::in(['beginner', 'intermediate', 'advanced'])],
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
            'daily_plan' => ['nullable', 'array'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'thumbnail' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp', 'max:3072'],
        ]);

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

        $course = DB::transaction(function () use ($data, $companyId, $instructorId, $thumbnailPath, $isPublic, $user) {
            $course = Course::create([
                'company_id' => $companyId,
                'category_id' => $data['category_id'],
                'instructor_id' => $instructorId,
                'title' => $data['title'],
                'slug' => Str::slug($data['title']) . '-' . Str::random(5),
                'course_code' => ! empty($data['course_code']) ? strtoupper(trim($data['course_code'])) : CodeGeneratorService::courseCode(),
                'description' => $data['description'],
                'prerequisites' => $data['prerequisites'] ?? null,
                'learning_objectives' => $data['learning_objectives'] ?? null,
                'syllabus' => $data['syllabus'] ?? null,
                'thumbnail' => $thumbnailPath,
                'duration' => $data['duration'],
                'total_days' => $data['total_days'] ?? null,
                'total_hours' => $data['total_hours'] ?? null,
                'price' => $data['price'] ?? 0,
                'skill_level' => $data['skill_level'],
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

            $this->syncInitialCurriculum($course, $data['modules'] ?? [], $data['daily_plan'] ?? []);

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
            'title' => ['sometimes', 'string', 'max:255'],
            'course_code' => ['nullable', 'string', 'max:40', Rule::unique('courses', 'course_code')->ignore($course->id)],
            'description' => ['sometimes', 'string'],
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
            'daily_plan' => ['nullable', 'array'],
            'thumbnail' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp', 'max:3072'],
        ]);

        if (! $user->isSuperAdmin()) {
            unset($data['is_public'], $data['offered_company_ids']);
        }

        if ($request->hasFile('thumbnail')) {
            $data['thumbnail'] = $request->file('thumbnail')->store('course_thumbnails', 'public');
        }

        $trainerIds = $data['trainer_ids'] ?? null;
        $offeredCompanyIds = $data['offered_company_ids'] ?? null;
        $dailyPlan = $data['daily_plan'] ?? null;
        unset($data['trainer_ids'], $data['offered_company_ids'], $data['daily_plan']);

        $course->update($data);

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

        if (is_array($dailyPlan) && ! empty($dailyPlan)) {
            $this->syncInitialCurriculum($course, [], $dailyPlan);
        }

        AuditLogService::record('course.updated', "Course '{$course->title}' updated.", $user->id, $course->company_id, Course::class, $course->id, [], $request);

        return response()->json([
            'message' => 'Course updated.',
            'course' => $course->fresh(['category', 'instructor:id,name', 'trainers:id,user_code,name,email', 'modules.lessons']),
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
            'title' => $data['title'],
            'description' => $data['description'] ?? null,
            'sort_order' => $data['sort_order'] ?? ($course->modules()->count() + 1),
            'unlock_rule' => $data['unlock_rule'] ?? 'always',
        ]);

        return response()->json(['message' => 'Module added.', 'module' => $module], 201);
    }

    public function storeLesson(Request $request, CourseModule $module): JsonResponse
    {
        $course = $module->course;
        $user = $request->user()->load('role');

        if (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can manage course lessons.'], 403);
        }

        $data = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'day_number' => ['nullable', 'integer', 'min:1', 'max:365'],
            'content' => ['nullable', 'string'],
            'notes_content' => ['nullable', 'string'],
            'topics' => ['nullable', 'array'],
            'topics.*' => ['string', 'max:255'],
            'subtopics' => ['nullable', 'array'],
            'subtopics.*' => ['string', 'max:255'],
            'learning_objectives' => ['nullable', 'string'],
            'expected_completion' => ['nullable', 'string', 'max:255'],
            'external_links' => ['nullable', 'array'],
            'lesson_type' => ['required', Rule::in(['text', 'notes', 'document', 'link', 'task', 'quiz'])],
            'document_file' => ['nullable', 'file', 'mimes:pdf,doc,docx,ppt,pptx,txt,png,jpg,jpeg', 'max:20480'],
            'duration_minutes' => ['nullable', 'integer', 'min:1', 'max:600'],
            'is_preview' => ['sometimes', 'boolean'],
            'is_mandatory' => ['sometimes', 'boolean'],
        ]);

        $documentPath = null;
        if ($request->hasFile('document_file')) {
            $documentPath = $request->file('document_file')->store('lesson_documents', 'local');
        }

        $lesson = Lesson::create([
            'company_id' => $course->company_id,
            'course_id' => $course->id,
            'module_id' => $module->id,
            'title' => $data['title'],
            'day_number' => $data['day_number'] ?? null,
            'content' => $data['content'] ?? null,
            'notes_content' => $data['notes_content'] ?? $data['content'] ?? null,
            'topics' => $data['topics'] ?? [],
            'subtopics' => $data['subtopics'] ?? [],
            'learning_objectives' => $data['learning_objectives'] ?? null,
            'expected_completion' => $data['expected_completion'] ?? null,
            'external_links' => $data['external_links'] ?? [],
            'lesson_type' => $data['lesson_type'],
            'document_path' => $documentPath,
            'duration_minutes' => $data['duration_minutes'] ?? 15,
            'sort_order' => $module->lessons()->count() + 1,
            'is_preview' => $data['is_preview'] ?? false,
            'is_mandatory' => $data['is_mandatory'] ?? true,
        ]);

        return response()->json(['message' => 'Lesson added.', 'lesson' => $lesson], 201);
    }

    public function viewLessonResource(Request $request, Lesson $lesson): BinaryFileResponse|JsonResponse
    {
        $user = $request->user()->load('role');
        $course = $lesson->course;

        if (! TenantAccessService::canAccessCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if ($user->isStudent() && ! $lesson->is_preview) {
            $enrolled = Enrollment::where('user_id', $user->id)
                ->where('course_id', $course->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->exists();
            if (! $enrolled) {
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
        $courseId = $request->integer('course_id') ?: null;

        if ($courseId) {
            $course = Course::with('trainers')->findOrFail($courseId);
            $mappedIds = $course->trainers->pluck('id')->unique()->values();
            if ($mappedIds->isEmpty() && $course->instructor_id) {
                $mappedIds = collect([$course->instructor_id]);
            }

            $eligible = User::with('company:id,company_name,vendor_code')
                ->whereHas('role', fn ($q) => $q->where('name', Role::TRAINER))
                ->where('status', 'active')
                ->whereIn('id', $mappedIds)
                ->get(['id', 'user_code', 'name', 'email', 'company_id', 'expertise', 'availability_notes']);

            return response()->json(['instructors' => $eligible, 'filtered_by_course' => $courseId]);
        }

        $query = User::with('company:id,company_name,vendor_code')
            ->whereHas('role', fn ($q) => $q->where('name', Role::TRAINER))
            ->where('status', 'active');

        if (! $user->isSuperAdmin()) {
            $query->where('company_id', $user->company_id);
        }

        return response()->json(['instructors' => $query->get(['id', 'user_code', 'name', 'email', 'company_id', 'expertise', 'availability_notes'])]);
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
                'title' => $mod['title'],
                'description' => $mod['description'] ?? null,
                'sort_order' => $idx + 1,
                'unlock_rule' => $mod['unlock_rule'] ?? 'always',
            ]);

            foreach (($mod['lessons'] ?? []) as $lIdx => $l) {
                if (empty($l['title'])) {
                    continue;
                }
                Lesson::create([
                    'company_id' => $course->company_id,
                    'course_id' => $course->id,
                    'module_id' => $module->id,
                    'title' => $l['title'],
                    'day_number' => $l['day_number'] ?? null,
                    'topics' => $l['topics'] ?? [],
                    'subtopics' => $l['subtopics'] ?? [],
                    'learning_objectives' => $l['learning_objectives'] ?? null,
                    'expected_completion' => $l['expected_completion'] ?? null,
                    'notes_content' => $l['notes_content'] ?? $l['content'] ?? null,
                    'content' => $l['content'] ?? $l['notes_content'] ?? null,
                    'lesson_type' => $l['lesson_type'] ?? 'notes',
                    'duration_minutes' => (int) ($l['duration_minutes'] ?? 45),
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
