import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, BookOpen, Calendar, CheckCircle2, GraduationCap, Layers, TrendingUp, Users } from 'lucide-react';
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
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ErrorState } from '../components/ui/ErrorState';
import { PageHeader } from '../components/ui/PageHeader';
import { PageLoader } from '../components/ui/Skeleton';
import { StatCard } from '../components/ui/StatCard';
import { useDashboardCards } from '../hooks/useDashboardCards';
import api from '../services/api';
import { formatDate, getApiErrorMessage } from '../utils/formatters';

const ORGANIZATION_DASHBOARD_CARDS = [
  {
    id: 'organization_students',
    label: 'Organization Students',
    description: 'Total students, active batch seats, and completed enrollments.',
    group: 'Summary Cards',
    defaultActive: true,
    requiredDefault: true,
  },
  {
    id: 'assigned_batches',
    label: 'Assigned Batches',
    description: 'Active batches and total cohorts managed by PCS.',
    group: 'Summary Cards',
    defaultActive: true,
    requiredDefault: true,
  },
  {
    id: 'catalog_progress',
    label: 'Catalog Courses & Progress',
    description: 'Average completion percentage and available platform courses.',
    group: 'Summary Cards',
    defaultActive: true,
    requiredDefault: true,
  },
  {
    id: 'attendance_certificates',
    label: 'Attendance & Certificates',
    description: 'Attendance rate, completed tasks, and issued certificates.',
    group: 'Summary Cards',
    defaultActive: true,
    requiredDefault: true,
  },
  {
    id: 'enrollment_chart',
    label: 'Course & Batch Performance',
    description: 'Interactive chart of enrolled learners, completions, and progress across courses and batches.',
    group: 'Analytics & Charts',
    defaultActive: true,
  },
  {
    id: 'outcomes_chart',
    label: 'Enrollment & Attendance Breakdown',
    description: 'Donut & pie distribution of enrollment statuses and learner attendance.',
    group: 'Analytics & Charts',
    defaultActive: true,
  },
  {
    id: 'learning_trend_chart',
    label: '6-Month Learning & Attendance Trend',
    description: 'Monthly trend of enrollments, completions, and attendance activity.',
    group: 'Analytics & Charts',
    defaultActive: true,
  },
  {
    id: 'governance',
    label: 'Organization Delivery & Governance',
    description: 'Authorized batch & trainer allocation overview and certificate quick actions.',
    group: 'Workspace & Lists',
    defaultActive: true,
  },
  {
    id: 'available_courses',
    label: 'Available Super Admin Course Catalog',
    description: 'Published platform courses accessible to your organization.',
    group: 'Workspace & Lists',
    defaultActive: true,
  },
  {
    id: 'upcoming_classes',
    label: 'Upcoming Batch Schedules',
    description: 'Scheduled live class sessions for your organization batches.',
    group: 'Workspace & Lists',
    defaultActive: true,
  },
  {
    id: 'recent_students',
    label: 'Recent Organization Students',
    description: 'Recently onboarded learners in your organization.',
    group: 'Workspace & Lists',
    defaultActive: true,
  },
];

export function OrganizationDashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadedKey, setLoadedKey] = useState(null);
  const [error, setError] = useState(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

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
  } = useDashboardDateFilter();

  const currentParamsKey = useMemo(() => JSON.stringify(dateParams), [dateParams]);
  const refreshing = loadedKey !== null && loadedKey !== currentParamsKey;

  const {
    activeMap,
    defaultMap,
    order,
    defaultOrder,
    orderedCards,
    isActive,
    saveSelection,
    activeCount,
  } = useDashboardCards('organization_v2', ORGANIZATION_DASHBOARD_CARDS);

  const loadData = useCallback(() => {
    setError(null);
    if (loadedKey === null) {
      setLoading(true);
    }
    api
      .get('/organization/dashboard', { params: dateParams })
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
  }, [currentParamsKey, dateParams, loadedKey]);

  useEffect(() => {
    let active = true;
    api
      .get('/organization/dashboard', { params: dateParams })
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
    return () => {
      active = false;
    };
  }, [currentParamsKey, dateParams]);

  const orderedSummaryCards = useMemo(
    () => orderedCards.filter((card) => card.group === 'Summary Cards' && isActive(card.id)),
    [orderedCards, isActive]
  );

  const orderedDetailSections = useMemo(
    () => orderedCards.filter((card) => card.group !== 'Summary Cards' && isActive(card.id)),
    [orderedCards, isActive]
  );

  if (loading) return <PageLoader />;
  if (error || !data) return <ErrorState message={error} onRetry={loadData} />;

  const {
    company,
    stats = {},
    available_courses = [],
    upcoming_classes = [],
    enrollment_chart = [],
    batch_chart = [],
    monthly_trend_chart = [],
    pie_charts = {},
    recent_students = [],
  } = data;

  const summaryCardRenderers = {
    organization_students: (idx) => (
      <StatCard
        key="organization_students"
        title="Organization Students"
        value={stats.total_students ?? 0}
        subtitle={`${stats.total_enrollments ?? 0} active batch seats · ${stats.completed_enrollments ?? 0} completed`}
        icon={GraduationCap}
        delay={idx * 0.04}
        to="/organization/students"
      />
    ),
    assigned_batches: (idx) => (
      <StatCard
        key="assigned_batches"
        title="Assigned Batches"
        value={stats.active_batches ?? 0}
        subtitle={`${stats.total_batches ?? 0} total cohorts managed by PCS`}
        icon={Layers}
        delay={idx * 0.04}
        to="/organization/batches"
      />
    ),
    catalog_progress: (idx) => (
      <StatCard
        key="catalog_progress"
        title="Catalog Courses & Progress"
        value={stats.average_completion ?? 0}
        suffix="%"
        subtitle={`${stats.active_courses ?? 0} platform courses available`}
        icon={BookOpen}
        delay={idx * 0.04}
        to="/organization/courses"
      />
    ),
    attendance_certificates: (idx) => (
      <StatCard
        key="attendance_certificates"
        title="Attendance & Certificates"
        value={stats.attendance_rate ?? 0}
        suffix="%"
        subtitle={`${stats.tasks_completed ?? 0} tasks done · ${stats.certificates_issued ?? 0} certs`}
        icon={Award}
        delay={idx * 0.04}
        to="/organization/reports"
      />
    ),
  };

  const detailSectionRenderers = {
    enrollment_chart: () => (
      <DashboardChartCard
        key="enrollment_chart"
        storageKey="learnsphere_chart_organization_enrollment_v2"
        title="Course & Batch Performance"
        subtitle="Enrolled learners, completions, and progress across courses and batches"
        linkTo="/organization/courses"
        linkLabel="Browse Catalog →"
        cardTo="/organization/courses"
        className={isActive('outcomes_chart') ? 'lg:col-span-7' : 'lg:col-span-12'}
        heightClass="h-64"
        datasets={[
          {
            key: 'courses',
            label: 'By Course',
            data: enrollment_chart,
            emptyMessage: 'No course enrollments recorded yet.',
            series: [
              { dataKey: 'enrollments', name: 'Enrolled', color: '#2638A8' },
              { dataKey: 'completed', name: 'Completed', color: '#10B981' },
              { dataKey: 'avg_progress', name: 'Avg Progress %', color: '#4F6BED' },
            ],
          },
          {
            key: 'batches',
            label: 'By Batch',
            data: batch_chart,
            emptyMessage: 'No batch enrollment data recorded yet.',
            series: [
              { dataKey: 'students', name: 'Students', color: '#2638A8' },
              { dataKey: 'completed', name: 'Completed', color: '#10B981' },
              { dataKey: 'avg_progress', name: 'Avg Progress %', color: '#4F6BED' },
            ],
          },
        ]}
      />
    ),
    outcomes_chart: () => (
      <DashboardChartCard
        key="outcomes_chart"
        storageKey="learnsphere_chart_organization_outcomes_v2"
        title="Enrollment & Attendance Breakdown"
        subtitle="Status split across learner enrollments and attendance"
        linkTo="/organization/reports"
        linkLabel="Full Reports →"
        cardTo="/organization/reports"
        defaultDesign="donut"
        className={isActive('enrollment_chart') ? 'lg:col-span-5' : 'lg:col-span-12'}
        heightClass="h-64"
        datasets={[
          {
            key: 'enrollment_status',
            label: 'Enrollment Status',
            data: pie_charts.enrollment_status || [],
            emptyMessage: 'No enrollment breakdown recorded yet.',
            series: [{ dataKey: 'value', name: 'Enrollments', color: '#2638A8' }],
          },
          {
            key: 'attendance',
            label: 'Attendance',
            data: pie_charts.attendance || [],
            emptyMessage: 'No attendance data recorded yet.',
            series: [{ dataKey: 'value', name: 'Attendance', color: '#10B981' }],
          },
        ]}
      />
    ),
    learning_trend_chart: () => (
      <DashboardChartCard
        key="learning_trend_chart"
        storageKey="learnsphere_chart_organization_trend_v2"
        title="6-Month Learning & Attendance Trend"
        subtitle="Monthly enrollments, course completions, and attendance logs"
        linkTo="/organization/reports"
        linkLabel="Reports →"
        cardTo="/organization/reports"
        defaultDesign="area"
        className={isActive('governance') ? 'lg:col-span-8' : 'lg:col-span-12'}
        heightClass="h-64"
        datasets={[
          {
            key: 'monthly_trend',
            label: 'Monthly Activity',
            data: monthly_trend_chart,
            emptyMessage: 'No monthly trend activity recorded yet.',
            series: [
              { dataKey: 'enrollments', name: 'Enrollments', color: '#2638A8' },
              { dataKey: 'completed', name: 'Completed', color: '#10B981' },
              { dataKey: 'attendance', name: 'Attendance Marked', color: '#4F6BED' },
            ],
          },
        ]}
      />
    ),
    governance: () => (
      <Card
        key="governance"
        to="/organization/reports"
        className={`p-6 flex flex-col justify-between ${isActive('learning_trend_chart') ? 'lg:col-span-4' : 'lg:col-span-12'}`}
      >
        <div>
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-[#4F6BED]" />
              <h2 className="font-display text-base font-bold text-[#11156B]">Delivery & Governance</h2>
            </div>
            <Link to="/organization/reports" className="text-xs font-semibold text-[#2638A8] hover:underline">
              Reports →
            </Link>
          </div>
          <div className="space-y-2.5 text-xs">
            <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3">
              <p className="font-bold text-[#11156B]">Authorized Batch & Trainer Allocation</p>
              <p className="mt-1 text-slate-600">
                Courses, batches, and trainers are coordinated with PCS Super Admin for seamless live delivery.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3">
                <p className="text-[11px] text-slate-500">Avg Task Score</p>
                <p className="mt-0.5 flex items-center gap-1 text-sm font-bold text-[#11156B]">
                  <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
                  {stats.avg_task_marks ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3">
                <p className="text-[11px] text-slate-500">Assigned Trainers</p>
                <p className="mt-0.5 text-sm font-bold text-[#11156B]">
                  {(stats.total_trainers ?? 0) + (stats.shared_trainers ?? 0)}
                </p>
              </div>
            </div>
            <Link
              to="/organization/reports"
              className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3 flex items-center justify-between transition hover:border-[#4F6BED]"
            >
              <span className="font-semibold text-[#11156B]">Certificates Ready / Issued</span>
              <Badge tone="blue">{stats.certificates_issued || 0}</Badge>
            </Link>
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          <Link to="/organization/reports" className="flex-1"><Button size="sm" variant="secondary" className="w-full">View Certificates</Button></Link>
          <Link to="/organization/students" className="flex-1"><Button size="sm" variant="outline" className="w-full">Student IDs</Button></Link>
        </div>
      </Card>
    ),
    available_courses: () => (
      <Card
        key="available_courses"
        to="/organization/courses"
        className={`p-6 ${isActive('upcoming_classes') ? 'lg:col-span-6' : 'lg:col-span-12'}`}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#11156B]">Available Super Admin Course Catalog</h2>
          <Link to="/organization/courses" className="text-xs font-semibold text-[#2638A8] hover:underline">
            View All →
          </Link>
        </div>
        {available_courses.length === 0 ? (
          <p className="text-xs text-slate-500">No courses published for your organization yet.</p>
        ) : (
          <div className="space-y-2.5">
            {available_courses.slice(0, 5).map((course) => (
              <Link
                key={course.id}
                to={`/organization/courses/${course.id}`}
                className="flex items-center justify-between rounded-xl border border-[#EDF1FE] p-3 hover:bg-[#F8FAFF]"
              >
                <div>
                  <p className="text-sm font-bold text-[#11156B]">{course.title}</p>
                  <p className="text-xs text-slate-500">{course.category?.name} · {course.duration}</p>
                </div>
                <Badge tone="blue">{course.trainers?.length || 0} Trainers</Badge>
              </Link>
            ))}
          </div>
        )}
      </Card>
    ),
    upcoming_classes: () => (
      <Card
        key="upcoming_classes"
        to="/organization/batches"
        className={`p-6 ${isActive('available_courses') ? 'lg:col-span-6' : 'lg:col-span-12'}`}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#11156B]">Upcoming Batch Schedules</h2>
          <Link to="/organization/batches" className="text-xs font-semibold text-[#2638A8] hover:underline">
            Batches →
          </Link>
        </div>
        {upcoming_classes.length === 0 ? (
          <p className="text-xs text-slate-500">No upcoming live class sessions for your batches.</p>
        ) : (
          <div className="space-y-2.5">
            {upcoming_classes.map((lc) => (
              <Link
                key={lc.id}
                to={lc.batch_id ? `/organization/batches/${lc.batch_id}` : '/organization/batches'}
                className="flex items-center justify-between rounded-xl border border-[#EDF1FE] p-3 transition hover:border-[#4F6BED] hover:bg-[#F8FAFF]"
              >
                <div>
                  <p className="text-sm font-bold text-[#11156B]">{lc.title}</p>
                  <p className="text-xs text-slate-500">
                    <Calendar className="inline h-3 w-3 mr-1" />
                    {lc.batch?.name} · Trainer: {lc.trainer?.name || 'TBA'} · {formatDate(lc.scheduled_at, true)}
                  </p>
                </div>
                <Badge status={lc.status}>{lc.status}</Badge>
              </Link>
            ))}
          </div>
        )}
      </Card>
    ),
    recent_students: () => (
      <Card key="recent_students" to="/organization/students" className="p-6 lg:col-span-12">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#11156B]">Recent Organization Students</h2>
          <Link to="/organization/students" className="text-xs font-semibold text-[#2638A8] hover:underline">
            Manage Students →
          </Link>
        </div>
        {recent_students.length === 0 ? (
          <p className="text-xs text-slate-500">No students added yet. Invite learners under Students.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {recent_students.map((st) => (
              <Link
                key={st.id}
                to={`/organization/students/${st.id}`}
                className="flex items-center justify-between rounded-xl border border-[#EDF1FE] p-3.5 transition hover:border-[#4F6BED] hover:bg-[#F8FAFF]"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[#11156B]">{st.name}</p>
                  <p className="truncate text-xs font-mono text-[#4F6BED]">{st.user_code}</p>
                  <p className="truncate text-xs text-slate-500">{st.email}</p>
                </div>
                <Badge status={st.status}>{st.status}</Badge>
              </Link>
            ))}
          </div>
        )}
      </Card>
    ),
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Organization Dashboard' }]}
        title={`${company?.company_name || 'Organization'}${company?.organization_label ? ` (${company.organization_label})` : ''} — Learning Workspace`}
        subtitle="Manage your Organization Students, view Super Admin assigned Batches, track attendance and progress, and deliver certificates."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <DashboardCommandToggles
              idPrefix="organization-dashboard"
              customizeOpen={customizeOpen}
              onToggleCustomize={() => setCustomizeOpen((prev) => !prev)}
              showFilters={showFilters}
              onToggleFilters={() => setShowFilters((prev) => !prev)}
              hasActiveFilters={hasActiveFilters}
            />
            <Link to="/organization/batches">
              <Button size="sm" variant="outline">
                <Layers className="h-4 w-4" />
                View Batches
              </Button>
            </Link>
            <Link to="/organization/students">
              <Button size="sm">
                <Users className="h-4 w-4" />
                Manage Organization Students
              </Button>
            </Link>
          </div>
        }
      />

      <DashboardCollapsibleSection open={customizeOpen} panelKey="org-customize-panel">
        <CustomizeCardsPanel
          cards={ORGANIZATION_DASHBOARD_CARDS}
          activeMap={activeMap}
          defaultMap={defaultMap}
          order={order}
          defaultOrder={defaultOrder}
          onSave={saveSelection}
          onClose={() => setCustomizeOpen(false)}
        />
      </DashboardCollapsibleSection>

      <DashboardCollapsibleSection open={showFilters} panelKey="org-filter-panel">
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
          refreshing={refreshing}
        />
      </DashboardCollapsibleSection>

      {activeCount === 0 && (
        <DisabledCardsEmptyState onOpenCustomize={() => setCustomizeOpen(true)} />
      )}

      <div className={`space-y-6 transition-opacity duration-150 ${refreshing ? 'opacity-65 pointer-events-none' : ''}`}>
        {orderedSummaryCards.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {orderedSummaryCards.map((card, idx) => summaryCardRenderers[card.id]?.(idx))}
          </div>
        )}

        {orderedDetailSections.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {orderedDetailSections.map((card) => detailSectionRenderers[card.id]?.())}
          </div>
        )}
      </div>
    </div>
  );
}
