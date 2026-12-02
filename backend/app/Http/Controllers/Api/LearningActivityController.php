<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Assignment;
use App\Models\AssignmentSubmission;
use App\Models\Attendance;
use App\Models\Certificate;
use App\Models\Course;
use App\Models\Enrollment;
use App\Models\LiveClass;
use App\Models\Notification;
use App\Models\Quiz;
use App\Models\QuizAttempt;
use App\Models\QuizQuestion;
use App\Services\AuditLogService;
use App\Services\CertificateService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class LearningActivityController extends Controller
{
    public function liveClasses(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $query = LiveClass::with(['course:id,title', 'batch:id,name,batch_code', 'trainer:id,name', 'company:id,company_name']);

        if ($user->isVendor()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $courseIds = TenantAccessService::trainerCourseIds($user);
            $batchIds = TenantAccessService::trainerBatchIds($user);
            $query->where(fn ($q) => $q->where('trainer_id', $user->id)->orWhereIn('course_id', $courseIds)->orWhereIn('batch_id', $batchIds));
        } elseif ($user->isStudent()) {
            $enrolledCourseIds = Enrollment::where('user_id', $user->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->pluck('course_id');
            $query->whereIn('course_id', $enrolledCourseIds);
        }

        return response()->json(['live_classes' => $query->orderBy('scheduled_at')->get()]);
    }

    public function storeLiveClass(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'title' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'platform' => ['required', Rule::in(['zoom', 'google_meet'])],
            'meeting_url' => ['required', 'url', 'max:500'],
            'scheduled_at' => ['required', 'date'],
            'duration_minutes' => ['nullable', 'integer', 'min:15', 'max:480'],
            'attendance_required' => ['sometimes', 'boolean'],
        ]);

        if (! $this->isValidMeetingUrl($data['platform'], $data['meeting_url'])) {
            $expected = $data['platform'] === 'zoom' ? 'zoom.us / zoom.com' : 'meet.google.com';
            return response()->json(['message' => "Meeting URL must be a valid {$expected} link."], 422);
        }

        $course = Course::findOrFail($data['course_id']);
        if (! TenantAccessService::canManageCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $scheduledAt = Carbon::parse($data['scheduled_at']);
        $duration = (int) ($data['duration_minutes'] ?? 60);

        $liveClass = LiveClass::create([
            'company_id' => $course->company_id,
            'course_id' => $course->id,
            'batch_id' => $data['batch_id'] ?? null,
            'trainer_id' => $user->isTrainer() ? $user->id : $course->instructor_id,
            'title' => $data['title'],
            'description' => $data['description'] ?? null,
            'platform' => $data['platform'],
            'meeting_url' => $data['meeting_url'],
            'scheduled_at' => $scheduledAt,
            'end_time' => $scheduledAt->copy()->addMinutes($duration),
            'duration_minutes' => $duration,
            'attendance_required' => $data['attendance_required'] ?? true,
            'status' => 'scheduled',
        ]);

        Enrollment::where('course_id', $course->id)
            ->when(! empty($data['batch_id']), fn ($q) => $q->where('batch_id', $data['batch_id']))
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->get()
            ->each(function (Enrollment $enrollment) use ($liveClass, $course) {
                TenantAccessService::notify(
                    $enrollment->user_id,
                    'Live Class Scheduled',
                    "{$liveClass->title} ({$course->title}) scheduled via " . strtoupper(str_replace('_', ' ', $liveClass->platform)) . '.',
                    'info',
                    '/student/live-classes',
                    $enrollment->company_id
                );
            });

        AuditLogService::record('live_class.scheduled', "Live class '{$liveClass->title}' scheduled via {$liveClass->platform}.", $user->id, $course->company_id, LiveClass::class, $liveClass->id, [], $request);

        return response()->json([
            'message' => 'Live class scheduled.',
            'live_class' => $liveClass->load(['course:id,title', 'batch:id,name,batch_code', 'trainer:id,name']),
        ], 201);
    }

    public function updateLiveClassStatus(Request $request, LiveClass $liveClass): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! TenantAccessService::canManageCourse($user, $liveClass->course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['scheduled', 'live', 'completed', 'cancelled', 'rescheduled'])],
            'scheduled_at' => ['nullable', 'date'],
            'cancellation_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $liveClass->update([
            'status' => $data['status'],
            'scheduled_at' => ! empty($data['scheduled_at']) ? Carbon::parse($data['scheduled_at']) : $liveClass->scheduled_at,
            'cancellation_reason' => $data['cancellation_reason'] ?? $liveClass->cancellation_reason,
        ]);

        return response()->json(['message' => 'Live class updated.', 'live_class' => $liveClass->fresh()]);
    }

    public function joinLiveClass(Request $request, LiveClass $liveClass): JsonResponse
    {
        $user = $request->user()->load('role');
        if ($user->isStudent()) {
            $enrollment = Enrollment::where('user_id', $user->id)
                ->where('course_id', $liveClass->course_id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->first();
            if (! $enrollment) {
                return response()->json(['message' => 'Enrollment required to join this live class.'], 403);
            }

            Attendance::updateOrCreate(
                ['live_class_id' => $liveClass->id, 'student_id' => $user->id],
                [
                    'company_id' => $user->company_id,
                    'course_id' => $liveClass->course_id,
                    'batch_id' => $liveClass->batch_id ?? $enrollment->batch_id,
                    'status' => 'present',
                    'attendance_date' => $liveClass->scheduled_at->toDateString(),
                    'join_clicked_at' => now(),
                ]
            );
        }

        return response()->json(['meeting_url' => $liveClass->meeting_url, 'platform' => $liveClass->platform]);
    }

    public function attendanceList(Request $request, LiveClass $liveClass): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! TenantAccessService::canManageCourse($user, $liveClass->course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $enrolledStudents = Enrollment::with('user:id,user_code,name,email,company_id')
            ->where('course_id', $liveClass->course_id)
            ->when($liveClass->batch_id, fn ($q) => $q->where('batch_id', $liveClass->batch_id))
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->get()
            ->pluck('user')
            ->filter();

        $marked = Attendance::where('live_class_id', $liveClass->id)->get()->keyBy('student_id');

        $roster = $enrolledStudents->map(function ($student) use ($marked) {
            $rec = $marked[$student->id] ?? null;
            return [
                'student_id' => $student->id,
                'user_code' => $student->user_code,
                'name' => $student->name,
                'email' => $student->email,
                'status' => $rec?->status ?? 'present',
                'remarks' => $rec?->remarks ?? '',
            ];
        })->values();

        return response()->json([
            'live_class' => $liveClass->load('course:id,title'),
            'roster' => $roster,
        ]);
    }

    public function saveAttendance(Request $request, LiveClass $liveClass): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! TenantAccessService::canManageCourse($user, $liveClass->course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'records' => ['required', 'array'],
            'records.*.student_id' => ['required', 'integer', 'exists:users,id'],
            'records.*.status' => ['required', Rule::in(['present', 'absent', 'late', 'excused'])],
            'records.*.remarks' => ['nullable', 'string', 'max:255'],
        ]);

        $enrolledMap = Enrollment::where('course_id', $liveClass->course_id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->get()
            ->keyBy('user_id');

        foreach ($data['records'] as $rec) {
            $enrollment = $enrolledMap[$rec['student_id']] ?? null;
            if (! $enrollment) {
                continue;
            }
            Attendance::updateOrCreate(
                ['live_class_id' => $liveClass->id, 'student_id' => $rec['student_id']],
                [
                    'company_id' => $enrollment->company_id,
                    'course_id' => $liveClass->course_id,
                    'batch_id' => $liveClass->batch_id ?? $enrollment->batch_id,
                    'marked_by' => $user->id,
                    'status' => $rec['status'],
                    'remarks' => $rec['remarks'] ?? null,
                    'attendance_date' => $liveClass->scheduled_at->toDateString(),
                ]
            );
        }

        $liveClass->update(['status' => 'completed']);

        return response()->json(['message' => 'Attendance recorded successfully.']);
    }

    public function assignments(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $query = Assignment::with(['course:id,title', 'trainer:id,name', 'submissions.student:id,user_code,name,email']);

        if ($user->isVendor()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $courseIds = TenantAccessService::trainerCourseIds($user);
            $query->whereIn('course_id', $courseIds);
        } elseif ($user->isStudent()) {
            $enrolledIds = Enrollment::where('user_id', $user->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->pluck('course_id');
            $query->whereIn('course_id', $enrolledIds);
        }

        $items = $query->latest()->get()->map(function (Assignment $assignment) use ($user) {
            $mySubmission = null;
            if ($user->isStudent()) {
                $mySubmission = $assignment->submissions->firstWhere('student_id', $user->id);
                $assignment->unsetRelation('submissions');
            }
            return [
                ...$assignment->toArray(),
                'my_submission' => $mySubmission,
            ];
        });

        return response()->json(['assignments' => $items]);
    }

    public function storeAssignment(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'title' => ['required', 'string', 'max:255'],
            'description' => ['required', 'string'],
            'due_date' => ['nullable', 'date'],
            'max_score' => ['nullable', 'integer', 'min:10', 'max:1000'],
        ]);

        $course = Course::findOrFail($data['course_id']);
        if (! TenantAccessService::canManageCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $assignment = Assignment::create([
            'company_id' => $course->company_id,
            'course_id' => $course->id,
            'trainer_id' => $user->id,
            'title' => $data['title'],
            'description' => $data['description'],
            'due_date' => $data['due_date'] ?? now()->addDays(7),
            'max_score' => $data['max_score'] ?? 100,
            'status' => 'published',
        ]);

        return response()->json(['message' => 'Assignment created.', 'assignment' => $assignment], 201);
    }

    public function submitAssignment(Request $request, Assignment $assignment): JsonResponse
    {
        $student = $request->user();
        $enrolled = Enrollment::where('user_id', $student->id)
            ->where('course_id', $assignment->course_id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->exists();

        if (! $enrolled) {
            return response()->json(['message' => 'Forbidden: enroll in course first.'], 403);
        }

        $data = $request->validate([
            'submission_text' => ['required_without:file', 'nullable', 'string'],
            'file' => ['nullable', 'file', 'mimes:pdf,doc,docx,zip,txt', 'max:15360'],
        ]);

        $filePath = null;
        if ($request->hasFile('file')) {
            $filePath = $request->file('file')->store('submissions', 'local');
        }

        $submission = AssignmentSubmission::updateOrCreate(
            ['assignment_id' => $assignment->id, 'student_id' => $student->id],
            [
                'company_id' => $assignment->company_id,
                'student_company_id' => $student->company_id,
                'submission_text' => $data['submission_text'] ?? null,
                'file_path' => $filePath,
                'status' => 'submitted',
                'submitted_at' => now(),
            ]
        );

        return response()->json(['message' => 'Assignment submitted.', 'submission' => $submission], 201);
    }

    public function downloadSubmissionFile(Request $request, AssignmentSubmission $submission): BinaryFileResponse|JsonResponse
    {
        $user = $request->user()->load('role');
        $course = $submission->assignment->course;

        if ((int) $submission->student_id !== (int) $user->id && ! TenantAccessService::canManageCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if (! $submission->file_path) {
            return response()->json(['message' => 'File not found.'], 404);
        }

        $disk = Storage::disk('local')->exists($submission->file_path) ? 'local' : 'public';
        if (! Storage::disk($disk)->exists($submission->file_path)) {
            return response()->json(['message' => 'File not found.'], 404);
        }

        return response()->download(Storage::disk($disk)->path($submission->file_path));
    }

    public function gradeSubmission(Request $request, AssignmentSubmission $submission): JsonResponse
    {
        $user = $request->user()->load('role');
        $course = $submission->assignment->course;

        if (! TenantAccessService::canManageCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'score' => ['required', 'integer', 'min:0', 'max:' . $submission->assignment->max_score],
            'feedback' => ['nullable', 'string', 'max:1000'],
            'status' => ['sometimes', Rule::in(['graded', 'resubmit'])],
        ]);

        $submission->update([
            'score' => $data['score'],
            'feedback' => $data['feedback'] ?? null,
            'status' => $data['status'] ?? 'graded',
            'graded_at' => now(),
            'graded_by' => $user->id,
        ]);

        TenantAccessService::notify(
            $submission->student_id,
            'Assignment Evaluated',
            "Your submission for {$submission->assignment->title} scored {$data['score']}/{$submission->assignment->max_score}.",
            'success',
            '/student/assessments',
            $submission->student_company_id ?? $submission->company_id,
            true
        );

        $enrollment = Enrollment::where('user_id', $submission->student_id)->where('course_id', $course->id)->first();
        if ($enrollment && $submission->student) {
            CertificateService::evaluateAndIssue($submission->student, $course, $enrollment);
        }

        return response()->json(['message' => 'Submission graded.', 'submission' => $submission->fresh()]);
    }

    public function quizzes(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $query = Quiz::with(['course:id,title', 'batch:id,name,batch_code', 'questions']);

        if ($user->isVendor()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $query->whereIn('course_id', TenantAccessService::trainerCourseIds($user));
        } elseif ($user->isStudent()) {
            $enrolledIds = Enrollment::where('user_id', $user->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->pluck('course_id');
            $query->whereIn('course_id', $enrolledIds)->where('is_published', true);
        }

        $quizzes = $query->latest()->get()->map(function (Quiz $quiz) use ($user) {
            $attempt = null;
            $attemptsCount = 0;
            if ($user->isStudent()) {
                $attempts = QuizAttempt::where('quiz_id', $quiz->id)->where('student_id', $user->id)->latest()->get();
                $attempt = $attempts->first();
                $attemptsCount = $attempts->count();
                $quiz->questions->each->makeHidden('correct_option');
            }
            return [
                ...$quiz->toArray(),
                'latest_attempt' => $attempt,
                'attempts_count' => $attemptsCount,
            ];
        });

        return response()->json(['quizzes' => $quizzes]);
    }

    public function storeQuiz(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'title' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'time_limit_minutes' => ['nullable', 'integer', 'min:5', 'max:180'],
            'passing_score' => ['nullable', 'integer', 'min:10', 'max:100'],
            'max_attempts' => ['nullable', 'integer', 'min:1', 'max:20'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', 'after_or_equal:starts_at'],
            'shuffle_questions' => ['sometimes', 'boolean'],
            'negative_marking' => ['nullable', 'numeric', 'min:0', 'max:50'],
            'questions' => ['required', 'array', 'min:1'],
            'questions.*.question_type' => ['sometimes', Rule::in([
                'mcq', 'multi_select', 'true_false', 'fill_blank', 'short_answer', 'long_answer', 'coding', 'output_prediction',
            ])],
            'questions.*.question_text' => ['required', 'string'],
            'questions.*.code_snippet' => ['nullable', 'string'],
            'questions.*.options' => ['nullable', 'array'],
            'questions.*.correct_option' => ['nullable', 'string'],
            'questions.*.explanation' => ['nullable', 'string'],
            'questions.*.points' => ['nullable', 'integer', 'min:1'],
        ]);

        $course = Course::findOrFail($data['course_id']);
        if (! TenantAccessService::canManageCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $quiz = Quiz::create([
            'company_id' => $course->company_id,
            'course_id' => $course->id,
            'batch_id' => $data['batch_id'] ?? null,
            'title' => $data['title'],
            'description' => $data['description'] ?? null,
            'time_limit_minutes' => $data['time_limit_minutes'] ?? 20,
            'passing_score' => $data['passing_score'] ?? 60,
            'max_attempts' => $data['max_attempts'] ?? 3,
            'starts_at' => $data['starts_at'] ?? null,
            'ends_at' => $data['ends_at'] ?? null,
            'shuffle_questions' => $data['shuffle_questions'] ?? false,
            'negative_marking' => $data['negative_marking'] ?? 0,
            'is_published' => true,
        ]);

        foreach ($data['questions'] as $index => $q) {
            QuizQuestion::create([
                'company_id' => $course->company_id,
                'quiz_id' => $quiz->id,
                'question_type' => $q['question_type'] ?? 'mcq',
                'question_text' => $q['question_text'],
                'code_snippet' => $q['code_snippet'] ?? null,
                'options' => $q['options'] ?? [],
                'correct_option' => $q['correct_option'] ?? '',
                'explanation' => $q['explanation'] ?? null,
                'points' => $q['points'] ?? 10,
                'sort_order' => $index + 1,
            ]);
        }

        return response()->json(['message' => 'Quiz created.', 'quiz' => $quiz->load('questions')], 201);
    }

    public function startQuiz(Request $request, Quiz $quiz): JsonResponse
    {
        $student = $request->user();
        $enrolled = Enrollment::where('user_id', $student->id)
            ->where('course_id', $quiz->course_id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->exists();

        if (! $enrolled) {
            return response()->json(['message' => 'Forbidden: enroll in course first.'], 403);
        }

        if ($quiz->starts_at && $quiz->starts_at->isFuture()) {
            return response()->json(['message' => 'This quiz has not opened yet.'], 422);
        }
        if ($quiz->ends_at && $quiz->ends_at->isPast()) {
            return response()->json(['message' => 'This quiz window has closed.'], 422);
        }

        $usedAttempts = QuizAttempt::where('quiz_id', $quiz->id)
            ->where('student_id', $student->id)
            ->whereNotNull('completed_at')
            ->count();

        if ($quiz->max_attempts && $usedAttempts >= $quiz->max_attempts) {
            return response()->json(['message' => "Maximum attempts ({$quiz->max_attempts}) reached for this quiz."], 422);
        }

        $questions = $quiz->questions()->get()->each->makeHidden('correct_option');
        if ($quiz->shuffle_questions) {
            $questions = $questions->shuffle()->values();
        }

        return response()->json([
            'quiz' => $quiz,
            'questions' => $questions,
            'started_at' => now()->toIso8601String(),
            'remaining_attempts' => max(0, ($quiz->max_attempts ?? 3) - $usedAttempts),
        ]);
    }

    public function submitQuizAttempt(Request $request, Quiz $quiz): JsonResponse
    {
        $student = $request->user();
        $enrollment = Enrollment::where('user_id', $student->id)
            ->where('course_id', $quiz->course_id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->first();

        if (! $enrollment) {
            return response()->json(['message' => 'Forbidden: enroll in course first.'], 403);
        }

        $completedCount = QuizAttempt::where('quiz_id', $quiz->id)
            ->where('student_id', $student->id)
            ->whereNotNull('completed_at')
            ->count();

        if ($quiz->max_attempts && $completedCount >= $quiz->max_attempts) {
            return response()->json(['message' => "Maximum attempts ({$quiz->max_attempts}) reached."], 422);
        }

        $data = $request->validate([
            'answers' => ['required', 'array'],
            'started_at' => ['nullable', 'date'],
        ]);

        $questions = $quiz->questions()->get();
        $totalPoints = max(1, (int) $questions->sum('points'));
        $score = 0.0;
        $needsManualGrading = false;
        $subjectiveTypes = ['short_answer', 'long_answer', 'coding'];

        foreach ($questions as $question) {
            $given = $data['answers'][(string) $question->id] ?? $data['answers'][$question->id] ?? null;
            $qType = $question->question_type ?? 'mcq';

            if (in_array($qType, $subjectiveTypes, true)) {
                $needsManualGrading = true;
                continue;
            }

            if ($given === null || $given === '') {
                continue;
            }

            $isCorrect = false;
            if ($qType === 'multi_select') {
                $expectedArr = collect(explode(',', (string) $question->correct_option))->map(fn ($v) => trim(strtolower($v)))->filter()->sort()->values()->all();
                $givenArr = is_array($given)
                    ? collect($given)->map(fn ($v) => trim(strtolower((string) $v)))->filter()->sort()->values()->all()
                    : collect(explode(',', (string) $given))->map(fn ($v) => trim(strtolower($v)))->filter()->sort()->values()->all();
                $isCorrect = $expectedArr === $givenArr && ! empty($expectedArr);
            } elseif (in_array($qType, ['fill_blank', 'output_prediction'], true)) {
                $isCorrect = trim(strtolower((string) $given)) === trim(strtolower((string) $question->correct_option));
            } else {
                $isCorrect = (string) $given === (string) $question->correct_option;
            }

            if ($isCorrect) {
                $score += $question->points;
            } elseif ((float) $quiz->negative_marking > 0) {
                $score = max(0, $score - (float) $quiz->negative_marking);
            }
        }

        $percentage = round(($score / $totalPoints) * 100, 2);
        $passed = ! $needsManualGrading && $percentage >= $quiz->passing_score;

        $attempt = QuizAttempt::create([
            'company_id' => $quiz->company_id,
            'student_company_id' => $student->company_id,
            'quiz_id' => $quiz->id,
            'student_id' => $student->id,
            'answers' => $data['answers'],
            'score' => (int) round($score),
            'total_points' => $totalPoints,
            'percentage' => $percentage,
            'passed' => $passed,
            'started_at' => ! empty($data['started_at']) ? Carbon::parse($data['started_at']) : now(),
            'attempt_number' => $completedCount + 1,
            'needs_manual_grading' => $needsManualGrading,
            'completed_at' => now(),
        ]);

        if ($passed && $quiz->course) {
            CertificateService::evaluateAndIssue($student, $quiz->course, $enrollment);
        }

        return response()->json([
            'message' => $needsManualGrading
                ? 'Assessment submitted and queued for trainer evaluation.'
                : ($passed ? 'Congratulations! You passed the assessment.' : 'Assessment submitted.'),
            'attempt' => $attempt,
        ], 201);
    }

    public function gradeQuizAttempt(Request $request, QuizAttempt $attempt): JsonResponse
    {
        $user = $request->user()->load('role');
        $quiz = $attempt->quiz()->with('course')->firstOrFail();

        if (! TenantAccessService::canManageCourse($user, $quiz->course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'score' => ['required', 'integer', 'min:0', 'max:' . $attempt->total_points],
            'trainer_feedback' => ['nullable', 'string', 'max:1000'],
        ]);

        $percentage = round(($data['score'] / max(1, $attempt->total_points)) * 100, 2);
        $passed = $percentage >= $quiz->passing_score;

        $attempt->update([
            'score' => $data['score'],
            'percentage' => $percentage,
            'passed' => $passed,
            'needs_manual_grading' => false,
            'trainer_feedback' => $data['trainer_feedback'] ?? null,
            'graded_by' => $user->id,
            'graded_at' => now(),
        ]);

        TenantAccessService::notify(
            $attempt->student_id,
            'Quiz Evaluated',
            "Your attempt on {$quiz->title} was evaluated: {$percentage}%.",
            $passed ? 'success' : 'warning',
            '/student/assessments',
            $attempt->student_company_id ?? $attempt->company_id,
            true
        );

        $enrollment = Enrollment::where('user_id', $attempt->student_id)->where('course_id', $quiz->course_id)->first();
        if ($passed && $enrollment && $attempt->student) {
            CertificateService::evaluateAndIssue($attempt->student, $quiz->course, $enrollment);
        }

        return response()->json(['message' => 'Quiz attempt graded.', 'attempt' => $attempt->fresh()]);
    }

    public function certificates(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');

        $query = Certificate::with(['course:id,title,duration,instructor_id', 'course.instructor:id,name', 'company:id,company_name', 'user:id,user_code,name,email']);

        if ($user->isVendor()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $query->whereIn('course_id', TenantAccessService::trainerCourseIds($user));
        } elseif ($user->isStudent()) {
            $query->where('user_id', $user->id);
        }

        return response()->json(['certificates' => $query->latest('issued_at')->get()]);
    }

    public function downloadCertificatePdf(Request $request, Certificate $certificate): BinaryFileResponse|JsonResponse
    {
        $user = $request->user()->load('role');
        $allowed = $user->isSuperAdmin()
            || ($user->isVendor() && (int) $certificate->company_id === (int) $user->company_id)
            || ($user->isTrainer() && TenantAccessService::trainerCourseIds($user)->contains($certificate->course_id))
            || (int) $certificate->user_id === (int) $user->id;

        if (! $allowed) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if (! $certificate->pdf_path || ! Storage::disk('local')->exists($certificate->pdf_path)) {
            CertificateService::generateAndStorePdf($certificate);
            $certificate->refresh();
        }

        return response()->download(
            Storage::disk('local')->path($certificate->pdf_path),
            $certificate->certificate_number . '.pdf'
        );
    }

    public function verifyPublicCertificate(string $certificateNumber): JsonResponse
    {
        $certificate = Certificate::with([
            'user:id,user_code,name',
            'course:id,title,duration,company_id,instructor_id',
            'course.company:id,company_name',
            'course.instructor:id,name',
            'company:id,company_name',
        ])
            ->where('certificate_number', $certificateNumber)
            ->first();

        if (! $certificate) {
            return response()->json(['valid' => false, 'message' => 'Certificate record not found.'], 404);
        }

        return response()->json([
            'valid' => $certificate->status === 'valid',
            'certificate' => [
                'certificate_number' => $certificate->certificate_number,
                'status' => $certificate->status,
                'issued_at' => $certificate->issued_at,
                'completion_date' => $certificate->completion_date ?? $certificate->issued_at,
                'revoked_at' => $certificate->revoked_at,
                'revocation_reason' => $certificate->revocation_reason,
                'student_name' => $certificate->user?->name,
                'student_code' => $certificate->user?->user_code,
                'organization' => $certificate->company?->company_name,
                'course_title' => $certificate->course?->title,
                'course_provider' => $certificate->course?->company?->company_name,
                'trainer_name' => $certificate->course?->instructor?->name,
            ],
        ]);
    }

    public function revokeCertificate(Request $request, Certificate $certificate): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! $user->isSuperAdmin() && ! ($user->isVendor() && (int) $certificate->company_id === (int) $user->company_id)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in(['valid', 'revoked'])],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $certificate->update([
            'status' => $data['status'],
            'revoked_at' => $data['status'] === 'revoked' ? now() : null,
            'revocation_reason' => $data['reason'] ?? null,
        ]);

        CertificateService::generateAndStorePdf($certificate->fresh());
        AuditLogService::record('certificate.' . $data['status'], "Certificate {$certificate->certificate_number} marked {$data['status']}.", $user->id, $certificate->company_id, Certificate::class, $certificate->id, [], $request);

        return response()->json(['message' => "Certificate marked {$data['status']}.", 'certificate' => $certificate->fresh()]);
    }

    public function notifications(Request $request): JsonResponse
    {
        $notifications = Notification::where('user_id', $request->user()->id)
            ->latest()
            ->take(25)
            ->get();

        return response()->json([
            'notifications' => $notifications,
            'unread_count' => $notifications->where('is_read', false)->count(),
        ]);
    }

    public function markNotificationRead(Request $request, Notification $notification): JsonResponse
    {
        if ((int) $notification->user_id !== (int) $request->user()->id) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $notification->update(['is_read' => true, 'read_at' => now()]);

        return response()->json(['message' => 'Notification marked read.']);
    }

    public function markAllNotificationsRead(Request $request): JsonResponse
    {
        Notification::where('user_id', $request->user()->id)
            ->where('is_read', false)
            ->update(['is_read' => true, 'read_at' => now()]);

        return response()->json(['message' => 'All notifications marked read.']);
    }

    private function isValidMeetingUrl(string $platform, string $url): bool
    {
        $host = strtolower((string) parse_url($url, PHP_URL_HOST));
        if (! $host) {
            return false;
        }
        if ($platform === 'zoom') {
            return str_ends_with($host, 'zoom.us') || str_ends_with($host, 'zoom.com');
        }
        if ($platform === 'google_meet') {
            return $host === 'meet.google.com' || str_ends_with($host, '.meet.google.com');
        }
        return false;
    }
}
