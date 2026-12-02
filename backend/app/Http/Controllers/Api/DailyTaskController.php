<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Course;
use App\Models\DailyTask;
use App\Models\DailyTaskSubmission;
use App\Models\Enrollment;
use App\Services\CertificateService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class DailyTaskController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $courseId = $request->integer('course_id') ?: null;

        $query = DailyTask::with([
            'course:id,title',
            'batch:id,name,batch_code',
            'lesson:id,title',
            'trainer:id,name',
            'submissions.student:id,user_code,name,email,company_id',
        ]);

        if ($user->isVendor()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $query->whereIn('course_id', TenantAccessService::trainerCourseIds($user));
        } elseif ($user->isStudent()) {
            $enrolledCourseIds = Enrollment::where('user_id', $user->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->pluck('course_id');
            $query->whereIn('course_id', $enrolledCourseIds)->where('status', 'published');
        }

        if ($courseId) {
            $query->where('course_id', $courseId);
        }

        $tasks = $query->latest()->get()->map(function (DailyTask $task) use ($user) {
            $mySubmission = null;
            if ($user->isStudent()) {
                $mySubmission = $task->submissions->firstWhere('student_id', $user->id);
                $task->unsetRelation('submissions');
            }
            return [
                ...$task->toArray(),
                'my_submission' => $mySubmission,
            ];
        });

        return response()->json(['daily_tasks' => $tasks]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'lesson_id' => ['nullable', 'integer', 'exists:lessons,id'],
            'title' => ['required', 'string', 'max:255'],
            'description' => ['required', 'string'],
            'instructions' => ['nullable', 'string'],
            'submission_type' => ['required', Rule::in(['text', 'code', 'file', 'link'])],
            'start_date' => ['nullable', 'date'],
            'due_date' => ['nullable', 'date'],
            'max_marks' => ['nullable', 'integer', 'min:1', 'max:1000'],
            'allow_resubmit' => ['sometimes', 'boolean'],
        ]);

        $course = Course::findOrFail($data['course_id']);
        if (! TenantAccessService::canManageCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $task = DailyTask::create([
            'company_id' => $course->company_id,
            'course_id' => $course->id,
            'batch_id' => $data['batch_id'] ?? null,
            'lesson_id' => $data['lesson_id'] ?? null,
            'trainer_id' => $user->id,
            'title' => $data['title'],
            'description' => $data['description'],
            'instructions' => $data['instructions'] ?? null,
            'submission_type' => $data['submission_type'],
            'start_date' => $data['start_date'] ?? now()->toDateString(),
            'due_date' => $data['due_date'] ?? now()->addDays(2),
            'max_marks' => $data['max_marks'] ?? 100,
            'allow_resubmit' => $data['allow_resubmit'] ?? true,
            'status' => 'published',
        ]);

        Enrollment::where('course_id', $course->id)
            ->when(! empty($data['batch_id']), fn ($q) => $q->where('batch_id', $data['batch_id']))
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->get()
            ->each(function (Enrollment $enrollment) use ($task, $course) {
                TenantAccessService::notify(
                    $enrollment->user_id,
                    'New Daily Task Assigned',
                    "New task '{$task->title}' posted for {$course->title}.",
                    'assignment',
                    '/student/assessments',
                    $enrollment->company_id
                );
            });

        return response()->json(['message' => 'Daily task created.', 'daily_task' => $task->load(['course:id,title', 'batch:id,name'])], 201);
    }

    public function submit(Request $request, DailyTask $dailyTask): JsonResponse
    {
        $student = $request->user();
        $enrolled = Enrollment::where('user_id', $student->id)
            ->where('course_id', $dailyTask->course_id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->exists();

        if (! $enrolled) {
            return response()->json(['message' => 'Forbidden: enroll in course first.'], 403);
        }

        $existing = DailyTaskSubmission::where('task_id', $dailyTask->id)->where('student_id', $student->id)->first();
        if ($existing && $existing->status === 'graded' && ! $dailyTask->allow_resubmit) {
            return response()->json(['message' => 'Resubmission is disabled for this task.'], 422);
        }

        $data = $request->validate([
            'submission_text' => ['nullable', 'string'],
            'code_snippet' => ['nullable', 'string'],
            'resource_link' => ['nullable', 'url', 'max:500'],
            'file' => ['nullable', 'file', 'mimes:pdf,doc,docx,zip,txt,py,js,php,java', 'max:15360'],
        ]);

        if (empty($data['submission_text']) && empty($data['code_snippet']) && empty($data['resource_link']) && ! $request->hasFile('file')) {
            return response()->json(['message' => 'Provide an answer, code snippet, link, or file attachment.'], 422);
        }

        $filePath = $existing?->file_path;
        if ($request->hasFile('file')) {
            $filePath = $request->file('file')->store('task_submissions', 'local');
        }

        $submission = DailyTaskSubmission::updateOrCreate(
            ['task_id' => $dailyTask->id, 'student_id' => $student->id],
            [
                'company_id' => $student->company_id,
                'submission_text' => $data['submission_text'] ?? null,
                'code_snippet' => $data['code_snippet'] ?? null,
                'resource_link' => $data['resource_link'] ?? null,
                'file_path' => $filePath,
                'status' => 'submitted',
                'attempt_number' => ($existing?->attempt_number ?? 0) + 1,
                'submitted_at' => now(),
            ]
        );

        return response()->json(['message' => 'Daily task submitted.', 'submission' => $submission], 201);
    }

    public function grade(Request $request, DailyTaskSubmission $submission): JsonResponse
    {
        $user = $request->user()->load('role');
        $task = $submission->task()->with('course')->firstOrFail();

        if (! TenantAccessService::canManageCourse($user, $task->course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'marks' => ['required', 'integer', 'min:0', 'max:' . $task->max_marks],
            'feedback' => ['nullable', 'string', 'max:1000'],
            'status' => ['sometimes', Rule::in(['graded', 'resubmit'])],
        ]);

        $submission->update([
            'marks' => $data['marks'],
            'feedback' => $data['feedback'] ?? null,
            'status' => $data['status'] ?? 'graded',
            'graded_at' => now(),
            'graded_by' => $user->id,
        ]);

        TenantAccessService::notify(
            $submission->student_id,
            'Daily Task Evaluated',
            "Your task '{$task->title}' was evaluated: {$data['marks']}/{$task->max_marks}.",
            'success',
            '/student/assessments',
            $submission->company_id,
            true
        );

        $enrollment = Enrollment::where('user_id', $submission->student_id)
            ->where('course_id', $task->course_id)
            ->first();
        if ($enrollment && $submission->student) {
            CertificateService::evaluateAndIssue($submission->student, $task->course, $enrollment);
        }

        return response()->json(['message' => 'Task submission graded.', 'submission' => $submission->fresh()]);
    }

    public function downloadFile(Request $request, DailyTaskSubmission $submission): BinaryFileResponse|JsonResponse
    {
        $user = $request->user()->load('role');
        $task = $submission->task()->with('course')->firstOrFail();

        if ((int) $submission->student_id !== (int) $user->id && ! TenantAccessService::canManageCourse($user, $task->course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if (! $submission->file_path || ! Storage::disk('local')->exists($submission->file_path)) {
            return response()->json(['message' => 'File not found.'], 404);
        }

        return response()->download(Storage::disk('local')->path($submission->file_path));
    }
}
