import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, RefreshCw, Users, XCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { extractUniqueOptions, matchesSearch } from '../../utils/filters';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function ReallocationRequestsPage() {
  const [requests, setRequests] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [resolveModal, setResolveModal] = useState(null);
  const [resolveForm, setResolveForm] = useState({
    action: 'reallocate_batch',
    target_batch_id: '',
    assigned_trainer_id: '',
    admin_notes: '',
  });
  const [saving, setSaving] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/reallocation-requests');
      setRequests(data.reallocation_requests || []);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const openResolve = (req) => {
    setResolveModal(req);
    const hasBatches = (req.suitable_batches || []).length > 0;
    setResolveForm({
      action: hasBatches ? 'reallocate_batch' : 'assign_trainer',
      target_batch_id: req.suitable_batches?.[0]?.id ? String(req.suitable_batches[0].id) : '',
      assigned_trainer_id: req.qualified_trainers?.[0]?.id ? String(req.qualified_trainers[0].id) : '',
      admin_notes: '',
    });
  };

  const handleResolve = async (e) => {
    e.preventDefault();
    if (!resolveModal) return;
    setSaving(true);
    try {
      const payload = {
        action: resolveForm.action,
        admin_notes: resolveForm.admin_notes,
      };
      if (resolveForm.action === 'reallocate_batch') {
        payload.target_batch_id = Number(resolveForm.target_batch_id);
      }
      if (resolveForm.action === 'assign_trainer') {
        payload.assigned_trainer_id = Number(resolveForm.assigned_trainer_id);
      }

      const { data } = await api.post(`/super-admin/reallocation-requests/${resolveModal.id}/resolve`, payload);
      toast.success(data.message);
      setResolveModal(null);
      loadRequests();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const companyOptions = useMemo(
    () => extractUniqueOptions(requests, (r) => r.company?.company_name),
    [requests]
  );

  const statusOptions = useMemo(
    () =>
      extractUniqueOptions(
        requests,
        (r) => r.status,
        (r) => String(r.status || '').replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
      ),
    [requests]
  );

  const filteredRequests = useMemo(() => {
    return requests.filter((req) => {
      if (statusFilter && req.status !== statusFilter) return false;
      if (companyFilter && req.company?.company_name !== companyFilter) return false;
      return matchesSearch(
        [
          req.student?.name,
          req.student?.user_code,
          req.course?.title,
          req.company?.company_name,
          req.current_batch?.name,
          req.current_batch?.batch_code,
          req.reason,
          req.request_details,
        ],
        search
      );
    });
  }, [requests, statusFilter, companyFilter, search]);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadRequests} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Long Absence & Reallocation' }]}
        title="Student Long-Absence & Reallocation Requests"
        subtitle="Review 10–14 day absence continuation requests, inspect attendance records, and authorize batch transfers or qualified continuation trainers while preserving full learning history."
      />

      {requests.length > 0 && (
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search student, ID, batch, course, or reason..."
          selects={[
            {
              key: 'company',
              value: companyFilter,
              onChange: setCompanyFilter,
              allLabel: 'All Organizations',
              options: companyOptions,
            },
            {
              key: 'status',
              value: statusFilter,
              onChange: setStatusFilter,
              allLabel: 'All Statuses',
              options: statusOptions,
            },
          ]}
          resultCount={filteredRequests.length}
          totalCount={requests.length}
          onClear={() => {
            setSearch('');
            setCompanyFilter('');
            setStatusFilter('');
          }}
        />
      )}

      {filteredRequests.length === 0 ? (
        <EmptyState
          icon={RefreshCw}
          title={requests.length === 0 ? 'No reallocation requests' : 'No matching reallocation requests'}
          description={
            requests.length === 0
              ? 'Student requests for continuation or batch reallocation after extended absences appear here.'
              : 'Try adjusting your search or filter criteria.'
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredRequests.map((req) => (
            <Card key={req.id} className="p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="navy">{req.student?.user_code}</Badge>
                    <Badge tone="blue">{req.course?.title}</Badge>
                    <Badge tone="purple">{req.company?.company_name}</Badge>
                  </div>
                  <h3 className="mt-2 font-display text-base font-extrabold text-[#11156B]">
                    {req.student?.name} · Current Batch: {req.current_batch?.name} ({req.current_batch?.batch_code})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Missed Dates: {formatDate(req.missed_from_date)} to {formatDate(req.missed_to_date)} · Recorded Absences: {req.consecutive_absences}
                  </p>
                </div>
                <Badge status={req.status}>{req.status.replace('_', ' ')}</Badge>
              </div>

              <div className="rounded-xl bg-[#F6F8FC] border border-[#EDF1FE] p-3 text-xs text-slate-700 space-y-1">
                <p><strong>Reason:</strong> {req.reason}</p>
                <p><strong>Details:</strong> {req.request_details}</p>
                {req.attendance_summary && (
                  <p className="text-[11px] text-slate-500">
                    Attendance Summary — Present: {req.attendance_summary.present || 0}, Late: {req.attendance_summary.late || 0}, Absent: {req.attendance_summary.absent || 0}, Approved Leave: {req.attendance_summary.approved_leave || 0}
                  </p>
                )}
                {req.target_batch && (
                  <p className="text-emerald-700 font-semibold">Reallocated to Batch: {req.target_batch.name} ({req.target_batch.batch_code})</p>
                )}
                {req.assigned_trainer && (
                  <p className="text-emerald-700 font-semibold">Continuation Trainer: {req.assigned_trainer.name} ({req.assigned_trainer.user_code})</p>
                )}
                {req.admin_notes && <p className="text-slate-600"><strong>Admin Note:</strong> {req.admin_notes}</p>}
              </div>

              {req.status === 'pending' && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => openResolve(req)}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> Authorize Reallocation / Trainer
                  </Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(resolveModal)}
        onClose={() => setResolveModal(null)}
        title={`Resolve Reallocation — ${resolveModal?.student?.name || ''} (${resolveModal?.student?.user_code || ''})`}
        subtitle="Previous attendance, completed lessons, marks, and learning history are strictly preserved."
      >
        <form onSubmit={handleResolve} className="space-y-3.5">
          <Select label="Authorization Action" value={resolveForm.action} onChange={(e) => setResolveForm({ ...resolveForm, action: e.target.value })} required>
            <option value="reallocate_batch">Move Student to Suitable Batch</option>
            <option value="assign_trainer">Assign Qualified Continuation Trainer</option>
            <option value="reject">Decline Request</option>
          </Select>

          {resolveForm.action === 'reallocate_batch' && (
            <Select
              label="Target Batch (Same Course)"
              value={resolveForm.target_batch_id}
              onChange={(e) => setResolveForm({ ...resolveForm, target_batch_id: e.target.value })}
              required
            >
              <option value="">Select Batch...</option>
              {(resolveModal?.suitable_batches || []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.batch_code}) · {b.schedule_summary}
                </option>
              ))}
            </Select>
          )}

          {resolveForm.action === 'assign_trainer' && (
            <Select
              label="Qualified Continuation Trainer"
              value={resolveForm.assigned_trainer_id}
              onChange={(e) => setResolveForm({ ...resolveForm, assigned_trainer_id: e.target.value })}
              required
            >
              <option value="">Select Trainer...</option>
              {(resolveModal?.qualified_trainers || []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.user_code}) — {t.expertise || 'Faculty'}
                </option>
              ))}
            </Select>
          )}

          <Textarea
            label="Decision Notes (Sent to Student, Organization & Affected Trainers)"
            rows={3}
            placeholder="Enter decision notes or transfer instructions"
            value={resolveForm.admin_notes}
            onChange={(e) => setResolveForm({ ...resolveForm, admin_notes: e.target.value })}
          />

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setResolveModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>
              {resolveForm.action === 'reject' ? (
                <><XCircle className="h-4 w-4" /> Decline Request</>
              ) : (
                <><Users className="h-4 w-4" /> Confirm & Notify</>
              )}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
