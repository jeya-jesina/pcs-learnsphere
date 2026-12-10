import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, BookOpen, Calendar, GraduationCap, Layers, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import toast from 'react-hot-toast';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ErrorState } from '../components/ui/ErrorState';
import { PageHeader } from '../components/ui/PageHeader';
import { PageLoader } from '../components/ui/Skeleton';
import { StatCard } from '../components/ui/StatCard';
import api from '../services/api';
import { formatDate, getApiErrorMessage } from '../utils/formatters';

export function VendorDashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadData = () => {
    setLoading(true);
    setError(null);
    api
      .get('/vendor/dashboard')
      .then((res) => setData(res.data))
      .catch((err) => {
        const msg = getApiErrorMessage(err);
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let active = true;
    api
      .get('/vendor/dashboard')
      .then((res) => {
        if (active) setData(res.data);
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
  if (error || !data) return <ErrorState message={error} onRetry={loadData} />;

  const { company, stats = {}, available_courses = [], upcoming_classes = [], enrollment_chart = [], recent_students = [] } = data;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Vendor Dashboard' }]}
        title={`${company?.company_name || 'Vendor'} — Learning Workspace`}
        subtitle="Manage your Vendor Students, view Super Admin assigned Batches, track attendance and progress, and deliver certificates."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/vendor/batches">
              <Button size="sm" variant="outline">
                <Layers className="h-4 w-4" />
                View Batches
              </Button>
            </Link>
            <Link to="/vendor/students">
              <Button size="sm">
                <Users className="h-4 w-4" />
                Manage Vendor Students
              </Button>
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title="Vendor Students"
          value={stats.total_students ?? 0}
          subtitle={`${stats.total_enrollments ?? 0} active batch seats · ${stats.completed_enrollments ?? 0} completed`}
          icon={GraduationCap}
          to="/vendor/students"
        />
        <StatCard
          title="Assigned Batches"
          value={stats.active_batches ?? 0}
          subtitle={`${stats.total_batches ?? 0} total cohorts managed by PCS`}
          icon={Layers}
          to="/vendor/batches"
        />
        <StatCard
          title="Catalog Courses & Progress"
          value={stats.average_completion ?? 0}
          suffix="%"
          subtitle={`${stats.active_courses ?? 0} platform courses available`}
          icon={BookOpen}
          to="/vendor/courses"
        />
        <StatCard
          title="Attendance & Certificates"
          value={stats.attendance_rate ?? 0}
          suffix="%"
          subtitle={`${stats.tasks_completed ?? 0} tasks done · ${stats.certificates_issued ?? 0} certs`}
          icon={Award}
          to="/vendor/reports"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card to="/vendor/courses" className="p-6 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#11156B]">Company Learners by Platform Course</h2>
            <Link to="/vendor/courses" className="text-xs font-semibold text-[#2638A8] hover:underline">
              Browse Catalog →
            </Link>
          </div>
          {enrollment_chart.length === 0 ? (
            <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-[#E2E7FB] bg-[#F8FAFF] text-xs text-slate-500">
              No course enrollments recorded yet.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={enrollment_chart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E9EDFF" />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748B' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748B' }} />
                  <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#E2E7FB' }} />
                  <Bar dataKey="enrollments" name="Enrolled Students" fill="#4F6BED" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card to="/vendor/reports" className="p-6 flex flex-col justify-between">
          <div>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#11156B]">Vendor Delivery & Governance</h2>
              <Link to="/vendor/reports" className="text-xs font-semibold text-[#2638A8] hover:underline">
                Reports & Certs →
              </Link>
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3">
                <p className="font-bold text-[#11156B]">Authorized Batch & Trainer Allocation</p>
                <p className="mt-1 text-slate-600">Courses, Batches, and PCS Trainers are managed centrally by PCS Super Admin. Enrolled student batches and live schedules appear automatically.</p>
              </div>
              <Link
                to="/vendor/reports"
                className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3 flex items-center justify-between transition hover:border-[#4F6BED]"
              >
                <span className="font-semibold text-[#11156B]">Certificates Ready / Issued</span>
                <Badge tone="blue">{stats.certificates_issued || 0}</Badge>
              </Link>
            </div>
          </div>
          <div className="mt-4 flex gap-2">
            <Link to="/vendor/reports" className="flex-1"><Button size="sm" variant="secondary" className="w-full">View Certificates</Button></Link>
            <Link to="/vendor/students" className="flex-1"><Button size="sm" variant="outline" className="w-full">Student IDs</Button></Link>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card to="/vendor/courses" className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#11156B]">Available Super Admin Course Catalog</h2>
            <Link to="/vendor/courses" className="text-xs font-semibold text-[#2638A8] hover:underline">
              View All →
            </Link>
          </div>
          {available_courses.length === 0 ? (
            <p className="text-xs text-slate-500">No courses published for your company yet.</p>
          ) : (
            <div className="space-y-2.5">
              {available_courses.slice(0, 5).map((course) => (
                <Link
                  key={course.id}
                  to={`/vendor/courses/${course.id}`}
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

        <Card to="/vendor/batches" className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#11156B]">Upcoming Batch Schedules</h2>
            <Link to="/vendor/batches" className="text-xs font-semibold text-[#2638A8] hover:underline">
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
                  to={lc.batch_id ? `/vendor/batches/${lc.batch_id}` : '/vendor/batches'}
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
      </div>

      <Card to="/vendor/students" className="p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#11156B]">Recent Company Students</h2>
          <Link to="/vendor/students" className="text-xs font-semibold text-[#2638A8] hover:underline">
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
                to={`/vendor/students/${st.id}`}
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
    </div>
  );
}
