<?php

namespace App\Services;

use App\Mail\PlatformNotificationMail;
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
use App\Models\Role;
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

        $certificate = null;
        if ($eligible) {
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
                ? ClassCompletionUpdate::where('batch_id', $batch->id)->where('review_status', 'confirmed')->max('class_date')
                : null;
            $lastCompletedClassAt = $batch
                ? LiveClass::where('batch_id', $batch->id)->where('status', 'completed')->max('scheduled_at')
                : null;
            $endDate = $lastConfirmedUpdateDate
                ?? ($lastCompletedClassAt ? \Illuminate\Support\Carbon::parse($lastCompletedClassAt)->toDateString() : null)
                ?? ($enrollment->completed_at ? $enrollment->completed_at->toDateString() : now()->toDateString());

            if ($course->certificate_enabled ?? true) {
                $certificate = Certificate::where('user_id', $student->id)
                    ->where('course_id', $course->id)
                    ->first();

                if (! $certificate) {
                    $certNumber = CodeGeneratorService::certificateNumber();
                    $verificationHash = hash('sha256', $certNumber . '|' . $student->id . '|' . $course->id . '|' . Str::uuid());
                    $student->loadMissing('company');
                    $isOrgStudent = $student->company?->company_type === 'organization';

                    $certificate = Certificate::create([
                        'company_id' => $enrollment->company_id,
                        'user_id' => $student->id,
                        'course_id' => $course->id,
                        'enrollment_id' => $enrollment->id,
                        'batch_id' => $enrollment->batch_id,
                        'certificate_number' => $certNumber,
                        'verification_hash' => $verificationHash,
                        'status' => 'valid',
                        'released_to_student' => ! $isOrgStudent,
                        'released_at' => ! $isOrgStudent ? now() : null,
                        'completion_date' => $endDate,
                        'start_date' => $startDate,
                        'end_date' => $endDate,
                        'duration_label' => $course->duration,
                        'issued_at' => now(),
                    ]);

                    self::generateAndStorePdf($certificate);

                    if ($isOrgStudent) {
                        // Deliver to Organization dashboard & notify Organization Admin to share with their own Student
                        $orgAdmins = User::where('company_id', $enrollment->company_id)
                            ->whereHas('role', fn ($q) => $q->where('name', Role::ORGANIZATION))
                            ->where('status', 'active')
                            ->get();

                        foreach ($orgAdmins as $orgAdmin) {
                            TenantAccessService::notify(
                                $orgAdmin->id,
                                'Student Certificate Ready for Delivery',
                                "{$student->name} ({$student->user_code}) completed {$course->title}. Certificate {$certificate->certificate_number} is ready in your dashboard to share with the student.",
                                'certificate_ready_for_organization',
                                '/organization/reports',
                                $enrollment->company_id,
                                true
                            );
                        }
                    } else {
                        TenantAccessService::notify(
                            $student->id,
                            'Certificate Issued!',
                            "Congratulations! Your certificate {$certificate->certificate_number} for {$course->title} is ready.",
                            'certificate_issued',
                            '/student/certificates',
                            $enrollment->company_id,
                            true
                        );
                    }

                    TenantAccessService::notifySuperAdmins(
                        'Certificate Generated',
                        "{$student->name} ({$student->user_code}) completed {$course->title} and earned certificate {$certificate->certificate_number}.",
                        'info',
                        '/super-admin/reports'
                    );

                    // Notify Super Admin if entire Batch has completed the course
                    if ($batch) {
                        $remainingActive = Enrollment::where('batch_id', $batch->id)
                            ->whereIn('status', ['active', 'enrolled', 'in_progress'])
                            ->count();
                        if ($remainingActive === 0) {
                            $batch->update(['status' => 'completed']);
                            TenantAccessService::notifySuperAdmins(
                                'Batch Course Completed',
                                "Batch {$batch->name} ({$batch->batch_code}) for {$course->title} has completed all requirements and certificates are generated.",
                                'success',
                                "/super-admin/batches/{$batch->id}"
                            );
                        }
                    }
                }
            }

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
            'eligible' => $eligible,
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
     * Generates a clean, self-contained valid PDF certificate document stored on the private disk.
     */
    public static function generateAndStorePdf(Certificate $certificate): string
    {
        $certificate->loadMissing(['user', 'course.company', 'course.instructor', 'company', 'batch']);

        $studentName = $certificate->user?->name ?? 'Learner';
        $studentCode = $certificate->user?->user_code ?? ('USR-' . $certificate->user_id);
        $courseTitle = $certificate->course?->title ?? 'Course';
        $durationLabel = $certificate->duration_label ?? $certificate->course?->duration ?? 'Program Schedule';
        $providerName = 'Pavitha Consultancy Services (PCS)';
        $startDate = $certificate->start_date?->format('d M Y') ?? ($certificate->batch?->start_date?->format('d M Y') ?? '—');
        $endDate = $certificate->end_date?->format('d M Y') ?? ($certificate->completion_date?->format('d M Y') ?? ($certificate->issued_at ?? now())->format('d M Y'));
        $issuedDate = ($certificate->issued_at ?? now())->format('d M Y');
        $certNo = $certificate->certificate_number;
        $verifyUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/') . '/verify/' . $certNo;

        $tpl = is_array($certificate->company?->certificate_template) ? $certificate->company->certificate_template : [];
        $useCustom = (bool) ($tpl['enabled'] ?? false);
        $hidePcsBranding = $useCustom && (bool) ($tpl['hide_pcs_branding'] ?? false);
        $fallbackOrg = $certificate->company?->company_name ?? $providerName;

        $headerLine = ($useCustom && ! empty($tpl['issuer_name']))
            ? strtoupper($tpl['issuer_name'])
            : ($hidePcsBranding ? strtoupper($fallbackOrg) : 'PAVITHA CONSULTANCY SERVICES (PCS) - PCS LEARNSPHERE');
        $titleLine = ($useCustom && ! empty($tpl['title']))
            ? strtoupper($tpl['title'])
            : 'CERTIFICATE OF COURSE COMPLETION';
        $subtitleLine = ($useCustom && ! empty($tpl['subtitle']))
            ? $tpl['subtitle']
            : 'Has successfully completed the training program:';

        $customSignatoryParts = array_filter([
            $useCustom ? ($tpl['signatory_name'] ?? null) : null,
            $useCustom ? ($tpl['signatory_title'] ?? null) : null,
        ]);
        $signatoryLine = ! empty($customSignatoryParts)
            ? 'Authorized Signature: ' . implode(', ', $customSignatoryParts)
            : ($hidePcsBranding ? "Authorized Signature: {$fallbackOrg}" : 'Authorized Signature: Director, Pavitha Consultancy Services (PCS)');
        $footerLine = ($useCustom && ! empty($tpl['footer_text']))
            ? $tpl['footer_text']
            : ($hidePcsBranding ? "Issued by {$fallbackOrg}" : 'Verified by PCS LearnSphere');

        $showOrgLine = ! $useCustom || ($tpl['show_company_name'] ?? true);
        $orgLine = $showOrgLine
            ? ('Organization: ' . ($certificate->company?->company_name ?? $providerName))
            : ('Issued via ' . $providerName);

        $accentHex = ($useCustom && ! empty($tpl['accent_color'])) ? $tpl['accent_color'] : '#11156B';
        $accentRgb = self::hexToPdfRgb($accentHex);

        $pdfBytes = self::buildPdfDocument([
            $headerLine,
            $titleLine,
            'Certificate ID: ' . $certNo,
            $studentName . ' (' . $studentCode . ')',
            $orgLine,
            $subtitleLine,
            $courseTitle,
            'Course Duration: ' . $durationLabel . ' | Start Date: ' . $startDate . ' | End Date: ' . $endDate,
            'Issue Date: ' . $issuedDate . ' | Status: ' . strtoupper($certificate->status ?? 'VALID'),
            $signatoryLine,
            $footerLine,
            'Verify Authenticity / QR Link: ' . $verifyUrl,
        ], $accentRgb);

        $path = 'certificates/' . $certNo . '.pdf';
        Storage::disk('local')->put($path, $pdfBytes);
        $certificate->update(['pdf_path' => $path]);

        return $path;
    }

    private static function hexToPdfRgb(string $hex): string
    {
        $clean = ltrim(trim($hex), '#');
        if (strlen($clean) !== 6 || ! ctype_xdigit($clean)) {
            return '0.067 0.082 0.420';
        }
        $r = number_format(hexdec(substr($clean, 0, 2)) / 255, 3, '.', '');
        $g = number_format(hexdec(substr($clean, 2, 2)) / 255, 3, '.', '');
        $b = number_format(hexdec(substr($clean, 4, 2)) / 255, 3, '.', '');

        return "{$r} {$g} {$b}";
    }

    private static function buildPdfDocument(array $lines, string $accentRgb = '0.067 0.082 0.420'): string
    {
        $esc = fn (string $s): string => str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], preg_replace('/[^\x20-\x7E]/', ' ', $s));

        $streamLines = [
            $accentRgb . ' RG',
            '2 w',
            '36 36 720 540 re S',
            '0.149 0.220 0.659 RG',
            '0.75 w',
            '44 44 704 524 re S',
            $accentRgb . ' rg',
            'BT',
            '/F2 11 Tf',
            '70 520 Td',
            '(' . $esc($lines[0]) . ') Tj',
            '0 -34 Td',
            '/F2 22 Tf',
            '(' . $esc($lines[1]) . ') Tj',
            '0 -28 Td',
            '/F1 11 Tf',
            '0.31 0.42 0.93 rg',
            '(' . $esc($lines[2]) . ') Tj',
            '0 -32 Td',
            '0.09 0.10 0.21 rg',
            '/F2 18 Tf',
            '(' . $esc($lines[3]) . ') Tj',
            '0 -22 Td',
            '/F1 11 Tf',
            '(' . $esc($lines[4]) . ') Tj',
            '0 -28 Td',
            '(' . $esc($lines[5]) . ') Tj',
            '0 -24 Td',
            $accentRgb . ' rg',
            '/F2 16 Tf',
            '(' . $esc($lines[6]) . ') Tj',
            '0 -32 Td',
            '0.09 0.10 0.21 rg',
            '/F1 11 Tf',
            '(' . $esc($lines[7]) . ') Tj',
            '0 -18 Td',
            '(' . $esc($lines[8]) . ') Tj',
            '0 -18 Td',
            '(' . $esc($lines[9]) . ') Tj',
            '0 -18 Td',
            '(' . $esc($lines[10]) . ') Tj',
            '0 -28 Td',
            '0.31 0.42 0.93 rg',
            '/F1 9 Tf',
            '(' . $esc($lines[11]) . ') Tj',
            'ET',
        ];

        $contentStream = implode("\n", $streamLines);
        $objects = [];
        $objects[1] = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
        $objects[2] = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";
        $objects[3] = "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 792 612] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n";
        $objects[4] = "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n";
        $objects[5] = "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n";
        $objects[6] = "6 0 obj\n<< /Length " . strlen($contentStream) . " >>\nstream\n" . $contentStream . "\nendstream\nendobj\n";

        $pdf = "%PDF-1.4\n";
        $offsets = [0];
        foreach ($objects as $num => $obj) {
            $offsets[$num] = strlen($pdf);
            $pdf .= $obj;
        }
        $xrefPos = strlen($pdf);
        $pdf .= "xref\n0 " . (count($objects) + 1) . "\n0000000000 65535 f \n";
        for ($i = 1; $i <= count($objects); $i++) {
            $pdf .= sprintf("%010d 00000 n \n", $offsets[$i]);
        }
        $pdf .= "trailer\n<< /Size " . (count($objects) + 1) . " /Root 1 0 R >>\nstartxref\n" . $xrefPos . "\n%%EOF";

        return $pdf;
    }
}
