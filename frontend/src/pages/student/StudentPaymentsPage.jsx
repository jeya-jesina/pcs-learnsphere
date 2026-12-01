import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { formatCurrency, formatDate, getApiErrorMessage } from '../../utils/formatters';

export function StudentPaymentsPage() {
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/payments')
      .then((res) => setPayments(res.data.payments || []))
      .catch((err) => toast.error(getApiErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-[#11156B]">Payment History</h1>
        <p className="text-sm text-[#5c638a]">Your course enrollment receipts and transaction references.</p>
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F5F7FF] text-xs font-bold uppercase text-[#5c638a]">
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
              {payments.length === 0 ? (
                <tr>
                  <td colSpan="6" className="px-5 py-8 text-center text-xs text-[#5c638a]">
                    No payment records found.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-5 py-3.5 font-mono text-xs text-[#11156B]">{p.transaction_reference}</td>
                    <td className="px-5 py-3.5 font-semibold text-[#171A35]">{p.course?.title || 'Course'}</td>
                    <td className="px-5 py-3.5 font-bold text-[#2638A8]">{formatCurrency(p.amount)}</td>
                    <td className="px-5 py-3.5 text-xs uppercase text-[#5c638a]">{p.gateway}</td>
                    <td className="px-5 py-3.5"><Badge status={p.status}>{p.status}</Badge></td>
                    <td className="px-5 py-3.5 text-xs text-[#5c638a]">{formatDate(p.paid_at || p.created_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
