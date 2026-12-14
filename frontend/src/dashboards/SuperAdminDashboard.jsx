import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  GraduationCap,
  Layers,
  Search,
  Share2,
  Users,
  Video,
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
import { Select } from '../components/ui/Input';
import { PageHeader } from '../components/ui/PageHeader';
import { ProgressBar } from '../components/ui/ProgressBar';
import { PageLoader } from '../components/ui/Skeleton';
import { StatCard } from '../components/ui/StatCard';
import { Tabs } from '../components/ui/Tabs';
import { useDashboardCards } from '../hooks/useDashboardCards';
import api from '../services/api';
import { formatDate, formatTime, getApiErrorMessage } from '../utils/formatters';
import { getActiveTimezone } from '../utils/timezone';

const SUPER_ADMIN_DASHBOARD_CARDS = [
  { id: 'courses_batches', label: 'Platform Courses & Batches', description: 'Active courses and cohort batches across the platform.', group: 'Summary Cards', defaultActive: true },
  { id: 'organizations', label: 'Organizations', description: 'Total, active, and suspended partner organizations.', group: 'Summary Cards', defaultActive: true },
  { id: 'trainers_students', label: 'Trainers & All Students', description: 'Platform trainers, students, and institution groups.', group: 'Summary Cards', defaultActive: true },
  { id: 'pending_authorizations', label: 'Pending Authorizations', description: 'Organization applications, class updates, and reallocations awaiting review.', group: 'Summary Cards', defaultActive: true },
  { id: 'student_progress', label: 'Student Progress', description: 'Overall learning progress and completion metrics.', group: 'Summary Cards', defaultActive: true },
  { id: 'attendance_tasks', label: 'Attendance', description: 'Platform attendance rate.', group: 'Summary Cards', defaultActive: true },
  { id: 'class_schedules', label: 'Class Schedules', description: 'Active live classes and upcoming scheduled sessions.', group: 'Summary Cards', defaultActive: true },
  { id: 'certificates_feedback', label: 'Certificates & Feedback', description: 'Issued certificates and average course feedback rating.', group: 'Summary Cards', defaultActive: true },
  { id: 'class_details', label: 'Class Details', description: 'Live class sessions, batch schedules, trainers, meeting links, topics, and attendance directly on the dashboard.', group: 'Detailed Sections', defaultActive: true },
  { id: 'company_chart', label: 'Learners & Batches by Organization', description: 'Customizable chart of active learners, batches, courses, enrollments, and attendance.', group: 'Detailed Sections', defaultActive: true },
  { id: 'action_queue', label: 'Action Queue', description: 'Pending approvals across organizations, classes, leaves, and reallocations.', group: 'Detailed Sections', defaultActive: true },
  { id: 'recent_organizations', label: 'Organizations List', description: 'Recent organization registrations and statuses.', group: 'Detailed Sections', defaultActive: true },
  { id: 'upcoming_schedules', label: 'Upcoming Class Schedules', description: 'Next scheduled live sessions across batches.', group: 'Detailed Sections', defaultActive: true },
];

const formatTimeRange = (startAt, endAt, startTime, endTime, durationMinutes, timeZone = getActiveTimezone()) => {
  if (startTime && endTime) {
    return `${startTime} – ${endTime}`;
  }
  if (startAt) {
    const startLabel = formatTime(startAt, timeZone);
    if (endAt) {
      const endLabel = formatTime(endAt, timeZone);
      return `${startLabel} – ${endLabel}`;
    }
    return durationMinutes ? `${startLabel} (${durationMinutes} mins)` : startLabel;
  }
  return 'Schedule TBA';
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [classTab, setClassTab] = useState('sessions');
  const [classStatusFilter, setClassStatusFilter] = useState('all');
  const [classSearch, setClassSearch] = useState('');

  const {
    activeMap,
    defaultMap,
    isActive,
    saveSelection,
    activeCount,
    totalCount,
  } = useDashboardCards('super_admin', SUPER_ADMIN_DASHBOARD_CARDS);

  const loadDashboard = async (cid = companyFilter) => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, compRes] = await Promise.all([
        api.get('/super-admin/dashboard', { params: cid ? { company_id: cid } : {} }),
        api.get('/super-admin/companies'),
      ]);
      setData(dashRes.data);
      setCompanies(compRes.data.companies || []);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get('/super-admin/dashboard', { params: companyFilter ? { company_id: companyFilter } : {} }),
      api.get('/super-admin/companies'),
    ])
      .then(([dashRes, compRes]) => {
        if (!active) return;
        setData(dashRes.data);
        setCompanies(compRes.data.companies || []);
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
  }, [companyFilter]);

  const classDetails = data?.class_details || {};
  const classSummary = classDetails.summary || {};
  const classSessions = useMemo(() => data?.class_details?.sessions || [], [data]);
  const classBatches = useMemo(() => data?.class_details?.batches || [], [data]);
  const recentClassUpdates = classDetails.recent_updates || [];

  const filteredSessions = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    return classSessions.filter((s) => {
      if (classStatusFilter === 'live') {
        const isLive = s.status === 'live' || s.meeting_status === 'active';
        if (!isLive) return false;
      } else if (classStatusFilter === 'upcoming') {
        const isUpcoming = ['scheduled', 'rescheduled'].includes(s.status) && s.meeting_status !== 'active';
        if (!isUpcoming) return false;
      } else if (classStatusFilter === 'completed') {
        if (s.status !== 'completed') return false;
      }

      if (!q) return true;
      const hay = [
        s.title,
        s.topic_label,
        s.topic_title,
        s.course?.title,
        s.course?.category?.name,
        s.batch?.name,
        s.batch?.batch_code,
        s.trainer?.name,
        s.company?.company_name,
        s.batch?.owner_company?.company_name,
        s.batch?.institution?.name,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [classSessions, classStatusFilter, classSearch]);

  const filteredBatches = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    if (!q) return classBatches;
    return classBatches.filter((b) => {
      const hay = [
        b.name,
        b.batch_code,
        b.course?.title,
        b.course?.category?.name,
        b.owner_company?.company_name,
        b.institution?.name,
        ...(b.trainers || []).map((t) => t.name),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [classBatches, classSearch]);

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

  const showKpiRow =
    isActive('courses_batches') ||
    isActive('organizations') ||
    isActive('trainers_students') ||
    isActive('pending_authorizations') ||
    isActive('student_progress') ||
    isActive('attendance_tasks') ||
    isActive('class_schedules') ||
    isActive('certificates_feedback');
  const showChartRow = isActive('company_chart') || isActive('action_queue');
  const showBottomRow = isActive('recent_organizations') || isActive('upcoming_schedules');

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Super Admin Dashboard' }]}
        title="PCS Super Admin Command Center"
        subtitle="Platform-wide analytics across Courses, Organizations, Institutions/Internships, Trainers, Batches, Schedules, and Outcomes."
        actions={
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <CustomizeCardsButton
              activeCount={activeCount}
              totalCount={totalCount}
              onClick={() => setCustomizeOpen(true)}
            />
            <div className="w-full sm:w-64">
              <Select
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
          </div>
        }
      />

      {activeCount === 0 && (
        <DisabledCardsEmptyState onOpenCustomize={() => setCustomizeOpen(true)} />
      )}

      {showKpiRow && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {isActive('courses_batches') && (
            <StatCard
              title="Platform Courses & Batches"
              value={`${stats.active_courses ?? 0} / ${stats.active_batches ?? 0}`}
              subtitle={`${stats.total_courses ?? 0} courses · ${stats.total_batches ?? 0} total batches`}
              icon={Layers}
              delay={0}
              to="/super-admin/courses"
            />
          )}
          {isActive('organizations') && (
            <StatCard
              title="Organizations"
              value={stats.total_companies ?? 0}
              subtitle={`${stats.active_vendors ?? 0} active · ${stats.suspended_vendors ?? 0} suspended`}
              icon={Building2}
              delay={0.05}
              to="/super-admin/companies"
            />
          )}
          {isActive('trainers_students') && (
            <StatCard
              title="Trainers & All Students"
              value={`${stats.total_trainers ?? 0} / ${stats.total_students ?? 0}`}
              subtitle={`${stats.institution_students ?? 0} College/Internship across ${stats.institutions_count ?? 0} groups`}
              icon={Users}
              delay={0.1}
              to="/super-admin/trainers"
            />
          )}
          {isActive('pending_authorizations') && (
            <StatCard
              title="Pending Authorizations"
              value={(stats.pending_vendor_applications ?? 0) + (stats.pending_class_updates ?? 0) + (stats.pending_reallocation_requests ?? 0)}
              subtitle={`${stats.pending_vendor_applications ?? 0} organizations · ${stats.pending_class_updates ?? 0} class updates`}
              icon={Share2}
              delay={0.15}
              to="/super-admin/class-updates"
            />
          )}
          {isActive('student_progress') && (
            <StatCard
              title="Student Progress"
              value={stats.overall_progress ?? 0}
              suffix="%"
              subtitle={`${stats.completion_rate ?? 0}% completion · ${stats.completed_students ?? 0} completed`}
              icon={BookOpen}
              to="/super-admin/students"
            />
          )}
          {isActive('attendance_tasks') && (
            <StatCard
              title="Attendance"
              value={stats.attendance_rate ?? 0}
              suffix="%"
              icon={CheckCircle2}
              to="/super-admin/reports"
            />
          )}
          {isActive('class_schedules') && (
            <StatCard
              title="Class Schedules"
              value={stats.active_classes ?? 0}
              subtitle={`${upcoming_schedules.length} upcoming sessions`}
              icon={Calendar}
              to="/super-admin/batches"
            />
          )}
          {isActive('certificates_feedback') && (
            <StatCard
              title="Certificates & Feedback"
              value={`${stats.certificates_issued ?? 0} / ${stats.feedback_submitted ?? 0}`}
              subtitle={`Avg Rating: ${stats.average_course_rating ?? 0} / 5`}
              icon={Award}
              to="/super-admin/reports"
            />
          )}
        </div>
      )}

      {isActive('class_details') && (
        <Card className="p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#EDF1FE] pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-bold text-[#11156B]">Class Details</h2>
                {(classSummary.live_now_count ?? 0) > 0 && (
                  <Badge tone="success">{classSummary.live_now_count} Live / Active</Badge>
                )}
                <Badge tone="blue">{classSummary.upcoming_count ?? upcoming_schedules.length} Scheduled</Badge>
                <Badge tone="neutral">{classSummary.completed_sessions_count ?? 0} Completed</Badge>
                <Badge tone="navy">{classSummary.active_batches_count ?? stats.active_batches ?? 0} Active Batches</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Complete class schedule, course topic, batch, assigned trainer, timing, meeting link, and attendance overview directly on the dashboard.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
              <Link to="/super-admin/class-updates" className="text-[#2638A8] hover:underline">
                Class Updates →
              </Link>
              <Link to="/super-admin/batches" className="text-[#2638A8] hover:underline">
                Manage All Batches →
              </Link>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <Tabs
              activeKey={classTab}
              onChange={setClassTab}
              tabs={[
                { key: 'sessions', label: 'Class Sessions', icon: Video, count: classSessions.length },
                { key: 'batches', label: 'Batch Class Schedules', icon: Layers, count: classBatches.length },
                { key: 'updates', label: 'Recent Class Updates', icon: ClipboardCheck, count: recentClassUpdates.length },
              ]}
            />

            {classTab !== 'updates' && (
              <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                {classTab === 'sessions' && (
                  <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-1">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'live', label: 'Live / Active' },
                      { id: 'upcoming', label: 'Upcoming' },
                      { id: 'completed', label: 'Completed' },
                    ].map((pill) => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setClassStatusFilter(pill.id)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                          classStatusFilter === pill.id
                            ? 'bg-[#2638A8] text-white'
                            : 'text-slate-600 hover:text-[#11156B]'
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="relative flex-1 sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={classSearch}
                    onChange={(e) => setClassSearch(e.target.value)}
                    placeholder="Search class, batch, trainer, course..."
                    className="w-full rounded-xl border border-[#d8dff8] bg-white py-1.5 pl-8 pr-3 text-xs text-[#171A35] placeholder:text-slate-400 focus:border-[#2638A8] focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {classTab === 'sessions' && (
            <div className="mt-4">
              {filteredSessions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E2E7FB] bg-[#F8FAFF] py-8 text-center text-xs text-slate-500">
                  No class sessions match the selected filter.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[#EDF1FE]">
                  <table className="min-w-full divide-y divide-[#EDF1FE] text-left text-xs">
                    <thead className="bg-[#F8FAFF] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Class & Topic</th>
                        <th className="px-4 py-3">Batch & Organization</th>
                        <th className="px-4 py-3">Trainer</th>
                        <th className="px-4 py-3">Date & Timing</th>
                        <th className="px-4 py-3">Platform & Meeting</th>
                        <th className="px-4 py-3">Students & Attendance</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF1FE] bg-white">
                      {filteredSessions.map((lc) => {
                        const orgLabel =
                          lc.batch?.institution?.name ||
                          lc.batch?.owner_company?.company_name ||
                          lc.company?.company_name ||
                          'PCS Platform';
                        const dayNum = lc.lesson?.day_number || lc.class_completion_update?.day_number;
                        const topicName = lc.topic_label || lc.topic_title || lc.lesson?.title || lc.title;
                        return (
                          <tr key={lc.id} className="hover:bg-[#F8FAFF]/70 transition">
                            <td className="px-4 py-3 align-top">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-[#11156B] text-sm">{lc.title}</span>
                                {dayNum && <Badge tone="blue">Day {dayNum}</Badge>}
                                {lc.is_special_class && <Badge tone="warning">Special</Badge>}
                              </div>
                              {topicName && topicName !== lc.title && (
                                <p className="mt-0.5 text-slate-600 font-medium">Topic: {topicName}</p>
                              )}
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                {lc.course?.title || 'Course TBA'}
                                {lc.course?.category?.name ? ` · ${lc.course.category.name}` : ''}
                              </p>
                            </td>
                            <td className="px-4 py-3 align-top">
                              {lc.batch ? (
                                <>
                                  <p className="font-semibold text-[#11156B]">{lc.batch.name}</p>
                                  <p className="text-[11px] text-slate-500">{lc.batch.batch_code}</p>
                                </>
                              ) : (
                                <p className="font-semibold text-slate-600">Direct Session</p>
                              )}
                              <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-500">
                                <Building2 className="h-3 w-3 text-[#4F6BED]" />
                                {orgLabel}
                              </p>
                            </td>
                            <td className="px-4 py-3 align-top">
                              <p className="font-semibold text-[#171A35]">{lc.trainer?.name || 'TBA'}</p>
                              {lc.trainer?.user_code && (
                                <p className="text-[11px] text-slate-500">{lc.trainer.user_code}</p>
                              )}
                              {lc.replacement_trainer?.name && (
                                <p className="mt-0.5 text-[11px] font-medium text-amber-700">
                                  Replacement: {lc.replacement_trainer.name}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 align-top">
                              <p className="font-semibold text-[#11156B]">{formatDate(lc.scheduled_at)}</p>
                              <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-600">
                                <Clock className="h-3 w-3 text-[#4F6BED]" />
                                {formatTimeRange(
                                  lc.scheduled_at,
                                  lc.end_time,
                                  lc.batch?.start_time,
                                  lc.batch?.end_time,
                                  lc.duration_minutes
                                )}
                              </p>
                              {lc.timezone && (
                                <p className="text-[10px] text-slate-400">{lc.timezone}</p>
                              )}
                            </td>
                            <td className="px-4 py-3 align-top">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge tone="neutral">{formatPlatformLabel(lc.platform || lc.batch?.platform)}</Badge>
                                <Badge status={lc.meeting_status || lc.status}>{lc.meeting_status || lc.status}</Badge>
                              </div>
                              {lc.meeting_url ? (
                                <a
                                  href={lc.meeting_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#2638A8] hover:underline"
                                >
                                  Open Class Link <ExternalLink className="h-3 w-3" />
                                </a>
                              ) : (
                                <p className="mt-1 text-[11px] text-slate-400">No meeting URL</p>
                              )}
                            </td>
                            <td className="px-4 py-3 align-top">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge status={lc.status}>{lc.status}</Badge>
                              </div>
                              <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-600">
                                <Users className="h-3 w-3 text-[#4F6BED]" />
                                {lc.batch?.enrolled_students_count ?? 0} enrolled
                                {lc.attendance_total_count > 0
                                  ? ` · ${lc.attendance_present_count}/${lc.attendance_total_count} present`
                                  : ''}
                              </p>
                              {lc.class_completion_update && (
                                <p className="mt-0.5 text-[11px] text-emerald-700 font-medium">
                                  Report: {lc.class_completion_update.review_status}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                              <Link
                                to={lc.batch_id ? `/super-admin/batches/${lc.batch_id}` : '/super-admin/batches'}
                                className="inline-flex items-center rounded-lg border border-[#d8dff8] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#2638A8] transition hover:border-[#2638A8] hover:bg-[#F5F7FF]"
                              >
                                Details →
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {classTab === 'batches' && (
            <div className="mt-4">
              {filteredBatches.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E2E7FB] bg-[#F8FAFF] py-8 text-center text-xs text-slate-500">
                  No batch class schedules found.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredBatches.map((batch) => {
                    const orgText =
                      batch.institution?.name ||
                      batch.participating_companies?.map((c) => c.company_name).join(', ') ||
                      batch.owner_company?.company_name ||
                      'PCS Platform';
                    return (
                      <div
                        key={batch.id}
                        className="flex flex-col justify-between rounded-xl border border-[#EDF1FE] bg-[#F8FAFF]/60 p-4 space-y-3"
                      >
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-display text-sm font-bold text-[#11156B]">{batch.name}</span>
                                <Badge tone="navy">{batch.batch_code}</Badge>
                              </div>
                              <p className="mt-0.5 text-xs font-medium text-slate-600">
                                {batch.course?.title}
                                {batch.course?.category?.name ? ` · ${batch.course.category.name}` : ''}
                              </p>
                            </div>
                            <Badge status={batch.status}>{batch.status}</Badge>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600 pt-1">
                            <p className="inline-flex items-center gap-1.5">
                              <Building2 className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                              <span className="truncate">{orgText}</span>
                            </p>
                            <p className="inline-flex items-center gap-1.5">
                              <Users className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                              <span>
                                {batch.students_count ?? 0}
                                {batch.max_capacity ? ` / ${batch.max_capacity}` : ''} students
                              </span>
                            </p>
                            <p className="inline-flex items-center gap-1.5">
                              <Calendar className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                              <span>
                                {(batch.class_days || []).length > 0 ? batch.class_days.join(', ') : (batch.schedule_summary || 'Flexible')}
                              </span>
                            </p>
                            <p className="inline-flex items-center gap-1.5">
                              <Clock className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                              <span>
                                {batch.start_time && batch.end_time
                                  ? `${batch.start_time} – ${batch.end_time}`
                                  : 'Time TBA'}{' '}
                                ({batch.timezone})
                              </span>
                            </p>
                          </div>

                          <p className="text-xs text-slate-600">
                            <span className="font-semibold text-[#11156B]">Trainers:</span>{' '}
                            {batch.trainers?.length > 0 ? batch.trainers.map((t) => t.name).join(', ') : 'Unassigned'}
                          </p>

                          {batch.next_session && (
                            <div className="rounded-lg border border-[#E2E7FB] bg-white px-3 py-2 text-xs">
                              <span className="font-semibold text-[#2638A8]">Next Class:</span>{' '}
                              <span className="font-medium text-[#11156B]">{batch.next_session.topic_label}</span> ·{' '}
                              {formatDate(batch.next_session.scheduled_at, true)}
                            </div>
                          )}

                          <ProgressBar
                            value={batch.completion_percent || 0}
                            label={`Sessions (${batch.completed_classes_count ?? 0}/${batch.planned_classes_count ?? 0})`}
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF1FE] pt-2.5 text-xs">
                          <div className="flex items-center gap-2">
                            <Badge tone="neutral">{formatPlatformLabel(batch.platform)}</Badge>
                            {batch.meeting_url && (
                              <a
                                href={batch.meeting_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-[#2638A8] hover:underline"
                              >
                                Meeting Link <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                          <Link
                            to={`/super-admin/batches/${batch.id}`}
                            className="font-semibold text-[#2638A8] hover:underline"
                          >
                            Open Batch Details →
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {classTab === 'updates' && (
            <div className="mt-4">
              {recentClassUpdates.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E2E7FB] bg-[#F8FAFF] py-8 text-center text-xs text-slate-500">
                  No daily class completion updates submitted yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {recentClassUpdates.map((upd) => (
                    <div
                      key={upd.id}
                      className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF]/60 p-4 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone="navy">{upd.batch?.name || 'Batch'}</Badge>
                          <Badge tone="blue">{upd.course?.title || 'Course'}</Badge>
                          {upd.day_number && <Badge tone="blue">Day {upd.day_number}</Badge>}
                        </div>
                        <Badge status={upd.review_status}>{upd.review_status?.replace('_', ' ')}</Badge>
                      </div>
                      <p className="text-sm font-bold text-[#11156B]">{upd.topic_covered}</p>
                      <p className="text-slate-600 line-clamp-2">{upd.class_summary}</p>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                        <span>
                          Trainer: <strong className="text-[#11156B]">{upd.trainer?.name || 'TBA'}</strong> ·{' '}
                          {formatDate(upd.class_date)}
                          {upd.actual_start_time || upd.actual_end_time
                            ? ` (${upd.actual_start_time || '—'} - ${upd.actual_end_time || '—'})`
                            : ''}
                        </span>
                        <Link to="/super-admin/class-updates" className="font-semibold text-[#2638A8] hover:underline">
                          Review →
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {showChartRow && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
          {isActive('company_chart') && (
            <DashboardChartCard
              storageKey="learnsphere_chart_super_admin_org"
              title="Learners & Batches by Organization"
              subtitle="Active learners, batches, and completions across organizations"
              linkTo="/super-admin/reports"
              linkLabel="Full Reports →"
              cardTo="/super-admin/reports"
              className={isActive('action_queue') ? 'lg:col-span-2' : 'lg:col-span-3'}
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
          )}

          {isActive('action_queue') && (
            <Card
              to="/super-admin/class-updates"
              className={`min-w-0 p-6 flex flex-col justify-between ${isActive('company_chart') ? '' : 'lg:col-span-3'}`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-[#11156B]">Action Queue</h2>
                  <CheckCircle2 className="h-5 w-5 text-[#4F6BED]" />
                </div>
                <p className="mt-1 text-xs text-slate-500">Approvals required across Organizations, Daily Classes, Leaves & Reallocations</p>
                <div className="mt-5 space-y-3">
                  {[
                    { label: 'Organization Applications', val: stats.pending_vendor_applications || 0, tone: 'warning', to: '/super-admin/companies' },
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
          )}
        </div>
      )}

      {showBottomRow && (
        <div
          className={`grid grid-cols-1 ${
            isActive('recent_organizations') && isActive('upcoming_schedules') ? 'lg:grid-cols-2' : ''
          } gap-6`}
        >
          {isActive('recent_organizations') && (
            <Card to="/super-admin/companies" className="p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-[#11156B]">Organizations</h2>
                <Link to="/super-admin/companies" className="text-xs font-semibold text-[#2638A8] hover:underline">
                  View All →
                </Link>
              </div>
              {recent_registrations.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No organization registrations yet.</p>
              ) : (
                <div className="space-y-3">
                  {recent_registrations.map((comp) => (
                    <Link
                      key={comp.id}
                      to="/super-admin/companies"
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EDF1FE] p-3.5 transition hover:border-[#4F6BED] hover:bg-[#F8FAFF]"
                    >
                      <div>
                        <p className="text-sm font-bold text-[#11156B]">{comp.company_name}</p>
                        <p className="text-xs text-slate-500">
                          {comp.vendor_code} · {comp.contact_person} · {comp.company_email}
                        </p>
                      </div>
                      <Badge status={comp.status}>{comp.status}</Badge>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          )}

          {isActive('upcoming_schedules') && (
            <Card to="/super-admin/batches" className="p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-[#11156B]">Upcoming Class Schedules</h2>
                <Link to="/super-admin/batches" className="text-xs font-semibold text-[#2638A8] hover:underline">
                  All Batches →
                </Link>
              </div>
              {upcoming_schedules.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No upcoming live class sessions scheduled.</p>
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
          )}
        </div>
      )}

      <CustomizeCardsModal
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        cards={SUPER_ADMIN_DASHBOARD_CARDS}
        activeMap={activeMap}
        defaultMap={defaultMap}
        onSave={saveSelection}
      />
    </div>
  );
}
