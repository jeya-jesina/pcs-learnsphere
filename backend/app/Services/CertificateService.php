<?php

namespace App\Services;

use App\Models\AssignmentSubmission;
use App\Models\Attendance;
use App\Models\Batch;
use App\Models\Certificate;
use App\Models\ClassCompletionUpdate;
use App\Models\Course;
use App\Models\CourseFeedback;
use App\Models\DailyTask;
use App\Models\DailyTaskSubmission;
use App\Models\Enrollment;
use App\Models\Lesson;
use App\Models\LessonProgress;
use App\Models\LiveClass;
use App\Models\Quiz;
use App\Models\QuizAttempt;
use App\Models\User;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class CertificateService
{
    /**
     * Evaluate course completion criteria and automatically issue a unique certificate when satisfied.
     */
    public static function evaluateAndIssue(User $student, Course $course, Enrollment $enrollment): array
    {
        $evaluation = self::evaluateCourseRequirements($student, $course, $enrollment);
        $lessonPercent = $evaluation['progress_percent'];
        $eligible = $evaluation['eligible'];
        $lessonsOk = $evaluation['checks']['lessons_completed'];
        $quizzesPassed = $evaluation['checks']['quizzes_passed'];
        $assignmentsDone = $evaluation['checks']['assignments_completed'];
        $tasksDone = $evaluation['checks']['daily_tasks_completed'];
        $attendanceOk = $evaluation['checks']['attendance_met'];

        $updates = [
            'progress_percent' => $lessonPercent,
            'last_accessed_at' => now(),
        ];
        if ($eligible) {
            $updates['status'] = 'completed';
            $updates['completed_at'] = $enrollment->completed_at ?? now();
        } elseif ($lessonPercent > 0 && in_array($enrollment->status, ['active', 'enrolled'], true)) {
            $updates['status'] = 'in_progress';
        }
        $enrollment->update($updates);

        $course->loadMissing('category:id,name');
        $categoryCourseIds = collect();
        if ($course->category_id && $enrollment->batch_id) {
            $categoryCourseIds = Enrollment::where('user_id', $student->id)
                ->where('batch_id', $enrollment->batch_id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->whereHas('course', fn ($q) => $q->where('category_id', $course->category_id))
                ->pluck('course_id')
                ->map(fn ($id) => (int) $id)
                ->unique()
                ->values();
        }
        $isCategoryProgram = (bool) ($course->category_id && $categoryCourseIds->count() > 1);

        $certificateEligible = $eligible;
        if ($eligible && $isCategoryProgram) {
            $siblingEnrollments = Enrollment::with('course')
                ->where('user_id', $student->id)
                ->where('batch_id', $enrollment->batch_id)
                ->whereIn('course_id', $categoryCourseIds)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->get();

            foreach ($siblingEnrollments as $siblingEnrollment) {
                if ((int) $siblingEnrollment->course_id === (int) $course->id || ! $siblingEnrollment->course) {
                    continue;
                }
                $siblingEval = self::evaluateCourseRequirements($student, $siblingEnrollment->course, $siblingEnrollment);
                if (! $siblingEval['eligible']) {
                    $certificateEligible = false;
                    break;
                }
            }
        }

        $certificate = null;
        if ($certificateEligible) {
            $batch = $enrollment->batch_id ? Batch::find($enrollment->batch_id) : null;

            // Calculate actual Starting Date from Batch / first scheduled session / enrollment
            $firstSessionDate = $batch
                ? LiveClass::where('batch_id', $batch->id)->whereNotIn('status', ['cancelled', 'holiday'])->orderBy('scheduled_at')->value('scheduled_at')
                : null;
            $startDate = $batch?->start_date?->toDateString()
                ?? ($firstSessionDate ? \Illuminate\Support\Carbon::parse($firstSessionDate)->toDateString() : null)
                ?? $enrollment->enrolled_at?->toDateString()
                ?? now()->toDateString();

            // Calculate actual Ending Date from verified completed sessions / confirmed class updates (never arbitrary +30 days)
            $lastConfirmedUpdateDate = $batch
                ? ClassCompletionUpdate::where('batch_id', $batch->id)->whereIn('review_status', ['confirmed', 'processed'])->max('class_date')
                : null;
            $lastCompletedClassAt = $batch
                ? LiveClass::where('batch_id', $batch->id)->where('status', 'completed')->max('scheduled_at')
                : null;
            $endDate = $lastConfirmedUpdateDate
                ?? ($lastCompletedClassAt ? \Illuminate\Support\Carbon::parse($lastCompletedClassAt)->toDateString() : null)
                ?? ($enrollment->completed_at ? $enrollment->completed_at->toDateString() : now()->toDateString());

            if ($course->certificate_enabled ?? true) {
                $certificate = Certificate::where('user_id', $student->id)
                    ->where(function ($q) use ($course, $enrollment, $isCategoryProgram, $categoryCourseIds) {
                        $q->where('course_id', $course->id);
                        if ($isCategoryProgram && $categoryCourseIds->isNotEmpty()) {
                            $q->orWhere(function ($sub) use ($enrollment, $categoryCourseIds) {
                                $sub->where('batch_id', $enrollment->batch_id)
                                    ->whereIn('course_id', $categoryCourseIds);
                            });
                        }
                    })
                    ->first();

                if (! $certificate) {
                    $identity = CodeGeneratorService::allocateNextCertificateIdentity();
                    $certNumber = $identity['code'];
                    $verificationHash = hash('sha256', $certNumber . '|' . $student->id . '|' . $course->id . '|' . Str::uuid());
                    $rawPurpose = trim((string) ($student->purpose_of_joining ?? 'Course'));
                    $purpose = in_array(ucfirst(strtolower($rawPurpose)), Certificate::PURPOSES, true)
                        ? ucfirst(strtolower($rawPurpose))
                        : 'Course';

                    $hasOtherCategoryCourses = $course->category_id
                        && Course::where('category_id', $course->category_id)
                            ->where('id', '!=', $course->id)
                            ->where('status', 'published')
                            ->exists();
                    $displayCourseName = ($isCategoryProgram || ! $hasOtherCategoryCourses)
                        ? ($course->category?->name ?: $course->title)
                        : $course->title;

                    $certificate = Certificate::create([
                        'company_id' => $enrollment->company_id,
                        'user_id' => $student->id,
                        'course_id' => $course->id,
                        'enrollment_id' => $enrollment->id,
                        'batch_id' => $enrollment->batch_id,
                        'certificate_number' => $certNumber,
                        'display_sequence' => $identity['sequence'],
                        'recipient_name' => $student->name,
                        'recipient_email' => $student->email,
                        'purpose_of_joining' => $purpose,
                        'course_name' => $displayCourseName,
                        'generation_source' => 'auto',
                        'verification_hash' => $verificationHash,
                        'status' => 'valid',
                        // Flow 1: auto-generated certificates stay visible to Super Admin ONLY until confirmed & sent.
                        'released_to_student' => false,
                        'released_at' => null,
                        'completion_date' => $endDate,
                        'start_date' => $startDate,
                        'end_date' => $endDate,
                        'duration_label' => $course->duration,
                        'issued_at' => now(),
                    ]);

                    self::generateAndStorePdf($certificate);

                    TenantAccessService::notifySuperAdmins(
                        'Certificate Generated — Ready to Review & Send',
                        "{$student->name} ({$student->user_code}) completed {$displayCourseName} ({$purpose}). Certificate {$certificate->certificate_number} has been auto-generated and is waiting for your confirmation in Certificates.",
                        'info',
                        '/super-admin/certificates'
                    );

                    // Notify Super Admin if entire Batch has completed the course/program
                    if ($batch) {
                        $remainingActive = Enrollment::where('batch_id', $batch->id)
                            ->whereIn('status', ['active', 'enrolled', 'in_progress'])
                            ->count();
                        if ($remainingActive === 0) {
                            $batch->update(['status' => 'completed']);
                            TenantAccessService::notifySuperAdmins(
                                'Batch Course Completed',
                                "Batch {$batch->name} ({$batch->batch_code}) for {$displayCourseName} has completed all requirements and certificates are generated.",
                                'success',
                                "/super-admin/batches/{$batch->id}"
                            );
                        }
                    }
                }
            }
        }

        if ($eligible) {
            if ($course->feedback_enabled ?? true) {
                $fb = CourseFeedback::firstOrNew([
                    'course_id' => $course->id,
                    'student_id' => $student->id,
                ]);
                if (! $fb->exists || ! $fb->feedback_requested_at) {
                    $fb->fill([
                        'company_id' => $enrollment->company_id,
                        'batch_id' => $enrollment->batch_id,
                        'trainer_id' => $enrollment->batch?->trainers()->first()?->id ?? $course->instructor_id,
                        'feedback_requested_at' => now(),
                    ])->save();

                    TenantAccessService::notify(
                        $student->id,
                        'Share Your Course Feedback',
                        "Congratulations on completing {$course->title}! Please rate your course, trainer, and learning experience.",
                        'feedback_requested',
                        "/student/courses/{$course->id}",
                        $enrollment->company_id,
                        true
                    );
                }
            }
        }

        return [
            'progress_percent' => $lessonPercent,
            'eligible' => $certificateEligible,
            'course_eligible' => $eligible,
            'certificate_eligible' => $certificateEligible,
            'is_category_program' => $isCategoryProgram,
            'certificate' => $certificate,
            'checks' => [
                'lessons_completed' => $lessonsOk,
                'quizzes_passed' => $quizzesPassed,
                'assignments_completed' => $assignmentsDone,
                'daily_tasks_completed' => $tasksDone,
                'attendance_met' => $attendanceOk,
            ],
        ];
    }

    /**
     * Evaluate completion rules for a single course enrollment.
     *
     * @return array{
     *   progress_percent: int,
     *   eligible: bool,
     *   checks: array{
     *     lessons_completed: bool,
     *     quizzes_passed: bool,
     *     assignments_completed: bool,
     *     daily_tasks_completed: bool,
     *     attendance_met: bool
     *   }
     * }
     */
    private static function evaluateCourseRequirements(User $student, Course $course, Enrollment $enrollment): array
    {
        $rules = $course->completion_rules ?? [
            'require_all_lessons' => true,
            'require_quizzes_pass' => false,
            'require_assignments' => false,
            'require_daily_tasks' => false,
            'min_attendance_percent' => 0,
        ];

        $mandatoryLessonIds = Lesson::where('course_id', $course->id)
            ->where('is_mandatory', true)
            ->pluck('id');
        $targetLessonIds = $mandatoryLessonIds->isNotEmpty()
            ? $mandatoryLessonIds
            : Lesson::where('course_id', $course->id)->pluck('id');
        $totalMandatoryLessons = $targetLessonIds->count();

        $completedLessons = $totalMandatoryLessons > 0
            ? LessonProgress::where('user_id', $student->id)
                ->whereIn('lesson_id', $targetLessonIds)
                ->where('is_completed', true)
                ->distinct('lesson_id')
                ->count('lesson_id')
            : 0;

        $lessonPercent = $totalMandatoryLessons > 0
            ? min(100, (int) round(($completedLessons / $totalMandatoryLessons) * 100))
            : 100;

        $quizzes = Quiz::where('course_id', $course->id)->where('is_published', true)->get();
        $quizzesPassed = true;
        if (! empty($rules['require_quizzes_pass']) && $quizzes->isNotEmpty()) {
            foreach ($quizzes as $quiz) {
                $passed = QuizAttempt::where('quiz_id', $quiz->id)
                    ->where('student_id', $student->id)
                    ->where('passed', true)
                    ->exists();
                if (! $passed) {
                    $quizzesPassed = false;
                    break;
                }
            }
        }

        $assignmentsDone = true;
        if (! empty($rules['require_assignments'])) {
            $assignmentIds = $course->assignments()->where('status', 'published')->pluck('id');
            if ($assignmentIds->isNotEmpty()) {
                $submittedCount = AssignmentSubmission::whereIn('assignment_id', $assignmentIds)
                    ->where('student_id', $student->id)
                    ->whereIn('status', ['submitted', 'graded'])
                    ->count();
                $assignmentsDone = $submittedCount >= $assignmentIds->count();
            }
        }

        $tasksDone = true;
        if (! empty($rules['require_daily_tasks'])) {
            $taskIds = DailyTask::where('course_id', $course->id)->where('status', 'published')->pluck('id');
            if ($taskIds->isNotEmpty()) {
                $submittedTasks = DailyTaskSubmission::whereIn('task_id', $taskIds)
                    ->where('student_id', $student->id)
                    ->whereIn('status', ['submitted', 'graded'])
                    ->count();
                $tasksDone = $submittedTasks >= $taskIds->count();
            }
        }

        $attendanceOk = true;
        $minAttendance = (int) ($rules['min_attendance_percent'] ?? 0);
        if ($minAttendance > 0) {
            $completedClassIds = LiveClass::where('course_id', $course->id)
                ->when($enrollment->batch_id, fn ($q) => $q->where('batch_id', $enrollment->batch_id))
                ->where('attendance_required', true)
                ->where('status', 'completed')
                ->pluck('id');
            $totalClasses = $completedClassIds->count();
            if ($totalClasses > 0) {
                $attended = Attendance::whereIn('live_class_id', $completedClassIds)
                    ->where('student_id', $student->id)
                    ->whereIn('status', ['present', 'late'])
                    ->distinct('live_class_id')
                    ->count('live_class_id');
                $attendanceOk = (($attended / $totalClasses) * 100) >= $minAttendance;
            }
        }

        $lessonsOk = empty($rules['require_all_lessons']) || $lessonPercent >= 100;
        $eligible = $lessonsOk && $quizzesPassed && $assignmentsDone && $tasksDone && $attendanceOk;

        return [
            'progress_percent' => $lessonPercent,
            'eligible' => $eligible,
            'checks' => [
                'lessons_completed' => $lessonsOk,
                'quizzes_passed' => $quizzesPassed,
                'assignments_completed' => $assignmentsDone,
                'daily_tasks_completed' => $tasksDone,
                'attendance_met' => $attendanceOk,
            ],
        ];
    }

    /**
     * Generates a rich, executive A4 landscape PCS Certificate PDF stored on the private disk.
     */
    public static function generateAndStorePdf(Certificate $certificate): string
    {
        $pdfBytes = PcsPdfCertificateRenderer::render($certificate);
        $path = 'certificates/v11-' . $certificate->certificate_number . '.pdf';
        Storage::disk('local')->put($path, $pdfBytes);
        $certificate->update(['pdf_path' => $path]);

        return $path;
    }
}
