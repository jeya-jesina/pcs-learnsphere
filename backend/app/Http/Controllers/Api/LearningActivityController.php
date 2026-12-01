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
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class LearningActivityController extends Controller
{
    public function liveClasses(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $query = LiveClass::with(['course:id,title', 'trainer:id,name', 'company:id,company_name']);

        if ($user->isVendor()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $courseIds = TenantAccessService::trainerCourseIds($user);
            $query->where(fn ($q) => $q->where('trainer_id', $user->id)->orWhereIn('course_id', $courseIds));
        } elseif ($user->isStudent()) {
            $enrolledIds = Enrollment::where('user_id', $user->id)
                ->whereIn('status', ['active', 'completed'])
                ->pluck('course_id');
            $query->whereIn('course_id', $enrolledIds);
        }

        return response()->json(['live_classes' => $query->orderBy('scheduled_at')->get()]);
    }

    public function storeLiveClass(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'title' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'meeting_url' => ['nullable', 'url', 'max:500'],
            'scheduled_at' => ['required', 'date'],
            'duration_minutes' => ['nullable', 'integer', 'min:15', 'max:480'],
        ]);

        $course = Course::findOrFail($data['course_id']);
        if (! TenantAccessService::canManageCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $liveClass = LiveClass::create([
            'company_id' => $course->company_id,
            'course_id' => $course->id,
            'trainer_id' => $user->isTrainer() ? $user->id : $course->instructor_id,
            'title' => $data['title'],
            'description' => $data['description'] ?? null,
            'meeting_url' => $data['meeting_url'] ?? 'https://meet.pcslearnsphere.com/' . uniqid('cls-'),
            'scheduled_at' => $data['scheduled_at'],
            'duration_minutes' => $data['duration_minutes'] ?? 60,
            'status' => 'scheduled',
        ]);

        return response()->json([
            'message' => 'Live class scheduled.',
            'live_class' => $liveClass->load(['course:id,title', 'trainer:id,name']),
        ], 201);
    }

    public function attendanceList(Request $request, LiveClass $liveClass): JsonResponse
    {
        $user = $request->user()->load('role');
        if (! TenantAccessService::canManageCourse($user, $liveClass->course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $enrolledStudents = Enrollment::with('user:id,name,email')
            ->where('course_id', $liveClass->course_id)
            ->whereIn('status', ['active', 'completed'])
            ->get()
            ->pluck('user')
            ->filter();

        $marked = Attendance::where('live_class_id', $liveClass->id)->get()->keyBy('student_id');

        $roster = $enrolledStudents->map(function ($student) use ($marked) {
            $rec = $marked[$student->id] ?? null;
            return [
                'student_id' => $student->id,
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
            'records.*.status' => ['required', Rule::in(['present', 'absent', 'late'])],
            'records.*.remarks' => ['nullable', 'string', 'max:255'],
        ]);

        foreach ($data['records'] as $rec) {
            Attendance::updateOrCreate(
                ['live_class_id' => $liveClass->id, 'student_id' => $rec['student_id']],
                [
                    'company_id' => $liveClass->company_id,
                    'course_id' => $liveClass->course_id,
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
        $query = Assignment::with(['course:id,title', 'trainer:id,name', 'submissions.student:id,name,email']);

        if ($user->isVendor()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $courseIds = TenantAccessService::trainerCourseIds($user);
            $query->whereIn('course_id', $courseIds);
        } elseif ($user->isStudent()) {
            $enrolledIds = Enrollment::where('user_id', $user->id)
                ->whereIn('status', ['active', 'completed'])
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
            ->whereIn('status', ['active', 'completed'])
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
            $filePath = $request->file('file')->store('submissions', 'public');
        }

        $submission = AssignmentSubmission::updateOrCreate(
            ['assignment_id' => $assignment->id, 'student_id' => $student->id],
            [
                'company_id' => $assignment->company_id,
                'submission_text' => $data['submission_text'] ?? null,
                'file_path' => $filePath,
                'status' => 'submitted',
                'submitted_at' => now(),
            ]
        );

        return response()->json(['message' => 'Assignment submitted.', 'submission' => $submission], 201);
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
            '/student/assignments',
            $submission->company_id
        );

        return response()->json(['message' => 'Submission graded.', 'submission' => $submission->fresh()]);
    }

    public function quizzes(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $query = Quiz::with(['course:id,title', 'questions']);

        if ($user->isVendor()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $query->whereIn('course_id', TenantAccessService::trainerCourseIds($user));
        } elseif ($user->isStudent()) {
            $enrolledIds = Enrollment::where('user_id', $user->id)
                ->whereIn('status', ['active', 'completed'])
                ->pluck('course_id');
            $query->whereIn('course_id', $enrolledIds)->where('is_published', true);
        }

        $quizzes = $query->latest()->get()->map(function (Quiz $quiz) use ($user) {
            $attempt = null;
            if ($user->isStudent()) {
                $attempt = QuizAttempt::where('quiz_id', $quiz->id)->where('student_id', $user->id)->latest()->first();
                $quiz->questions->each->makeHidden('correct_option');
            }
            return [
                ...$quiz->toArray(),
                'latest_attempt' => $attempt,
            ];
        });

        return response()->json(['quizzes' => $quizzes]);
    }

    public function storeQuiz(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'title' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'time_limit_minutes' => ['nullable', 'integer', 'min:5', 'max:180'],
            'passing_score' => ['nullable', 'integer', 'min:10', 'max:100'],
            'questions' => ['required', 'array', 'min:1'],
            'questions.*.question_text' => ['required', 'string'],
            'questions.*.options' => ['required', 'array', 'min:2'],
            'questions.*.correct_option' => ['required', 'string'],
            'questions.*.points' => ['nullable', 'integer', 'min:1'],
        ]);

        $course = Course::findOrFail($data['course_id']);
        if (! TenantAccessService::canManageCourse($user, $course)) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $quiz = Quiz::create([
            'company_id' => $course->company_id,
            'course_id' => $course->id,
            'title' => $data['title'],
            'description' => $data['description'] ?? null,
            'time_limit_minutes' => $data['time_limit_minutes'] ?? 20,
            'passing_score' => $data['passing_score'] ?? 60,
            'is_published' => true,
        ]);

        foreach ($data['questions'] as $index => $q) {
            QuizQuestion::create([
                'company_id' => $course->company_id,
                'quiz_id' => $quiz->id,
                'question_text' => $q['question_text'],
                'options' => $q['options'],
                'correct_option' => $q['correct_option'],
                'points' => $q['points'] ?? 10,
                'sort_order' => $index + 1,
            ]);
        }

        return response()->json(['message' => 'Quiz created.', 'quiz' => $quiz->load('questions')], 201);
    }

    public function submitQuizAttempt(Request $request, Quiz $quiz): JsonResponse
    {
        $student = $request->user();
        $enrolled = Enrollment::where('user_id', $student->id)
            ->where('course_id', $quiz->course_id)
            ->whereIn('status', ['active', 'completed'])
            ->exists();

        if (! $enrolled) {
            return response()->json(['message' => 'Forbidden: enroll in course first.'], 403);
        }

        $data = $request->validate([
            'answers' => ['required', 'array'],
        ]);

        $questions = $quiz->questions()->get();
        $totalPoints = max(1, (int) $questions->sum('points'));
        $score = 0;

        foreach ($questions as $question) {
            $given = $data['answers'][(string) $question->id] ?? $data['answers'][$question->id] ?? null;
            if ($given !== null && $given === $question->correct_option) {
                $score += $question->points;
            }
        }

        $percentage = round(($score / $totalPoints) * 100, 2);
        $passed = $percentage >= $quiz->passing_score;

        $attempt = QuizAttempt::create([
            'company_id' => $quiz->company_id,
            'quiz_id' => $quiz->id,
            'student_id' => $student->id,
            'answers' => $data['answers'],
            'score' => $score,
            'total_points' => $totalPoints,
            'percentage' => $percentage,
            'passed' => $passed,
            'completed_at' => now(),
        ]);

        return response()->json([
            'message' => $passed ? 'Congratulations! You passed the assessment.' : 'Assessment submitted.',
            'attempt' => $attempt,
        ], 201);
    }

    public function certificates(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');

        $query = Certificate::with(['course:id,title,duration', 'company:id,company_name', 'user:id,name,email']);

        if ($user->isVendor()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isTrainer()) {
            $query->whereIn('course_id', TenantAccessService::trainerCourseIds($user));
        } elseif ($user->isStudent()) {
            $query->where('user_id', $user->id);
        }

        return response()->json(['certificates' => $query->latest('issued_at')->get()]);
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
}
