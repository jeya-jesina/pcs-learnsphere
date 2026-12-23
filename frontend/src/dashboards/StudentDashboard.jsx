import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Compass,
  Layers,
  PlayCircle,
  Sparkles,
  TrendingUp,
  UserCheck,
  Video,
} from 'lucide-react';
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
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { PageHeader } from '../components/ui/PageHeader';
import { ProgressBar } from '../components/ui/ProgressBar';
import { PageLoader } from '../components/ui/Skeleton';
import { StatCard } from '../components/ui/StatCard';
import { useAuth } from '../hooks/useAuth';
import { useDashboardCards } from '../hooks/useDashboardCards';
import api from '../services/api';
import { formatDate, showApiErrorToast } from '../utils/formatters';
import { getNextSixUpcomingClasses } from '../utils/liveClasses';

const STUDENT_DASHBOARD_CARDS = [
  { id: 'welcome_hero', label: 'Welcome & Quick Resume', description: 'Personalized welcome banner and quick resume button.', group: 'Highlights & Profile', defaultActive: true },
  { id: 'profile_snapshot', label: 'Student Profile', description: 'Organization, role, and overall completion summary.', group: 'Highlights & Profile', defaultActive: true },
  { id: 'continue_learning', label: 'Continue Learning Spotlight', description: 'Curriculum progress spotlight for your active course.', group: 'Highlights & Profile', defaultActive: true },
  { id: 'my_batches_courses', label: 'My Batches & Courses', description: 'Enrolled batches and completed course count.', group: 'Summary Cards', defaultActive: true },
  { id: 'progress_attendance', label: 'Progress & Attendance', description: 'Average completion progress and attendance rate.', group: 'Summary Cards', defaultActive: true },
  { id: 'tasks_live_classes', label: 'Tasks & Live Classes', description: 'Pending tasks and upcoming live sessions.', group: 'Summary Cards', defaultActive: true },
  { id: 'earned_certificates', label: 'Earned Certificates', description: 'Verified QR credentials issued to you.', group: 'Summary Cards', defaultActive: true },
  { id: 'batch_courses', label: 'My Batch Courses & Modules', description: 'Cards for courses and modules in your assigned batch.', group: 'Learning & Schedule', defaultActive: true },
  { id: 'learning_progress_chart', label: 'Course Progress & Learning Chart', description: 'Customizable chart of your course progress, attendance, and completion split.', group: 'Learning & Schedule', defaultActive: true },
  { id: 'recent_lessons', label: 'Recently Accessed Lessons', description: 'Your recent lesson history.', group: 'Learning & Schedule', defaultActive: true },
  { id: 'upcoming_deadlines', label: 'Upcoming Deadlines', description: 'Pending assignments and due dates.', group: 'Learning & Schedule', defaultActive: true },
  { id: 'upcoming_live_classes', label: 'Upcoming Live Classes', description: 'Live class sessions scheduled ahead.', group: 'Learning & Schedule', defaultActive: true },
  { id: 'announcements', label: 'Announcements & Alerts', description: 'Latest platform notifications and updates.', group: 'Learning & Schedule', defaultActive: true },
  { id: 'latest_certificate', label: 'Latest Certificate', description: 'Most recently issued verified certificate.', group: 'Learning & Schedule', defaultActive: true },
];

export function StudentDashboard() {
  const { user } = useAuth();
  const mountedRef = useRef(true);
  const [data, setData] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [reallocationItems, setReallocationItems] = useState([]);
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
    isActive,
    saveSelection,
    activeCount,
  } = useDashboardCards('student', STUDENT_DASHBOARD_CARDS);

  const loadDashboard = useCallback(async () => {
    setError(null);
    if (loadedKey === null) {
      setLoading(true);
    }
    try {
      const dashRes = await api.get('/student/dashboard', { params: dateParams });
      if (!mountedRef.current) return;
      setData(dashRes.data);
      setLoadedKey(currentParamsKey);
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = showApiErrorToast(err);
      setError(msg);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [currentParamsKey, dateParams, loadedKey]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    api
      .get('/notifications')
      .then((notifRes) => {
        if (!active) return;
        setNotifications((notifRes.data.notifications || []).slice(0, 4));
      })
      .catch(() => {
        // Supplemental notifications failure should not block student dashboard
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
        // Supplemental reallocation list failure should not block student dashboard
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    api
      .get('/student/dashboard', { params: dateParams })
      .then((dashRes) => {
        if (!active) return;
        setData(dashRes.data);
        setError(null);
        setLoadedKey(currentParamsKey);
      })
      .catch((err) => {
        if (!active) return;
        const msg = showApiErrorToast(err);
        setError(msg);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentParamsKey, dateParams]);

  if (loading) return <PageLoader />;
  if (error || !data) return <ErrorState message={error} onRetry={loadDashboard} />;

  const {
    stats = {},
    continue_learning,
    enrollments = [],
    courses = [],
    upcoming_classes: rawUpcomingClasses = [],
    pending_assignments = [],
    certificates = [],
    recent_lessons = [],
    course_progress_chart = [],
    pie_charts = {},
  } = data;
  const upcoming_classes = getNextSixUpcomingClasses(rawUpcomingClasses);

  const displayCourses = courses.length > 0
    ? courses
    : enrollments.map((en) => ({
        id: en.course_id,
        title: en.course?.title,
        module_names: en.course?.title,
        description: en.course?.description,
        category: en.course?.category,
        modules_count: 1,
        lessons_count: 0,
        duration_days: 0,
        progress_percent: en.progress_percent,
        status: en.status,
      }));
  const primaryCourse = displayCourses[0] || null;

  const primaryDestination = primaryCourse
    ? `/student/courses/${primaryCourse.id}?mode=learn`
    : continue_learning
      ? `/student/courses/${continue_learning.course_id}?mode=learn`
      : '/student/batches';

  const showHeroRow = isActive('welcome_hero') || isActive('profile_snapshot');
  const showKpiRow =
    isActive('my_batches_courses') ||
    isActive('progress_attendance') ||
    isActive('tasks_live_classes') ||
    isActive('earned_certificates');
  const showChartsRow = isActive('learning_progress_chart');
  const showLeftCol =
    isActive('batch_courses') ||
    isActive('recent_lessons');
  const showRightCol =
    isActive('upcoming_deadlines') ||
    isActive('upcoming_live_classes') ||
    isActive('announcements') ||
    (isActive('latest_certificate') && certificates.length > 0);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Student Dashboard' }]}
        title="Student Workspace"
        subtitle="Track your active courses, upcoming live classes, assignments, and verified certificates."
        actions={
          <DashboardCommandToggles
            idPrefix="student-dashboard"
            customizeOpen={customizeOpen}
            onToggleCustomize={() => setCustomizeOpen((prev) => !prev)}
            showFilters={showFilters}
            onToggleFilters={() => setShowFilters((prev) => !prev)}
            hasActiveFilters={hasActiveFilters}
          />
        }
      />

      <DashboardCollapsibleSection open={customizeOpen} panelKey="student-customize-panel">
        <CustomizeCardsPanel
          cards={STUDENT_DASHBOARD_CARDS}
          activeMap={activeMap}
          defaultMap={defaultMap}
          order={order}
          defaultOrder={defaultOrder}
          onSave={saveSelection}
          onClose={() => setCustomizeOpen(false)}
        />
      </DashboardCollapsibleSection>

      <DashboardCollapsibleSection open={showFilters} panelKey="student-filter-panel">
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

      {reallocationItems.length > 0 && (
        <ContinuationSchedulePanel
          items={reallocationItems}
          role="student"
          showBatchLink
          basePath="/student"
          title="My Catch-up Class & Reallocation Updates"
        />
      )}

      {/* Personalized Welcome + Profile Snapshot */}
      {showHeroRow && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {isActive('welcome_hero') && (
            <Card
              to={primaryDestination}
              className={`${
                isActive('profile_snapshot') ? 'lg:col-span-8' : 'lg:col-span-12'
              } p-6 sm:p-7 border-[#D8E1FB] bg-gradient-to-br from-[#11156B] via-[#1E2E8E] to-[#2638A8] text-white`}
            >
              <div className="flex flex-col justify-between h-full gap-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#E9EDFF]">
                      <Sparkles className="h-3.5 w-3.5" />
                      {user?.company?.company_name || 'PCS LearnSphere'}
                    </span>
                    <h2 className="mt-3 font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                      Welcome back, {user?.name}
                    </h2>
                    <p className="mt-1.5 max-w-xl text-sm text-[#E9EDFF]/90 leading-relaxed">
                      {pending_assignments.length > 0
                        ? `You have ${pending_assignments.length} pending task(s) and ${upcoming_classes.length} upcoming live session(s). Pick up right where you left off.`
                        : 'Track your active courses, review recent lessons, and earn verified PCS credentials.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {primaryCourse ? (
                    <Link to={`/student/courses/${primaryCourse.id}?mode=learn`}>
                      <Button variant="secondary" className="bg-white !text-[#11156B] hover:bg-[#E9EDFF]">
                        <PlayCircle className="h-4 w-4" />
                        Resume: {(primaryCourse.module_names || primaryCourse.title || '').slice(0, 28)}
                        {(primaryCourse.module_names || primaryCourse.title || '').length > 28 ? '…' : ''}
                      </Button>
                    </Link>
                  ) : continue_learning ? (
                    <Link to={`/student/courses/${continue_learning.course_id}?mode=learn`}>
                      <Button variant="secondary" className="bg-white !text-[#11156B] hover:bg-[#E9EDFF]">
                        <PlayCircle className="h-4 w-4" />
                        Resume: {continue_learning.course?.title?.slice(0, 28)}
                        {continue_learning.course?.title?.length > 28 ? '…' : ''}
                      </Button>
                    </Link>
                  ) : (
                    <Link to="/student/batches">
                      <Button variant="secondary" className="bg-white !text-[#11156B] hover:bg-[#E9EDFF]">
                        <Compass className="h-4 w-4" />
                        View Assigned Batches
                      </Button>
                    </Link>
                  )}
                  <Link to="/student/assessments">
                    <Button variant="ghost" className="border border-white/25 text-white hover:bg-white/10">
                      View Tasks
                    </Button>
                  </Link>
                </div>
              </div>
            </Card>
          )}

          {/* Student Profile Information Card */}
          {isActive('profile_snapshot') && (
            <Card
              to="/profile"
              className={`${isActive('welcome_hero') ? 'lg:col-span-4' : 'lg:col-span-12'} p-6 flex flex-col justify-between`}
            >
              <div>
                <div className="flex items-center gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#EEF2FF] font-display text-base font-extrabold text-[#11156B]">
                    {user?.name?.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-base font-bold text-[#11156B]">{user?.name}</h2>
                    <p className="truncate text-xs text-slate-500">{user?.email}</p>
                  </div>
                </div>
                <div className="mt-4 space-y-2 rounded-xl bg-[#F6F8FC] p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Organization</span>
                    <span className="font-semibold text-[#11156B] truncate">{user?.company?.company_name}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Role</span>
                    <span className="font-semibold text-[#2638A8]">{user?.job_title || user?.role_display_name}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Overall Completion</span>
                    <span className="font-bold text-[#11156B]">{stats.average_progress ?? 0}%</span>
                  </div>
                </div>
              </div>
              <Link to="/profile" className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E2E7FB] py-2 text-xs font-semibold text-[#2638A8] transition hover:bg-[#F6F8FC]">
                <UserCheck className="h-3.5 w-3.5" />
                Manage Student Profile
              </Link>
            </Card>
          )}
        </div>
      )}

      {/* KPI Metrics */}
      {showKpiRow && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {isActive('my_batches_courses') && (
            <StatCard
              title="My Batches & Courses"
              value={(stats.my_batches ?? 0) || (stats.enrolled_courses ?? 0)}
              subtitle={`${stats.enrolled_courses ?? 0} course(s) · ${stats.completed_courses ?? 0} completed`}
              icon={BookOpen}
              to="/student/batches"
            />
          )}
          {isActive('progress_attendance') && (
            <StatCard
              title="Progress & Attendance"
              value={stats.average_progress ?? 0}
              suffix="%"
              subtitle={`Attendance: ${stats.attendance_rate ?? 0}% · ${stats.notes_count ?? 0} notes`}
              icon={TrendingUp}
              to="/student/courses"
            />
          )}
          {isActive('tasks_live_classes') && (
            <StatCard
              title="Tasks & Live Classes"
              value={stats.pending_assignments ?? 0}
              subtitle={`${stats.upcoming_classes ?? 0} live class(es) ahead`}
              icon={ClipboardList}
              to="/student/assessments"
            />
          )}
          {isActive('earned_certificates') && (
            <StatCard
              title="Earned Certificates"
              value={stats.certificates_count ?? 0}
              subtitle="Verified QR credentials"
              icon={Award}
              to="/student/certificates"
            />
          )}
        </div>
      )}

      {/* Continue Learning Spotlight */}
      {isActive('continue_learning') && (primaryCourse || continue_learning) && (
        <Card
          to={`/student/courses/${primaryCourse?.id || continue_learning.course_id}`}
          className="p-6 border-[#C7D2FE]"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-2 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="blue">Continue Learning</Badge>
                {primaryCourse?.category?.name && (
                  <Badge tone="navy">{primaryCourse.category.name}</Badge>
                )}
                <span className="text-xs text-slate-500">
                  {primaryCourse
                    ? `${primaryCourse.modules_count || 1} ${(primaryCourse.modules_count || 1) === 1 ? 'Module' : 'Modules'} · ${primaryCourse.duration_days || 0} Days`
                    : `${continue_learning.course?.category?.name || ''} · ${continue_learning.course?.duration || ''}`}
                </span>
              </div>
              <h2 className="font-display text-xl font-extrabold text-[#11156B]">
                {primaryCourse?.module_names || primaryCourse?.title || continue_learning.course?.title}
              </h2>
              <p className="text-xs text-slate-500">
                {primaryCourse?.description || `Instructor: ${continue_learning?.course?.instructor?.name || ''}`}
              </p>
              <div className="max-w-lg pt-1">
                <ProgressBar
                  value={primaryCourse?.progress_percent ?? continue_learning?.progress_percent ?? 0}
                  label="Course Curriculum Progress"
                />
              </div>
            </div>
            <Link
              to={`/student/courses/${primaryCourse?.id || continue_learning.course_id}`}
              className="shrink-0"
            >
              <Button size="lg" className="w-full md:w-auto">
                <PlayCircle className="h-5 w-5" />
                Curriculum & Daily Plan
              </Button>
            </Link>
          </div>
        </Card>
      )}

      {showChartsRow && (
        <DashboardChartCard
          storageKey="learnsphere_chart_student_progress"
          title="Course Progress & Learning Overview"
          subtitle="Completion progress across your courses, attendance, and learning status"
          linkTo="/student/courses"
          linkLabel="My Courses →"
          cardTo="/student/courses"
          heightClass="h-60"
          datasets={[
            {
              key: 'course_progress',
              label: 'Course Progress %',
              data: course_progress_chart,
              domain: [0, 100],
              emptyMessage: 'No enrolled course progress recorded yet.',
              series: [{ dataKey: 'progress', name: 'Progress %', color: '#2638A8' }],
            },
            {
              key: 'attendance',
              label: 'Attendance',
              data: pie_charts.attendance || [],
              emptyMessage: 'No attendance records recorded yet.',
              series: [{ dataKey: 'value', name: 'Records', color: '#10B981' }],
            },
            {
              key: 'courses',
              label: 'Course Status',
              data: pie_charts.courses || [],
              emptyMessage: 'No course status data recorded yet.',
              series: [{ dataKey: 'value', name: 'Courses', color: '#4F6BED' }],
            },
          ]}
        />
      )}

      {/* Main Content Grid: Enrolled Courses + Activity Sidebar */}
      {(showLeftCol || showRightCol) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 8 Cols: Enrolled Courses & Recommended Courses */}
          {showLeftCol && (
            <div className={`${showRightCol ? 'lg:col-span-8' : 'lg:col-span-12'} space-y-6`}>
              {isActive('batch_courses') && (
                <Card to="/student/courses" className="p-6">
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <h2 className="font-display text-lg font-bold text-[#11156B]">My Batch Courses & Modules</h2>
                      <p className="text-xs text-slate-500">All courses and modules included in your assigned batch curriculum</p>
                    </div>
                    <Link to="/student/courses" className="text-xs font-semibold text-[#2638A8] hover:underline">
                      View All →
                    </Link>
                  </div>
                  {displayCourses.length === 0 ? (
                    <EmptyState
                      title="No batch courses assigned yet"
                      description="Once Super Admin allocates you to a Batch, your scheduled sessions, lessons, and tasks will appear here."
                      action={
                        <Link to="/student/batches">
                          <Button size="sm">View My Batches</Button>
                        </Link>
                      }
                    />
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {displayCourses.map((course) => {
                        const displayTitle = course.module_names || course.title;
                        const modsCount = Number(course.modules_count || 1);
                        const lessonsCount = Number(course.lessons_count || 0);
                        const durationDays = Number(course.duration_days ?? course.total_days ?? 0);
                        return (
                          <Card key={course.id} hover to={`/student/courses/${course.id}`} className="overflow-hidden flex flex-col justify-between">
                            <div>
                              <div className="h-32 bg-gradient-to-br from-[#11156B] via-[#2638A8] to-[#4F6BED] p-4 flex flex-col justify-between text-white">
                                <div className="flex items-center justify-between gap-2">
                                  <Badge tone="blue">{course.category?.name || 'Course'}</Badge>
                                  <Badge status={course.status || 'active'}>{course.status || 'active'}</Badge>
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
                                    {modsCount} {modsCount === 1 ? 'Module' : 'Modules'}
                                    {lessonsCount > 0 ? ` · ${lessonsCount} Lessons` : ''}
                                  </span>
                                  <span className="font-semibold text-[#11156B]">
                                    {durationDays} {durationDays === 1 ? 'Day' : 'Days'}
                                  </span>
                                </div>
                                <ProgressBar value={course.progress_percent || 0} size="sm" />
                              </div>
                            </div>
                            <div className="border-t border-[#EDF1FE] p-3.5 bg-[#F8FAFF]">
                              <Link to={`/student/courses/${course.id}`} className="block">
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
                  )}
                </Card>
              )}

              {/* Recently Accessed Lessons */}
              {isActive('recent_lessons') && (
                <Card to="/student/courses" className="p-5">
                  <div className="mb-3.5 flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-[#11156B]">Recently Accessed Lessons</h2>
                    <Clock className="h-4 w-4 text-[#4F6BED]" />
                  </div>
                  {recent_lessons.length === 0 ? (
                    <p className="py-4 text-xs text-slate-500">Complete your first lesson to see your learning history here.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {recent_lessons.map((item) => (
                        <Link
                          key={item.id}
                          to={`/student/courses/${item.course_id}`}
                          className="flex items-start justify-between gap-2 rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3 transition hover:border-[#4F6BED]"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-[#11156B]">{item.lesson?.title}</p>
                            <p className="truncate text-[11px] text-slate-500">
                              {item.lesson?.course?.title} · {item.lesson?.duration_minutes}m
                            </p>
                          </div>
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                        </Link>
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </div>
          )}

          {/* Right 4 Cols: Deadlines, Live Classes, Announcements, Certificates */}
          {showRightCol && (
            <div className={`${showLeftCol ? 'lg:col-span-4' : 'lg:col-span-12'} space-y-6`}>
              {isActive('upcoming_deadlines') && (
                <Card to="/student/assessments" className="p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-[#11156B]">Upcoming Deadlines</h2>
                    <Link to="/student/assessments" className="text-xs font-semibold text-[#2638A8] hover:underline">
                      Submit →
                    </Link>
                  </div>
                  {pending_assignments.length === 0 ? (
                    <p className="text-xs text-slate-500 py-2">All tasks are submitted!</p>
                  ) : (
                    <div className="space-y-2.5">
                      {pending_assignments.map((a) => (
                        <Link
                          key={a.id}
                          to="/student/assessments"
                          className="block rounded-xl border border-[#EDF1FE] p-3 transition hover:bg-[#F8FAFF]"
                        >
                          <p className="text-xs font-bold text-[#11156B]">{a.title}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500">{a.course?.title}</p>
                          <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                            <Calendar className="h-3 w-3" />
                            Due {formatDate(a.due_date)}
                          </p>
                        </Link>
                      ))}
                    </div>
                  )}
                </Card>
              )}

              {isActive('upcoming_live_classes') && (
                <Card to="/student/live-classes" className="p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-[#11156B]">Upcoming Live Classes</h2>
                    <Link to="/student/live-classes" className="text-xs font-semibold text-[#2638A8] hover:underline">
                      Schedule →
                    </Link>
                  </div>
                  {upcoming_classes.length === 0 ? (
                    <p className="text-xs text-slate-500 py-2">No live classes scheduled right now.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {upcoming_classes.map((cls) => (
                        <Link
                          key={cls.id}
                          to="/student/live-classes"
                          className="block rounded-xl border border-[#EDF1FE] p-3 transition hover:border-[#4F6BED] hover:bg-[#F8FAFF]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-[#11156B] truncate">
                              {cls.current_topic_title || cls.title}
                            </p>
                            {cls.current_day_number && (
                              <Badge tone="purple" className="shrink-0">Day {cls.current_day_number}</Badge>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {cls.category_name || cls.course?.title}
                            {cls.current_module_title && cls.current_module_title !== (cls.category_name || cls.course?.title)
                              ? ` · ${cls.current_module_title}`
                              : ''}
                          </p>
                          {(cls.replacement_trainer?.name || cls.trainer?.name) && (
                            <p className="mt-0.5 text-[11px] text-slate-600">
                              Trainer: {(cls.replacement_trainer || cls.trainer).name}
                              {(cls.replacement_trainer || cls.trainer).user_code
                                ? ` (${(cls.replacement_trainer || cls.trainer).user_code})`
                                : ''}
                            </p>
                          )}
                          <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#2638A8]">
                            <Video className="h-3.5 w-3.5" />
                            {formatDate(cls.scheduled_at, true, cls.timezone || 'Asia/Kolkata')}
                          </p>
                        </Link>
                      ))}
                    </div>
                  )}
                </Card>
              )}

              {isActive('announcements') && (
                <Card to="/student/batches" className="p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-[#11156B]">Announcements & Alerts</h2>
                    <Bell className="h-4 w-4 text-[#4F6BED]" />
                  </div>
                  {notifications.length === 0 ? (
                    <p className="text-xs text-slate-500 py-2">No recent announcements.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {notifications.map((n) => (
                        <Link
                          key={n.id}
                          to={n.action_url?.startsWith('/student/') || n.action_url === '/profile' ? n.action_url : '/student/batches'}
                          onClick={() => {
                            if (!n.is_read) {
                              api.patch(`/notifications/${n.id}/read`).catch(() => {});
                              setNotifications((prev) => prev.map((item) => (item.id === n.id ? { ...item, is_read: true } : item)));
                            }
                          }}
                          className="block rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3 transition hover:border-[#4F6BED]"
                        >
                          <p className="text-xs font-bold text-[#11156B]">{n.title}</p>
                          <p className="mt-0.5 text-[11px] text-slate-600">{n.message}</p>
                        </Link>
                      ))}
                    </div>
                  )}
                </Card>
              )}

              {isActive('latest_certificate') && certificates.length > 0 && (
                <Card to="/student/certificates" className="p-5 bg-[#F8FAFF]">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-[#11156B]">Latest Certificate</h2>
                    <Link to="/student/certificates" className="text-xs font-semibold text-[#2638A8] hover:underline">
                      View All →
                    </Link>
                  </div>
                  <p className="mt-2 text-xs font-bold text-[#2638A8]">{certificates[0].course?.title}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500">{certificates[0].certificate_number}</p>
                </Card>
              )}
            </div>
          )}
        </div>
      )}

      </div>
    </div>
  );
}
