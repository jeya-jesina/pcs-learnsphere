<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Certificate;
use App\Models\Course;
use App\Models\CourseCategory;
use App\Models\CourseModule;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\LessonProgress;
use App\Models\Role;
use App\Models\User;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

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
            'instructor:id,name,email',
        ])->withCount(['modules', 'lessons', 'enrollments']);

        if ($user->isSuperAdmin()) {
            if ($companyId) {
                $query->where('company_id', $companyId);
            }
        } elseif ($user->isVendor()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $courseIds = TenantAccessService::trainerCourseIds($user);
            $query->whereIn('id', $courseIds);
        } elseif ($user->isStudent()) {
            if ($request->boolean('catalog')) {
                $query->where('status', 'published')
                    ->where(function ($q) use ($user) {
                        $q->where('is_public', true)
                            ->orWhere('company_id', $user->company_id);
                    });
            } else {
                $enrolledIds = Enrollment::where('user_id', $user->id)
                    ->whereIn('status', ['active', 'completed'])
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
        if ($user->isStudent()) {
            $enrolledMap = Enrollment::where('user_id', $user->id)
                ->get()
                ->keyBy('course_id');
        }

        $formatted = $courses->map(function (Course $course) use ($enrolledMap) {
            $enrollment = $enrolledMap[$course->id] ?? null;
            return [
                ...$course->toArray(),
                'thumbnail_url' => $course->thumbnail ? url('/api/storage/' . ltrim($course->thumbnail, '/')) : null,
                'is_enrolled' => $enrollment !== null && in_array($enrollment->status, ['active', 'completed'], true),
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
            'modules.lessons',
            'quizzes.questions',
            'assignments',
            'liveClasses',
        ]);

        $enrollment = null;
        $completedLessonIds = [];
        $hasFullAccess = ! $user->isStudent();

        if ($user->isStudent()) {
            $enrollment = Enrollment::where('user_id', $user->id)
                ->where('course_id', $course->id)
                ->whereIn('status', ['active', 'completed'])
                ->first();
            $hasFullAccess = $enrollment !== null;

            if ($hasFullAccess) {
                $completedLessonIds = LessonProgress::where('user_id', $user->id)
                    ->where('course_id', $course->id)
                    ->where('is_completed', true)
                    ->pluck('lesson_id')
                    ->all();
            }
        }

        $modules = $course->modules->map(function (CourseModule $module) use ($hasFullAccess, $completedLessonIds) {
            return [
                'id' => $module->id,
                'title' => $module->title,
                'description' => $module->description,
                'sort_order' => $module->sort_order,
                'lessons' => $module->lessons->map(function (Lesson $lesson) use ($hasFullAccess, $completedLessonIds) {
                    $canViewLesson = $hasFullAccess || $lesson->is_preview;
                    return [
                        'id' => $lesson->id,
                        'module_id' => $lesson->module_id,
                        'title' => $lesson->title,
                        'lesson_type' => $lesson->lesson_type,
                        'duration_minutes' => $lesson->duration_minutes,
                        'sort_order' => $lesson->sort_order,
                        'is_preview' => $lesson->is_preview,
                        'is_completed' => in_array($lesson->id, $completedLessonIds, true),
                        'locked' => ! $canViewLesson,
                        'content' => $canViewLesson ? $lesson->content : null,
                        'video_url' => $canViewLesson ? $this->resolveMediaUrl($lesson->video_url) : null,
                        'document_url' => $canViewLesson && $lesson->document_path ? url('/api/storage/' . ltrim($lesson->document_path, '/')) : null,
                    ];
                }),
            ];
        });

        return response()->json([
            'course' => [
                ...$course->only([
                    'id', 'company_id', 'category_id', 'instructor_id', 'title', 'slug',
                    'description', 'duration', 'price', 'skill_level', 'status', 'is_public',
                    'created_at', 'updated_at',
                ]),
                'thumbnail_url' => $course->thumbnail ? url('/api/storage/' . ltrim($course->thumbnail, '/')) : null,
                'company' => $course->company,
                'category' => $course->category,
                'instructor' => $course->instructor,
                'modules' => $modules,
                'quizzes' => $hasFullAccess ? $course->quizzes : [],
                'assignments' => $hasFullAccess ? $course->assignments : [],
                'live_classes' => $hasFullAccess ? $course->liveClasses : [],
            ],
            'has_full_access' => $hasFullAccess,
            'enrollment' => $enrollment,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->hasRole(Role::SUPER_ADMIN, Role::VENDOR, Role::TRAINER)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'description' => ['required', 'string'],
            'category_id' => ['required', 'integer', 'exists:course_categories,id'],
            'duration' => ['required', 'string', 'max:60'],
            'price' => ['required', 'numeric', 'min:0'],
            'skill_level' => ['required', Rule::in(['beginner', 'intermediate', 'advanced'])],
            'status' => ['sometimes', Rule::in(['draft', 'published', 'archived'])],
            'is_public' => ['sometimes', 'boolean'],
            'instructor_id' => ['nullable', 'integer', 'exists:users,id'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'thumbnail' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp', 'max:3072'],
        ]);

        $companyId = $user->isSuperAdmin() && ! empty($data['company_id'])
            ? (int) $data['company_id']
            : (int) $user->company_id;

        $instructorId = $user->id;
        if (! empty($data['instructor_id']) && $user->hasRole(Role::SUPER_ADMIN, Role::VENDOR)) {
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
            'thumbnail' => $thumbnailPath,
            'duration' => $data['duration'],
            'price' => $data['price'],
            'skill_level' => $data['skill_level'],
            'status' => $data['status'] ?? 'published',
            'is_public' => $data['is_public'] ?? ($user->isSuperAdmin()),
        ]);

        return response()->json([
            'message' => 'Course created successfully.',
            'course' => $course->load(['category', 'instructor:id,name', 'company:id,company_name']),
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
            'category_id' => ['sometimes', 'integer', 'exists:course_categories,id'],
            'duration' => ['sometimes', 'string', 'max:60'],
            'price' => ['sometimes', 'numeric', 'min:0'],
            'skill_level' => ['sometimes', Rule::in(['beginner', 'intermediate', 'advanced'])],
            'status' => ['sometimes', Rule::in(['draft', 'published', 'archived'])],
            'is_public' => ['sometimes', 'boolean'],
            'thumbnail' => ['nullable', 'image', 'mimes:png,jpg,jpeg,webp', 'max:3072'],
        ]);

        if ($request->hasFile('thumbnail')) {
            $data['thumbnail'] = $request->file('thumbnail')->store('course_thumbnails', 'public');
        }

        $course->update($data);

        return response()->json(['message' => 'Course updated.', 'course' => $course->fresh()]);
    }

    public function destroy(Request $request, Course $course): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin() && ! ($user->isVendor() && (int) $course->company_id === (int) $user->company_id)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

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
        ]);

        $module = CourseModule::create([
            'company_id' => $course->company_id,
            'course_id' => $course->id,
            'title' => $data['title'],
            'description' => $data['description'] ?? null,
            'sort_order' => $data['sort_order'] ?? ($course->modules()->count() + 1),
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
            'lesson_type' => ['required', Rule::in(['video', 'document', 'text', 'link'])],
            'video_url' => ['nullable', 'string', 'max:500'],
            'video_file' => ['nullable', 'file', 'mimes:mp4,webm,mov', 'max:51200'],
            'document_file' => ['nullable', 'file', 'mimes:pdf,doc,docx,ppt,pptx,txt', 'max:20480'],
            'duration_minutes' => ['nullable', 'integer', 'min:1', 'max:600'],
            'is_preview' => ['sometimes', 'boolean'],
        ]);

        $videoUrl = $data['video_url'] ?? null;
        if ($request->hasFile('video_file')) {
            $videoUrl = $request->file('video_file')->store('lesson_videos', 'public');
        }

        $documentPath = null;
        if ($request->hasFile('document_file')) {
            $documentPath = $request->file('document_file')->store('lesson_documents', 'public');
        }

        $lesson = Lesson::create([
            'company_id' => $course->company_id,
            'course_id' => $course->id,
            'module_id' => $module->id,
            'title' => $data['title'],
            'content' => $data['content'] ?? null,
            'lesson_type' => $data['lesson_type'],
            'video_url' => $videoUrl,
            'document_path' => $documentPath,
            'duration_minutes' => $data['duration_minutes'] ?? 15,
            'sort_order' => $module->lessons()->count() + 1,
            'is_preview' => $data['is_preview'] ?? false,
        ]);

        return response()->json(['message' => 'Lesson added.', 'lesson' => $lesson], 201);
    }

    public function completeLesson(Request $request, Lesson $lesson): JsonResponse
    {
        $user = $request->user()->load('role');
        $course = $lesson->course;

        $enrollment = Enrollment::where('user_id', $user->id)
            ->where('course_id', $course->id)
            ->whereIn('status', ['active', 'completed'])
            ->first();

        if (! $enrollment) {
            return response()->json(['message' => 'You must be enrolled in this course to track progress.'], 403);
        }

        LessonProgress::updateOrCreate(
            ['user_id' => $user->id, 'lesson_id' => $lesson->id],
            [
                'company_id' => $enrollment->company_id,
                'course_id' => $course->id,
                'is_completed' => true,
                'completed_at' => now(),
            ]
        );

        $totalLessons = max(1, Lesson::where('course_id', $course->id)->count());
        $completedCount = LessonProgress::where('user_id', $user->id)
            ->where('course_id', $course->id)
            ->where('is_completed', true)
            ->count();

        $progressPercent = min(100, (int) round(($completedCount / $totalLessons) * 100));

        $updates = ['progress_percent' => $progressPercent];
        if ($progressPercent >= 100) {
            $updates['status'] = 'completed';
            $updates['completed_at'] = $enrollment->completed_at ?? now();
        }
        $enrollment->update($updates);

        $certificate = null;
        if ($progressPercent >= 100) {
            $certificate = Certificate::firstOrCreate(
                ['user_id' => $user->id, 'course_id' => $course->id],
                [
                    'company_id' => $enrollment->company_id,
                    'enrollment_id' => $enrollment->id,
                    'certificate_number' => 'PCS-CERT-' . date('Y') . '-' . str_pad((string) ($enrollment->id * 17 + $user->id), 4, '0', STR_PAD_LEFT),
                    'issued_at' => now(),
                ]
            );
        }

        return response()->json([
            'message' => 'Lesson marked complete.',
            'progress_percent' => $progressPercent,
            'enrollment' => $enrollment->fresh(),
            'certificate' => $certificate,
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

        return response()->json(['instructors' => $query->get(['id', 'name', 'email', 'company_id', 'expertise'])]);
    }

    private function resolveMediaUrl(?string $path): ?string
    {
        if (! $path) {
            return null;
        }
        if (str_starts_with($path, 'http://') || str_starts_with($path, 'https://')) {
            return $path;
        }
        return url('/api/storage/' . ltrim($path, '/'));
    }
}
