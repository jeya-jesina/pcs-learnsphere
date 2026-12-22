<?php

namespace App\Services;

use App\Models\Attendance;
use App\Models\Batch;
use App\Models\Enrollment;
use App\Models\LiveClass;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;

class AttendanceReportService
{
    public const STATUS_PRESENT = 'present';
    public const STATUS_ABSENT = 'absent';
    public const STATUS_LATE = 'late';
    public const STATUS_ON_LEAVE = 'on_leave';

    public static function normalizeStatusKey(?string $rawStatus): string
    {
        return match (strtolower(trim((string) $rawStatus))) {
            'present', 'joined_pending' => self::STATUS_PRESENT,
            'absent' => self::STATUS_ABSENT,
            'late' => self::STATUS_LATE,
            'approved_leave', 'on_leave', 'excused' => self::STATUS_ON_LEAVE,
            default => strtolower(trim((string) $rawStatus)) ?: self::STATUS_PRESENT,
        };
    }

    public static function formatStatusLabel(string $statusKey): string
    {
        return match ($statusKey) {
            self::STATUS_PRESENT => 'Present',
            self::STATUS_ABSENT => 'Absent',
            self::STATUS_LATE => 'Late',
            self::STATUS_ON_LEAVE => 'On Leave',
            default => ucwords(str_replace('_', ' ', $statusKey)),
        };
    }

    /**
     * @return array<int, string>
     */
    public static function expandStatusFilter(?string $status): array
    {
        $key = strtolower(trim((string) $status));
        return match ($key) {
            'present' => ['present', 'joined_pending'],
            'absent' => ['absent'],
            'late' => ['late'],
            'on_leave', 'approved_leave', 'excused' => ['approved_leave', 'on_leave', 'excused'],
            default => [],
        };
    }

    /**
     * Build a composable Eloquent query over actual recorded attendance entries.
     * Never fabricates or assumes absent rows for unrecorded sessions.
     *
     * @param  array<string, mixed>  $filters
     */
    public static function buildFilteredAttendanceQuery(array $filters): Builder
    {
        $dateFrom = ! empty($filters['date_from']) ? trim((string) $filters['date_from']) : null;
        $dateTo = ! empty($filters['date_to']) ? trim((string) $filters['date_to']) : null;
        $companyId = ! empty($filters['company_id']) ? (int) $filters['company_id'] : null;
        $institutionId = ! empty($filters['institution_id']) ? (int) $filters['institution_id'] : null;
        $batchId = ! empty($filters['batch_id']) ? (int) $filters['batch_id'] : null;
        $courseId = ! empty($filters['course_id']) ? (int) $filters['course_id'] : null;
        $statusValues = self::expandStatusFilter($filters['status'] ?? null);
        $search = trim((string) ($filters['search'] ?? ''));

        return Attendance::with([
            'student:id,user_code,name,company_id,institution_id,role_id',
            'student.role:id,name',
            'student.company:id,company_name,company_type',
            'student.institution:id,name,institution_code,institution_type',
            'batch:id,name,batch_code,course_id,institution_id,owner_company_id',
            'batch.institution:id,name,institution_code,institution_type',
            'course:id,title,course_code,category_id',
            'liveClass:id,title,topic_title,scheduled_at,end_time,lesson_id,batch_id,course_id,timezone,status',
            'liveClass.lesson:id,title,day_number',
        ])
            ->when($dateFrom, fn (Builder $q) => $q->where(function (Builder $sub) use ($dateFrom) {
                $sub->whereDate('attendance_date', '>=', $dateFrom)
                    ->orWhere(function (Builder $fallback) use ($dateFrom) {
                        $fallback->whereNull('attendance_date')
                            ->whereHas('liveClass', fn (Builder $lc) => $lc->whereDate('scheduled_at', '>=', $dateFrom));
                    });
            }))
            ->when($dateTo, fn (Builder $q) => $q->where(function (Builder $sub) use ($dateTo) {
                $sub->whereDate('attendance_date', '<=', $dateTo)
                    ->orWhere(function (Builder $fallback) use ($dateTo) {
                        $fallback->whereNull('attendance_date')
                            ->whereHas('liveClass', fn (Builder $lc) => $lc->whereDate('scheduled_at', '<=', $dateTo));
                    });
            }))
            ->when($companyId, fn (Builder $q) => $q->where('company_id', $companyId))
            ->when($institutionId, fn (Builder $q) => $q->where(function (Builder $sub) use ($institutionId) {
                $sub->whereHas('student', fn (Builder $s) => $s->where('institution_id', $institutionId))
                    ->orWhereHas('batch', fn (Builder $b) => $b->where('institution_id', $institutionId));
            }))
            ->when($batchId, fn (Builder $q) => $q->where('batch_id', $batchId))
            ->when($courseId, fn (Builder $q) => $q->where('course_id', $courseId))
            ->when(! empty($statusValues), fn (Builder $q) => $q->whereIn('status', $statusValues))
            ->when($search !== '', function (Builder $q) use ($search) {
                $like = '%' . $search . '%';
                $q->where(function (Builder $sub) use ($like) {
                    $sub->whereHas('student', fn (Builder $s) => $s->where('name', 'like', $like)->orWhere('user_code', 'like', $like))
                        ->orWhereHas('batch', fn (Builder $b) => $b->where('name', 'like', $like)->orWhere('batch_code', 'like', $like))
                        ->orWhereHas('course', fn (Builder $c) => $c->where('title', 'like', $like)->orWhere('course_code', 'like', $like))
                        ->orWhereHas('student.company', fn (Builder $co) => $co->where('company_name', 'like', $like))
                        ->orWhereHas('student.institution', fn (Builder $in) => $in->where('name', 'like', $like)->orWhere('institution_code', 'like', $like))
                        ->orWhereHas('liveClass', fn (Builder $lc) => $lc->where('title', 'like', $like)->orWhere('topic_title', 'like', $like));
                });
            });
    }

    /**
     * Compute normalized summary totals strictly from actual recorded attendance entries.
     *
     * @param  Collection<int, Attendance>  $records
     * @return array<string, int|float>
     */
    public static function summarizeCollection(Collection $records): array
    {
        $present = 0;
        $absent = 0;
        $late = 0;
        $onLeave = 0;
        $studentIds = [];

        foreach ($records as $rec) {
            $studentIds[(int) $rec->student_id] = true;
            $key = self::normalizeStatusKey($rec->status);
            match ($key) {
                self::STATUS_PRESENT => $present++,
                self::STATUS_ABSENT => $absent++,
                self::STATUS_LATE => $late++,
                self::STATUS_ON_LEAVE => $onLeave++,
                default => null,
            };
        }

        $totalRecords = $present + $absent + $late + $onLeave;
        $attendancePercent = $totalRecords > 0
            ? round((($present + $late) / $totalRecords) * 100, 1)
            : 0.0;

        return [
            'total_students' => count($studentIds),
            'total_records' => $totalRecords,
            'present' => $present,
            'absent' => $absent,
            'late' => $late,
            'on_leave' => $onLeave,
            'attendance_percent' => $attendancePercent,
        ];
    }

    /**
     * @param  Collection<int, Attendance>  $records
     * @return array<int, array<string, mixed>>
     */
    public static function formatRecords(Collection $records, User $viewer): array
    {
        $liveClasses = $records->pluck('liveClass')->filter()->unique('id')->values();
        $seqMap = $liveClasses->isNotEmpty()
            ? MeetingScheduleService::resolveBatchSessionSequenceMap($liveClasses)
            : [];

        return $records->map(function (Attendance $rec) use ($seqMap, $viewer) {
            $lc = $rec->liveClass;
            $seq = $lc ? ($seqMap[(int) $lc->id] ?? null) : null;
            $dayNum = $lc?->lesson?->day_number ?? ($seq['sequence_day_number'] ?? null);
            $topic = $lc?->lesson?->title ?? $lc?->topic_title ?? ($seq['topic_title'] ?? null) ?? $lc?->title;
            $classTopicDisplay = $dayNum && $topic
                ? "Day {$dayNum} — {$topic}"
                : ($topic ?: ($dayNum ? "Day {$dayNum}" : '—'));

            $statusKey = self::normalizeStatusKey($rec->status);
            $orgName = $rec->student?->company?->company_name ?? null;
            $orgType = $rec->student?->company?->company_type ?? null;
            $instName = $rec->student?->institution?->name ?? $rec->batch?->institution?->name ?? null;

            $sanitizedStudent = $rec->student
                ? TenantAccessService::sanitizeStudentForViewer($rec->student, $viewer)
                : null;

            $classDate = $rec->attendance_date?->toDateString()
                ?? ($lc?->scheduled_at ? $lc->scheduled_at->copy()->timezone($lc->timezone ?: MeetingScheduleService::DEFAULT_TIMEZONE)->toDateString() : null);

            $recordedAt = $rec->join_clicked_at ?? $rec->updated_at ?? $rec->created_at;
            $recordedSource = $rec->join_clicked_at ? 'joined' : 'marked';

            return [
                'id' => (int) $rec->id,
                'live_class_id' => $rec->live_class_id ? (int) $rec->live_class_id : null,
                'student_id' => (int) $rec->student_id,
                'student_name' => $sanitizedStudent['name'] ?? ($rec->student?->name ?? 'Unknown Student'),
                'student_code' => $sanitizedStudent['user_code'] ?? ($rec->student?->user_code ?? '—'),
                'organization_name' => $orgName ?: '—',
                'organization_type' => $orgType,
                'institution_name' => $instName,
                'organization_display' => $instName && $orgName
                    ? "{$orgName} · {$instName}"
                    : ($instName ?: ($orgName ?: '—')),
                'batch_id' => $rec->batch_id ? (int) $rec->batch_id : null,
                'batch_name' => $rec->batch?->name ?? '—',
                'batch_code' => $rec->batch?->batch_code ?? null,
                'course_id' => $rec->course_id ? (int) $rec->course_id : null,
                'course_title' => $rec->course?->title ?? '—',
                'class_date' => $classDate,
                'day_number' => $dayNum ? (int) $dayNum : null,
                'topic' => $topic,
                'class_topic' => $classTopicDisplay,
                'status_key' => $statusKey,
                'status_label' => self::formatStatusLabel($statusKey),
                'raw_status' => $rec->status,
                'recorded_at' => $recordedAt?->toIso8601String(),
                'recorded_source' => $recordedSource,
                'remarks' => $rec->remarks,
            ];
        })->values()->all();
    }

    /**
     * Individual student attendance history with accurate totals and date-wise log.
     *
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    public static function buildStudentHistory(User $student, array $filters, User $viewer): array
    {
        $student->loadMissing(['company:id,company_name,company_type', 'institution:id,name,institution_code,institution_type', 'role:id,name']);

        $query = self::buildFilteredAttendanceQuery([
            'date_from' => $filters['date_from'] ?? null,
            'date_to' => $filters['date_to'] ?? null,
            'batch_id' => $filters['batch_id'] ?? null,
            'course_id' => $filters['course_id'] ?? null,
        ])->where('student_id', $student->id);

        $records = $query
            ->orderByDesc('attendance_date')
            ->orderByDesc('id')
            ->get();

        $summary = self::summarizeCollection($records);
        $formatted = self::formatRecords($records, $viewer);
        $sanitized = TenantAccessService::sanitizeStudentForViewer($student, $viewer);

        return [
            'student' => [
                'id' => (int) $student->id,
                'name' => $sanitized['name'] ?? $student->name,
                'user_code' => $sanitized['user_code'] ?? $student->user_code,
                'organization_name' => $student->company?->company_name,
                'organization_type' => $student->company?->company_type,
                'institution_name' => $student->institution?->name,
            ],
            'summary' => [
                'total_classes_conducted' => $summary['total_records'],
                'present' => $summary['present'],
                'absent' => $summary['absent'],
                'late' => $summary['late'],
                'on_leave' => $summary['on_leave'],
                'attendance_percent' => $summary['attendance_percent'],
            ],
            'history' => $formatted,
        ];
    }

    /**
     * Batch-wise attendance matrix distinguishing PCS and Organization students.
     * Unrecorded class sessions remain null (never fabricated as Absent).
     *
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    public static function buildBatchMatrix(Batch $batch, array $filters, User $viewer): array
    {
        $batch->loadMissing(['course:id,title,course_code', 'ownerCompany:id,company_name,company_type', 'institution:id,name']);

        $companyId = ! empty($filters['company_id']) ? (int) $filters['company_id'] : null;
        $institutionId = ! empty($filters['institution_id']) ? (int) $filters['institution_id'] : null;
        $dateFrom = ! empty($filters['date_from']) ? trim((string) $filters['date_from']) : null;
        $dateTo = ! empty($filters['date_to']) ? trim((string) $filters['date_to']) : null;
        $search = trim((string) ($filters['search'] ?? ''));

        $enrollments = Enrollment::with([
            'user:id,user_code,name,company_id,institution_id,role_id',
            'user.role:id,name',
            'user.company:id,company_name,company_type',
            'user.institution:id,name,institution_code',
            'company:id,company_name,company_type',
        ])
            ->where('batch_id', $batch->id)
            ->whereIn('status', TenantAccessService::ACTIVE_ENROLLMENT_STATUSES)
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->when($institutionId, fn ($q) => $q->whereHas('user', fn ($u) => $u->where('institution_id', $institutionId)))
            ->when($search !== '', function ($q) use ($search) {
                $like = '%' . $search . '%';
                $q->where(function ($sub) use ($like) {
                    $sub->whereHas('user', fn ($u) => $u->where('name', 'like', $like)->orWhere('user_code', 'like', $like))
                        ->orWhereHas('company', fn ($c) => $c->where('company_name', 'like', $like));
                });
            })
            ->get()
            ->unique('user_id')
            ->sortBy(fn (Enrollment $e) => strtolower((string) ($e->user?->name ?? '')))
            ->values();

        $attendanceRecords = Attendance::with(['liveClass.lesson:id,title,day_number'])
            ->where('batch_id', $batch->id)
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->when($dateFrom, fn ($q) => $q->whereDate('attendance_date', '>=', $dateFrom))
            ->when($dateTo, fn ($q) => $q->whereDate('attendance_date', '<=', $dateTo))
            ->get();

        $sessionIdsWithRecords = $attendanceRecords->pluck('live_class_id')->filter()->unique()->values();
        $sessions = $sessionIdsWithRecords->isNotEmpty()
            ? LiveClass::with(['lesson:id,title,day_number'])
                ->whereIn('id', $sessionIdsWithRecords->all())
                ->orderBy('scheduled_at')
                ->get()
            : collect();

        $seqMap = $sessions->isNotEmpty()
            ? MeetingScheduleService::resolveBatchSessionSequenceMap($sessions)
            : [];

        $formattedSessions = $sessions->map(function (LiveClass $lc) use ($seqMap) {
            $seq = $seqMap[(int) $lc->id] ?? null;
            $dayNum = $lc->lesson?->day_number ?? ($seq['sequence_day_number'] ?? null);
            $topic = $lc->lesson?->title ?? $lc->topic_title ?? ($seq['topic_title'] ?? null) ?? $lc->title;
            $tz = $lc->timezone ?: MeetingScheduleService::DEFAULT_TIMEZONE;

            return [
                'id' => (int) $lc->id,
                'class_date' => $lc->scheduled_at?->copy()->timezone($tz)->toDateString() ?? $lc->class_date?->toDateString(),
                'day_number' => $dayNum ? (int) $dayNum : null,
                'topic' => $topic,
                'label' => $dayNum ? "Day {$dayNum}" : ($lc->scheduled_at?->copy()->timezone($tz)->format('d M') ?? 'Session'),
            ];
        })->values()->all();

        $byStudentAndSession = [];
        foreach ($attendanceRecords as $rec) {
            if ($rec->live_class_id) {
                $byStudentAndSession[(int) $rec->student_id][(int) $rec->live_class_id] = self::normalizeStatusKey($rec->status);
            }
        }

        $enrolledIds = $enrollments->pluck('user_id')->map(fn ($id) => (int) $id)->all();
        $filteredAttRecords = $attendanceRecords->filter(fn (Attendance $r) => in_array((int) $r->student_id, $enrolledIds, true))->values();
        $overallSummary = self::summarizeCollection($filteredAttRecords);

        $students = $enrollments->map(function (Enrollment $en) use ($byStudentAndSession, $formattedSessions, $viewer) {
            $sid = (int) $en->user_id;
            $studentMap = $byStudentAndSession[$sid] ?? [];
            $present = 0;
            $absent = 0;
            $late = 0;
            $onLeave = 0;
            $statuses = [];

            foreach ($formattedSessions as $session) {
                $sessionId = (int) $session['id'];
                $st = $studentMap[$sessionId] ?? null;
                $statuses[(string) $sessionId] = $st;
                if ($st === self::STATUS_PRESENT) {
                    $present++;
                } elseif ($st === self::STATUS_ABSENT) {
                    $absent++;
                } elseif ($st === self::STATUS_LATE) {
                    $late++;
                } elseif ($st === self::STATUS_ON_LEAVE) {
                    $onLeave++;
                }
            }

            $totalRecorded = $present + $absent + $late + $onLeave;
            $pct = $totalRecorded > 0 ? round((($present + $late) / $totalRecorded) * 100, 1) : 0.0;
            $sanitized = $en->user ? TenantAccessService::sanitizeStudentForViewer($en->user, $viewer) : null;
            $orgType = $en->company?->company_type ?? $en->user?->company?->company_type;

            return [
                'student_id' => $sid,
                'student_name' => $sanitized['name'] ?? ($en->user?->name ?? 'Unknown'),
                'student_code' => $sanitized['user_code'] ?? ($en->user?->user_code ?? '—'),
                'organization_name' => $en->company?->company_name ?? $en->user?->company?->company_name ?? '—',
                'organization_type' => $orgType,
                'institution_name' => $en->user?->institution?->name,
                'counts' => [
                    'present' => $present,
                    'absent' => $absent,
                    'late' => $late,
                    'on_leave' => $onLeave,
                    'recorded_total' => $totalRecorded,
                    'attendance_percent' => $pct,
                ],
                'session_statuses' => $statuses,
            ];
        })->values()->all();

        return [
            'batch' => [
                'id' => (int) $batch->id,
                'name' => $batch->name,
                'batch_code' => $batch->batch_code,
                'course_title' => $batch->course?->title ?? '—',
                'owner_company' => $batch->ownerCompany?->company_name ?? '—',
                'status' => $batch->status,
            ],
            'sessions' => $formattedSessions,
            'students' => $students,
            'summary' => [
                'enrolled_students' => count($students),
                'sessions_count' => count($formattedSessions),
                ...$overallSummary,
            ],
        ];
    }
}
