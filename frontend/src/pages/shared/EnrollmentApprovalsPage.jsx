import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ClipboardList, XCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function EnrollmentApprovalsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'super_admin' || user?.role === 'vendor';
  const [enrollments, setEnrollments] = useState([]);
  const [batches, setBatches] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [reviewItem, setReviewItem] = useState(null);
  const [reviewForm, setReviewForm] = useState({ status: 'active', batch_id: '', rejection_reason: '' });
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [enRes, batchRes] = await Promise.all([
        api.get('/enrollments/requests', { params: statusFilter ? { status: statusFilter } : {} }),
        api.get('/batches'),
      ]);
      setEnrollments(enRes.data.enrollments || []);
      setBatches(batchRes.data.batches || []);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const submitReview = async (e) => {
    e.preventDefault();
    if (!reviewItem) return;
    setSaving(true);
    try {
      const { data } = await api.patch(`/enrollments/${reviewItem.id}/review`, {
        status: reviewForm.status,
        batch_id: reviewForm.batch_id ? Number(reviewForm.batch_id) : null,
        rejection_reason: reviewForm.rejection_reason || null,
      });
      toast.success(data.message);
      setReviewItem(null);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  const matchingBatches = reviewItem
    ? batches.filter((b) => Number(b.course_id) === Number(reviewItem.course_id))
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Enrollment Requests' }]}
        title="Enrollment Requests & Approvals"
        subtitle="Review student-selected course requests, allocate cohorts/batches, and approve access."
        actions={
          <div className="w-56">
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="under_review">Under Review</option>
              <option value="trainer_required">Trainer Required</option>
              <option value="trainer_confirmed">Trainer Confirmed</option>
              <option value="awaiting_payment">Awaiting Payment</option>
              <option value="active">Active / Enrolled</option>
              <option value="completed">Completed</option>
              <option value="rejected">Rejected</option>
            </Select>
          </div>
        }
      />

      {enrollments.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No enrollment requests found"
          description="Student course selections awaiting approval or placement will appear here."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Student</th>
                  <th className="px-4 py-3 font-semibold">Company</th>
                  <th className="px-4 py-3 font-semibold">Course</th>
                  <th className="px-4 py-3 font-semibold">Batch</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Requested</th>
                  {isAdmin && <th className="px-4 py-3 font-semibold text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {enrollments.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F8FAFF]">
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#11156B]">{item.user?.name}</p>
                      <p className="text-[11px] text-slate-500">{item.user?.email}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{item.company?.company_name}</td>
                    <td className="px-4 py-3 font-semibold text-[#2638A8]">{item.course?.title}</td>
                    <td className="px-4 py-3 text-slate-600">{item.batch?.name || 'Unassigned'}</td>
                    <td className="px-4 py-3">
                      <Badge status={item.status}>{item.status?.replace('_', ' ')}</Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{formatDate(item.requested_at || item.created_at)}</td>
                    {isAdmin && (
                      <td className="px-4 py-3 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setReviewItem(item);
                            setReviewForm({
                              status: item.status === 'pending' ? 'active' : item.status,
                              batch_id: item.batch_id ? String(item.batch_id) : '',
                              rejection_reason: item.rejection_reason || '',
                            });
                          }}
                        >
                          Review & Allocate
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(reviewItem)}
        onClose={() => setReviewItem(null)}
        title="Review Enrollment Request"
        subtitle={`${reviewItem?.user?.name || ''} · ${reviewItem?.course?.title || ''}`}
      >
        <form onSubmit={submitReview} className="space-y-4">
          <Select
            label="Enrollment Decision / Status"
            value={reviewForm.status}
            onChange={(e) => setReviewForm({ ...reviewForm, status: e.target.value })}
          >
            <option value="active">Approve & Activate Enrollment</option>
            <option value="awaiting_payment">Approve (Awaiting Student Payment)</option>
            <option value="under_review">Mark Under Review</option>
            <option value="trainer_required">Trainer Required</option>
            <option value="trainer_confirmed">Trainer Confirmed</option>
            <option value="rejected">Reject Request</option>
          </Select>

          <Select
            label="Allocate Batch (Optional)"
            value={reviewForm.batch_id}
            onChange={(e) => setReviewForm({ ...reviewForm, batch_id: e.target.value })}
          >
            <option value="">No batch assigned yet</option>
            {matchingBatches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.batch_code})
              </option>
            ))}
          </Select>

          {reviewForm.status === 'rejected' && (
            <Input
              label="Rejection Reason"
              value={reviewForm.rejection_reason}
              onChange={(e) => setReviewForm({ ...reviewForm, rejection_reason: e.target.value })}
              required
            />
          )}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReviewItem(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>
              {reviewForm.status === 'rejected' ? <XCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
              Save Decision
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
