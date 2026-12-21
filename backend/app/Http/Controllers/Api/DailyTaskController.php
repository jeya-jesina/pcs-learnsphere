<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Batch;
use App\Models\Course;
use App\Models\DailyTask;
use App\Models\DailyTaskSubmission;
use App\Models\Enrollment;
use App\Services\AuditLogService;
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
        $batchId = $request->integer('batch_id') ?: null;

        $query = DailyTask::with([
            'course:id,title',
            'batch:id,name,batch_code',
            'lesson:id,title,day_number',
            'trainer:id,user_code,name',
            'submissions.student:id,user_code,name,company_id',
        ]);

        if ($user->isOrganization()) {
            $batchIds = Batch::where('owner_company_id', $user->company_id)
                ->orWhereHas('participatingCompanies', fn ($q) => $q->where('companies.id', $user->company_id))
                ->pluck('id');
            $query->where(fn ($q) => $q->where('company_id', $user->company_id)->orWhereIn('batch_id', $batchIds));
        } elseif ($user->isTrainer()) {
            $batchIds = TenantAccessService::trainerBatchIds($user);
            $courseIds = TenantAccessService::trainerCourseIds($user);
            $query->where(fn ($q) => $q->whereIn('batch_id', $batchIds)->orWhereIn('course_id', $courseIds));
        } elseif ($user->isStudent()) {
            $enrollments = Enrollment::where('user_id', $user->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->get(['course_id', 'batch_id']);
            $studentBatchIds = $enrollments->pluck('batch_id')->filter()->unique();
            $enrolledCourseIds = $enrollments->pluck('course_id')->unique();

            $query->whereIn('course_id', $enrolledCourseIds)
                ->where('status', 'published')
                ->where(function ($q) use ($studentBatchIds) {
                    $q->whereNull('batch_id');
                    if ($studentBatchIds->isNotEmpty()) {
                        $q->orWhereIn('batch_id', $studentBatchIds);
                    }
                });
        }

        if ($courseId) {
            $query->where('course_id', $courseId);
        }
        if ($batchId) {
            $query->where('batch_id', $batchId);
        }

        $tasks = $query->latest()->get()
            ->filter(function (DailyTask $task) use ($user) {
                if ($user->isStudent() && is_array($task->assigned_student_ids) && count($task->assigned_student_ids) > 0) {
                    return in_array($user->id, array_map('intval', $task->assigned_student_ids), true);
                }
                return true;
            })
            ->map(function (DailyTask $task) use ($user) {
                $mySubmission = null;
                if ($user->isStudent()) {
                    $mySubmission = $task->submissions->firstWhere('student_id', $user->id);
                    $task->unsetRelation('submissions');
                } elseif ($user->isOrganization()) {
                    $filteredSubs = $task->submissions->filter(fn ($s) => (int) $s->company_id === (int) $user->company_id)->values();
                    $task->setRelation('submissions', $filteredSubs);
                }

                $taskArr = $task->toArray();
                unset($taskArr['max_marks']);
                if (! $user->isSuperAdmin()) {
                    $taskArr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($task->trainer, $user);
                }
                if (isset($taskArr['submissions']) && is_array($taskArr['submissions'])) {
                    $taskArr['submissions'] = array_map(function ($sub) use ($user) {
                        unset($sub['marks']);
                        if ($user->isTrainer() && isset($sub['student']) && is_array($sub['student'])) {
                            $sub['student'] = [
                                'id' => $sub['student']['id'] ?? null,
                                'user_code' => $sub['student']['user_code'] ?? null,
                                'name' => $sub['student']['name'] ?? null,
                            ];
                        }
                        return $sub;
                    }, $taskArr['submissions']);
                }

                $mySubmissionArr = null;
                if ($mySubmission) {
                    $mySubmissionArr = $mySubmission->toArray();
                    unset($mySubmissionArr['marks']);
                }

                return [
                    ...$taskArr,
                    'has_attachment' => (bool) $task->attachment_path,
                    'attachment_url' => $task->attachment_path ? url('/api/daily-tasks/' . $task->id . '/attachment') : null,
                    'my_submission' => $mySubmissionArr,
                    'effective_status' => $user->isStudent() ? ($mySubmission?->status ?? 'not_started') : $task->status,
                ];
            })
            ->values();

        return response()->json(['daily_tasks' => $tasks]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'assigned_student_ids' => ['nullable', 'array'],
            'assigned_student_ids.*' => ['integer', 'exists:users,id'],
            'lesson_id' => ['nullable', 'integer', 'exists:lessons,id'],
            'title' => ['required', 'string', 'max:255'],
            'description' => ['required', 'string'],
            'instructions' => ['nullable', 'string'],
            'submission_type' => ['required', Rule::in(['text', 'code', 'file', 'link'])],
            'start_date' => ['nullable', 'date'],
            'due_date' => ['nullable', 'date'],
            'allow_resubmit' => ['sometimes', 'boolean'],
            'attachment' => ['nullable', 'file', 'extensions:pdf,doc,docx,zip,txt,c,cpp,h,hpp,py,js,ts,html,css,php,java,sql,json,csv,md,png,jpg,jpeg', 'max:15360'],
        ]);

        $course = Course::findOrFail($data['course_id']);
        $batch = ! empty($data['batch_id']) ? Batch::findOrFail($data['batch_id']) : null;
        $allowed = TenantAccessService::canTeachOrManageActivity($user, $course, $batch);
        if (! $allowed) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $attachmentPath = $request->hasFile('attachment')
            ? $request->file('attachment')->store('task_resources', 'local')
            : null;

        $task = DailyTask::create([
            'company_id' => $batch?->owner_company_id ?? $course->company_id,
            'course_id' => $course->id,
            'batch_id' => $data['batch_id'] ?? null,
            'assigned_student_ids' => ! empty($data['assigned_student_ids']) ? array_values(array_map('intval', $data['assigned_student_ids'])) : null,
            'lesson_id' => $data['lesson_id'] ?? null,
            'trainer_id' => $user->id,
            'title' => $data['title'],
            'description' => $data['description'],
            'instructions' => $data['instructions'] ?? null,
            'attachment_path' => $attachmentPath,
            'submission_type' => $data['submission_type'],
            'start_date' => $data['start_date'] ?? now()->toDateString(),
            'due_date' => $data['due_date'] ?? now()->addDays(2),
            'allow_resubmit' => $data['allow_resubmit'] ?? true,
            'status' => 'published',
        ]);

        $targetIds = ! empty($data['assigned_student_ids']) ? array_map('intval', $data['assigned_student_ids']) : null;
        Enrollment::where('course_id', $course->id)
            ->when(! empty($data['batch_id']), fn ($q) => $q->where('batch_id', $data['batch_id']))
            ->when($targetIds, fn ($q) => $q->whereIn('user_id', $targetIds))
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->get()
            ->each(function (Enrollment $enrollment) use ($task, $course) {
                TenantAccessService::notify(
                    $enrollment->user_id,
                    'New Daily Task Assigned',
                    "New task '{$task->title}' posted for {$course->title}.",
                    'task_assigned',
                    '/student/assessments',
                    $enrollment->company_id
                );
            });

        AuditLogService::record('daily_task.created', "Task '{$task->title}' assigned.", $user->id, $task->company_id, DailyTask::class, $task->id, [], $request);

        return response()->json(['message' => 'Daily task created.', 'daily_task' => $task->load(['course:id,title', 'batch:id,name'])], 201);
    }

    public function submit(Request $request, DailyTask $dailyTask): JsonResponse
    {
        $student = $request->user();
        $enrolled = Enrollment::where('user_id', $student->id)
            ->where('course_id', $dailyTask->course_id)
            ->when($dailyTask->batch_id, fn ($q) => $q->where('batch_id', $dailyTask->batch_id))
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->exists();

        if (! $enrolled) {
            return response()->json(['message' => 'Forbidden: enroll in course/batch first.'], 403);
        }

        if (is_array($dailyTask->assigned_student_ids) && count($dailyTask->assigned_student_ids) > 0 && ! in_array($student->id, array_map('intval', $dailyTask->assigned_student_ids), true)) {
            return response()->json(['message' => 'This task was not assigned to you.'], 403);
        }

        $existing = DailyTaskSubmission::where('task_id', $dailyTask->id)->where('student_id', $student->id)->first();
        if ($existing && in_array($existing->status, ['graded', 'reviewed', 'completed'], true) && ! $dailyTask->allow_resubmit) {
            return response()->json(['message' => 'Resubmission is disabled for this task.'], 422);
        }

        $data = $request->validate([
            'status_action' => ['sometimes', Rule::in(['in_progress', 'submitted'])],
            'submission_text' => ['nullable', 'string'],
            'code_snippet' => ['nullable', 'string'],
            'resource_link' => ['nullable', 'url', 'max:500'],
            'file' => ['nullable', 'file', 'extensions:pdf,doc,docx,zip,txt,c,cpp,h,hpp,py,js,ts,html,css,php,java,sql,json,csv,md,png,jpg,jpeg', 'max:15360'],
        ]);

        $statusAction = $data['status_action'] ?? 'submitted';
        if ($statusAction === 'submitted' && empty($data['submission_text']) && empty($data['code_snippet']) && empty($data['resource_link']) && ! $request->hasFile('file')) {
            return response()->json(['message' => 'Provide an answer, code snippet, link, or file attachment.'], 422);
        }

        $filePath = $existing?->file_path;
        if ($request->hasFile('file')) {
            $filePath = $request->file('file')->store('task_submissions', 'local');
        }

        $finalStatus = $statusAction;
        if ($statusAction === 'submitted' && $dailyTask->due_date && now()->gt($dailyTask->due_date)) {
            $finalStatus = 'late';
        }

        $submission = DailyTaskSubmission::updateOrCreate(
            ['task_id' => $dailyTask->id, 'student_id' => $student->id],
            [
                'company_id' => $student->company_id,
                'submission_text' => $data['submission_text'] ?? $existing?->submission_text,
                'code_snippet' => $data['code_snippet'] ?? $existing?->code_snippet,
                'resource_link' => $data['resource_link'] ?? $existing?->resource_link,
                'file_path' => $filePath,
                'status' => $finalStatus,
                'attempt_number' => $statusAction === 'in_progress' ? ($existing?->attempt_number ?? 0) : (($existing?->attempt_number ?? 0) + 1),
                'submitted_at' => $statusAction === 'in_progress' ? $existing?->submitted_at : now(),
            ]
        );

        return response()->json([
            'message' => $statusAction === 'in_progress' ? 'Task saved as in progress.' : 'Daily task submitted.',
            'submission' => $submission,
        ], 201);
    }

    public function grade(Request $request, DailyTaskSubmission $submission): JsonResponse
    {
        $user = $request->user()->load('role');
        $task = $submission->task()->with(['course', 'batch'])->firstOrFail();

        $allowed = TenantAccessService::canTeachOrManageActivity($user, $task->course, $task->batch);
        if (! $allowed) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'marks' => ['nullable', 'integer', 'min:0', 'max:' . ($task->max_marks ?: 100)],
            'feedback' => ['nullable', 'string', 'max:1000'],
            'status' => ['sometimes', Rule::in(['graded', 'reviewed', 'completed', 'resubmit'])],
        ]);

        $status = $data['status'] ?? 'reviewed';
        $hasMarks = array_key_exists('marks', $data) && $data['marks'] !== null;

        $updatePayload = [
            'feedback' => $data['feedback'] ?? null,
            'status' => $status,
            'graded_at' => now(),
            'completed_at' => in_array($status, ['graded', 'reviewed', 'completed'], true) ? now() : null,
            'graded_by' => $user->id,
        ];
        if ($hasMarks) {
            $updatePayload['marks'] = $data['marks'];
        }

        $submission->update($updatePayload);

        $auditMessage = $hasMarks
            ? "Task '{$task->title}' graded ({$data['marks']}/{$task->max_marks}) for student #{$submission->student_id}."
            : "Task '{$task->title}' reviewed ({$status}) for student #{$submission->student_id}.";
        AuditLogService::record('marks.task_graded', $auditMessage, $user->id, $submission->company_id, DailyTaskSubmission::class, $submission->id, [], $request);

        $notifyMessage = $hasMarks
            ? "Your task '{$task->title}' received {$data['marks']}/{$task->max_marks} ({$status})."
            : "Your task '{$task->title}' has been reviewed ({$status}).";

        TenantAccessService::notify(
            $submission->student_id,
            'Daily Task Reviewed',
            $notifyMessage,
            'task_reviewed',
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

        return response()->json(['message' => 'Task submission reviewed.', 'submission' => $submission->fresh()]);
    }

    public function downloadFile(Request $request, DailyTaskSubmission $submission): BinaryFileResponse|JsonResponse
    {
        $user = $request->user()->load('role');
        $task = $submission->task()->with(['course', 'batch'])->firstOrFail();

        $allowed = (int) $submission->student_id === (int) $user->id
            || TenantAccessService::canTeachOrManageActivity($user, $task->course, $task->batch);
        if (! $allowed) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if (! $submission->file_path || ! Storage::disk('local')->exists($submission->file_path)) {
            return response()->json(['message' => 'File not found.'], 404);
        }

        return response()->download(Storage::disk('local')->path($submission->file_path));
    }

    public function viewTaskAttachment(Request $request, DailyTask $dailyTask): BinaryFileResponse|JsonResponse
    {
        $user = $request->user()->load('role');
        $allowed = TenantAccessService::canAccessCourse($user, $dailyTask->course);
        if ($user->isStudent()) {
            $allowed = Enrollment::where('user_id', $user->id)
                ->where('course_id', $dailyTask->course_id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->exists();
        }
        if (! $allowed) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }
        if (! $dailyTask->attachment_path || ! Storage::disk('local')->exists($dailyTask->attachment_path)) {
            return response()->json(['message' => 'Attachment not found.'], 404);
        }

        return response()->file(Storage::disk('local')->path($dailyTask->attachment_path), [
            'Content-Disposition' => 'inline; filename="' . basename($dailyTask->attachment_path) . '"',
        ]);
    }
}
