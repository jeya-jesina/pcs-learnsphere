import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Building2, ClipboardCheck, GraduationCap, Layers } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  CustomizeCardsPanel,
  DashboardCollapsibleSection,
  DashboardCommandToggles,
  DisabledCardsEmptyState,
} from '../components/dashboard/DashboardCardCustomizer';
import { DashboardChartCard } from '../components/dashboard/DashboardChartCard';
import { DashboardDateFilter } from '../components/dashboard/DashboardDateFilter';
import { useDashboardDateFilter } from '../hooks/useDashboardDateFilter';
import { Badge } from '../components/ui/Badge';
import { ContinuationSchedulePanel } from '../components/batches/ContinuationSchedulePanel';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ErrorState } from '../components/ui/ErrorState';
import { Select } from '../components/ui/Input';
import { PageHeader } from '../components/ui/PageHeader';
import { PageLoader } from '../components/ui/Skeleton';
import { StatCard } from '../components/ui/StatCard';
import { useDashboardCards } from '../hooks/useDashboardCards';
import api from '../services/api';
import { formatDate, getApiErrorMessage } from '../utils/formatters';
import { getNextSixUpcomingClasses } from '../utils/liveClasses';

const TRAINER_DASHBOARD_CARDS = [
  { id: 'assigned_courses', label: 'Assigned Courses', description: 'Total courses assigned to your teaching cohorts.', group: 'Summary Cards', defaultActive: true },
  { id: 'assigned_companies', label: 'Assigned Companies', description: 'Number of organizations you are training.', group: 'Summary Cards', defaultActive: true },
  { id: 'total_students', label: 'Total Students', description: 'Active learners across your assigned batches.', group: 'Summary Cards', defaultActive: true },
  { id: 'pending_evaluations', label: 'Pending Evaluations', description: 'Submitted tasks waiting for grading.', group: 'Summary Cards', defaultActive: true },
  { id: 'assigned_courses_list', label: 'Assigned Courses & Modules', description: 'Cards for each assigned course and daily plan.', group: 'Detailed Sections', defaultActive: true },
  { id: 'progress_chart', label: 'Course Completion & Progress Overview', description: 'Batch completion progress chart.', group: 'Detailed Sections', defaultActive: true },
  { id: 'attendance_summary', label: 'Attendance Summary', description: 'Present, late, and absent counts across batches.', group: 'Detailed Sections', defaultActive: true },
  { id: 'upcoming_classes', label: 'Upcoming Live Classes', description: 'Next scheduled live sessions.', group: 'Detailed Sections', defaultActive: true },
  { id: 'pending_evaluations_list', label: 'Pending Task Evaluations', description: 'Student submissions awaiting evaluation.', group: 'Detailed Sections', defaultActive: true },
];

export function TrainerDashboard() {
  const [data, setData] = useState(null);
  const [reallocationItems, setReallocationItems] = useState([]);
  const [companyFilter, setCompanyFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadedKey, setLoadedKey] = useState(null);
  const [error, setError] = useState(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  const resetCompany = useCallback(() => setCompanyFilter(''), []);
  const {
    datePreset,
    dateFrom,
    dateTo,
    dateParams,
    activeRangeSummary,
    hasActiveFilters,
    handlePresetSelect,
    handleDateFromChange,
    handleDateToChange,
    handleResetFilters,
  } = useDashboardDateFilter({
    extraActive: Boolean(companyFilter),
    onResetExtra: resetCompany,
  });

  const dashboardParams = useMemo(() => {
    const params = { ...dateParams };
    if (companyFilter) params.company_id = companyFilter;
    return params;
  }, [companyFilter, dateParams]);

  const currentParamsKey = useMemo(() => JSON.stringify(dashboardParams), [dashboardParams]);
  const refreshing = loadedKey !== null && loadedKey !== currentParamsKey;

  const {
    activeMap,
    defaultMap,
    order,
    defaultOrder,
    isActive,
    saveSelection,
    activeCount,
  } = useDashboardCards('trainer', TRAINER_DASHBOARD_CARDS);

  const loadDashboard = useCallback(() => {
    setError(null);
    if (loadedKey === null) {
      setLoading(true);
    }
    api
      .get('/trainer/dashboard', { params: dashboardParams })
      .then((res) => {
        setData(res.data);
        setLoadedKey(currentParamsKey);
      })
      .catch((err) => {
        const msg = getApiErrorMessage(err);
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  }, [currentParamsKey, dashboardParams, loadedKey]);

  useEffect(() => {
    let active = true;
    api
      .get('/trainer/dashboard', { params: dashboardParams })
      .then((res) => {
        if (!active) return;
        setData(res.data);
        setError(null);
        setLoadedKey(currentParamsKey);
      })
      .catch((err) => {
        if (!active) return;
        const msg = getApiErrorMessage(err);
        setError(msg);
        toast.error(msg);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    api
      .get('/reallocation-requests')
      .then((res) => {
        if (!active) return;
        const activeItems = (res.data.reallocation_requests || []).filter((r) =>
          ['continuation_assigned', 'reallocated'].includes(r.status)
        );
        setReallocationItems(activeItems);
      })
      .catch(() => {
        // Supplemental reallocation list should not block trainer dashboard
      });
    return () => {
      active = false;
    };
  }, [currentParamsKey, dashboardParams]);

  if (loading) return <PageLoader />;
  if (error || !data) return <ErrorState message={error} onRetry={() => loadDashboard()} />;

  const {
    stats = {},
    courses = [],
    assigned_companies = [],
    upcoming_classes: rawUpcomingClasses = [],
    pending_submissions = [],
    attendance_overview = {},
    course_progress_chart = [],
  } = data;
  const upcoming_classes = getNextSixUpcomingClasses(rawUpcomingClasses);
  const uniqueCompanies = Array.from(
    new Map((assigned_companies || []).map((a) => [a.company?.id, a.company])).values()
  ).filter(Boolean);

  const showKpiRow =
    isActive('assigned_courses') ||
    isActive('assigned_companies') ||
    isActive('total_students') ||
    isActive('pending_evaluations');
  const showChartRow = isActive('progress_chart') || isActive('attendance_summary');
  const showBottomRow = isActive('upcoming_classes') || isActive('pending_evaluations_list');

  const selectedCompanyName = uniqueCompanies.find((c) => String(c.id) === String(companyFilter))?.company_name || '';

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Trainer Dashboard' }]}
        title="Trainer Workspace"
        subtitle="Manage assigned courses, cross-company cohorts, live sessions, and student evaluations."
        actions={
          <DashboardCommandToggles
            idPrefix="trainer-dashboard"
            customizeOpen={customizeOpen}
            onToggleCustomize={() => setCustomizeOpen((prev) => !prev)}
            showFilters={showFilters}
            onToggleFilters={() => setShowFilters((prev) => !prev)}
            hasActiveFilters={hasActiveFilters}
          />
        }
      />

      <DashboardCollapsibleSection open={customizeOpen} panelKey="trainer-customize-panel">
        <CustomizeCardsPanel
          cards={TRAINER_DASHBOARD_CARDS}
          activeMap={activeMap}
          defaultMap={defaultMap}
          order={order}
          defaultOrder={defaultOrder}
          onSave={saveSelection}
          onClose={() => setCustomizeOpen(false)}
        />
      </DashboardCollapsibleSection>

      <DashboardCollapsibleSection open={showFilters} panelKey="trainer-filter-panel">
        <DashboardDateFilter
          datePreset={datePreset}
          dateFrom={dateFrom}
          dateTo={dateTo}
          onPresetSelect={handlePresetSelect}
          onDateFromChange={handleDateFromChange}
          onDateToChange={handleDateToChange}
          onReset={handleResetFilters}
          hasActiveFilters={hasActiveFilters}
          activeRangeSummary={activeRangeSummary}
          activeScopeTitle={`${activeRangeSummary}${selectedCompanyName ? ` · ${selectedCompanyName}` : ''}`}
          refreshing={refreshing}
          extraSelect={
            <Select
              label="Company"
              value={companyFilter}
              onChange={(e) => setCompanyFilter(e.target.value)}
              aria-label="Assigned company selector"
            >
              <option value="">All Assigned Companies</option>
              {uniqueCompanies.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
            </Select>
          }
        />
      </DashboardCollapsibleSection>

      {activeCount === 0 && (
        <DisabledCardsEmptyState onOpenCustomize={() => setCustomizeOpen(true)} />
      )}

      <div className={`space-y-6 transition-opacity duration-150 ${refreshing ? 'opacity-65 pointer-events-none' : ''}`}>
      {reallocationItems.length > 0 && (
        <ContinuationSchedulePanel
          items={reallocationItems}
          role="trainer"
          showBatchLink
          basePath="/trainer"
          title="Assigned Catch-up & Reallocation Updates"
        />
      )}

      {showKpiRow && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {isActive('assigned_courses') && (
            <StatCard title="Assigned Courses" value={stats.assigned_courses ?? 0} icon={BookOpen} to="/trainer/courses" />
          )}
          {isActive('assigned_companies') && (
            <StatCard title="Assigned Companies" value={stats.assigned_companies ?? 0} icon={Building2} to="/trainer/batches" />
          )}
          {isActive('total_students') && (
            <StatCard title="Total Students" value={stats.total_students ?? 0} icon={GraduationCap} to="/trainer/batches" />
          )}
          {isActive('pending_evaluations') && (
            <StatCard title="Pending Evaluations" value={stats.pending_evaluations ?? 0} subtitle={`${stats.upcoming_classes ?? 0} upcoming classes`} icon={ClipboardCheck} to="/trainer/assignments" />
          )}
        </div>
      )}

      {isActive('assigned_courses_list') && courses.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-[#11156B]">Assigned Courses & Modules</h2>
              <p className="text-xs text-slate-500">Courses and modules included in your assigned cohorts</p>
            </div>
            <Link to="/trainer/courses" className="text-xs font-semibold text-[#2638A8] hover:underline">
              View All →
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {courses.map((course) => {
              const displayTitle = course.module_names || course.title;
              const modsCount = Number(course.modules_count || 1);
              const lessonsCount = Number(course.lessons_count || 0);
              const durationDays = Number(course.duration_days ?? course.total_days ?? 0);
              return (
                <Card key={course.id} hover to={`/trainer/courses/${course.id}`} className="overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="h-32 bg-gradient-to-br from-[#11156B] via-[#2638A8] to-[#4F6BED] p-4 flex flex-col justify-between text-white">
                      <div className="flex items-center justify-between gap-2">
                        <Badge tone="blue">{course.category?.name || 'Course'}</Badge>
                      </div>
                      <h3 className="font-display text-base font-extrabold line-clamp-2" title={displayTitle}>
                        {displayTitle}
                      </h3>
                    </div>
                    <div className="p-4 space-y-2 text-xs">
                      <p className="text-slate-600 line-clamp-2">
                        {course.description || `Includes ${displayTitle}.`}
                      </p>
                      <div className="flex items-center justify-between text-slate-500">
                        <span>
                          {modsCount} {modsCount === 1 ? 'Module' : 'Modules'} · {lessonsCount}{' '}
                          {lessonsCount === 1 ? 'Lesson' : 'Lessons'}
                        </span>
                        <span className="font-semibold text-[#11156B]">
                          {durationDays} {durationDays === 1 ? 'Day' : 'Days'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="border-t border-[#EDF1FE] p-3.5 bg-[#F8FAFF]">
                    <Link to={`/trainer/courses/${course.id}`} className="block">
                      <Button size="sm" variant="primary" className="w-full">
                        <Layers className="h-3.5 w-3.5" />
                        Curriculum & Daily Plan
                      </Button>
                    </Link>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {showChartRow && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {isActive('progress_chart') && (
            <DashboardChartCard
              storageKey="learnsphere_chart_trainer_progress"
              title="Course Completion & Progress Overview"
              subtitle="Batch progress, student distribution, and attendance summary"
              linkTo="/trainer/batches"
              linkLabel="Batches →"
              cardTo="/trainer/batches"
              className={isActive('attendance_summary') ? 'lg:col-span-2' : 'lg:col-span-3'}
              heightClass="h-64"
              datasets={[
                {
                  key: 'batch_progress',
                  label: 'Batch Progress %',
                  data: course_progress_chart,
                  domain: [0, 100],
                  emptyMessage: 'No batch progress data recorded yet.',
                  series: [{ dataKey: 'progress', name: 'Avg Progress %', color: '#2638A8' }],
                },
                {
                  key: 'batch_students',
                  label: 'Batch Students',
                  data: course_progress_chart,
                  emptyMessage: 'No batch students recorded yet.',
                  series: [{ dataKey: 'students', name: 'Students', color: '#4F6BED' }],
                },
                {
                  key: 'attendance',
                  label: 'Attendance',
                  data: [
                    { name: 'Present', value: attendance_overview?.present ?? 0 },
                    { name: 'Late', value: attendance_overview?.late ?? 0 },
                    { name: 'Absent', value: attendance_overview?.absent ?? 0 },
                    { name: 'Excused / Leave', value: attendance_overview?.excused ?? 0 },
                  ],
                  emptyMessage: 'No attendance records marked yet.',
                  series: [{ dataKey: 'value', name: 'Records', color: '#10B981' }],
                },
              ]}
            />
          )}

          {isActive('attendance_summary') && (
            <Card
              to="/trainer/live-classes"
              className={`p-6 ${isActive('progress_chart') ? '' : 'lg:col-span-3'}`}
            >
              <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Attendance Summary</h2>
              <div className="space-y-3">
                {[
                  { label: 'Present', count: attendance_overview?.present ?? 0, tone: 'success' },
                  { label: 'Late', count: attendance_overview?.late ?? 0, tone: 'warning' },
                  { label: 'Absent', count: attendance_overview?.absent ?? 0, tone: 'danger' },
                ].map((item) => (
                  <div key={item.label} className="flex items-center justify-between rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3.5">
                    <span className="text-sm font-semibold text-[#171A35]">{item.label}</span>
                    <Badge tone={item.tone}>{item.count}</Badge>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {showBottomRow && (
        <div
          className={`grid grid-cols-1 ${
            isActive('upcoming_classes') && isActive('pending_evaluations_list') ? 'lg:grid-cols-2' : ''
          } gap-6`}
        >
          {isActive('upcoming_classes') && (
            <Card to="/trainer/live-classes" className="p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-[#11156B]">Upcoming Live Classes</h2>
                <Link to="/trainer/live-classes" className="text-xs font-semibold text-[#2638A8] hover:underline">Manage →</Link>
              </div>
              {upcoming_classes.length === 0 ? (
                <p className="text-xs text-slate-500">No upcoming live classes scheduled.</p>
              ) : (
                <div className="space-y-3">
                  {upcoming_classes.map((cls) => (
                    <Link
                      key={cls.id}
                      to="/trainer/live-classes"
                      className="block rounded-xl border border-[#EDF1FE] p-3.5 transition hover:border-[#4F6BED] hover:bg-[#F8FAFF]"
                    >
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-[#11156B]">{cls.title}</p>
                        <Badge status={cls.status}>{cls.status}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {cls.company?.company_name} · {cls.course?.title} · {formatDate(cls.scheduled_at, true, cls.timezone || 'Asia/Kolkata')}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          )}

          {isActive('pending_evaluations_list') && (
            <Card to="/trainer/assignments" className="p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-[#11156B]">Pending Task Evaluations</h2>
                <Link to="/trainer/assignments" className="text-xs font-semibold text-[#2638A8] hover:underline">Evaluate →</Link>
              </div>
              {pending_submissions.length === 0 ? (
                <p className="text-xs text-slate-500">All submitted tasks have been graded!</p>
              ) : (
                <div className="space-y-3">
                  {pending_submissions.map((sub) => (
                    <Link
                      key={sub.id}
                      to="/trainer/assignments"
                      className="flex items-center justify-between rounded-xl border border-[#EDF1FE] p-3.5 transition hover:border-[#4F6BED] hover:bg-[#F8FAFF]"
                    >
                      <div>
                        <p className="text-sm font-bold text-[#11156B]">{sub.assignment?.title || 'Assignment Submission'}</p>
                        {sub.student?.name && (
                          <p className="text-xs font-medium text-[#2638A8]">
                            {sub.student.name}{sub.student.user_code ? ` (${sub.student.user_code})` : ''}
                          </p>
                        )}
                        <p className="text-xs text-slate-500">
                          {sub.submitted_at ? `Submitted ${formatDate(sub.submitted_at, true)}` : 'Awaiting evaluation'}
                        </p>
                      </div>
                      <Badge status={sub.status}>{sub.status}</Badge>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      </div>
    </div>
  );
}
