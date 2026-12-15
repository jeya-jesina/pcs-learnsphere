import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BookOpen,
  Building2,
  Calendar,
  CalendarRange,
  CheckCircle2,
  GraduationCap,
  Layers,
  Loader2,
  RotateCcw,
  Share2,
  Users,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  CustomizeCardsButton,
  CustomizeCardsModal,
  DisabledCardsEmptyState,
} from '../components/dashboard/DashboardCardCustomizer';
import { DashboardChartCard } from '../components/dashboard/DashboardChartCard';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ErrorState } from '../components/ui/ErrorState';
import { Input, Select } from '../components/ui/Input';
import { PageHeader } from '../components/ui/PageHeader';
import { PageLoader } from '../components/ui/Skeleton';
import { StatCard } from '../components/ui/StatCard';
import { useDashboardCards } from '../hooks/useDashboardCards';
import api from '../services/api';
import { formatDate, getApiErrorMessage } from '../utils/formatters';

const SUPER_ADMIN_DASHBOARD_CARDS = [
  { id: 'courses_batches', label: 'Platform Courses & Batches', description: 'Active courses and cohort batches across the platform.', group: 'Summary Cards', defaultActive: true },
  { id: 'organizations', label: 'Organizations', description: 'Total, active, and suspended partner organizations.', group: 'Summary Cards', defaultActive: true },
  { id: 'trainers_students', label: 'Trainers & All Students', description: 'Platform trainers, students, and institution groups.', group: 'Summary Cards', defaultActive: true },
  { id: 'pending_authorizations', label: 'Pending Authorizations', description: 'Organization applications, class updates, and reallocations awaiting review.', group: 'Summary Cards', defaultActive: true },
  { id: 'student_progress', label: 'Student Progress', description: 'Overall learning progress and completion metrics.', group: 'Summary Cards', defaultActive: true },
  { id: 'attendance_tasks', label: 'Attendance', description: 'Platform attendance rate.', group: 'Summary Cards', defaultActive: true },
  { id: 'class_schedules', label: 'Class Schedules', description: 'Active live classes and upcoming scheduled sessions.', group: 'Summary Cards', defaultActive: true },
  { id: 'certificates_feedback', label: 'Certificates & Feedback', description: 'Issued certificates and average course feedback rating.', group: 'Summary Cards', defaultActive: true },
  { id: 'company_chart', label: 'Learners & Batches by Organization', description: 'Customizable chart of active learners, batches, courses, enrollments, and attendance.', group: 'Detailed Sections', defaultActive: true },
  { id: 'action_queue', label: 'Action Queue', description: 'Pending approvals across organizations, classes, leaves, and reallocations.', group: 'Detailed Sections', defaultActive: true },
  { id: 'recent_organizations', label: 'Organizations List', description: 'Recent organization registrations and statuses.', group: 'Detailed Sections', defaultActive: true },
  { id: 'upcoming_schedules', label: 'Upcoming Class Schedules', description: 'Next scheduled live sessions across batches.', group: 'Detailed Sections', defaultActive: true },
];

const DATE_PRESETS = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'last_7', label: 'Last 7 Days' },
  { id: 'last_30', label: 'Last 30 Days' },
  { id: 'this_month', label: 'This Month' },
];

const toLocalIsoDate = (dateObj) => {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getPresetDateRange = (presetId) => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayIso = toLocalIsoDate(today);

  if (presetId === 'today') {
    return { from: todayIso, to: todayIso };
  }
  if (presetId === 'yesterday') {
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayIso = toLocalIsoDate(yesterday);
    return { from: yesterdayIso, to: yesterdayIso };
  }
  if (presetId === 'last_7') {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { from: toLocalIsoDate(start), to: todayIso };
  }
  if (presetId === 'last_30') {
    const start = new Date(today);
    start.setDate(start.getDate() - 29);
    return { from: toLocalIsoDate(start), to: todayIso };
  }
  if (presetId === 'this_month') {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: toLocalIsoDate(start), to: todayIso };
  }
  return { from: '', to: '' };
};

const formatFilterDateLabel = (isoDate) => {
  if (!isoDate) return '';
  const parts = String(isoDate).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const localDate = new Date(parts[0], parts[1] - 1, parts[2]);
  return localDate.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const formatPlatformLabel = (platform) => {
  if (!platform) return 'Online Class';
  if (platform === 'google_meet') return 'Google Meet';
  if (platform === 'zoom') return 'Zoom';
  return String(platform).replace(/_/g, ' ');
};

export function SuperAdminDashboard() {
  const [data, setData] = useState(null);
  const [companies, setCompanies] = useState([]);
  const [companyFilter, setCompanyFilter] = useState('');
  const [datePreset, setDatePreset] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadedKey, setLoadedKey] = useState(null);
  const [error, setError] = useState(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const {
    activeMap,
    defaultMap,
    order,
    defaultOrder,
    orderedCards,
    isActive,
    saveSelection,
    activeCount,
    totalCount,
  } = useDashboardCards('super_admin', SUPER_ADMIN_DASHBOARD_CARDS);

  const dashboardParams = useMemo(() => {
    const params = {};
    if (companyFilter) params.company_id = companyFilter;
    if (dateFrom) params.date_from = dateFrom;
    if (dateTo) params.date_to = dateTo;
    return params;
  }, [companyFilter, dateFrom, dateTo]);

  const currentParamsKey = useMemo(() => JSON.stringify(dashboardParams), [dashboardParams]);
  const refreshing = loadedKey !== null && loadedKey !== currentParamsKey;

  const loadDashboard = useCallback(async () => {
    setError(null);
    if (loadedKey === null) {
      setLoading(true);
    }
    try {
      const dashRes = await api.get('/super-admin/dashboard', { params: dashboardParams });
      setData(dashRes.data);
      setLoadedKey(currentParamsKey);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [currentParamsKey, dashboardParams, loadedKey]);

  useEffect(() => {
    let active = true;
    api
      .get('/super-admin/companies')
      .then((compRes) => {
        if (!active) return;
        setCompanies(compRes.data.companies || []);
      })
      .catch(() => {
        // Companies list failure is handled alongside dashboard error/retry if needed
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    api
      .get('/super-admin/dashboard', { params: dashboardParams })
      .then((dashRes) => {
        if (!active) return;
        setData(dashRes.data);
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
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [currentParamsKey, dashboardParams]);

  const handlePresetSelect = (presetId) => {
    const { from, to } = getPresetDateRange(presetId);
    setDatePreset(presetId);
    setDateFrom(from);
    setDateTo(to);
  };

  const handleDateFromChange = (value) => {
    setDatePreset(value || dateTo ? 'custom' : 'all');
    setDateFrom(value);
    if (value && dateTo && value > dateTo) {
      setDateTo(value);
    }
  };

  const handleDateToChange = (value) => {
    setDatePreset(dateFrom || value ? 'custom' : 'all');
    setDateTo(value);
    if (value && dateFrom && value < dateFrom) {
      setDateFrom(value);
    }
  };

  const handleResetFilters = () => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setCompanyFilter('');
  };

  const hasActiveFilters = Boolean(dateFrom || dateTo || companyFilter);

  const activeRangeSummary = useMemo(() => {
    if (!dateFrom && !dateTo) return 'All Time';
    if (dateFrom && dateTo) {
      if (dateFrom === dateTo) {
        return formatFilterDateLabel(dateFrom);
      }
      return `${formatFilterDateLabel(dateFrom)} – ${formatFilterDateLabel(dateTo)}`;
    }
    if (dateFrom) return `From ${formatFilterDateLabel(dateFrom)}`;
    return `Until ${formatFilterDateLabel(dateTo)}`;
  }, [dateFrom, dateTo]);

  const selectedCompanyName = useMemo(() => {
    if (!companyFilter) return '';
    return companies.find((c) => String(c.id) === String(companyFilter))?.company_name || '';
  }, [companies, companyFilter]);

  const orderedSummaryCards = useMemo(
    () => orderedCards.filter((card) => card.group === 'Summary Cards' && isActive(card.id)),
    [orderedCards, isActive]
  );

  const orderedDetailSections = useMemo(
    () => orderedCards.filter((card) => card.group === 'Detailed Sections' && isActive(card.id)),
    [orderedCards, isActive]
  );

  if (loading) return <PageLoader />;
  if (error || !data) return <ErrorState message={error} onRetry={() => loadDashboard()} />;

  const {
    stats = {},
    recent_registrations = [],
    company_chart = [],
    course_enrollment_chart = [],
    pie_charts = {},
    upcoming_schedules = [],
  } = data;

  const summaryCardRenderers = {
    courses_batches: (idx) => (
      <StatCard
        key="courses_batches"
        title="Platform Courses & Batches"
        value={`${stats.active_courses ?? 0} / ${stats.active_batches ?? 0}`}
        subtitle={`${stats.total_courses ?? 0} courses · ${stats.total_batches ?? 0} total batches`}
        icon={Layers}
        delay={idx * 0.04}
        to="/super-admin/courses"
      />
    ),
    organizations: (idx) => (
      <StatCard
        key="organizations"
        title="Organizations"
        value={stats.total_companies ?? 0}
        subtitle={`${stats.active_organizations ?? 0} active · ${stats.suspended_organizations ?? 0} suspended`}
        icon={Building2}
        delay={idx * 0.04}
        to="/super-admin/companies"
      />
    ),
    trainers_students: (idx) => (
      <StatCard
        key="trainers_students"
        title="Trainers & All Students"
        value={`${stats.total_trainers ?? 0} / ${stats.total_students ?? 0}`}
        subtitle={`${stats.institution_students ?? 0} College/Internship across ${stats.institutions_count ?? 0} groups`}
        icon={Users}
        delay={idx * 0.04}
        to="/super-admin/trainers"
      />
    ),
    pending_authorizations: (idx) => (
      <StatCard
        key="pending_authorizations"
        title="Pending Authorizations"
        value={(stats.pending_organization_applications ?? 0) + (stats.pending_class_updates ?? 0) + (stats.pending_reallocation_requests ?? 0)}
        subtitle={`${stats.pending_organization_applications ?? 0} organizations · ${stats.pending_class_updates ?? 0} class updates`}
        icon={Share2}
        delay={idx * 0.04}
        to="/super-admin/class-updates"
      />
    ),
    student_progress: (idx) => (
      <StatCard
        key="student_progress"
        title="Student Progress"
        value={stats.overall_progress ?? 0}
        suffix="%"
        subtitle={`${stats.completion_rate ?? 0}% completion · ${stats.completed_students ?? 0} completed`}
        icon={BookOpen}
        delay={idx * 0.04}
        to="/super-admin/students"
      />
    ),
    attendance_tasks: (idx) => (
      <StatCard
        key="attendance_tasks"
        title="Attendance"
        value={stats.attendance_rate ?? 0}
        suffix="%"
        icon={CheckCircle2}
        delay={idx * 0.04}
        to="/super-admin/reports"
      />
    ),
    class_schedules: (idx) => (
      <StatCard
        key="class_schedules"
        title="Class Schedules"
        value={stats.active_classes ?? 0}
        subtitle={`${upcoming_schedules.length} upcoming sessions`}
        icon={Calendar}
        delay={idx * 0.04}
        to="/super-admin/batches"
      />
    ),
    certificates_feedback: (idx) => (
      <StatCard
        key="certificates_feedback"
        title="Certificates & Feedback"
        value={`${stats.certificates_issued ?? 0} / ${stats.feedback_submitted ?? 0}`}
        subtitle={`Avg Rating: ${stats.average_course_rating ?? 0} / 5`}
        icon={Award}
        delay={idx * 0.04}
        to="/super-admin/reports"
      />
    ),
  };

  const detailSectionRenderers = {
    company_chart: () => (
      <DashboardChartCard
        key="company_chart"
        storageKey="learnsphere_chart_super_admin_org"
        title="Learners & Batches by Organization"
        subtitle="Active learners, batches, and completions across organizations"
        linkTo="/super-admin/reports"
        linkLabel="Full Reports →"
        cardTo="/super-admin/reports"
        className={isActive('action_queue') ? 'lg:col-span-8' : 'lg:col-span-12'}
        datasets={[
          {
            key: 'organizations',
            label: 'By Organization',
            data: company_chart,
            emptyMessage: 'No organization activity recorded yet.',
            series: [
              { dataKey: 'learners', name: 'Active Learners', color: '#2638A8' },
              { dataKey: 'batches', name: 'Batches', color: '#4F6BED' },
              { dataKey: 'completed', name: 'Completed', color: '#10B981' },
            ],
          },
          {
            key: 'courses',
            label: 'By Course',
            data: course_enrollment_chart,
            emptyMessage: 'No course enrollment activity recorded yet.',
            series: [
              { dataKey: 'enrollments', name: 'Enrollments', color: '#2638A8' },
              { dataKey: 'avg_progress', name: 'Avg Progress %', color: '#10B981' },
            ],
          },
          {
            key: 'enrollment_status',
            label: 'Enrollment Status',
            data: pie_charts.enrollment_status || [],
            emptyMessage: 'No enrollment data recorded yet.',
            series: [{ dataKey: 'value', name: 'Enrollments', color: '#2638A8' }],
          },
          {
            key: 'attendance',
            label: 'Attendance',
            data: pie_charts.attendance || [],
            emptyMessage: 'No attendance records yet.',
            series: [{ dataKey: 'value', name: 'Attendance', color: '#10B981' }],
          },
          {
            key: 'org_status',
            label: 'Organization Status',
            data: pie_charts.organizations || [],
            emptyMessage: 'No organizations registered yet.',
            series: [{ dataKey: 'value', name: 'Organizations', color: '#4F6BED' }],
          },
        ]}
      />
    ),
    action_queue: () => (
      <Card
        key="action_queue"
        to="/super-admin/class-updates"
        className={`min-w-0 p-6 flex flex-col justify-between ${isActive('company_chart') ? 'lg:col-span-4' : 'lg:col-span-12'}`}
      >
        <div>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#11156B]">Action Queue</h2>
            <CheckCircle2 className="h-5 w-5 text-[#4F6BED]" />
          </div>
          <p className="mt-1 text-xs text-slate-500">Approvals required across Organizations, Daily Classes, Leaves & Reallocations</p>
          <div className="mt-5 space-y-3">
            {[
              { label: 'Organization Applications', val: stats.pending_organization_applications || 0, tone: 'warning', to: '/super-admin/companies' },
              { label: 'Class Completion Updates', val: stats.pending_class_updates || 0, tone: 'blue', to: '/super-admin/class-updates' },
              { label: 'Student Reallocations', val: stats.pending_reallocation_requests || 0, tone: 'danger', to: '/super-admin/reallocation-requests' },
              { label: 'Trainer Leave Requests', val: stats.pending_trainer_leaves || 0, tone: 'slate', to: '/super-admin/batches' },
            ].map((item) => (
              <Link
                key={item.label}
                to={item.to}
                className="flex items-center justify-between rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] px-3.5 py-2.5 hover:border-[#4F6BED]"
              >
                <span className="text-sm font-medium text-[#171A35]">{item.label}</span>
                <Badge tone={item.tone}>{item.val}</Badge>
              </Link>
            ))}
          </div>
        </div>
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-2">
          <Link to="/super-admin/class-updates" className="block min-w-0">
            <Button className="w-full h-full px-2.5 text-xs whitespace-nowrap" variant="secondary">
              Class Updates
            </Button>
          </Link>
          <Link to="/super-admin/reallocation-requests" className="block min-w-0">
            <Button className="w-full h-full px-2.5 text-xs gap-1.5 whitespace-nowrap" variant="outline">
              <GraduationCap className="h-4 w-4 shrink-0" /> Reallocations
            </Button>
          </Link>
        </div>
      </Card>
    ),
    recent_organizations: () => (
      <Card
        key="recent_organizations"
        to="/super-admin/companies"
        className={`p-6 ${isActive('upcoming_schedules') ? 'lg:col-span-6' : 'lg:col-span-12'}`}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#11156B]">Organizations</h2>
          <Link to="/super-admin/companies" className="text-xs font-semibold text-[#2638A8] hover:underline">
            View All →
          </Link>
        </div>
        {recent_registrations.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">No organization registrations found for the selected filter.</p>
        ) : (
          <div className="space-y-3">
            {recent_registrations.map((comp) => (
              <Link
                key={comp.id}
                to="/super-admin/companies"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EDF1FE] p-3.5 transition hover:border-[#4F6BED] hover:bg-[#F8FAFF]"
              >
                <div>
                  <p className="text-sm font-bold text-[#11156B]">
                    {comp.company_name}
                    {comp.organization_label ? ` (${comp.organization_label})` : ''}
                  </p>
                  <p className="text-xs text-slate-500">
                    {comp.organization_code || comp.vendor_code} · {comp.contact_person} · {comp.company_email}
                  </p>
                </div>
                <Badge status={comp.status}>{comp.status}</Badge>
              </Link>
            ))}
          </div>
        )}
      </Card>
    ),
    upcoming_schedules: () => (
      <Card
        key="upcoming_schedules"
        to="/super-admin/batches"
        className={`p-6 ${isActive('recent_organizations') ? 'lg:col-span-6' : 'lg:col-span-12'}`}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#11156B]">Upcoming Class Schedules</h2>
          <Link to="/super-admin/batches" className="text-xs font-semibold text-[#2638A8] hover:underline">
            All Batches →
          </Link>
        </div>
        {upcoming_schedules.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">No upcoming live class sessions scheduled for the selected filter.</p>
        ) : (
          <div className="space-y-3">
            {upcoming_schedules.map((lc) => (
              <Link
                key={lc.id}
                to={lc.batch_id ? `/super-admin/batches/${lc.batch_id}` : '/super-admin/batches'}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#EDF1FE] p-3.5 transition hover:border-[#4F6BED] hover:bg-[#F8FAFF]"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[#11156B]">
                    {lc.title}
                    {lc.topic_label && lc.topic_label !== lc.title ? ` — ${lc.topic_label}` : ''}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {lc.batch?.name || lc.course?.title} · Trainer: {lc.trainer?.name || 'TBA'} · {formatDate(lc.scheduled_at, true)} · {formatPlatformLabel(lc.platform || lc.batch?.platform)}
                  </p>
                </div>
                <Badge status={lc.meeting_status === 'active' ? 'active' : lc.status}>
                  {lc.meeting_status === 'active' ? 'live / active' : lc.status}
                </Badge>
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
        breadcrumbs={[{ label: 'Super Admin Dashboard' }]}
        title="PCS Super Admin Command Center"
        subtitle="Platform-wide analytics across Courses, Organizations, Institutions/Internships, Trainers, Batches, Schedules, and Outcomes."
        actions={
          <CustomizeCardsButton
            activeCount={activeCount}
            totalCount={totalCount}
            onClick={() => setCustomizeOpen(true)}
          />
        }
      />

      <Card className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#5c638a] mr-1">
              <CalendarRange className="h-4 w-4 text-[#2638A8]" />
              Date Filter
            </span>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick date presets">
              {DATE_PRESETS.map((preset) => {
                const isSelected = datePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handlePresetSelect(preset.id)}
                    aria-pressed={isSelected}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#2638A8] text-white shadow-sm shadow-[#2638A8]/20'
                        : 'bg-[#F5F7FF] text-[#171A35] border border-[#E2E7FB] hover:border-[#4F6BED] hover:bg-[#E9EDFF]/70'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {refreshing && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2638A8]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Updating...
              </span>
            )}
            {hasActiveFilters && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={handleResetFilters}
                className="text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Filters
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-3">
            <Input
              type="date"
              label="From Date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={(e) => handleDateFromChange(e.target.value)}
              aria-label="Filter dashboard from date"
            />
          </div>
          <div className="lg:col-span-3">
            <Input
              type="date"
              label="To Date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={(e) => handleDateToChange(e.target.value)}
              aria-label="Filter dashboard to date"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <Select
              label="Organization"
              value={companyFilter}
              onChange={(e) => setCompanyFilter(e.target.value)}
              aria-label="Filter dashboard by company"
            >
              <option value="">All Companies (Platform View)</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>{c.company_name}</option>
              ))}
            </Select>
          </div>
          <div className="sm:col-span-2 lg:col-span-2 flex items-center lg:justify-end">
            <div className="w-full rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] px-3 py-2 text-xs">
              <p className="text-[11px] font-medium text-[#5c638a]">Active Scope</p>
              <p className="truncate font-semibold text-[#11156B]" title={`${activeRangeSummary}${selectedCompanyName ? ` · ${selectedCompanyName}` : ''}`}>
                {activeRangeSummary}
              </p>
            </div>
          </div>
        </div>
      </Card>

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

      <CustomizeCardsModal
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        cards={SUPER_ADMIN_DASHBOARD_CARDS}
        activeMap={activeMap}
        defaultMap={defaultMap}
        order={order}
        defaultOrder={defaultOrder}
        onSave={saveSelection}
      />
    </div>
  );
}
