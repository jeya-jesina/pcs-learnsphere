import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Building2, ClipboardCheck, GraduationCap } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import toast from 'react-hot-toast';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { ErrorState } from '../components/ui/ErrorState';
import { Select } from '../components/ui/Input';
import { PageHeader } from '../components/ui/PageHeader';
import { PageLoader } from '../components/ui/Skeleton';
import { StatCard } from '../components/ui/StatCard';
import api from '../services/api';
import { formatDate, getApiErrorMessage } from '../utils/formatters';

export function TrainerDashboard() {
  const [data, setData] = useState(null);
  const [companyFilter, setCompanyFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadDashboard = (cid = companyFilter) => {
    setLoading(true);
    setError(null);
    api
      .get('/trainer/dashboard', { params: cid ? { company_id: cid } : {} })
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
      .get('/trainer/dashboard', { params: companyFilter ? { company_id: companyFilter } : {} })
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
  }, [companyFilter]);

  if (loading) return <PageLoader />;
  if (error || !data) return <ErrorState message={error} onRetry={() => loadDashboard()} />;

  const { stats, assigned_companies, upcoming_classes, pending_submissions, attendance_overview, course_progress_chart } = data;
  const uniqueCompanies = Array.from(
    new Map((assigned_companies || []).map((a) => [a.company?.id, a.company])).values()
  ).filter(Boolean);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Trainer Dashboard' }]}
        title="Trainer Workspace"
        subtitle="Manage assigned courses, cross-company cohorts, live sessions, and student evaluations."
        actions={
          <div className="w-full sm:w-64">
            <Select value={companyFilter} onChange={(e) => setCompanyFilter(e.target.value)} aria-label="Assigned company selector">
              <option value="">All Assigned Companies</option>
              {uniqueCompanies.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
            </Select>
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard title="Assigned Courses" value={stats.assigned_courses} icon={BookOpen} />
        <StatCard title="Assigned Companies" value={stats.assigned_companies} icon={Building2} />
        <StatCard title="Total Students" value={stats.total_students} icon={GraduationCap} />
        <StatCard title="Pending Evaluations" value={stats.pending_evaluations} subtitle={`${stats.upcoming_classes} upcoming classes`} icon={ClipboardCheck} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-6 lg:col-span-2">
          <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Course Completion & Progress Overview</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={course_progress_chart || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E9EDFF" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748B' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#64748B' }} />
                <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#E2E7FB' }} />
                <Bar dataKey="progress" name="Avg Progress %" fill="#2638A8" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-6">
          <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Attendance Summary</h2>
          <div className="space-y-3">
            {[
              { label: 'Present', count: attendance_overview.present, tone: 'success' },
              { label: 'Late', count: attendance_overview.late, tone: 'warning' },
              { label: 'Absent', count: attendance_overview.absent, tone: 'danger' },
            ].map((item) => (
              <div key={item.label} className="flex items-center justify-between rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3.5">
                <span className="text-sm font-semibold text-[#171A35]">{item.label}</span>
                <Badge tone={item.tone}>{item.count}</Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#11156B]">Upcoming Live Classes</h2>
            <Link to="/trainer/live-classes" className="text-xs font-semibold text-[#2638A8] hover:underline">Manage →</Link>
          </div>
          {upcoming_classes.length === 0 ? (
            <p className="text-xs text-slate-500">No upcoming live classes scheduled.</p>
          ) : (
            <div className="space-y-3">
              {upcoming_classes.map((cls) => (
                <div key={cls.id} className="rounded-xl border border-[#EDF1FE] p-3.5">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold text-[#11156B]">{cls.title}</p>
                    <Badge status={cls.status}>{cls.status}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {cls.company?.company_name} · {cls.course?.title} · {formatDate(cls.scheduled_at, true)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#11156B]">Pending Assignment Evaluations</h2>
            <Link to="/trainer/assignments" className="text-xs font-semibold text-[#2638A8] hover:underline">Evaluate →</Link>
          </div>
          {pending_submissions.length === 0 ? (
            <p className="text-xs text-slate-500">All submitted assignments have been graded!</p>
          ) : (
            <div className="space-y-3">
              {pending_submissions.map((sub) => (
                <div key={sub.id} className="flex items-center justify-between rounded-xl border border-[#EDF1FE] p-3.5">
                  <div>
                    <p className="text-sm font-bold text-[#11156B]">{sub.student?.name}</p>
                    <p className="text-xs text-slate-500">{sub.assignment?.title}</p>
                  </div>
                  <Badge status={sub.status}>{sub.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
