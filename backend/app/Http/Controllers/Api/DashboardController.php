<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Assignment;
use App\Models\AssignmentSubmission;
use App\Models\Attendance;
use App\Models\Batch;
use App\Models\BatchNote;
use App\Models\Certificate;
use App\Models\ClassCompletionUpdate;
use App\Models\Company;
use App\Models\CompanyCourseOffering;
use App\Models\Course;
use App\Models\CourseFeedback;
use App\Models\DailyTask;
use App\Models\DailyTaskSubmission;
use App\Models\Enrollment;
use App\Models\Institution;
use App\Models\LessonProgress;
use App\Models\LiveClass;
use App\Models\QuizAttempt;
use App\Models\Role;
use App\Models\StudentLeave;
use App\Models\StudentReallocationRequest;
use App\Models\TrainerAssignment;
use App\Models\TrainerLeave;
use App\Models\TrainerRequest;
use App\Models\User;
use App\Services\MeetingScheduleService;
use App\Services\TenantAccessService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

class DashboardController extends Controller
{
    /**
     * Resolve optional date, date_from/date_to, or month filter parameters into Carbon bounds.
     *
     * @return array{
     *   start: Carbon|null,
     *   end: Carbon|null,
     *   filters: array{month: string|null, date: string|null, date_from: string|null, date_to: string|null}
     * }
     */
    private function resolveDateRange(Request $request): array
    {
        $rawDate = trim((string) $request->query('date', ''));
        $rawDateFrom = trim((string) $request->query('date_from', ''));
        $rawDateTo = trim((string) $request->query('date_to', ''));
        $rawMonth = trim((string) $request->query('month', ''));

        $tz = MeetingScheduleService::DEFAULT_TIMEZONE;

        $parseIsoDate = static function (string $value) use ($tz): ?Carbon {
            if (! preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) {
                return null;
            }
            try {
                $parsed = Carbon::createFromFormat('Y-m-d', $value, $tz);
                return $parsed && $parsed->format('Y-m-d') === $value ? $parsed : null;
            } catch (\Throwable) {
                return null;
            }
        };

        $activeDate = null;
        $activeDateFrom = null;
        $activeDateTo = null;
        $activeMonth = null;
        $rangeStart = null;
        $rangeEnd = null;

        if ($parsedDate = $parseIsoDate($rawDate)) {
            $activeDate = $rawDate;
            $activeDateFrom = $rawDate;
            $activeDateTo = $rawDate;
            $rangeStart = $parsedDate->copy()->startOfDay();
            $rangeEnd = $parsedDate->copy()->endOfDay();
        } elseif ($rawDateFrom !== '' || $rawDateTo !== '') {
            $parsedFrom = $parseIsoDate($rawDateFrom);
            $parsedTo = $parseIsoDate($rawDateTo);

            if ($parsedFrom && $parsedTo && $parsedFrom->gt($parsedTo)) {
                [$parsedFrom, $parsedTo] = [$parsedTo, $parsedFrom];
            }

            if ($parsedFrom) {
                $activeDateFrom = $parsedFrom->format('Y-m-d');
                $rangeStart = $parsedFrom->copy()->startOfDay();
            }
            if ($parsedTo) {
                $activeDateTo = $parsedTo->format('Y-m-d');
                $rangeEnd = $parsedTo->copy()->endOfDay();
            }
        } elseif (preg_match('/^\d{4}-\d{2}$/', $rawMonth)) {
            try {
                $parsedMonth = Carbon::createFromFormat('Y-m', $rawMonth, $tz)->startOfMonth();
                if ($parsedMonth->format('Y-m') === $rawMonth) {
                    $activeMonth = $rawMonth;
                    $rangeStart = $parsedMonth->copy()->startOfMonth();
                    $rangeEnd = $parsedMonth->copy()->endOfMonth();
                    $activeDateFrom = $rangeStart->format('Y-m-d');
                    $activeDateTo = $rangeEnd->format('Y-m-d');
                }
            } catch (\Throwable) {
                $activeMonth = null;
            }
        }

        return [
            'start' => $rangeStart,
            'end' => $rangeEnd,
            'filters' => [
                'month' => $activeMonth,
                'date' => $activeDate,
                'date_from' => $activeDateFrom,
                'date_to' => $activeDateTo,
            ],
        ];
    }

    private function applyDateRange($query, ?Carbon $rangeStart, ?Carbon $rangeEnd, string $column = 'created_at')
    {
        if ($rangeStart && $rangeEnd) {
            $query->whereBetween($column, [$rangeStart->copy()->utc(), $rangeEnd->copy()->utc()]);
        } elseif ($rangeStart) {
            $query->where($column, '>=', $rangeStart->copy()->utc());
        } elseif ($rangeEnd) {
            $query->where($column, '<=', $rangeEnd->copy()->utc());
        }
        return $query;
    }

    private function applyBatchDateRange($query, ?Carbon $rangeStart, ?Carbon $rangeEnd)
    {
        if (! $rangeStart && ! $rangeEnd) {
            return $query;
        }

        return $query->where(function ($q) use ($rangeStart, $rangeEnd) {
            $q->where(fn ($cq) => $this->applyDateRange($cq, $rangeStart, $rangeEnd, 'created_at'))
                ->orWhere(function ($sq) use ($rangeStart, $rangeEnd) {
                    $sq->whereNotNull('start_date');
                    if ($rangeEnd) {
                        $sq->whereDate('start_date', '<=', $rangeEnd->toDateString());
                    }
                    if ($rangeStart) {
                        $sq->where(function ($eq) use ($rangeStart) {
                            $eq->whereNull('end_date')
                                ->orWhereDate('end_date', '>=', $rangeStart->toDateString());
                        });
                    }
                });
        });
    }

    /**
     * Shared base query for the rolling window of upcoming/active class sessions.
     * Excludes completed, cancelled, and holiday sessions; sorted chronologically.
     */
    private function baseUpcomingClassesQuery()
    {
        return LiveClass::whereIn('status', ['scheduled', 'rescheduled', 'live'])
            ->orderBy('scheduled_at')
            ->orderBy('id');
    }

    public function superAdmin(Request $request): JsonResponse
    {
        MeetingScheduleService::reconcileIfDue();

        $trainerRoleId = Role::where('name', Role::TRAINER)->value('id');
        $studentRoleId = Role::where('name', Role::STUDENT)->value('id');

        $companyId = $request->integer('company_id') ?: null;
        $batchId = $request->integer('batch_id') ?: null;
        if ($batchId) {
            $selectedBatch = Batch::find($batchId);
            if ($selectedBatch) {
                MeetingScheduleService::extendMissingFutureSessions($selectedBatch);
            }
        }
        $resolvedRange = $this->resolveDateRange($request);
        $rangeStart = $resolvedRange['start'];
        $rangeEnd = $resolvedRange['end'];
        $activeMonth = $resolvedRange['filters']['month'];
        $activeDate = $resolvedRange['filters']['date'];
        $activeDateFrom = $resolvedRange['filters']['date_from'];
        $activeDateTo = $resolvedRange['filters']['date_to'];

        $applyDateRange = fn ($query, string $column = 'created_at') => $this->applyDateRange($query, $rangeStart, $rangeEnd, $column);

        $coursesQuery = $applyDateRange(Course::query());
        $usersQuery = $applyDateRange(User::query());
        $enrollmentsQuery = $applyDateRange(Enrollment::query());
        $batchesQuery = $this->applyBatchDateRange(Batch::query(), $rangeStart, $rangeEnd);
        $certificatesQuery = $applyDateRange(Certificate::where('status', 'valid'));

        if ($companyId) {
            $coursesQuery->where('company_id', $companyId);
            $usersQuery->where('company_id', $companyId);
            $enrollmentsQuery->where('company_id', $companyId);
            $batchesQuery->where(function ($q) use ($companyId) {
                $q->where('owner_company_id', $companyId)
                    ->orWhereHas('participatingCompanies', fn ($sub) => $sub->where('companies.id', $companyId));
            });
            $certificatesQuery->where('company_id', $companyId);
        }

        $liveClassCompanyScope = function ($q) use ($companyId) {
            $q->where(function ($sub) use ($companyId) {
                $sub->where('company_id', $companyId)
                    ->orWhereHas('batch', function ($bq) use ($companyId) {
                        $bq->where('owner_company_id', $companyId)
                            ->orWhereHas('participatingCompanies', fn ($pq) => $pq->where('companies.id', $companyId));
                    });
            });
        };

        $organizationCompaniesQuery = $applyDateRange(Company::where('company_type', 'organization'));
        $totalCompanies = (clone $organizationCompaniesQuery)->count();
        $activeOrganizations = (clone $organizationCompaniesQuery)->where('status', 'active')->count();
        $pendingOrganizationApplications = (clone $organizationCompaniesQuery)->where('status', 'pending')->count();
        $suspendedOrganizations = (clone $organizationCompaniesQuery)->where('status', 'suspended')->count();

        $totalTrainers = (clone $usersQuery)->where('role_id', $trainerRoleId)->count();
        $totalStudents = (clone $usersQuery)->where('role_id', $studentRoleId)->count();
        $pcsStudentsCount = $applyDateRange(User::where('role_id', $studentRoleId)
            ->whereHas('company', fn ($q) => $q->where('company_type', 'owner')))
            ->count();
        $organizationStudentsCount = $applyDateRange(User::where('role_id', $studentRoleId)
            ->whereHas('company', fn ($q) => $q->where('company_type', 'organization')))
            ->count();
        $institutionStudents = $applyDateRange(User::where('role_id', $studentRoleId)
            ->whereIn('management_type', ['institution', 'super_admin_managed']))
            ->count();
        $institutionsCount = $applyDateRange(Institution::where('status', 'active'))->count();
        $pendingClassUpdates = $applyDateRange(ClassCompletionUpdate::where('review_status', 'submitted'))->count();
        $pendingReallocationRequests = $applyDateRange(StudentReallocationRequest::whereIn('status', ['pending', 'under_review']))->count();
        $pendingTrainerLeaves = $applyDateRange(TrainerLeave::where('status', 'pending'))->count();

        $totalCourses = (clone $coursesQuery)->count();
        $activeCourses = (clone $coursesQuery)->where('status', 'published')->count();
        $totalBatches = (clone $batchesQuery)->count();
        $activeBatches = (clone $batchesQuery)->where('status', 'active')->count();

        $sessionRelations = [
            'course:id,title,course_code,category_id',
            'course.category:id,name',
            'batch:id,name,batch_code,owner_company_id,institution_id,class_days,start_time,end_time,timezone,platform,meeting_url,max_capacity,status,schedule_summary',
            'batch.ownerCompany:id,company_name',
            'batch.institution:id,name',
            'trainer:id,name,user_code',
            'replacementTrainer:id,name,user_code',
            'lesson:id,title,day_number,course_id',
            'company:id,company_name',
            'classCompletionUpdate:id,live_class_id,topic_covered,day_number,completion_status,review_status,actual_start_time,actual_end_time,class_summary',
        ];

        $formatSession = function (LiveClass $lc): array {
            $access = $lc->accessState();
            $arr = $lc->toArray();
            $arr['access_state'] = $access;
            $arr['meeting_status'] = $access['meeting_status'];
            $arr['topic_label'] = $lc->topic_title ?: ($lc->lesson?->title ?: $lc->title);
            $arr['attendance_total_count'] = (int) ($lc->attendance_records_count ?? 0);
            $arr['attendance_present_count'] = (int) ($lc->present_attendance_count ?? 0);
            if ($lc->batch) {
                $arr['batch']['enrolled_students_count'] = (int) ($lc->batch->active_students_count ?? 0);
            }

            return $arr;
        };

        $upcomingQuery = $this->baseUpcomingClassesQuery()
            ->with($sessionRelations)
            ->withCount([
                'attendanceRecords',
                'attendanceRecords as present_attendance_count' => fn ($q) => $q->whereIn('status', ['present', 'late']),
            ])
            ->when($companyId, $liveClassCompanyScope)
            ->when($batchId, fn ($q) => $q->where('batch_id', $batchId))
            ->tap(fn ($q) => $applyDateRange($q, 'scheduled_at'));

        $upcomingModels = (clone $upcomingQuery)->take(6)->get();

        $upcomingBatchIds = $upcomingModels->pluck('batch_id')->filter()->unique()->values();
        $recentPastModels = LiveClass::with($sessionRelations)
            ->withCount([
                'attendanceRecords',
                'attendanceRecords as present_attendance_count' => fn ($q) => $q->whereIn('status', ['present', 'late']),
            ])
            ->when($companyId, $liveClassCompanyScope)
            ->tap(fn ($q) => $applyDateRange($q, 'scheduled_at'))
            ->whereNotIn('id', $upcomingModels->pluck('id'))
            ->orderByDesc('scheduled_at')
            ->take(6)
            ->get();

        $allSessionBatchIds = $upcomingBatchIds
            ->merge($recentPastModels->pluck('batch_id'))
            ->filter()
            ->unique()
            ->values();

        $batchStudentCounts = $allSessionBatchIds->isNotEmpty()
            ? Enrollment::whereIn('batch_id', $allSessionBatchIds)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->selectRaw('batch_id, COUNT(DISTINCT user_id) as cnt')
                ->groupBy('batch_id')
                ->pluck('cnt', 'batch_id')
            : collect();

        $attachBatchStudentCount = function (LiveClass $lc) use ($batchStudentCounts, $formatSession): array {
            if ($lc->batch) {
                $lc->batch->setAttribute('active_students_count', (int) ($batchStudentCounts[$lc->batch_id] ?? 0));
            }
            return $formatSession($lc);
        };

        $upcomingSchedules = $upcomingModels->take(6)->map($attachBatchStudentCount)->values();
        $classDetailSessions = $upcomingModels->concat($recentPastModels)->take(12)->map($attachBatchStudentCount)->values();

        $totalSessionsCount = LiveClass::when($companyId, $liveClassCompanyScope)
            ->tap(fn ($q) => $applyDateRange($q, 'scheduled_at'))
            ->count();
        $activeClasses = LiveClass::when($companyId, $liveClassCompanyScope)
            ->tap(fn ($q) => $applyDateRange($q, 'scheduled_at'))
            ->whereIn('status', ['scheduled', 'rescheduled', 'live'])
            ->count();
        $completedSessionsCount = LiveClass::when($companyId, $liveClassCompanyScope)
            ->tap(fn ($q) => $applyDateRange($q, 'scheduled_at'))
            ->where('status', 'completed')
            ->count();
        $liveNowCount = $upcomingModels->filter(function (LiveClass $lc) {
            $access = $lc->accessState();
            return $lc->status === 'live' || ($access['meeting_status'] ?? null) === LiveClass::MEETING_STATUS_ACTIVE;
        })->count();

        $dashboardBatches = (clone $batchesQuery)
            ->with([
                'course:id,title,course_code,category_id',
                'course.category:id,name',
                'ownerCompany:id,company_name',
                'institution:id,name',
                'participatingCompanies:id,company_name',
                'trainers:id,name,user_code',
            ])
            ->withCount([
                'liveClasses as planned_classes_count',
                'liveClasses as completed_classes_count' => fn ($q) => $q->where('status', 'completed'),
            ])
            ->latest()
            ->take(20)
            ->get()
            ->sortBy(fn (Batch $b) => match ($b->status) {
                'active' => 0,
                'upcoming' => 1,
                'completed' => 2,
                default => 3,
            })
            ->take(10)
            ->values();

        $dashBatchIds = $dashboardBatches->pluck('id')->values();
        $dashBatchStudentCounts = $dashBatchIds->isNotEmpty()
            ? Enrollment::whereIn('batch_id', $dashBatchIds)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
                ->selectRaw('batch_id, COUNT(DISTINCT user_id) as cnt')
                ->groupBy('batch_id')
                ->pluck('cnt', 'batch_id')
            : collect();

        $nextSessionByBatch = $dashBatchIds->isNotEmpty()
            ? LiveClass::with(['trainer:id,name', 'lesson:id,title,day_number'])
                ->whereIn('batch_id', $dashBatchIds)
                ->whereIn('status', ['scheduled', 'rescheduled', 'live'])
                ->where('scheduled_at', '>=', now()->subHours(2))
                ->orderBy('scheduled_at')
                ->get()
                ->groupBy('batch_id')
                ->map(fn ($group) => $group->first())
            : collect();

        $latestUpdateByBatch = $dashBatchIds->isNotEmpty()
            ? ClassCompletionUpdate::with('trainer:id,name')
                ->whereIn('batch_id', $dashBatchIds)
                ->latest()
                ->get()
                ->groupBy('batch_id')
                ->map(fn ($group) => $group->first())
            : collect();

        $classDetailBatches = $dashboardBatches->map(function (Batch $b) use ($dashBatchStudentCounts, $nextSessionByBatch, $latestUpdateByBatch) {
            $nextSession = $nextSessionByBatch->get($b->id);
            $latestUpdate = $latestUpdateByBatch->get($b->id);
            $planned = (int) ($b->planned_classes_count ?? 0);
            $completed = (int) ($b->completed_classes_count ?? 0);

            return [
                'id' => $b->id,
                'batch_code' => $b->batch_code,
                'name' => $b->name,
                'status' => $b->status,
                'batch_type' => $b->batch_type,
                'start_date' => $b->start_date,
                'end_date' => $b->end_date,
                'class_days' => $b->class_days ?? [],
                'start_time' => $b->start_time,
                'end_time' => $b->end_time,
                'timezone' => $b->timezone ?: MeetingScheduleService::DEFAULT_TIMEZONE,
                'schedule_summary' => $b->schedule_summary,
                'platform' => $b->platform,
                'meeting_url' => $b->meeting_url,
                'max_capacity' => $b->max_capacity,
                'course' => $b->course,
                'owner_company' => $b->ownerCompany,
                'institution' => $b->institution,
                'participating_companies' => $b->participatingCompanies,
                'trainers' => $b->trainers,
                'students_count' => (int) ($dashBatchStudentCounts[$b->id] ?? 0),
                'planned_classes_count' => $planned,
                'completed_classes_count' => $completed,
                'completion_percent' => $planned > 0 ? (int) round(($completed / $planned) * 100) : 0,
                'next_session' => $nextSession ? [
                    'id' => $nextSession->id,
                    'title' => $nextSession->title,
                    'topic_label' => $nextSession->topic_title ?: ($nextSession->lesson?->title ?: $nextSession->title),
                    'day_number' => $nextSession->lesson?->day_number,
                    'scheduled_at' => $nextSession->scheduled_at,
                    'end_time' => $nextSession->end_time,
                    'status' => $nextSession->status,
                    'meeting_status' => $nextSession->accessState()['meeting_status'],
                    'trainer_name' => $nextSession->trainer?->name,
                ] : null,
                'latest_update' => $latestUpdate ? [
                    'id' => $latestUpdate->id,
                    'topic_covered' => $latestUpdate->topic_covered,
                    'day_number' => $latestUpdate->day_number,
                    'class_date' => $latestUpdate->class_date,
                    'completion_status' => $latestUpdate->completion_status,
                    'review_status' => $latestUpdate->review_status,
                    'trainer_name' => $latestUpdate->trainer?->name,
                ] : null,
            ];
        })->values();

        $recentClassUpdates = $applyDateRange(ClassCompletionUpdate::with([
            'batch:id,name,batch_code',
            'course:id,title',
            'trainer:id,name,user_code',
            'confirmer:id,name',
        ]))
            ->when($companyId, function ($q) use ($companyId) {
                $q->where('company_id', $companyId)
                    ->orWhereHas('batch', function ($bq) use ($companyId) {
                        $bq->where('owner_company_id', $companyId)
                            ->orWhereHas('participatingCompanies', fn ($pq) => $pq->where('companies.id', $companyId));
                    });
            })
            ->latest()
            ->take(6)
            ->get();

        $pendingEnrollmentRequests = (clone $enrollmentsQuery)->whereIn('status', ['pending', 'under_review', 'trainer_required'])->count();
        $totalEnrollments = (clone $enrollmentsQuery)->count();
        $completedStudents = (clone $enrollmentsQuery)->where('status', 'completed')->count();
        $inProgressEnrollments = (clone $enrollmentsQuery)
            ->whereIn('status', ['active', 'enrolled', 'in_progress', 'payment_successful'])
            ->count();
        $overallProgress = (int) round((clone $enrollmentsQuery)->avg('progress_percent') ?? 0);
        $completionRate = $totalEnrollments > 0 ? (int) round(($completedStudents / $totalEnrollments) * 100) : 0;

        $attQuery = $applyDateRange(Attendance::when($companyId, fn ($q) => $q->where('company_id', $companyId)));
        $attTotal = (clone $attQuery)->count();
        $attPresent = (clone $attQuery)->whereIn('status', ['present', 'late'])->count();
        $attendanceRate = $attTotal > 0 ? (int) round(($attPresent / $attTotal) * 100) : 0;
        $superAdminAttBreakdown = (clone $attQuery)
            ->selectRaw('status, count(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status')
            ->all();

        $totalTasks = $applyDateRange(DailyTask::query())->count();
        $completedTaskSubs = $applyDateRange(DailyTaskSubmission::whereIn('status', ['submitted', 'completed', 'graded', 'reviewed']))->count();
        $avgTaskMarks = round((float) ($applyDateRange(DailyTaskSubmission::whereNotNull('marks'))->avg('marks') ?? 0), 1);
        $certificatesIssued = $certificatesQuery->count();

        $feedbackSubmitted = $applyDateRange(CourseFeedback::whereNotNull('submitted_at'), 'submitted_at')->count();
        $avgCourseRating = round((float) ($applyDateRange(CourseFeedback::whereNotNull('submitted_at'), 'submitted_at')->avg('course_rating') ?? 0), 2);

        $recentRegistrations = $applyDateRange(Company::where('company_type', 'organization'))
            ->latest()
            ->take(6)
            ->get(['id', 'organization_number', 'organization_code', 'organization_type', 'vendor_code', 'company_name', 'company_email', 'status', 'contact_person', 'created_at']);

        $trainerRequestStats = [
            'pending' => $applyDateRange(TrainerRequest::where('status', 'pending'))->count(),
            'approved' => $applyDateRange(TrainerRequest::where('status', 'approved'))->count(),
            'assigned' => $applyDateRange(TrainerRequest::where('status', 'assigned'))->count(),
            'rejected' => $applyDateRange(TrainerRequest::where('status', 'rejected'))->count(),
        ];

        $recentTrainerRequests = $applyDateRange(TrainerRequest::with(['company:id,company_name', 'course:id,title', 'assignment.trainer:id,name']))
            ->latest()
            ->take(6)
            ->get();

        $companyLearningChart = Company::query()
            ->where('company_type', 'organization')
            ->withCount(['enrollments as active_learners_count' => fn ($q) => $applyDateRange($q->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES))])
            ->withCount(['enrollments as completed_enrollments_count' => fn ($q) => $applyDateRange($q->where('status', 'completed'))])
            ->withCount(['batches' => fn ($q) => $applyDateRange($q)])
            ->get()
            ->map(fn (Company $c) => [
                'name' => strlen($c->company_name) > 18 ? substr($c->company_name, 0, 18) . '...' : $c->company_name,
                'learners' => $c->active_learners_count,
                'batches' => $c->batches_count,
                'completed' => $c->completed_enrollments_count,
            ]);

        $courseEnrollmentChart = Course::withCount(['enrollments' => fn ($q) => $applyDateRange($q)])
            ->latest()
            ->take(8)
            ->get()
            ->map(fn (Course $c) => [
                'name' => strlen($c->title) > 18 ? substr($c->title, 0, 18) . '...' : $c->title,
                'enrollments' => $c->enrollments_count,
                'avg_progress' => (int) round($applyDateRange(Enrollment::where('course_id', $c->id))->avg('progress_percent') ?? 0),
            ]);

        return response()->json([
            'filters' => [
                'company_id' => $companyId,
                'month' => $activeMonth,
                'date' => $activeDate,
                'date_from' => $activeDateFrom,
                'date_to' => $activeDateTo,
            ],
            'stats' => [
                'total_companies' => $totalCompanies,
                'active_organizations' => $activeOrganizations,
                'pending_organization_applications' => $pendingOrganizationApplications,
                'suspended_organizations' => $suspendedOrganizations,
                'total_trainers' => $totalTrainers,
                'total_students' => $totalStudents,
                'pcs_students' => $pcsStudentsCount,
                'organization_students' => $organizationStudentsCount,
                'institution_students' => $institutionStudents,
                'institutions_count' => $institutionsCount,
                'pending_class_updates' => $pendingClassUpdates,
                'pending_reallocation_requests' => $pendingReallocationRequests,
                'pending_trainer_leaves' => $pendingTrainerLeaves,
                'total_courses' => $totalCourses,
                'active_courses' => $activeCourses,
                'total_batches' => $totalBatches,
                'active_batches' => $activeBatches,
                'active_classes' => $activeClasses,
                'pending_enrollment_requests' => $pendingEnrollmentRequests,
                'total_enrollments' => $totalEnrollments,
                'completed_students' => $completedStudents,
                'overall_progress' => $overallProgress,
                'completion_rate' => $completionRate,
                'attendance_rate' => $attendanceRate,
                'total_tasks' => $totalTasks,
                'completed_task_submissions' => $completedTaskSubs,
                'avg_task_marks' => $avgTaskMarks,
                'certificates_issued' => $certificatesIssued,
                'feedback_submitted' => $feedbackSubmitted,
                'average_course_rating' => $avgCourseRating,
                'pending_trainer_requests' => $trainerRequestStats['pending'],
            ],
            'recent_registrations' => $recentRegistrations,
            'trainer_request_analytics' => $trainerRequestStats,
            'recent_trainer_requests' => $recentTrainerRequests,
            'upcoming_schedules' => $upcomingSchedules,
            'class_details' => [
                'summary' => [
                    'total_sessions' => $totalSessionsCount,
                    'live_now_count' => $liveNowCount,
                    'upcoming_count' => $activeClasses,
                    'completed_sessions_count' => $completedSessionsCount,
                    'active_batches_count' => $activeBatches,
                    'total_batches_count' => $totalBatches,
                    'pending_class_updates_count' => $pendingClassUpdates,
                ],
                'sessions' => $classDetailSessions,
                'batches' => $classDetailBatches,
                'recent_updates' => $recentClassUpdates,
            ],
            'company_chart' => $companyLearningChart,
            'course_enrollment_chart' => $courseEnrollmentChart,
            'pie_charts' => [
                'enrollment_status' => [
                    ['name' => 'In Progress / Active', 'value' => $inProgressEnrollments],
                    ['name' => 'Completed', 'value' => $completedStudents],
                    ['name' => 'Pending Review', 'value' => $pendingEnrollmentRequests],
                ],
                'attendance' => $this->formatAttendancePie($superAdminAttBreakdown),
                'organizations' => [
                    ['name' => 'Active', 'value' => $activeOrganizations],
                    ['name' => 'Pending', 'value' => $pendingOrganizationApplications],
                    ['name' => 'Suspended', 'value' => $suspendedOrganizations],
                ],
            ],
        ]);
    }

    public function organization(Request $request): JsonResponse
    {
        $user = $request->user()->load('company');
        $companyId = $user->company_id;
        $resolvedRange = $this->resolveDateRange($request);
        $rangeStart = $resolvedRange['start'];
        $rangeEnd = $resolvedRange['end'];
        $applyDateRange = fn ($query, string $column = 'created_at') => $this->applyDateRange($query, $rangeStart, $rangeEnd, $column);

        $trainerRoleId = Role::where('name', Role::TRAINER)->value('id');
        $studentRoleId = Role::where('name', Role::STUDENT)->value('id');

        $totalTrainers = $applyDateRange(User::where('company_id', $companyId)->where('role_id', $trainerRoleId))->count();
        $sharedTrainers = $applyDateRange(TrainerAssignment::where('company_id', $companyId)->whereIn('status', ['assigned', 'active']))->count();
        $totalStudents = $applyDateRange(User::where('company_id', $companyId)->where('role_id', $studentRoleId))->count();

        $offeredIds = CompanyCourseOffering::where('company_id', $companyId)->where('is_enabled', true)->pluck('course_id');
        $availableCourses = Course::with(['category:id,name', 'trainers:id,user_code,name'])
            ->where('status', 'published')
            ->where(fn ($q) => $q->where('is_public', true)->orWhereIn('id', $offeredIds)->orWhere('company_id', $companyId))
            ->latest()
            ->take(8)
            ->get()
            ->map(function (Course $course) use ($user) {
                $course->setRelation('trainers', collect(TenantAccessService::sanitizeTrainerList($course->trainers, $user)));
                return $course;
            });

        $activeCoursesCount = Course::where('status', 'published')
            ->where(fn ($q) => $q->where('is_public', true)->orWhereIn('id', $offeredIds)->orWhere('company_id', $companyId))
            ->count();

        $companyBatchQuery = $this->applyBatchDateRange(
            Batch::where(function ($q) use ($companyId) {
                $q->where('owner_company_id', $companyId)
                    ->orWhereHas('participatingCompanies', fn ($sub) => $sub->where('companies.id', $companyId));
            }),
            $rangeStart,
            $rangeEnd
        );
        $companyBatchIds = (clone $companyBatchQuery)->pluck('id');
        $activeBatches = (clone $companyBatchQuery)->where('status', 'active')->count();

        $enrollmentsBase = $applyDateRange(Enrollment::where('company_id', $companyId));
        $totalEnrollments = (clone $enrollmentsBase)->count();
        $pendingEnrollmentRequests = (clone $enrollmentsBase)->whereIn('status', ['pending', 'under_review', 'trainer_required'])->count();
        $completedEnrollments = (clone $enrollmentsBase)->where('status', 'completed')->count();
        $inProgressEnrollments = (clone $enrollmentsBase)
            ->whereIn('status', ['active', 'enrolled', 'in_progress', 'payment_successful'])
            ->count();
        $avgCompletion = (int) round((clone $enrollmentsBase)->avg('progress_percent') ?? 0);

        $companyAttQuery = $applyDateRange(Attendance::where('company_id', $companyId));
        $companyAttTotal = (clone $companyAttQuery)->count();
        $companyAttPresent = (clone $companyAttQuery)->whereIn('status', ['present', 'late'])->count();
        $attendanceRate = $companyAttTotal > 0 ? (int) round(($companyAttPresent / $companyAttTotal) * 100) : 0;
        $organizationAttBreakdown = (clone $companyAttQuery)
            ->selectRaw('status, count(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status')
            ->all();

        $tasksCompleted = $applyDateRange(DailyTaskSubmission::where('company_id', $companyId)
            ->whereIn('status', ['submitted', 'completed', 'graded', 'reviewed']))
            ->count();
        $avgTaskMarks = round((float) ($applyDateRange(DailyTaskSubmission::where('company_id', $companyId)->whereNotNull('marks'))->avg('marks') ?? 0), 1);

        $upcomingClasses = $applyDateRange(
            LiveClass::with(['course:id,title', 'batch:id,name,batch_code', 'trainer:id,user_code,name'])
                ->whereIn('batch_id', $companyBatchIds)
                ->whereIn('status', ['scheduled', 'rescheduled', 'live'])
                ->where('scheduled_at', '>=', now()->subHours(2))
                ->orderBy('scheduled_at'),
            'scheduled_at'
        )
            ->take(6)
            ->get()
            ->map(function (LiveClass $lc) use ($user) {
                $arr = $lc->toArray();
                $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($lc->trainer, $user);
                return $arr;
            });

        $trainerRequests = $applyDateRange(
            TrainerRequest::with(['course:id,title', 'batch:id,name,batch_code', 'assignment.trainer:id,user_code,name'])
                ->where(fn ($q) => $q->where('company_id', $companyId)->orWhere('provider_company_id', $companyId))
        )
            ->latest()
            ->take(6)
            ->get()
            ->map(function (TrainerRequest $tr) use ($user) {
                $arr = $tr->toArray();
                if (isset($arr['assignment']) && $tr->assignment) {
                    $arr['assignment']['trainer'] = TenantAccessService::sanitizeTrainerForViewer($tr->assignment->trainer, $user);
                }
                return $arr;
            });

        $enrollmentChart = $availableCourses->map(function (Course $course) use ($companyId, $applyDateRange) {
            $courseEnrollments = $applyDateRange(Enrollment::where('course_id', $course->id)->where('company_id', $companyId));
            return [
                'name' => strlen($course->title) > 20 ? substr($course->title, 0, 20) . '...' : $course->title,
                'enrollments' => (clone $courseEnrollments)->count(),
                'completed' => (clone $courseEnrollments)->where('status', 'completed')->count(),
                'avg_progress' => (int) round((clone $courseEnrollments)->avg('progress_percent') ?? 0),
            ];
        });

        $batchChart = Batch::whereIn('id', $companyBatchIds)
            ->latest()
            ->take(8)
            ->get()
            ->map(function (Batch $batch) use ($companyId, $applyDateRange) {
                $batchEnrollments = $applyDateRange(Enrollment::where('batch_id', $batch->id)->where('company_id', $companyId));
                return [
                    'name' => strlen($batch->name) > 20 ? substr($batch->name, 0, 20) . '...' : $batch->name,
                    'students' => (clone $batchEnrollments)->count(),
                    'completed' => (clone $batchEnrollments)->where('status', 'completed')->count(),
                    'avg_progress' => (int) round((clone $batchEnrollments)->avg('progress_percent') ?? 0),
                ];
            })
            ->values();

        $monthlyTrendChart = collect(range(5, 0))->map(function (int $monthsAgo) use ($companyId) {
            $month = now()->subMonths($monthsAgo);
            $start = $month->copy()->startOfMonth();
            $end = $month->copy()->endOfMonth();

            return [
                'name' => $month->format('M Y'),
                'enrollments' => Enrollment::where('company_id', $companyId)
                    ->whereBetween('created_at', [$start, $end])
                    ->count(),
                'completed' => Enrollment::where('company_id', $companyId)
                    ->where('status', 'completed')
                    ->whereBetween('updated_at', [$start, $end])
                    ->count(),
                'attendance' => Attendance::where('company_id', $companyId)
                    ->whereIn('status', ['present', 'late'])
                    ->whereBetween('created_at', [$start, $end])
                    ->count(),
            ];
        })->values();

        $recentStudents = $applyDateRange(
            User::where('company_id', $companyId)->where('role_id', $studentRoleId)
        )
            ->latest()
            ->take(5)
            ->get(['id', 'user_code', 'name', 'email', 'status', 'created_at']);

        return response()->json([
            'filters' => $resolvedRange['filters'],
            'company' => $user->company,
            'stats' => [
                'total_trainers' => $totalTrainers,
                'shared_trainers' => $sharedTrainers,
                'total_students' => $totalStudents,
                'active_courses' => $activeCoursesCount,
                'total_batches' => $companyBatchIds->count(),
                'active_batches' => $activeBatches,
                'total_enrollments' => $totalEnrollments,
                'pending_enrollment_requests' => $pendingEnrollmentRequests,
                'pending_trainer_requests' => $trainerRequests->where('status', 'pending')->count(),
                'completed_enrollments' => $completedEnrollments,
                'average_completion' => $avgCompletion,
                'attendance_rate' => $attendanceRate,
                'tasks_completed' => $tasksCompleted,
                'avg_task_marks' => $avgTaskMarks,
                'certificates_issued' => $applyDateRange(Certificate::where('company_id', $companyId)->where('status', 'valid'))->count(),
            ],
            'available_courses' => $availableCourses,
            'upcoming_classes' => $upcomingClasses,
            'trainer_requests' => $trainerRequests,
            'enrollment_chart' => $enrollmentChart,
            'batch_chart' => $batchChart,
            'monthly_trend_chart' => $monthlyTrendChart,
            'pie_charts' => [
                'enrollment_status' => [
                    ['name' => 'In Progress / Active', 'value' => $inProgressEnrollments],
                    ['name' => 'Completed', 'value' => $completedEnrollments],
                    ['name' => 'Pending Review', 'value' => $pendingEnrollmentRequests],
                ],
                'attendance' => $this->formatAttendancePie($organizationAttBreakdown),
            ],
            'recent_students' => $recentStudents,
        ]);
    }

    public function trainer(Request $request): JsonResponse
    {
        $trainer = $request->user();
        $companyId = $request->integer('company_id') ?: null;
        $resolvedRange = $this->resolveDateRange($request);
        $rangeStart = $resolvedRange['start'];
        $rangeEnd = $resolvedRange['end'];
        $applyDateRange = fn ($query, string $column = 'created_at') => $this->applyDateRange($query, $rangeStart, $rangeEnd, $column);

        $courseIds = TenantAccessService::trainerCourseIds($trainer);
        $batchIds = TenantAccessService::trainerBatchIds($trainer);

        $coursesQuery = Course::with([
            'company:id,company_name',
            'category:id,name,description',
            'modules' => fn ($q) => $q->orderBy('sort_order'),
        ])
            ->withCount(['modules', 'lessons'])
            ->whereIn('id', $courseIds)
            ->orderBy('id');

        if ($companyId) {
            $coursesQuery->where('company_id', $companyId);
        }

        $courses = $coursesQuery->get()->map(function (Course $c) {
            $moduleTitles = $c->modules
                ->pluck('title')
                ->map(fn ($t) => trim((string) $t))
                ->filter(fn ($t) => $t !== '' && $t !== 'Daily Lesson Plan & Curriculum')
                ->values();
            $arr = $c->toArray();
            $arr['module_names'] = $moduleTitles->isNotEmpty() ? $moduleTitles->implode(', ') : $c->title;
            $arr['duration_days'] = CourseController::courseDurationDays($c) ?: (int) $c->lessons_count;
            return $arr;
        });

        $trainerCategoryGroups = $courses
            ->filter(fn (array $c) => ! empty($c['category']))
            ->groupBy('category_id')
            ->map(function ($catCourses) {
                $cat = $catCourses->first()['category'];
                $totalDays = $catCourses->sum(fn (array $c) => (int) ($c['duration_days'] ?? 0));
                return [
                    'id' => $cat['id'],
                    'name' => $cat['name'],
                    'description' => $cat['description'] ?? null,
                    'course_names' => $catCourses->pluck('module_names')->filter()->implode(', '),
                    'courses_count' => $catCourses->count(),
                    'modules_count' => $catCourses->sum('modules_count'),
                    'total_lessons' => $catCourses->sum('lessons_count'),
                    'total_duration_days' => $totalDays,
                    'courses' => $catCourses->values(),
                ];
            })
            ->values();

        $batches = $this->applyBatchDateRange(
            Batch::with(['course:id,title,category_id', 'course.category:id,name', 'ownerCompany:id,company_name', 'institution:id,name'])
                ->whereIn('id', $batchIds)
                ->when($companyId, function ($q) use ($companyId) {
                    $q->where(function ($sub) use ($companyId) {
                        $sub->where('owner_company_id', $companyId)
                            ->orWhereHas('participatingCompanies', fn ($p) => $p->where('companies.id', $companyId));
                    });
                })
                ->withCount(['enrollments' => fn ($q) => $applyDateRange($q->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES))]),
            $rangeStart,
            $rangeEnd
        )
            ->latest()
            ->get();

        $filteredBatchIds = $batches->pluck('id');

        $totalStudents = $applyDateRange(
            Enrollment::whereIn('batch_id', $filteredBatchIds)
                ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
        )
            ->distinct('user_id')
            ->count('user_id');

        foreach ($batches->whereIn('status', ['upcoming', 'active']) as $assignedBatch) {
            MeetingScheduleService::extendMissingFutureSessions($assignedBatch);
        }
        MeetingScheduleService::reconcileIfDue();

        $upcomingClasses = $applyDateRange(
            $this->baseUpcomingClassesQuery()
                ->with(['course:id,title', 'batch:id,name,batch_code', 'company:id,company_name'])
                ->where(function ($q) use ($trainer, $batchIds) {
                    $q->where('trainer_id', $trainer->id)
                        ->orWhere('replacement_trainer_id', $trainer->id)
                        ->orWhereIn('batch_id', $batchIds);
                })
                ->when($companyId, function ($q) use ($companyId) {
                    $q->where(function ($sub) use ($companyId) {
                        $sub->where('company_id', $companyId)
                            ->orWhereHas('batch', function ($bq) use ($companyId) {
                                $bq->where('owner_company_id', $companyId)
                                    ->orWhereHas('participatingCompanies', fn ($pq) => $pq->where('companies.id', $companyId));
                            });
                    });
                }),
            'scheduled_at'
        )
            ->take(6)
            ->get()
            ->map(function (LiveClass $lc) {
                $arr = $lc->toArray();
                $access = $lc->accessState();
                $arr['access_state'] = $access;
                $arr['meeting_status'] = $access['meeting_status'];
                if (! $access['can_join']) {
                    $arr['meeting_url'] = null;
                }
                return $arr;
            });

        $pendingSubmissions = $applyDateRange(
            AssignmentSubmission::with(['assignment:id,title,course_id,max_score', 'student:id,user_code,name'])
                ->whereIn('student_id', Enrollment::whereIn('batch_id', $filteredBatchIds)->pluck('user_id'))
                ->where('status', 'submitted')
        )
            ->latest()
            ->take(8)
            ->get()
            ->map(function (AssignmentSubmission $sub) use ($trainer) {
                $arr = $sub->toArray();
                $arr['student'] = $sub->student ? TenantAccessService::sanitizeStudentForViewer($sub->student, $trainer) : null;
                return $arr;
            });

        $pendingTaskSubmissions = $applyDateRange(
            DailyTaskSubmission::whereHas('task', fn ($q) => $q->whereIn('batch_id', $filteredBatchIds))
                ->whereIn('status', ['submitted', 'late'])
        )->count();

        $recentNotesCount = $applyDateRange(BatchNote::whereIn('batch_id', $filteredBatchIds))->count();

        $attendanceSummary = $applyDateRange(Attendance::whereIn('batch_id', $filteredBatchIds))
            ->selectRaw('status, count(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status');

        $assignedCompanies = TrainerAssignment::with(['company:id,company_name,company_logo,brand_color', 'course:id,title', 'batch:id,name,batch_code'])
            ->where('trainer_id', $trainer->id)
            ->whereIn('status', ['assigned', 'active', 'completed'])
            ->get();

        $batchProgressChart = $batches->map(function (Batch $batch) use ($applyDateRange) {
            $avgProgress = (int) round($applyDateRange(Enrollment::where('batch_id', $batch->id))->avg('progress_percent') ?? 0);
            return [
                'name' => strlen($batch->name) > 18 ? substr($batch->name, 0, 18) . '...' : $batch->name,
                'progress' => $avgProgress,
                'students' => $batch->enrollments_count,
            ];
        });

        return response()->json([
            'filters' => [
                ...$resolvedRange['filters'],
                'company_id' => $companyId,
            ],
            'stats' => [
                'assigned_courses' => $courses->count(),
                'assigned_batches' => $batches->count(),
                'assigned_companies' => $assignedCompanies->pluck('company_id')->unique()->count(),
                'total_students' => $totalStudents,
                'upcoming_classes' => $upcomingClasses->count(),
                'pending_evaluations' => $pendingSubmissions->count() + $pendingTaskSubmissions,
                'notes_shared' => $recentNotesCount,
            ],
            'courses' => $courses,
            'category_groups' => $trainerCategoryGroups,
            'batches' => $batches,
            'assigned_companies' => $assignedCompanies,
            'upcoming_classes' => $upcomingClasses,
            'pending_submissions' => $pendingSubmissions,
            'attendance_overview' => [
                'present' => (int) ($attendanceSummary['present'] ?? 0),
                'absent' => (int) ($attendanceSummary['absent'] ?? 0),
                'late' => (int) ($attendanceSummary['late'] ?? 0),
                'excused' => (int) (($attendanceSummary['excused'] ?? 0) + ($attendanceSummary['on_leave'] ?? 0)),
            ],
            'course_progress_chart' => $batchProgressChart,
        ]);
    }

    public function student(Request $request): JsonResponse
    {
        $student = $request->user()->load(['company', 'institution:id,institution_code,name,institution_type']);
        $resolvedRange = $this->resolveDateRange($request);
        $rangeStart = $resolvedRange['start'];
        $rangeEnd = $resolvedRange['end'];
        $applyDateRange = fn ($query, string $column = 'created_at') => $this->applyDateRange($query, $rangeStart, $rangeEnd, $column);

        $allEnrollments = Enrollment::with([
            'course.category:id,name',
            'course.company:id,company_name',
            'batch' => fn ($q) => $q->with(['institution:id,name']),
        ])
            ->where('user_id', $student->id)
            ->latest('updated_at')
            ->get();

        $enrollments = $allEnrollments->filter(fn ($e) => in_array($e->status, TenantAccessService::ACTIVE_ENROLLMENT_STATUSES, true) && ! empty($e->batch_id))->values();
        $pendingRequests = $allEnrollments->filter(fn ($e) => in_array($e->status, ['pending', 'under_review', 'trainer_required', 'trainer_confirmed'], true))->values();

        $enrolledCourseIds = TenantAccessService::studentCourseIds($student);
        $enrolledBatchIds = $enrollments->pluck('batch_id')->filter()->unique();

        $accessibleCourses = $enrolledCourseIds->isNotEmpty()
            ? Course::with([
                'category:id,name,description',
                'modules' => fn ($q) => $q->orderBy('sort_order'),
            ])
                ->withCount(['modules', 'lessons'])
                ->whereIn('id', $enrolledCourseIds)
                ->orderBy('id')
                ->get()
            : collect();

        $enrollmentsByCourse = $enrollments->keyBy('course_id');
        $batchByCategory = [];
        foreach ($enrollments as $en) {
            if ($en->course?->category_id && ! isset($batchByCategory[$en->course->category_id])) {
                $batchByCategory[$en->course->category_id] = $en;
            }
        }

        $studentCourses = $accessibleCourses->map(function (Course $c) use ($enrollmentsByCourse, $batchByCategory, $student) {
            $en = $enrollmentsByCourse->get($c->id) ?? ($c->category_id ? ($batchByCategory[$c->category_id] ?? null) : null);
            $lessonsCount = (int) $c->lessons_count;
            $completedCount = $lessonsCount > 0
                ? LessonProgress::where('user_id', $student->id)
                    ->where('course_id', $c->id)
                    ->where('is_completed', true)
                    ->count()
                : 0;
            $progressPct = $lessonsCount > 0
                ? (int) round(($completedCount / $lessonsCount) * 100)
                : (int) ($en?->progress_percent ?? 0);
            $moduleTitles = $c->modules
                ->pluck('title')
                ->map(fn ($t) => trim((string) $t))
                ->filter(fn ($t) => $t !== '' && $t !== 'Daily Lesson Plan & Curriculum')
                ->values();
            $arr = $c->toArray();
            $arr['module_names'] = $moduleTitles->isNotEmpty() ? $moduleTitles->implode(', ') : $c->title;
            $arr['duration_days'] = CourseController::courseDurationDays($c) ?: $lessonsCount;
            $arr['progress_percent'] = $progressPct;
            $arr['status'] = $en?->status ?? 'active';
            $arr['batch_id'] = $en?->batch_id;
            $arr['batch_name'] = $en?->batch?->name;
            return $arr;
        })->values();

        $studentCategoryGroups = $accessibleCourses
            ->filter(fn (Course $c) => $c->category !== null)
            ->groupBy('category_id')
            ->map(function ($catCourses) use ($enrollmentsByCourse, $batchByCategory, $student) {
                $cat = $catCourses->first()->category;
                $catEnroll = $batchByCategory[$cat->id] ?? $enrollmentsByCourse->get($catCourses->first()->id);
                $totalLessons = $catCourses->sum('lessons_count');
                $completedCount = $totalLessons > 0
                    ? LessonProgress::where('user_id', $student->id)
                        ->whereIn('course_id', $catCourses->pluck('id'))
                        ->where('is_completed', true)
                        ->count()
                    : 0;
                $progressPct = $totalLessons > 0
                    ? (int) round(($completedCount / $totalLessons) * 100)
                    : (int) ($catEnroll?->progress_percent ?? 0);

                return [
                    'id' => $cat->id,
                    'name' => $cat->name,
                    'description' => $cat->description,
                    'course_names' => $catCourses->pluck('title')->filter()->implode(', '),
                    'courses_count' => $catCourses->count(),
                    'modules_count' => $catCourses->sum('modules_count'),
                    'total_lessons' => $totalLessons,
                    'total_duration_days' => $catCourses->sum(fn (Course $c) => CourseController::courseDurationDays($c)),
                    'progress_percent' => $progressPct,
                    'batch_id' => $catEnroll?->batch_id,
                    'batch_name' => $catEnroll?->batch?->name,
                    'status' => $catEnroll?->status ?? 'active',
                    'courses' => $catCourses->values(),
                ];
            })
            ->values();

        $continueLearning = $enrollments->where('status', '!=', 'completed')->sortByDesc('updated_at')->first();

        foreach ($enrollments->pluck('batch')->filter()->unique('id')->whereIn('status', ['upcoming', 'active']) as $enrolledBatch) {
            MeetingScheduleService::extendMissingFutureSessions($enrolledBatch);
            $enrolledBatch->unsetRelation('trainers');
        }
        MeetingScheduleService::reconcileIfDue();

        $rawUpcoming = $applyDateRange(
            $this->baseUpcomingClassesQuery()
                ->with(['course:id,title,category_id', 'course.category:id,name', 'batch:id,name,batch_code', 'lesson:id,title,day_number', 'trainer:id,user_code,name', 'replacementTrainer:id,user_code,name'])
                ->whereIn('batch_id', $enrolledBatchIds),
            'scheduled_at'
        )
            ->take(6)
            ->get();

        $seqMap = MeetingScheduleService::resolveBatchSessionSequenceMap($rawUpcoming);

        $upcomingClasses = $rawUpcoming
            ->reject(fn (LiveClass $lc) => (bool) ($seqMap[(int) $lc->id]['is_moved_tombstone'] ?? false))
            ->take(6)
            ->values()
            ->map(function (LiveClass $lc) use ($seqMap, $student) {
                $arr = $lc->toArray();
                $access = $lc->accessState();
                $seq = $seqMap[(int) $lc->id] ?? null;
                $arr['access_state'] = $access;
                $arr['category_name'] = $seq['category_name'] ?? ($lc->course?->category?->name ?? $lc->course?->title);
                $arr['current_day_number'] = $seq['sequence_day_number'] ?? null;
                $arr['current_module_number'] = $seq['module_number'] ?? null;
                $arr['current_module_title'] = $seq['module_title'] ?? $lc->course?->title;
                $arr['current_topic_title'] = $seq['topic_title'] ?? $lc->topic_title ?? $lc->title;
                $arr['trainer'] = TenantAccessService::sanitizeTrainerForViewer($lc->trainer, $student);
                $arr['replacement_trainer'] = TenantAccessService::sanitizeTrainerForViewer($lc->replacementTrainer, $student);
                if (! $access['can_join']) {
                    $arr['meeting_url'] = null;
                }
                return $arr;
            });

        $submittedIds = AssignmentSubmission::where('student_id', $student->id)->pluck('assignment_id');
        $pendingAssignments = $applyDateRange(
            Assignment::with('course:id,title')
                ->whereIn('course_id', $enrolledCourseIds)
                ->whereNotIn('id', $submittedIds)
                ->orderBy('due_date'),
            'due_date'
        )
            ->take(5)
            ->get();

        $submittedTaskIds = DailyTaskSubmission::where('student_id', $student->id)
            ->whereIn('status', ['submitted', 'late', 'completed', 'graded', 'reviewed'])
            ->pluck('task_id');
        $pendingTasksCount = $applyDateRange(
            DailyTask::whereIn('batch_id', $enrolledBatchIds)
                ->where('status', 'published')
                ->whereNotIn('id', $submittedTaskIds)
        )->count();

        $notesCount = $applyDateRange(BatchNote::whereIn('batch_id', $enrolledBatchIds))->count();

        $attQuery = $applyDateRange(
            Attendance::where('student_id', $student->id)->whereIn('batch_id', $enrolledBatchIds)
        );
        $attTotal = (clone $attQuery)->count();
        $attPresent = (clone $attQuery)->whereIn('status', ['present', 'late'])->count();
        $attendanceRate = $attTotal > 0 ? (int) round(($attPresent / $attTotal) * 100) : 0;
        $studentAttBreakdown = (clone $attQuery)
            ->selectRaw('status, count(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status')
            ->all();
        $studentCourseProgressChart = $studentCourses->take(8)->map(fn (array $c) => [
            'name' => strlen($c['title']) > 18 ? substr($c['title'], 0, 18) . '...' : $c['title'],
            'progress' => (int) ($c['progress_percent'] ?? 0),
        ])->values();

        $certificates = $applyDateRange(
            Certificate::with('course:id,title')
                ->where('user_id', $student->id)
                ->where('status', 'valid')
                ->where('released_to_student', true),
            'issued_at'
        )
            ->latest('issued_at')
            ->get();

        $quizAttempts = $applyDateRange(
            QuizAttempt::with('quiz:id,title,course_id')
                ->where('student_id', $student->id)
        )
            ->latest()
            ->take(5)
            ->get();

        $recentMarks = $applyDateRange(
            DailyTaskSubmission::with('task:id,title,max_marks,batch_id')
                ->where('student_id', $student->id)
                ->whereNotNull('marks')
        )
            ->latest()
            ->take(5)
            ->get();

        $avgProgress = (int) round($enrollments->avg('progress_percent') ?? 0);
        $learningMinutes = (int) $applyDateRange(
            LessonProgress::where('user_id', $student->id),
            'updated_at'
        )->sum('time_spent_minutes');

        $recentLessons = $applyDateRange(
            LessonProgress::with(['lesson:id,title,lesson_type,duration_minutes,module_id,day_number', 'lesson.module:id,title', 'lesson.course:id,title'])
                ->where('user_id', $student->id),
            'updated_at'
        )
            ->latest('updated_at')
            ->take(5)
            ->get()
            ->map(function (LessonProgress $lp) {
                $arr = $lp->toArray();
                $arr['completion_source_label'] = ($lp->is_completed && $lp->completion_source === 'study_materials')
                    ? 'Completed through Study Materials'
                    : null;
                return $arr;
            });

        return response()->json([
            'filters' => $resolvedRange['filters'],
            'stats' => [
                'enrolled_courses' => $enrolledCourseIds->count(),
                'my_batches' => $enrolledBatchIds->count(),
                'ongoing_courses' => $enrollments->where('status', '!=', 'completed')->count(),
                'completed_courses' => $enrollments->where('status', 'completed')->count(),
                'pending_requests' => $pendingRequests->count(),
                'average_progress' => $avgProgress,
                'attendance_rate' => $attendanceRate,
                'learning_hours' => round($learningMinutes / 60, 1),
                'upcoming_classes' => $upcomingClasses->count(),
                'pending_assignments' => $pendingAssignments->count() + $pendingTasksCount,
                'notes_count' => $notesCount,
                'certificates_count' => $certificates->count(),
            ],
            'continue_learning' => $continueLearning,
            'enrollments' => $enrollments,
            'courses' => $studentCourses,
            'category_groups' => $studentCategoryGroups,
            'pending_requests' => $pendingRequests,
            'upcoming_classes' => $upcomingClasses,
            'pending_assignments' => $pendingAssignments,
            'recent_marks' => $recentMarks,
            'certificates' => $certificates,
            'recent_quiz_attempts' => $quizAttempts,
            'recent_lessons' => $recentLessons,
            'course_progress_chart' => $studentCourseProgressChart,
            'pie_charts' => [
                'attendance' => $this->formatAttendancePie($studentAttBreakdown),
                'courses' => [
                    ['name' => 'Completed', 'value' => $enrollments->where('status', 'completed')->count()],
                    ['name' => 'In Progress', 'value' => $enrollments->where('status', '!=', 'completed')->count()],
                    ['name' => 'Pending Requests', 'value' => $pendingRequests->count()],
                ],
            ],
        ]);
    }

    /**
     * Format attendance status counts into chart-ready slice items.
     *
     * @param  array<string, int>  $counts
     * @return array<int, array{name: string, value: int}>
     */
    private function formatAttendancePie(array $counts): array
    {
        return [
            ['name' => 'Present', 'value' => (int) ($counts['present'] ?? 0)],
            ['name' => 'Late', 'value' => (int) ($counts['late'] ?? 0)],
            ['name' => 'Absent', 'value' => (int) ($counts['absent'] ?? 0)],
            ['name' => 'Excused / Leave', 'value' => (int) (($counts['excused'] ?? 0) + ($counts['on_leave'] ?? 0) + ($counts['approved_leave'] ?? 0))],
        ];
    }
}
