import { useEffect, useState } from 'react';
import { CreditCard, TrendingUp } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { PageLoader } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';
import api from '../../services/api';
import { formatCurrency, formatDate, getApiErrorMessage } from '../../utils/formatters';

export function PaymentsReportsPage() {
  const [payments, setPayments] = useState([]);
  const [reports, setReports] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([api.get('/super-admin/payments'), api.get('/super-admin/reports')])
      .then(([pRes, rRes]) => {
        setPayments(pRes.data.payments || []);
        setReports(rRes.data);
      })
      .catch((err) => toast.error(getApiErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  if (loading || !reports) return <PageLoader />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-[#11156B]">Payments & Revenue Reports</h1>
        <p className="text-sm text-[#5c638a]">Consolidated Razorpay transactions, vendor subscriptions, and course revenue.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard title="Total Platform Revenue" value={reports.total_platform_revenue} isCurrency icon={TrendingUp} />
        <StatCard title="Subscription Revenue" value={reports.subscription_revenue} isCurrency icon={CreditCard} />
        <StatCard title="Course Sales Revenue" value={reports.course_revenue} isCurrency icon={CreditCard} />
      </div>

      <Card className="p-6">
        <h2 className="font-bold text-[#11156B] mb-4">Company Performance Breakdown</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F5F7FF] text-xs font-bold uppercase text-[#5c638a]">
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
                <tr key={c.id}>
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

      <Card className="p-6">
        <h2 className="font-bold text-[#11156B] mb-4">Transaction Ledger</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F5F7FF] text-xs font-bold uppercase text-[#5c638a]">
              <tr>
                <th className="px-4 py-3">Reference</th>
                <th className="px-4 py-3">Company / Payer</th>
                <th className="px-4 py-3">Item</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-mono text-xs text-[#11156B]">{p.transaction_reference}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#171A35]">{p.company?.company_name}</p>
                    <p className="text-xs text-[#5c638a]">{p.user?.email}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#5c638a]">
                    {p.payment_type === 'vendor_subscription'
                      ? `Plan: ${p.subscription?.plan?.name || 'Subscription'}`
                      : `Course: ${p.course?.title || 'Course'}`}
                  </td>
                  <td className="px-4 py-3 font-bold text-[#11156B]">{formatCurrency(p.amount)}</td>
                  <td className="px-4 py-3"><Badge status={p.status}>{p.status}</Badge></td>
                  <td className="px-4 py-3 text-xs text-[#5c638a]">{formatDate(p.paid_at || p.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
