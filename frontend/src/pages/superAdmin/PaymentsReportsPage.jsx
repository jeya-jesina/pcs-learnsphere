import { useCallback, useEffect, useMemo, useState } from 'react';
import { CreditCard, Download, Search, TrendingUp } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';
import api from '../../services/api';
import { formatCurrency, formatDate, getApiErrorMessage } from '../../utils/formatters';

export function PaymentsReportsPage() {
  const [payments, setPayments] = useState([]);
  const [reports, setReports] = useState(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadData = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([api.get('/super-admin/payments'), api.get('/super-admin/reports')])
      .then(([pRes, rRes]) => {
        setPayments(pRes.data.payments || []);
        setReports(rRes.data);
      })
      .catch((err) => {
        const msg = getApiErrorMessage(err);
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const exportCsv = async () => {
    try {
      const res = await api.get('/super-admin/reports/export', { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pcs-learnsphere-platform-report.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to export report.'));
    }
  };

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (typeFilter && p.payment_type !== typeFilter) return false;
      if (q && !`${p.transaction_reference} ${p.company?.company_name || ''} ${p.user?.email || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [payments, search, typeFilter]);

  const pageSize = 8;
  const pagedPayments = filteredPayments.slice((page - 1) * pageSize, page * pageSize);

  if (loading) return <PageLoader />;
  if (error || !reports) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Payments & Revenue' }]}
        title="Payments & Revenue Reports"
        subtitle="Consolidated transactions, vendor subscriptions, course sales, and exportable analytics."
        actions={
          <Button variant="outline" onClick={exportCsv}>
            <Download className="h-4 w-4" />
            Export CSV Report
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard title="Total Platform Revenue" value={reports.total_platform_revenue} isCurrency icon={TrendingUp} />
        <StatCard title="Subscription Revenue" value={reports.subscription_revenue} isCurrency icon={CreditCard} />
        <StatCard title="Course Sales Revenue" value={reports.course_revenue} isCurrency icon={CreditCard} />
      </div>

      <Card className="p-6">
        <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Company Performance Breakdown</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F6F8FC] text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">Trainers</th>
                <th className="px-4 py-3">Students</th>
                <th className="px-4 py-3">Courses</th>
                <th className="px-4 py-3">Enrollments</th>
                <th className="px-4 py-3 text-right">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {reports.company_breakdown.map((c) => (
                <tr key={c.id} className="hover:bg-[#F8FAFF]">
                  <td className="px-4 py-3 font-bold text-[#11156B]">{c.company_name}</td>
                  <td className="px-4 py-3">{c.trainers_count}</td>
                  <td className="px-4 py-3">{c.students_count}</td>
                  <td className="px-4 py-3">{c.courses_count}</td>
                  <td className="px-4 py-3">{c.enrollments_count}</td>
                  <td className="px-4 py-3 text-right font-bold text-[#2638A8]">{formatCurrency(c.total_revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="p-6 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-[#11156B]">Transaction Ledger</h2>
          <div className="flex flex-col sm:flex-row gap-2.5 sm:w-auto w-full">
            <Input icon={Search} placeholder="Search reference or company..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
            <Select value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}>
              <option value="">All Types</option>
              <option value="vendor_subscription">Subscriptions</option>
              <option value="course_enrollment">Course Sales</option>
            </Select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F6F8FC] text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Reference</th>
                <th className="px-5 py-3">Company / Payer</th>
                <th className="px-5 py-3">Item</th>
                <th className="px-5 py-3">Amount</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {pagedPayments.length === 0 ? (
                <tr><td colSpan="6" className="px-5 py-8 text-center text-xs text-slate-500">No transactions match your search.</td></tr>
              ) : (
                pagedPayments.map((p) => (
                  <tr key={p.id} className="hover:bg-[#F8FAFF]">
                    <td className="px-5 py-3.5 font-mono text-xs text-[#11156B]">{p.transaction_reference}</td>
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-[#171A35]">{p.company?.company_name}</p>
                      <p className="text-xs text-slate-500">{p.user?.email}</p>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">
                      {p.payment_type === 'vendor_subscription'
                        ? `Plan: ${p.subscription?.plan?.name || 'Subscription'}`
                        : `Course: ${p.course?.title || 'Course'}`}
                    </td>
                    <td className="px-5 py-3.5 font-bold text-[#11156B]">{formatCurrency(p.amount)}</td>
                    <td className="px-5 py-3.5"><Badge status={p.status}>{p.status}</Badge></td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">{formatDate(p.paid_at || p.created_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination currentPage={page} totalItems={filteredPayments.length} pageSize={pageSize} onPageChange={setPage} />
      </Card>
    </div>
  );
}
