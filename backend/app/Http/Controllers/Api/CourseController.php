<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CompanyCourseOffering;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\CourseModule;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\LessonProgress;
use App\Models\Role;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\CertificateService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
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
            if ($request->boolean('catalog')) {
                $query->where('status', 'published')
                    ->where(fn ($q) => $q->where('company_id', $user->company_id)->orWhere('is_public', true));
            } else {
                $query->where('company_id', $user->company_id);
            }
        } elseif ($user->isTrainer()) {
            $courseIds = TenantAccessService::trainerCourseIds($user);
            $query->whereIn('id', $courseIds);
        } elseif ($user->isStudent()) {
            if ($request->boolean('catalog')) {
                $offeredCourseIds = CompanyCourseOffering::where('company_id', $user->company_id)
                    ->where('is_enabled', true)
                    ->pluck('course_id');

                $query->where('status', 'published')
                    ->where(function ($q) use ($user, $offeredCourseIds) {
                        $q->where('is_public', true)
                            ->orWhere('company_id', $user->company_id)
                            ->orWhereIn('id', $offeredCourseIds);
                    });
            } else {
                $enrolledIds = Enrollment::where('user_id', $user->id)
                    ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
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

            $hasFullAccess = $enrollment !== null && in_array($enrollment->status, TenantAccessService::ACTIVE_ENROLLMENT_STATUSES, true);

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

        $previousModuleCompleted = true;
        $modules = $course->modules->map(function (CourseModule $module) use ($hasFullAccess, $progressMap, &$previousModuleCompleted) {
            $moduleLockedByRule = $module->unlock_rule === 'previous_module' && ! $previousModuleCompleted;
            $lessons = $module->lessons->map(function (Lesson $lesson) use ($hasFullAccess, $progressMap, $moduleLockedByRule) {
                $canViewLesson = ($hasFullAccess && ! $moduleLockedByRule) || $lesson->is_preview;
                $progress = $progressMap[$lesson->id] ?? null;
                $isCompleted = (bool) ($progress?->is_completed ?? false);

                return [
                    'id' => $lesson->id,
                    'module_id' => $lesson->module_id,
                    'title' => $lesson->title,
                    'lesson_type' => $lesson->lesson_type === 'video' ? 'notes' : $lesson->lesson_type,
                    'duration_minutes' => $lesson->duration_minutes,
                    'sort_order' => $lesson->sort_order,
                    'is_preview' => $lesson->is_preview,
                    'is_mandatory' => $lesson->is_mandatory,
                    'is_completed' => $isCompleted,
                    'progress_status' => $canViewLesson ? ($progress?->status ?? 'not_started') : 'locked',
                    'completed_topics' => $canViewLesson ? ($progress?->completed_topics ?? []) : [],
                    'locked' => ! $canViewLesson,
                    'content' => $canViewLesson ? $lesson->content : null,
                    'notes_content' => $canViewLesson ? ($lesson->notes_content ?? $lesson->content) : null,
                    'topics' => $canViewLesson ? ($lesson->topics ?? []) : [],
                    'external_links' => $canViewLesson ? ($lesson->external_links ?? []) : [],
                    'has_document' => (bool) $lesson->document_path,
                    'document_url' => $canViewLesson && $lesson->document_path ? url('/api/lessons/' . $lesson->id . '/resource') : null,
                ];
            });

            $allDoneInMod = $lessons->where('is_mandatory', true)->every(fn ($l) => $l['is_completed']);
            $previousModuleCompleted = $allDoneInMod;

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
                    'id', 'company_id', 'category_id', 'instructor_id', 'title', 'slug',
                    'description', 'prerequisites', 'learning_objectives', 'syllabus',
                    'duration', 'price', 'skill_level', 'status', 'is_public',
                    'completion_rules', 'requires_approval', 'start_date', 'end_date',
                    'created_at', 'updated_at',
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
                'live_classes' => $hasFullAccess ? $course->liveClasses : [],
            ],
            'has_full_access' => $hasFullAccess,
            'enrollment' => $enrollment,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user()->load(['role', 'company']);
        if (! $user->hasRole(Role::SUPER_ADMIN, Role::VENDOR)) {
            return response()->json(['message' => 'Only Super Admin or Vendor Admin can create courses.'], 403);
        }

        if ($user->isVendor()) {
            if ($quotaError = TenantAccessService::checkVendorQuota($user->company, 'course')) {
                return response()->json(['message' => $quotaError], 422);
            }
        }

        $data = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'description' => ['required', 'string'],
            'prerequisites' => ['nullable', 'string'],
            'learning_objectives' => ['nullable', 'array'],
            'syllabus' => ['nullable', 'string'],
            'category_id' => ['required', 'integer', 'exists:course_categories,id'],
            'duration' => ['required', 'string', 'max:60'],
            'price' => ['required', 'numeric', 'min:0'],
            'skill_level' => ['required', Rule::in(['beginner', 'intermediate', 'advanced'])],
            'status' => ['sometimes', Rule::in(['draft', 'published', 'archived'])],
            'is_public' => ['sometimes', 'boolean'],
            'requires_approval' => ['sometimes', 'boolean'],
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date', 'after_or_equal:start_date'],
            'completion_rules' => ['nullable', 'array'],
            'instructor_id' => ['nullable', 'integer', 'exists:users,id'],
            'trainer_ids' => ['nullable', 'array'],
            'trainer_ids.*' => ['integer', 'exists:users,id'],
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

        $course = Course::create([
            'company_id' => $companyId,
            'category_id' => $data['category_id'],
            'instructor_id' => $instructorId,
            'title' => $data['title'],
            'slug' => Str::slug($data['title']) . '-' . Str::random(5),
            'description' => $data['description'],
            'prerequisites' => $data['prerequisites'] ?? null,
            'learning_objectives' => $data['learning_objectives'] ?? null,
            'syllabus' => $data['syllabus'] ?? null,
            'thumbnail' => $thumbnailPath,
            'duration' => $data['duration'],
            'price' => $data['price'],
            'skill_level' => $data['skill_level'],
            'status' => $data['status'] ?? 'published',
            'is_public' => $isPublic,
            'requires_approval' => $data['requires_approval'] ?? true,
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

        $trainerIds = collect($data['trainer_ids'] ?? [])->push($instructorId)->unique()->filter();
        foreach ($trainerIds as $tid) {
            $course->trainers()->syncWithoutDetaching([
                (int) $tid => [
                    'role_type' => (int) $tid === (int) $instructorId ? 'lead' : 'co_trainer',
                    'assigned_by' => $user->id,
                ],
            ]);
        }

        AuditLogService::record('course.created', "Course '{$course->title}' created.", $user->id, $companyId, Course::class, $course->id, [], $request);

        return response()->json([
            'message' => 'Course created successfully.',
            'course' => $course->load(['category', 'instructor:id,name', 'trainers:id,name,email', 'company:id,company_name']),
        ], 201);
    }

    public function update(Request $request, Course $course): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! TenantAccessService::canManageCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'title' => ['sometimes', 'string', 'max:255'],
            'description' => ['sometimes', 'string'],
            'prerequisites' => ['nullable', 'string'],
            'learning_objectives' => ['nullable', 'array'],
            'syllabus' => ['nullable', 'string'],
            'category_id' => ['sometimes', 'integer', 'exists:course_categories,id'],
            'duration' => ['sometimes', 'string', 'max:60'],
            'price' => ['sometimes', 'numeric', 'min:0'],
            'skill_level' => ['sometimes', Rule::in(['beginner', 'intermediate', 'advanced'])],
            'status' => ['sometimes', Rule::in(['draft', 'published', 'archived'])],
            'is_public' => ['sometimes', 'boolean'],
            'requires_approval' => ['sometimes', 'boolean'],
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date'],
            'completion_rules' => ['nullable', 'array'],
            'trainer_ids' => ['nullable', 'array'],
            'trainer_ids.*' => ['integer', 'exists:users,id'],
            'thumbnail' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp', 'max:3072'],
        ]);

        if (! $user->isSuperAdmin()) {
            unset($data['is_public']);
        }

        if ($request->hasFile('thumbnail')) {
            $data['thumbnail'] = $request->file('thumbnail')->store('course_thumbnails', 'public');
        }

        $trainerIds = $data['trainer_ids'] ?? null;
        unset($data['trainer_ids']);

        $course->update($data);

        if (is_array($trainerIds)) {
            $syncData = [];
            foreach ($trainerIds as $idx => $tid) {
                $syncData[(int) $tid] = [
                    'role_type' => $idx === 0 ? 'lead' : 'co_trainer',
                    'assigned_by' => $user->id,
                ];
            }
            if (! empty($syncData)) {
                $course->trainers()->sync($syncData);
            }
        }

        AuditLogService::record('course.updated', "Course '{$course->title}' updated.", $user->id, $course->company_id, Course::class, $course->id, [], $request);

        return response()->json([
            'message' => 'Course updated.',
            'course' => $course->fresh(['category', 'instructor:id,name', 'trainers:id,name,email']),
        ]);
    }

    public function destroy(Request $request, Course $course): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin() && ! ($user->isVendor() && (int) $course->company_id === (int) $user->company_id)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        AuditLogService::record('course.deleted', "Course '{$course->title}' deleted.", $user->id, $course->company_id, Course::class, $course->id, [], $request);
        $course->delete();

        return response()->json(['message' => 'Course deleted.']);
    }

    public function storeModule(Request $request, Course $course): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! TenantAccessService::canManageCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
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

        if (! TenantAccessService::canManageCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'content' => ['nullable', 'string'],
            'notes_content' => ['nullable', 'string'],
            'topics' => ['nullable', 'array'],
            'topics.*' => ['string', 'max:255'],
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
            'content' => $data['content'] ?? null,
            'notes_content' => $data['notes_content'] ?? $data['content'] ?? null,
            'topics' => $data['topics'] ?? [],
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
        $user = $request->user()->load('role');
        $course = $lesson->course;

        $enrollment = Enrollment::where('user_id', $user->id)
            ->where('course_id', $course->id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->first();

        if (! $enrollment) {
            return response()->json(['message' => 'You must be enrolled in this course to track progress.'], 403);
        }

        $progress = LessonProgress::firstOrNew(['user_id' => $user->id, 'lesson_id' => $lesson->id]);
        $progress->fill([
            'company_id' => $enrollment->company_id,
            'course_id' => $course->id,
            'status' => 'completed',
            'is_completed' => true,
            'started_at' => $progress->started_at ?? now(),
            'completed_at' => now(),
            'time_spent_minutes' => max((int) $progress->time_spent_minutes, (int) $lesson->duration_minutes),
        ])->save();

        $evaluation = CertificateService::evaluateAndIssue($user, $course, $enrollment);

        return response()->json([
            'message' => 'Lesson marked complete.',
            'progress_percent' => $evaluation['progress_percent'],
            'enrollment' => $enrollment->fresh(),
            'certificate' => $evaluation['certificate'],
            'completion_checks' => $evaluation['checks'],
        ]);
    }

    public function instructors(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');

        $query = User::whereHas('role', fn ($q) => $q->where('name', Role::TRAINER))
            ->where('status', 'active');

        if (! $user->isSuperAdmin()) {
            $query->where('company_id', $user->company_id);
        }

        return response()->json(['instructors' => $query->get(['id', 'user_code', 'name', 'email', 'company_id', 'expertise'])]);
    }
}
