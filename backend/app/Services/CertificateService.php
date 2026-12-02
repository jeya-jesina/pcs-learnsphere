<?php

namespace App\Services;

use App\Models\AssignmentSubmission;
use App\Models\Attendance;
use App\Models\Certificate;
use App\Models\Course;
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
        $rules = $course->completion_rules ?? [
            'require_all_lessons' => true,
            'require_quizzes_pass' => false,
            'require_assignments' => false,
            'require_daily_tasks' => false,
            'min_attendance_percent' => 0,
        ];

        $totalMandatoryLessons = Lesson::where('course_id', $course->id)
            ->where('is_mandatory', true)
            ->count();
        if ($totalMandatoryLessons === 0) {
            $totalMandatoryLessons = Lesson::where('course_id', $course->id)->count();
        }

        $completedLessons = LessonProgress::where('user_id', $student->id)
            ->where('course_id', $course->id)
            ->where('is_completed', true)
            ->count();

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
            $totalClasses = LiveClass::where('course_id', $course->id)
                ->where('attendance_required', true)
                ->where('status', 'completed')
                ->count();
            if ($totalClasses > 0) {
                $attended = Attendance::where('course_id', $course->id)
                    ->where('student_id', $student->id)
                    ->whereIn('status', ['present', 'late'])
                    ->count();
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
            $certificate = Certificate::where('user_id', $student->id)
                ->where('course_id', $course->id)
                ->first();

            if (! $certificate) {
                $certNumber = CodeGeneratorService::certificateNumber();
                $verificationHash = hash('sha256', $certNumber . '|' . $student->id . '|' . $course->id . '|' . Str::uuid());

                $certificate = Certificate::create([
                    'company_id' => $enrollment->company_id,
                    'user_id' => $student->id,
                    'course_id' => $course->id,
                    'enrollment_id' => $enrollment->id,
                    'batch_id' => $enrollment->batch_id,
                    'certificate_number' => $certNumber,
                    'verification_hash' => $verificationHash,
                    'status' => 'valid',
                    'completion_date' => $enrollment->completed_at ?? now(),
                    'issued_at' => now(),
                ]);

                self::generateAndStorePdf($certificate);

                TenantAccessService::notify(
                    $student->id,
                    'Certificate Issued!',
                    "Congratulations! Your certificate {$certificate->certificate_number} for {$course->title} is ready.",
                    'success',
                    '/student/certificates',
                    $enrollment->company_id,
                    true
                );

                TenantAccessService::notifySuperAdmins(
                    'Certificate Issued',
                    "{$student->name} completed {$course->title} and earned certificate {$certificate->certificate_number}.",
                    'info',
                    '/super-admin/certificates'
                );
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
        $certificate->loadMissing(['user', 'course.company', 'course.instructor', 'company']);

        $studentName = $certificate->user?->name ?? 'Learner';
        $studentCode = $certificate->user?->user_code ?? ('USR-' . $certificate->user_id);
        $courseTitle = $certificate->course?->title ?? 'Course';
        $providerName = $certificate->course?->company?->company_name ?? 'Pavitha Consultancy Services (PCS)';
        $trainerName = $certificate->course?->instructor?->name ?? 'PCS Faculty';
        $issuedDate = ($certificate->issued_at ?? now())->format('d M Y');
        $certNo = $certificate->certificate_number;
        $verifyUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/') . '/verify/' . $certNo;

        $pdfBytes = self::buildPdfDocument([
            'PCS LEARNSPHERE - ENTERPRISE LEARNING MANAGEMENT SYSTEM',
            'OFFICIAL CERTIFICATE OF COMPLETION',
            'Certificate ID: ' . $certNo,
            'Recipient: ' . $studentName . ' (' . $studentCode . ')',
            'Organization: ' . ($certificate->company?->company_name ?? $providerName),
            'Has successfully completed the enterprise program:',
            $courseTitle,
            'Course Provider: ' . $providerName,
            'Lead Instructor: ' . $trainerName,
            'Date of Completion & Issue: ' . $issuedDate,
            'Status: ' . strtoupper($certificate->status ?? 'VALID'),
            'Verify Authenticity: ' . $verifyUrl,
        ]);

        $path = 'certificates/' . $certNo . '.pdf';
        Storage::disk('local')->put($path, $pdfBytes);
        $certificate->update(['pdf_path' => $path]);

        return $path;
    }

    private static function buildPdfDocument(array $lines): string
    {
        $esc = fn (string $s): string => str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], preg_replace('/[^\x20-\x7E]/', ' ', $s));

        $streamLines = [
            '0.067 0.082 0.420 RG',
            '2 w',
            '36 36 720 540 re S',
            '0.149 0.220 0.659 RG',
            '0.75 w',
            '44 44 704 524 re S',
            '0.067 0.082 0.420 rg',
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
            '0.149 0.220 0.659 rg',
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
