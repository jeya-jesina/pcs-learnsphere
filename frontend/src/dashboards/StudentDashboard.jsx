import { useEffect, useState } from 'react';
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
import toast from 'react-hot-toast';
import { Badge } from '../components/ui/Badge';
import { Breadcrumbs } from '../components/ui/Breadcrumbs';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { ProgressBar } from '../components/ui/ProgressBar';
import { PageLoader } from '../components/ui/Skeleton';
import { StatCard } from '../components/ui/StatCard';
import { useAuth } from '../hooks/useAuth';
import api from '../services/api';
import { formatDate, getApiErrorMessage } from '../utils/formatters';

export function StudentDashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [recommended, setRecommended] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, catalogRes, notifRes] = await Promise.all([
        api.get('/student/dashboard'),
        api.get('/courses', { params: { catalog: 1 } }),
        api.get('/notifications'),
      ]);
      setData(dashRes.data);
      const unEnrolled = (catalogRes.data.courses || []).filter((c) => !c.is_enrolled).slice(0, 3);
      setRecommended(unEnrolled);
      setNotifications((notifRes.data.notifications || []).slice(0, 4));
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
      api.get('/student/dashboard'),
      api.get('/courses', { params: { catalog: 1 } }),
      api.get('/notifications'),
    ])
      .then(([dashRes, catalogRes, notifRes]) => {
        if (!active) return;
        setData(dashRes.data);
        setRecommended((catalogRes.data.courses || []).filter((c) => !c.is_enrolled).slice(0, 3));
        setNotifications((notifRes.data.notifications || []).slice(0, 4));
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
  }, []);

  if (loading) return <PageLoader />;
  if (error || !data) return <ErrorState message={error} onRetry={loadDashboard} />;

  const {
    stats = {},
    continue_learning,
    enrollments = [],
    category_groups = [],
    upcoming_classes = [],
    pending_assignments = [],
    certificates = [],
    recent_quiz_attempts = [],
    recent_lessons = [],
  } = data;

  return (
    <div className="space-y-6">
      <Breadcrumbs items={[{ label: 'Student Dashboard' }]} />

      {/* Personalized Welcome + Profile Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-8 p-6 sm:p-7 border-[#D8E1FB] bg-gradient-to-br from-[#11156B] via-[#1E2E8E] to-[#2638A8] text-white">
          <div className="flex flex-col justify-between h-full gap-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#E9EDFF]">
                  <Sparkles className="h-3.5 w-3.5" />
                  {user?.company?.company_name || 'PCS LearnSphere'}
                </span>
                <h1 className="mt-3 font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                  Welcome back, {user?.name}
                </h1>
                <p className="mt-1.5 max-w-xl text-sm text-[#E9EDFF]/90 leading-relaxed">
                  {pending_assignments.length > 0
                    ? `You have ${pending_assignments.length} pending assignment(s) and ${upcoming_classes.length} upcoming live session(s). Pick up right where you left off.`
                    : 'Track your active courses, review recent lessons, and earn verified PCS credentials.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {category_groups.length > 0 ? (
                <Link to={`/student/categories/${category_groups[0].id}?mode=learn`}>
                  <Button className="bg-white text-[#11156B] hover:bg-[#E9EDFF]">
                    <PlayCircle className="h-4 w-4" />
                    Resume: {category_groups[0].name}
                  </Button>
                </Link>
              ) : continue_learning ? (
                <Link to={continue_learning.course?.category_id ? `/student/categories/${continue_learning.course.category_id}?mode=learn` : `/student/courses/${continue_learning.course_id}`}>
                  <Button className="bg-white text-[#11156B] hover:bg-[#E9EDFF]">
                    <PlayCircle className="h-4 w-4" />
                    Resume: {continue_learning.course?.title?.slice(0, 28)}
                    {continue_learning.course?.title?.length > 28 ? '…' : ''}
                  </Button>
                </Link>
              ) : (
                <Link to="/student/batches">
                  <Button className="bg-white text-[#11156B] hover:bg-[#E9EDFF]">
                    <Compass className="h-4 w-4" />
                    View Assigned Batches
                  </Button>
                </Link>
              )}
              <Link to="/student/assessments">
                <Button variant="ghost" className="border border-white/25 text-white hover:bg-white/10">
                  View Assignments & Quizzes
                </Button>
              </Link>
            </div>
          </div>
        </Card>

        {/* Student Profile Information Card */}
        <Card className="lg:col-span-4 p-6 flex flex-col justify-between">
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
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title="My Batches & Courses"
          value={(stats.my_batches ?? 0) || (stats.enrolled_courses ?? 0)}
          subtitle={`${stats.enrolled_courses ?? 0} course(s) · ${stats.completed_courses ?? 0} completed`}
          icon={BookOpen}
        />
        <StatCard
          title="Progress & Attendance"
          value={stats.average_progress ?? 0}
          suffix="%"
          subtitle={`Attendance: ${stats.attendance_rate ?? 0}% · ${stats.notes_count ?? 0} notes`}
          icon={TrendingUp}
        />
        <StatCard
          title="Tasks & Live Classes"
          value={stats.pending_assignments ?? 0}
          subtitle={`${stats.upcoming_classes ?? 0} live class(es) ahead`}
          icon={ClipboardList}
        />
        <StatCard
          title="Earned Certificates"
          value={stats.certificates_count ?? 0}
          subtitle="Verified QR credentials"
          icon={Award}
        />
      </div>

          {/* Continue Learning Spotlight */}
      {(category_groups.length > 0 || continue_learning) && (
        <Card className="p-6 border-[#C7D2FE]">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-2 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="blue">Continue Learning</Badge>
                <span className="text-xs text-slate-500">
                  {category_groups[0]
                    ? `${category_groups[0].courses_count} Courses · ${category_groups[0].total_duration_days} Days`
                    : `${continue_learning.course?.category?.name} · ${continue_learning.course?.duration}`}
                </span>
              </div>
              <h2 className="font-display text-xl font-extrabold text-[#11156B]">
                {category_groups[0]?.name || continue_learning.course?.title}
              </h2>
              <p className="text-xs text-slate-500">
                {category_groups[0]
                  ? `Courses: ${category_groups[0].course_names}`
                  : `Instructor: ${continue_learning.course?.instructor?.name || ''}`}
              </p>
              <div className="max-w-lg pt-1">
                <ProgressBar
                  value={category_groups[0]?.progress_percent ?? continue_learning?.progress_percent ?? 0}
                  label="Category Curriculum Progress"
                />
              </div>
            </div>
            <Link
              to={
                category_groups[0]
                  ? `/student/categories/${category_groups[0].id}`
                  : `/student/courses/${continue_learning.course_id}`
              }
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

      {/* Main Content Grid: Enrolled Courses + Activity Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 8 Cols: Enrolled Courses & Recommended Courses */}
        <div className="lg:col-span-8 space-y-6">
          <Card className="p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-[#11156B]">My Batch Categories & Courses</h2>
                <p className="text-xs text-slate-500">All courses included in your assigned batch curriculum</p>
              </div>
              <Link to="/student/courses" className="text-xs font-semibold text-[#2638A8] hover:underline">
                View All →
              </Link>
            </div>
            {category_groups.length === 0 && enrollments.length === 0 ? (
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
                {(category_groups.length > 0 ? category_groups : enrollments.map((en) => ({
                  id: en.course?.category_id || en.course_id,
                  name: en.course?.category?.name || 'Course',
                  description: en.course?.description,
                  course_names: en.course?.title,
                  courses_count: 1,
                  total_lessons: 0,
                  total_duration_days: 0,
                  progress_percent: en.progress_percent,
                  status: en.status,
                  is_fallback_course: !en.course?.category_id,
                  course_id: en.course_id,
                }))).map((group) => (
                  <Card key={group.id} hover className="overflow-hidden flex flex-col justify-between">
                    <div>
                      <div className="h-32 bg-gradient-to-br from-[#11156B] via-[#2638A8] to-[#4F6BED] p-4 flex flex-col justify-between text-white">
                        <div className="flex items-center justify-between gap-2">
                          <Badge tone="blue">{group.name}</Badge>
                          <Badge status={group.status || 'active'}>{group.status || 'active'}</Badge>
                        </div>
                        <h3 className="font-display text-base font-extrabold line-clamp-2" title={group.course_names}>
                          {group.course_names}
                        </h3>
                      </div>
                      <div className="p-4 space-y-2 text-xs">
                        <p className="text-slate-600 line-clamp-2">
                          {group.description || `Includes ${group.course_names}.`}
                        </p>
                        <div className="flex items-center justify-between text-slate-500">
                          <span>
                            {group.courses_count} {group.courses_count === 1 ? 'Course' : 'Courses'}
                            {group.total_lessons > 0 ? ` · ${group.total_lessons} Lessons` : ''}
                          </span>
                          <span className="font-semibold text-[#11156B]">
                            {group.total_duration_days} {group.total_duration_days === 1 ? 'Day' : 'Days'}
                          </span>
                        </div>
                        <ProgressBar value={group.progress_percent || 0} size="sm" />
                      </div>
                    </div>
                    <div className="border-t border-[#EDF1FE] p-3.5 bg-[#F8FAFF]">
                      <Link to={group.is_fallback_course ? `/student/courses/${group.course_id}` : `/student/categories/${group.id}`} className="block">
                        <Button size="sm" variant="primary" className="w-full">
                          <Layers className="h-3.5 w-3.5" />
                          Curriculum & Daily Plan
                        </Button>
                      </Link>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </Card>

          {/* Recently Accessed Lessons & Learning Activity */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card className="p-5">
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

            <Card className="p-5">
              <div className="mb-3.5 flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-[#11156B]">Quiz & Assessment Activity</h2>
                <TrendingUp className="h-4 w-4 text-[#4F6BED]" />
              </div>
              {recent_quiz_attempts.length === 0 ? (
                <p className="py-4 text-xs text-slate-500">No quiz attempts recorded yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {recent_quiz_attempts.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#11156B]">{att.quiz?.title}</p>
                        <p className="text-[11px] text-slate-500">
                          Score: {att.score ?? 0}/{att.total_points ?? 0} ({att.percentage ?? 0}%)
                        </p>
                      </div>
                      <Badge status={att.passed ? 'approved' : 'rejected'}>
                        {att.passed ? 'Passed' : 'Retry'}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Recommended Courses */}
          {recommended.length > 0 && (
            <Card className="p-6">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#11156B]">Recommended Courses</h2>
                  <p className="text-xs text-slate-500">Expand your skills with available courses</p>
                </div>
                <Link to="/student/courses" className="text-xs font-semibold text-[#2638A8] hover:underline">
                  My Courses →
                </Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {recommended.map((c) => (
                  <Link
                    key={c.id}
                    to={`/student/courses/${c.id}`}
                    className="rounded-xl border border-[#E2E7FB] p-4 transition hover:border-[#4F6BED] hover:shadow-sm flex flex-col justify-between"
                  >
                    <div>
                      <Badge tone="blue">{c.category?.name}</Badge>
                      <h3 className="mt-2 font-bold text-xs text-[#11156B] line-clamp-2">{c.title}</h3>
                      <p className="mt-1 text-[11px] text-slate-500">{c.instructor?.name} · {c.duration}</p>
                    </div>
                    <p className="mt-3 text-xs font-extrabold text-[#2638A8]">
                      Batch Allocation Course
                    </p>
                  </Link>
                ))}
              </div>
            </Card>
          )}
        </div>

        {/* Right 4 Cols: Deadlines, Live Classes, Announcements, Certificates */}
        <div className="lg:col-span-4 space-y-6">
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#11156B]">Upcoming Deadlines</h2>
              <Link to="/student/assessments" className="text-xs font-semibold text-[#2638A8] hover:underline">
                Submit →
              </Link>
            </div>
            {pending_assignments.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">All assignments are submitted!</p>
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

          <Card className="p-5">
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
                  <div key={cls.id} className="rounded-xl border border-[#EDF1FE] p-3">
                    <p className="text-xs font-bold text-[#11156B]">{cls.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">{cls.course?.title}</p>
                    <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#2638A8]">
                      <Video className="h-3.5 w-3.5" />
                      {formatDate(cls.scheduled_at, true)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#11156B]">Announcements & Alerts</h2>
              <Bell className="h-4 w-4 text-[#4F6BED]" />
            </div>
            {notifications.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">No recent announcements.</p>
            ) : (
              <div className="space-y-2.5">
                {notifications.map((n) => (
                  <div key={n.id} className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3">
                    <p className="text-xs font-bold text-[#11156B]">{n.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-600">{n.message}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {certificates.length > 0 && (
            <Card className="p-5 bg-[#F8FAFF]">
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
      </div>
    </div>
  );
}
