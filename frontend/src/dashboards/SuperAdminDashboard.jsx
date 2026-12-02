import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, CheckCircle2, CreditCard, GraduationCap, Share2, Users, XCircle } from 'lucide-react';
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
import { formatCurrency, formatDate, getApiErrorMessage } from '../utils/formatters';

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

  const handleQuickCompanyStatus = async (companyId, status) => {
    try {
      await api.patch(`/super-admin/companies/${companyId}/status`, { status });
      toast.success(`Company marked as ${status}.`);
      loadDashboard();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  if (loading) return <PageLoader />;
  if (error || !data) return <ErrorState message={error} onRetry={() => loadDashboard()} />;

  const { stats, recent_registrations, revenue_chart, trainer_request_analytics, recent_payments } = data;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Super Admin Dashboard' }]}
        title="PCS Super Admin Command Center"
        subtitle="Platform-wide analytics across Pavitha Consultancy Services and registered IT vendors."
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
          title="Vendor Companies"
          value={stats.total_companies}
          subtitle={`${stats.active_vendors} active · ${stats.pending_vendors} pending`}
          icon={Building2}
          delay={0}
        />
        <StatCard
          title="Total Trainers"
          value={stats.total_trainers}
          subtitle="PCS & company faculty"
          icon={Users}
          delay={0.05}
        />
        <StatCard
          title="Total Students"
          value={stats.total_students}
          subtitle={`${stats.active_courses || stats.total_courses} active courses · ${stats.active_batches || 0} batches`}
          icon={GraduationCap}
          delay={0.1}
        />
        <StatCard
          title="Platform Revenue"
          value={stats.total_revenue}
          isCurrency
          subtitle={`${stats.pending_enrollment_requests || 0} enrollment reqs · ${stats.certificates_issued || 0} certs`}
          icon={CreditCard}
          delay={0.15}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-6 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-[#11156B]">Revenue & Courses by Company</h2>
              <p className="text-xs text-slate-500">Completed subscription and course payments per tenant</p>
            </div>
            <Link to="/super-admin/payments" className="text-xs font-semibold text-[#2638A8] hover:underline">
              Full Ledger →
            </Link>
          </div>
          <div className="h-68">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={revenue_chart || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E9EDFF" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748B' }} />
                <YAxis tick={{ fontSize: 12, fill: '#64748B' }} />
                <Tooltip
                  contentStyle={{ borderRadius: 12, borderColor: '#E2E7FB' }}
                  formatter={(val, name) => [name === 'revenue' ? formatCurrency(val) : val, name === 'revenue' ? 'Revenue' : 'Courses']}
                />
                <Bar dataKey="revenue" fill="#2638A8" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#11156B]">Trainer Sharing Analytics</h2>
              <Share2 className="h-5 w-5 text-[#4F6BED]" />
            </div>
            <p className="mt-1 text-xs text-slate-500">PCS trainer dispatch requests across vendor companies</p>
            <div className="mt-5 space-y-3">
              {[
                { label: 'Pending Review', val: trainer_request_analytics.pending, tone: 'warning' },
                { label: 'Approved', val: trainer_request_analytics.approved, tone: 'blue' },
                { label: 'Assigned & Active', val: trainer_request_analytics.assigned, tone: 'success' },
                { label: 'Rejected', val: trainer_request_analytics.rejected, tone: 'danger' },
              ].map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] px-3.5 py-2.5"
                >
                  <span className="text-sm font-medium text-[#171A35]">{item.label}</span>
                  <Badge tone={item.tone}>{item.val}</Badge>
                </div>
              ))}
            </div>
          </div>
          <Link to="/super-admin/trainer-sharing" className="mt-5 block">
            <Button className="w-full" variant="secondary">Manage Trainer Sharing</Button>
          </Link>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#11156B]">Recent Vendor Registrations</h2>
            <Link to="/super-admin/companies" className="text-xs font-semibold text-[#2638A8] hover:underline">
              View All →
            </Link>
          </div>
          {recent_registrations.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No vendor registrations yet.</p>
          ) : (
            <div className="space-y-3">
              {recent_registrations.map((comp) => (
                <div
                  key={comp.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EDF1FE] p-3.5 hover:bg-[#F8FAFF]"
                >
                  <div>
                    <p className="text-sm font-bold text-[#11156B]">{comp.company_name}</p>
                    <p className="text-xs text-slate-500">
                      {comp.contact_person} · {comp.company_email}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge status={comp.status}>{comp.status}</Badge>
                    {comp.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleQuickCompanyStatus(comp.id, 'active')}
                          className="rounded-lg bg-emerald-50 p-1.5 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                          title="Approve Vendor"
                          aria-label={`Approve ${comp.company_name}`}
                        >
                          <CheckCircle2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickCompanyStatus(comp.id, 'rejected')}
                          className="rounded-lg bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100 cursor-pointer"
                          title="Reject Vendor"
                          aria-label={`Reject ${comp.company_name}`}
                        >
                          <XCircle className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#11156B]">Recent Platform Payments</h2>
            <Link to="/super-admin/payments" className="text-xs font-semibold text-[#2638A8] hover:underline">
              All Transactions →
            </Link>
          </div>
          {recent_payments.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No payments recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {recent_payments.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#EDF1FE] p-3.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-[#11156B]">{p.company?.company_name}</p>
                    <p className="truncate text-xs text-slate-500">
                      {p.payment_type === 'vendor_subscription' ? 'Vendor Subscription' : p.course?.title || 'Course Enrollment'} ·{' '}
                      {formatDate(p.paid_at || p.created_at)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-extrabold text-[#11156B]">{formatCurrency(p.amount)}</p>
                    <Badge status={p.status}>{p.status}</Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
