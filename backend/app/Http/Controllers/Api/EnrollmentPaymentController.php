<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\PlatformNotificationMail;
use App\Models\Batch;
use App\Models\CompanyCourseOffering;
use App\Models\Course;
use App\Models\CourseDiscussion;
use App\Models\CourseTrainer;
use App\Models\Enrollment;
use App\Models\LiveClass;
use App\Models\Payment;
use App\Models\Role;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\BatchScheduleConflictService;
use App\Services\CodeGeneratorService;
use App\Services\MeetingScheduleService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class EnrollmentPaymentController extends Controller
{
    public function requestEnrollment(Request $request): JsonResponse
    {
        $student = $request->user()->load('role');
        $data = $request->validate([
            'course_id' => ['required', 'integer', 'exists:courses,id'],
            'offering_id' => ['nullable', 'integer', 'exists:company_course_offerings,id'],
        ]);

        $course = Course::findOrFail($data['course_id']);
        if (! TenantAccessService::canAccessCourse($student, $course)) {
            return response()->json(['message' => 'This course is not available for your organization.'], 403);
        }

        $existing = Enrollment::where('user_id', $student->id)
            ->where('course_id', $course->id)
            ->whereNotIn('status', ['rejected', 'cancelled'])
            ->first();

        if ($existing) {
            return response()->json(['message' => "You already have an enrollment ({$existing->status}) for this course."], 422);
        }

        $offering = ! empty($data['offering_id'])
            ? CompanyCourseOffering::where('id', $data['offering_id'])->where('company_id', $student->company_id)->first()
            : CompanyCourseOffering::where('company_id', $student->company_id)->where('course_id', $course->id)->where('is_enabled', true)->first();

        // Enforce student-driven request -> admin approval & batch allocation workflow
        $initialStatus = 'pending';

        $enrollment = Enrollment::updateOrCreate(
            ['user_id' => $student->id, 'course_id' => $course->id],
            [
                'company_id' => $student->company_id,
                'offering_id' => $offering?->id,
                'status' => $initialStatus,
                'requested_at' => now(),
                'enrolled_at' => null,
                'rejection_reason' => null,
            ]
        );

        // Notify Company Organization Admin(s) and PCS Super Admin
        $orgAdmins = User::where('company_id', $student->company_id)
            ->whereHas('role', fn ($q) => $q->where('name', Role::ORGANIZATION))
            ->where('status', 'active')
            ->get();

        foreach ($orgAdmins as $orgAdmin) {
            TenantAccessService::notify(
                $orgAdmin->id,
                'New Enrollment Request',
                "{$student->name} ({$student->user_code}) submitted an enrollment request for {$course->title}. Open Enrollment Requests to allocate a qualified Trainer & Batch.",
                'enrollment_requested',
                '/organization/enrollments',
                $student->company_id,
                true
            );
        }

        TenantAccessService::notifySuperAdmins(
            'New Enrollment Request',
            "{$student->name} ({$student->user_code}) requested enrollment in {$course->title}.",
            'info',
            '/super-admin/enrollments'
        );

        AuditLogService::record('enrollment.requested', "Student {$student->user_code} requested enrollment in {$course->title}.", $student->id, $student->company_id, Enrollment::class, $enrollment->id, [], $request);

        return response()->json([
            'message' => 'Enrollment request submitted. Waiting for Organization/Super Admin Trainer & Batch allocation.',
            'enrollment' => $enrollment->load(['course:id,title,price,duration', 'batch:id,name,batch_code']),
        ], 201);
    }

    public function allocateEnrollment(Request $request, Enrollment $enrollment): JsonResponse
    {
        $admin = $request->user()->load('role');
        $enrollment->load(['course.trainers', 'user', 'company']);

        if (! $admin->isSuperAdmin()) {
            return response()->json(['message' => 'Only PCS Super Admin can allocate Students to Batches.'], 403);
        }

        $data = $request->validate([
            'trainer_id' => ['required', 'integer', 'exists:users,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'batch_name' => ['required_without:batch_id', 'nullable', 'string', 'max:255'],
            'start_date' => ['required', 'date'],
            'end_date' => ['nullable', 'date', 'after_or_equal:start_date'],
            'class_days' => ['nullable', 'array'],
            'start_time' => ['nullable', 'string', 'max:10'],
            'end_time' => ['nullable', 'string', 'max:10'],
            'timezone' => ['nullable', 'string', 'max:64'],
            'schedule_summary' => ['nullable', 'string', 'max:255'],
            'platform' => ['nullable', Rule::in(['zoom', 'google_meet'])],
            'meeting_url' => ['nullable', 'url', 'max:500'],
            'max_capacity' => ['nullable', 'integer', 'min:1', 'max:500'],
        ]);

        $course = $enrollment->course;
        $trainer = User::with('role')->findOrFail($data['trainer_id']);
        if ($trainer->role?->name !== Role::TRAINER) {
            return response()->json(['message' => 'Selected user is not a Trainer.'], 422);
        }

        // Strict Course-Trainer Eligibility Check (Section 10 step 5)
        $mappedTrainerIds = CourseTrainer::where('course_id', $course->id)->pluck('trainer_id');
        if ($course->instructor_id) {
            $mappedTrainerIds->push($course->instructor_id);
        }
        if ($mappedTrainerIds->isNotEmpty() && ! $mappedTrainerIds->contains($trainer->id)) {
            return response()->json([
                'message' => "Trainer {$trainer->name} is not mapped as an eligible trainer for '{$course->title}'. Map the trainer to the course first.",
            ], 422);
        }

        if (empty($data['batch_id']) && $admin->isOrganization()) {
            if ($quotaError = TenantAccessService::checkOrganizationQuota($admin->company, 'batch')) {
                return response()->json(['message' => $quotaError], 422);
            }
        }

        $timezone = $data['timezone'] ?? 'Asia/Kolkata';
        $rawDays = ! empty($data['class_days']) ? $data['class_days'] : ['Sat', 'Sun'];
        $normalizedDays = Batch::normalizeClassDays($rawDays);
        if ($normalizedDays === null) {
            return response()->json(['message' => 'Class days must contain valid weekdays between Monday and Sunday.'], 422);
        }
        $data['class_days'] = $normalizedDays;

        $daysText = implode(' / ', $data['class_days']);
        $timeText = ! empty($data['start_time']) ? ($data['start_time'] . (! empty($data['end_time']) ? ' - ' . $data['end_time'] : '')) : 'TBA';
        $scheduleSummary = $data['schedule_summary'] ?? "{$daysText} · {$timeText} ({$timezone})";

        $candidateSchedule = ! empty($data['batch_id'])
            ? Batch::findOrFail($data['batch_id'])
            : [
                'status' => 'active',
                'start_date' => $data['start_date'],
                'end_date' => $data['end_date'] ?? null,
                'class_days' => $data['class_days'] ?? [],
                'start_time' => $data['start_time'] ?? null,
                'end_time' => $data['end_time'] ?? null,
                'timezone' => $timezone,
            ];
        $ignoreBatchId = ! empty($data['batch_id']) ? (int) $data['batch_id'] : null;

        if ($trainerConflict = BatchScheduleConflictService::findTrainerConflict($trainer->id, $candidateSchedule, $ignoreBatchId)) {
            return response()->json([
                'message' => BatchScheduleConflictService::formatTrainerConflictMessage($trainer, $trainerConflict),
            ], 422);
        }

        $studentUser = User::find($enrollment->user_id);
        if ($studentUser && ($studentConflict = BatchScheduleConflictService::findStudentConflict($studentUser->id, $candidateSchedule, $ignoreBatchId))) {
            return response()->json([
                'message' => BatchScheduleConflictService::formatStudentConflictMessage($studentUser, $studentConflict),
            ], 422);
        }

        [$batch, $createdNewBatch] = DB::transaction(function () use ($data, $enrollment, $course, $trainer, $admin, $timezone, $scheduleSummary) {
            $createdNew = false;
            if (! empty($data['batch_id'])) {
                $batch = Batch::findOrFail($data['batch_id']);
                if ((int) $batch->course_id !== (int) $course->id) {
                    abort(422, 'Selected batch belongs to a different course.');
                }
                $currentCount = Enrollment::where('batch_id', $batch->id)
                    ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                    ->count();
                if ($currentCount >= (int) $batch->max_capacity) {
                    abort(422, 'Selected batch has reached maximum capacity.');
                }
            } else {
                $createdNew = true;
                $batch = Batch::create([
                    'course_id' => $course->id,
                    'offering_id' => $enrollment->offering_id,
                    'owner_company_id' => $admin->company_id,
                    'batch_code' => CodeGeneratorService::batchCode(),
                    'name' => $data['batch_name'],
                    'batch_type' => 'single_company',
                    'schedule_summary' => $scheduleSummary,
                    'class_days' => $data['class_days'] ?? [],
                    'start_time' => $data['start_time'] ?? null,
                    'end_time' => $data['end_time'] ?? null,
                    'timezone' => $timezone,
                    'platform' => $data['platform'] ?? 'zoom',
                    'meeting_url' => $data['meeting_url'] ?? null,
                    'start_date' => $data['start_date'],
                    'end_date' => $data['end_date'] ?? null,
                    'max_capacity' => $data['max_capacity'] ?? 50,
                    'status' => 'active',
                ]);

                CourseDiscussion::firstOrCreate(
                    ['course_id' => $course->id, 'batch_id' => $batch->id],
                    [
                        'company_id' => $batch->owner_company_id,
                        'title' => "{$course->title} · {$batch->name}",
                        'is_locked' => false,
                    ]
                );
            }

            $batch->trainers()->syncWithoutDetaching([
                $trainer->id => ['is_primary' => true, 'assigned_by' => $admin->id],
            ]);
            $batch->participatingCompanies()->syncWithoutDetaching([$enrollment->company_id]);

            if (! empty($data['meeting_url'])) {
                if ($createdNew) {
                    MeetingScheduleService::syncBatchSchedule($batch);
                } else {
                    $startTimeStr = $data['start_time'] ?? '10:00';
                    $scheduledAt = Carbon::parse($data['start_date'] . ' ' . $startTimeStr, $timezone)->utc();
                    $endAt = ! empty($data['end_time'])
                        ? Carbon::parse($data['start_date'] . ' ' . $data['end_time'], $timezone)->utc()
                        : $scheduledAt->copy()->addMinutes(60);
                    [$activateAt, $deactivateAt] = MeetingScheduleService::computeActivationWindow($scheduledAt, $endAt);

                    $lc = LiveClass::firstOrCreate(
                        ['batch_id' => $batch->id, 'scheduled_at' => $scheduledAt],
                        [
                            'company_id' => $batch->owner_company_id,
                            'course_id' => $course->id,
                            'class_date' => Carbon::parse($data['start_date'], $timezone)->toDateString(),
                            'trainer_id' => $trainer->id,
                            'title' => "{$course->title} — Orientation & Day 1",
                            'platform' => $data['platform'] ?? 'zoom',
                            'meeting_url' => $data['meeting_url'],
                            'end_time' => $endAt,
                            'activate_at' => $activateAt,
                            'deactivate_at' => $deactivateAt,
                            'timezone' => $timezone,
                            'duration_minutes' => max(15, (int) $scheduledAt->diffInMinutes($endAt)),
                            'attendance_required' => true,
                            'reminder_minutes_before' => 15,
                            'status' => 'scheduled',
                            'meeting_status' => LiveClass::MEETING_STATUS_SCHEDULED,
                            'is_auto_scheduled' => true,
                        ]
                    );
                    MeetingScheduleService::upsertSessionJobs($lc);
                }
            }

            $enrollment->update([
                'batch_id' => $batch->id,
                'status' => 'active',
                'reviewed_by' => $admin->id,
                'reviewed_at' => now(),
                'enrolled_at' => $enrollment->enrolled_at ?? now(),
                'rejection_reason' => null,
            ]);

            return [$batch, $createdNew];
        });

        $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'http://localhost:5173')), '/');

        // Send Email & Notification to Student
        TenantAccessService::notify(
            $enrollment->user_id,
            'Batch & Trainer Allocated',
            "Your enrollment for {$course->title} is now Active! Batch: {$batch->name} ({$batch->batch_code}), Trainer: {$trainer->name}, Start Date: {$batch->start_date?->format('d M Y')}, Schedule: {$scheduleSummary}.",
            'enrollment_allocated',
            "/student/courses/{$course->id}",
            $enrollment->company_id,
            false
        );

        $studentMail = TenantAccessService::sendMailSafe(
            $enrollment->user->email,
            new PlatformNotificationMail(
                mailSubject: "PCS LearnSphere — Batch Allocated for {$course->title}",
                recipientName: $enrollment->user->name,
                heading: 'Your Course Batch is Confirmed',
                lines: [
                    "Great news! Your enrollment request for {$course->title} has been approved and allocated.",
                    "Open your Student Dashboard to access the course curriculum, batch schedule, and Join Class button.",
                ],
                actionLabel: 'Open My Course',
                actionUrl: "{$frontendUrl}/student/courses/{$course->id}",
                highlightBox: "Course: {$course->title}\nBatch: {$batch->name} ({$batch->batch_code})\nTrainer: {$trainer->name} ({$trainer->user_code})\nStart Date: {$batch->start_date?->format('d M Y')}\nSchedule: {$scheduleSummary}"
            ),
            'enrollment_allocated',
            [
                'company_id' => $enrollment->company_id,
                'recipient_user_id' => $enrollment->user_id,
                'related_type' => Enrollment::class,
                'related_id' => $enrollment->id,
            ]
        );

        // Send Email & Notification to Trainer
        TenantAccessService::notify(
            $trainer->id,
            'New Student & Batch Allocation',
            "You are assigned to teach {$course->title} in Batch {$batch->name} ({$batch->batch_code}) starting {$batch->start_date?->format('d M Y')}. Student added: {$enrollment->user->name}.",
            'batch_trainer_assigned',
            "/trainer/batches/{$batch->id}",
            $trainer->company_id,
            false
        );

        $trainerMail = TenantAccessService::sendMailSafe(
            $trainer->email,
            new PlatformNotificationMail(
                mailSubject: "PCS LearnSphere — Batch Allocation: {$batch->name}",
                recipientName: $trainer->name,
                heading: 'New Batch / Student Allocation',
                lines: [
                    "You have been allocated as Trainer for {$course->title} ({$batch->name}).",
                    "Student {$enrollment->user->name} ({$enrollment->user->user_code}) from {$enrollment->company?->company_name} has been added to this cohort.",
                ],
                actionLabel: 'View Batch Dashboard',
                actionUrl: "{$frontendUrl}/trainer/batches",
                highlightBox: "Course: {$course->title}\nBatch: {$batch->name} ({$batch->batch_code})\nStart Date: {$batch->start_date?->format('d M Y')}\nSchedule: {$scheduleSummary}"
            ),
            'batch_trainer_assigned',
            [
                'company_id' => $batch->owner_company_id,
                'recipient_user_id' => $trainer->id,
                'related_type' => Batch::class,
                'related_id' => $batch->id,
            ]
        );

        AuditLogService::record(
            'enrollment.allocated',
            "Allocated student {$enrollment->user->user_code} to batch {$batch->batch_code} with trainer {$trainer->user_code}.",
            $admin->id,
            $enrollment->company_id,
            Enrollment::class,
            $enrollment->id,
            ['batch_id' => $batch->id, 'trainer_id' => $trainer->id, 'created_batch' => $createdNewBatch],
            $request
        );

        return response()->json([
            'message' => 'Student allocated to batch and trainer assigned successfully.',
            'enrollment' => $enrollment->fresh(['user:id,user_code,name,email', 'course:id,title', 'batch.trainers:id,user_code,name,email']),
            'batch' => $batch->fresh(['trainers:id,user_code,name,email', 'course:id,title']),
            'email_delivery' => [
                'student' => $studentMail,
                'trainer' => $trainerMail,
            ],
        ]);
    }

    public function enrollmentRequests(Request $request): JsonResponse
    {
        $user = $request->user()->load('role');
        $status = $request->string('status')->toString();

        $query = Enrollment::with([
            'user.role:id,name',
            'user.company:id,company_name,company_type',
            'company:id,company_name,organization_number,organization_code,vendor_code',
            'course:id,title,course_code,price,duration,company_id',
            'batch:id,name,batch_code,start_date,schedule_summary,platform,meeting_url',
            'batch.trainers:id,user_code,name,email',
            'reviewer:id,name',
        ]);

        if ($user->isOrganization()) {
            $query->where('company_id', $user->company_id);
        } elseif ($user->isStudent()) {
            $query->where('user_id', $user->id);
        } elseif (! $user->isSuperAdmin()) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        if ($status) {
            $query->where('status', $status);
        }

        $items = $query->latest()->get()->map(function (Enrollment $en) use ($user) {
            $arr = $en->toArray();
            if (! $user->isSuperAdmin() && isset($arr['batch']['meeting_url'])) {
                $arr['batch']['meeting_url'] = null;
            }
            if ($en->user) {
                $arr['user'] = TenantAccessService::sanitizeStudentForViewer($en->user, $user);
            }
            return $arr;
        });

        return response()->json(['enrollments' => $items]);
    }

    public function reviewEnrollmentRequest(Request $request, Enrollment $enrollment): JsonResponse
    {
        $admin = $request->user()->load('role');
        $enrollment->load(['course', 'user']);

        $isAuthorized = $admin->isSuperAdmin()
            || ($admin->isOrganization() && ((int) $enrollment->company_id === (int) $admin->company_id || (int) $enrollment->course->company_id === (int) $admin->company_id));

        if (! $isAuthorized) {
            return response()->json(['message' => 'Forbidden.'], 403);
        }

        $data = $request->validate([
            'status' => ['required', Rule::in([
                'under_review',
                'trainer_required',
                'trainer_confirmed',
                'active',
                'enrolled',
                'rejected',
                'cancelled',
            ])],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'rejection_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $nextStatus = $data['status'];
        if (in_array($nextStatus, ['active', 'enrolled'], true) && empty($data['batch_id']) && empty($enrollment->batch_id)) {
            return response()->json(['message' => 'A Batch must be assigned before activating a student enrollment.'], 422);
        }

        if (! empty($data['batch_id'])) {
            $batch = Batch::findOrFail($data['batch_id']);
            if ((int) $batch->course_id !== (int) $enrollment->course_id) {
                return response()->json(['message' => 'Selected batch belongs to a different course.'], 422);
            }
            $currentCount = Enrollment::where('batch_id', $batch->id)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->count();
            if ($currentCount >= (int) $batch->max_capacity) {
                return response()->json(['message' => 'Selected batch has reached maximum capacity.'], 422);
            }
            $batch->participatingCompanies()->syncWithoutDetaching([$enrollment->company_id]);
        }

        $enrollment->update([
            'batch_id' => $data['batch_id'] ?? $enrollment->batch_id,
            'status' => $nextStatus,
            'reviewed_by' => $admin->id,
            'reviewed_at' => now(),
            'rejection_reason' => $data['rejection_reason'] ?? null,
            'enrolled_at' => in_array($nextStatus, ['active', 'enrolled'], true) ? ($enrollment->enrolled_at ?? now()) : $enrollment->enrolled_at,
        ]);

        TenantAccessService::notify(
            $enrollment->user_id,
            'Batch Request Status: ' . ucfirst(str_replace('_', ' ', $nextStatus)),
            "Your batch request for {$enrollment->course->title} is now '{$nextStatus}'." . (! empty($data['rejection_reason']) ? " Reason: {$data['rejection_reason']}" : ''),
            in_array($nextStatus, ['active', 'enrolled', 'trainer_confirmed'], true) ? 'success' : 'warning',
            "/student/courses/{$enrollment->course_id}",
            $enrollment->company_id,
            true
        );

        AuditLogService::record('enrollment.reviewed', "Enrollment #{$enrollment->id} updated to {$nextStatus}.", $admin->id, $enrollment->company_id, Enrollment::class, $enrollment->id, [], $request);

        return response()->json([
            'message' => "Enrollment updated to {$nextStatus}.",
            'enrollment' => $enrollment->fresh(['user:id,user_code,name,email', 'course:id,title', 'batch:id,name,batch_code']),
        ]);
    }
}
