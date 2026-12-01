import { useEffect, useState } from 'react';
import { CreditCard } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { formatCurrency, formatDate, getApiErrorMessage } from '../../utils/formatters';

export function StudentPaymentsPage() {
  const [payments, setPayments] = useState([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadPayments = () => {
    setLoading(true);
    setError(null);
    api
      .get('/payments')
      .then((res) => setPayments(res.data.payments || []))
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
      .get('/payments')
      .then((res) => {
        if (active) setPayments(res.data.payments || []);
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

  const pageSize = 8;
  const pagedPayments = payments.slice((page - 1) * pageSize, page * pageSize);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadPayments} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Student Dashboard', to: '/student/dashboard' }, { label: 'Payment History' }]}
        title="Payment History"
        subtitle="Your course enrollment receipts and transaction references."
      />

      {payments.length === 0 ? (
        <EmptyState
          icon={CreditCard}
          title="No payment transactions yet"
          description="Receipts for paid course enrollments will appear here."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F6F8FC] text-xs font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Transaction Ref</th>
                  <th className="px-5 py-3.5">Course</th>
                  <th className="px-5 py-3.5">Amount</th>
                  <th className="px-5 py-3.5">Gateway</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {pagedPayments.map((p) => (
                  <tr key={p.id} className="hover:bg-[#F8FAFF]">
                    <td className="px-5 py-3.5 font-mono text-xs text-[#11156B]">{p.transaction_reference}</td>
                    <td className="px-5 py-3.5 font-semibold text-[#171A35]">{p.course?.title || 'Course'}</td>
                    <td className="px-5 py-3.5 font-bold text-[#2638A8]">{formatCurrency(p.amount)}</td>
                    <td className="px-5 py-3.5 text-xs uppercase text-slate-500">{p.gateway}</td>
                    <td className="px-5 py-3.5"><Badge status={p.status}>{p.status}</Badge></td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">{formatDate(p.paid_at || p.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination currentPage={page} totalItems={payments.length} pageSize={pageSize} onPageChange={setPage} />
        </Card>
      )}
    </div>
  );
}
