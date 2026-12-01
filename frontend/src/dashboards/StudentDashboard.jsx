import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { Award, BookOpen, CheckCircle2, ClipboardList, PlayCircle, Video } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { PageLoader } from '../components/ui/Skeleton';
import { StatCard } from '../components/ui/StatCard';
import { useAuth } from '../hooks/useAuth';
import api from '../services/api';
import { formatDate, getApiErrorMessage } from '../utils/formatters';

export function StudentDashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/student/dashboard')
      .then((res) => setData(res.data))
      .catch((err) => toast.error(getApiErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) return <PageLoader />;

  const { stats, continue_learning, enrollments, upcoming_classes, pending_assignments, certificates } = data;

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="pcs-gradient-primary rounded-3xl p-6 sm:p-8 text-white shadow-lg">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#E9EDFF]">
              {user?.company?.company_name} Learner Portal
            </p>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold">
              Welcome back, {user?.name}
            </h1>
            <p className="mt-1 text-sm text-[#E9EDFF]/90">
              Continue your learning path, join upcoming live classes, and earn verified PCS credentials.
            </p>
          </div>
          <Link to="/student/catalog">
            <Button variant="secondary" className="bg-white text-[#11156B] hover:bg-[#E9EDFF]">
              Explore Course Catalog
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard title="Enrolled Courses" value={stats.enrolled_courses} subtitle={`${stats.completed_courses} completed`} icon={BookOpen} />
        <StatCard title="Average Progress" value={stats.average_progress} subtitle="Overall completion %" icon={CheckCircle2} />
        <StatCard title="Pending Tasks" value={stats.pending_assignments} subtitle={`${stats.upcoming_classes} upcoming classes`} icon={ClipboardList} />
        <StatCard title="Certificates" value={stats.certificates_count} subtitle="Earned credentials" icon={Award} />
      </div>

      {/* Continue Learning Spotlight */}
      {continue_learning && (
        <Card className="p-6 border-[#4F6BED]/40">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-2 flex-1">
              <Badge tone="blue">Continue Learning</Badge>
              <h2 className="font-display text-xl font-extrabold text-[#11156B]">
                {continue_learning.course?.title}
              </h2>
              <p className="text-xs text-[#5c638a]">
                Instructor: {continue_learning.course?.instructor?.name} · {continue_learning.course?.duration}
              </p>
              <div className="max-w-md pt-1">
                <div className="flex justify-between text-xs font-bold text-[#11156B]">
                  <span>Progress</span>
                  <span>{continue_learning.progress_percent}%</span>
                </div>
                <div className="mt-1.5 h-2.5 rounded-full bg-[#E9EDFF]">
                  <div
                    className="h-2.5 rounded-full bg-[#2638A8] transition-all duration-500"
                    style={{ width: `${continue_learning.progress_percent}%` }}
                  />
                </div>
              </div>
            </div>
            <Link to={`/student/courses/${continue_learning.course_id}`}>
              <Button size="lg">
                <PlayCircle className="h-5 w-5" />
                Resume Course
              </Button>
            </Link>
          </div>
        </Card>
      )}

      {/* Enrolled Courses + Upcoming / Pending */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-6 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-bold text-[#11156B]">My Enrolled Courses</h2>
            <Link to="/student/courses" className="text-xs font-semibold text-[#2638A8] hover:underline">
              View All →
            </Link>
          </div>
          {enrollments.length === 0 ? (
            <p className="text-sm text-[#5c638a]">
              You have not enrolled in any courses yet. Browse the catalog to get started!
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {enrollments.map((en) => (
                <Link
                  key={en.id}
                  to={`/student/courses/${en.course_id}`}
                  className="block rounded-xl border border-[#EDF1FE] bg-[#F5F7FF]/60 p-4 hover:border-[#4F6BED] transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="blue">{en.course?.category?.name}</Badge>
                    <Badge status={en.status}>{en.status}</Badge>
                  </div>
                  <h3 className="mt-2 font-bold text-[#11156B] text-sm line-clamp-2">{en.course?.title}</h3>
                  <div className="mt-3">
                    <div className="flex justify-between text-[11px] font-semibold text-[#5c638a]">
                      <span>Progress</span>
                      <span>{en.progress_percent}%</span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-[#E9EDFF]">
                      <div className="h-2 rounded-full bg-[#4F6BED]" style={{ width: `${en.progress_percent}%` }} />
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card className="p-6">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold text-[#11156B]">Upcoming Live Classes</h2>
              <Link to="/student/live-classes" className="text-xs font-semibold text-[#2638A8] hover:underline">
                Schedule →
              </Link>
            </div>
            <div className="space-y-2.5">
              {upcoming_classes.length === 0 ? (
                <p className="text-xs text-[#5c638a]">No upcoming classes scheduled.</p>
              ) : (
                upcoming_classes.map((cls) => (
                  <div key={cls.id} className="rounded-xl border border-[#EDF1FE] p-3">
                    <p className="text-xs font-bold text-[#11156B]">{cls.title}</p>
                    <p className="mt-1 text-[11px] text-[#5c638a] flex items-center gap-1">
                      <Video className="h-3.5 w-3.5 text-[#4F6BED]" />
                      {formatDate(cls.scheduled_at, true)}
                    </p>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card className="p-6">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold text-[#11156B]">Pending Assignments</h2>
              <Link to="/student/assessments" className="text-xs font-semibold text-[#2638A8] hover:underline">
                Submit →
              </Link>
            </div>
            <div className="space-y-2.5">
              {pending_assignments.length === 0 ? (
                <p className="text-xs text-[#5c638a]">All assignments completed!</p>
              ) : (
                pending_assignments.map((a) => (
                  <div key={a.id} className="rounded-xl border border-[#EDF1FE] p-3">
                    <p className="text-xs font-bold text-[#11156B]">{a.title}</p>
                    <p className="mt-0.5 text-[11px] text-[#5c638a]">Due: {formatDate(a.due_date)}</p>
                  </div>
                ))
              )}
            </div>
          </Card>

          {certificates.length > 0 && (
            <Card className="p-6">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-[#11156B]">Latest Certificate</h2>
                <Link to="/student/certificates" className="text-xs font-semibold text-[#2638A8] hover:underline">View →</Link>
              </div>
              <p className="mt-2 text-xs font-semibold text-[#2638A8]">{certificates[0].course?.title}</p>
              <p className="text-[11px] font-mono text-[#5c638a]">{certificates[0].certificate_number}</p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
