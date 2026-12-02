import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CreditCard, GraduationCap, Share2, Users } from 'lucide-react';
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

  const { company, stats, active_subscription, trainer_requests, enrollment_chart, recent_students } = data;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Vendor Dashboard' }]}
        title={`${company.company_name} — Academy Overview`}
        subtitle="Tenant-isolated workspace for your company trainers, students, courses, and requests."
        actions={
          <>
            <Badge status={company.subscription_status}>
              Plan: {active_subscription?.plan?.name || company.subscription_status}
            </Badge>
            <Link to="/vendor/trainer-requests">
              <Button size="sm">
                <Share2 className="h-4 w-4" />
                Request PCS Trainer
              </Button>
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title="Company Trainers"
          value={stats.total_trainers}
          subtitle={`${stats.shared_trainers} shared PCS trainer(s)`}
          icon={Users}
        />
        <StatCard
          title="Company Students"
          value={stats.total_students}
          subtitle={`${stats.total_enrollments} enrollments · ${stats.pending_enrollment_requests || 0} pending`}
          icon={GraduationCap}
        />
        <StatCard
          title="Active Courses & Batches"
          value={stats.active_courses}
          subtitle={`${stats.active_batches || 0} batches · ${stats.average_completion || 0}% avg progress`}
          icon={BookOpen}
        />
        <StatCard
          title="Total Billing"
          value={stats.total_payments}
          isCurrency
          subtitle={company.subscription_expiry ? `Valid till ${formatDate(company.subscription_expiry)}` : ''}
          icon={CreditCard}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-6 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#11156B]">Student Enrollment Analytics</h2>
            <Link to="/vendor/courses" className="text-xs font-semibold text-[#2638A8] hover:underline">
              Manage Courses →
            </Link>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={enrollment_chart || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E9EDFF" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748B' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748B' }} />
                <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#E2E7FB' }} />
                <Bar dataKey="enrollments" fill="#4F6BED" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#11156B]">PCS Trainer Requests</h2>
            <Link to="/vendor/trainer-requests" className="text-xs font-semibold text-[#2638A8] hover:underline">
              View All →
            </Link>
          </div>
          <div className="space-y-3">
            {trainer_requests.length === 0 ? (
              <p className="text-xs text-slate-500">No trainer sharing requests submitted yet.</p>
            ) : (
              trainer_requests.map((req) => (
                <div key={req.id} className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#11156B]">{req.skill_area}</p>
                    <Badge status={req.status}>{req.status}</Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {req.student_count} learners · {formatDate(req.preferred_start_date)}
                  </p>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      <Card className="p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#11156B]">Recent Company Students</h2>
          <Link to="/vendor/users" className="text-xs font-semibold text-[#2638A8] hover:underline">
            Manage Team →
          </Link>
        </div>
        {recent_students.length === 0 ? (
          <p className="text-xs text-slate-500">No students added yet. Invite team members under Trainers & Students.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {recent_students.map((st) => (
              <div key={st.id} className="flex items-center justify-between rounded-xl border border-[#EDF1FE] p-3.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[#11156B]">{st.name}</p>
                  <p className="truncate text-xs text-slate-500">{st.email}</p>
                </div>
                <Badge status={st.status}>{st.status}</Badge>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
