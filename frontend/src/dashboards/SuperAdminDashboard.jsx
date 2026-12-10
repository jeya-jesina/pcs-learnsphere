import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, BookOpen, Building2, Calendar, CheckCircle2, GraduationCap, Layers, Share2, Star, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import toast from 'react-hot-toast';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ErrorState } from '../components/ui/ErrorState';
import { Select } from '../components/ui/Input';
import { PageHeader } from '../components/ui/PageHeader';
import { PageLoader } from '../components/ui/Skeleton';
import { StatCard } from '../components/ui/StatCard';
import api from '../services/api';
import { formatDate, getApiErrorMessage } from '../utils/formatters';

export function SuperAdminDashboard() {
  const [data, setData] = useState(null);
  const [companies, setCompanies] = useState([]);
  const [companyFilter, setCompanyFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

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

  if (loading) return <PageLoader />;
  if (error || !data) return <ErrorState message={error} onRetry={() => loadDashboard()} />;

  const {
    stats = {},
    recent_registrations = [],
    company_chart = [],
    upcoming_schedules = [],
  } = data;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Super Admin Dashboard' }]}
        title="PCS Super Admin Command Center"
        subtitle="Platform-wide analytics across Courses, Organizations, Institutions/Internships, Trainers, Batches, Schedules, and Outcomes."
        actions={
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
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title="Platform Courses & Batches"
          value={`${stats.active_courses ?? 0} / ${stats.active_batches ?? 0}`}
          subtitle={`${stats.total_courses ?? 0} courses · ${stats.total_batches ?? 0} total batches`}
          icon={Layers}
          delay={0}
          to="/super-admin/courses"
        />
        <StatCard
          title="Organizations"
          value={stats.total_companies ?? 0}
          subtitle={`${stats.active_vendors ?? 0} active · ${stats.suspended_vendors ?? 0} suspended`}
          icon={Building2}
          delay={0.05}
          to="/super-admin/companies"
        />
        <StatCard
          title="Trainers & All Students"
          value={`${stats.total_trainers ?? 0} / ${stats.total_students ?? 0}`}
          subtitle={`${stats.institution_students ?? 0} College/Internship across ${stats.institutions_count ?? 0} groups`}
          icon={Users}
          delay={0.1}
          to="/super-admin/trainers"
        />
        <StatCard
          title="Pending Authorizations"
          value={(stats.pending_vendor_applications ?? 0) + (stats.pending_class_updates ?? 0) + (stats.pending_reallocation_requests ?? 0)}
          subtitle={`${stats.pending_vendor_applications ?? 0} organizations · ${stats.pending_class_updates ?? 0} class updates`}
          icon={Share2}
          delay={0.15}
          to="/super-admin/class-updates"
        />
        <StatCard
          title="Student Progress"
          value={stats.overall_progress ?? 0}
          suffix="%"
          subtitle={`${stats.completion_rate ?? 0}% completion · ${stats.completed_students ?? 0} completed`}
          icon={BookOpen}
          to="/super-admin/students"
        />
        <StatCard
          title="Attendance & Tasks"
          value={stats.attendance_rate ?? 0}
          suffix="%"
          subtitle={`${stats.completed_task_submissions ?? 0} tasks done · Avg marks: ${stats.avg_task_marks ?? 0}`}
          icon={CheckCircle2}
          to="/super-admin/reports"
        />
        <StatCard
          title="Class Schedules"
          value={stats.active_classes ?? 0}
          subtitle={`${upcoming_schedules.length} upcoming sessions`}
          icon={Calendar}
          to="/super-admin/batches"
        />
        <StatCard
          title="Certificates & Feedback"
          value={`${stats.certificates_issued ?? 0} / ${stats.feedback_submitted ?? 0}`}
          subtitle={`Avg Rating: ${stats.average_course_rating ?? 0} / 5`}
          icon={Award}
          to="/super-admin/reports"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card to="/super-admin/reports" className="p-6 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-[#11156B]">Learners & Batches by Organization</h2>
              <p className="text-xs text-slate-500">Active learners, batches, and completions across organizations</p>
            </div>
            <Link to="/super-admin/reports" className="text-xs font-semibold text-[#2638A8] hover:underline">
              Full Reports →
            </Link>
          </div>
          {company_chart.length === 0 ? (
            <div className="flex h-68 items-center justify-center rounded-xl border border-dashed border-[#E2E7FB] bg-[#F8FAFF] text-xs text-slate-500">
              No organization activity recorded yet.
            </div>
          ) : (
            <div className="h-68">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={company_chart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E9EDFF" />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748B' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748B' }} />
                  <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#E2E7FB' }} />
                  <Bar dataKey="learners" name="Active Learners" fill="#2638A8" radius={[8, 8, 0, 0]} />
                  <Bar dataKey="batches" name="Batches" fill="#4F6BED" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card to="/super-admin/class-updates" className="p-6 flex flex-col justify-between">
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
          <div className="mt-5 grid grid-cols-2 gap-2">
            <Link to="/super-admin/class-updates">
              <Button className="w-full" variant="secondary">Class Updates</Button>
            </Link>
            <Link to="/super-admin/reallocation-requests">
              <Button className="w-full" variant="outline">
                <GraduationCap className="h-4 w-4" /> Reallocations
              </Button>
            </Link>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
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
                    <p className="truncate text-sm font-bold text-[#11156B]">{lc.title}</p>
                    <p className="truncate text-xs text-slate-500">
                      {lc.batch?.name || lc.course?.title} · Trainer: {lc.trainer?.name || 'TBA'} · {formatDate(lc.scheduled_at, true)}
                    </p>
                  </div>
                  <Badge status={lc.status}>{lc.status}</Badge>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
