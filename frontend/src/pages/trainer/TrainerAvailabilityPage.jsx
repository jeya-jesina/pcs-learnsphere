import { useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Plus, Trash2, XCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { Tabs } from '../../components/ui/Tabs';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function TrainerAvailabilityPage() {
  const [tab, setTab] = useState('student_leaves');
  const [slots, setSlots] = useState([]);
  const [studentLeaves, setStudentLeaves] = useState([]);
  const [trainerLeaves, setTrainerLeaves] = useState([]);
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({ available_from: '', available_to: '', start_time: '09:30', end_time: '17:30', notes: '' });
  const [leaveForm, setLeaveForm] = useState({ batch_id: '', from_date: '', to_date: '', reason: '' });

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [avRes, slRes, tlRes, bRes] = await Promise.all([
        api.get('/trainer-availability'),
        api.get('/student-leaves'),
        api.get('/trainer-leaves'),
        api.get('/batches'),
      ]);
      setSlots(avRes.data.availability || []);
      setStudentLeaves(slRes.data.student_leaves || []);
      setTrainerLeaves(tlRes.data.trainer_leaves || []);
      setBatches(bRes.data.batches || []);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const addSlot = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/trainer-availability', form);
      toast.success('Availability slot added.');
      setForm({ available_from: '', available_to: '', start_time: '09:30', end_time: '17:30', notes: '' });
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const submitTrainerLeave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.post('/trainer-leaves', {
        ...leaveForm,
        batch_id: leaveForm.batch_id ? Number(leaveForm.batch_id) : null,
      });
      toast.success(data.message);
      setLeaveForm({ batch_id: '', from_date: '', to_date: '', reason: '' });
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const reviewStudentLeave = async (leaveId, status) => {
    try {
      const { data } = await api.patch(`/student-leaves/${leaveId}/review`, { status });
      toast.success(data.message);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const confirmRemoveSlot = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await api.delete(`/trainer-availability/${deleteTarget.id}`);
      toast.success('Slot removed.');
      setDeleteTarget(null);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  const tabs = [
    { key: 'student_leaves', label: `Student Leave Requests (${studentLeaves.length})` },
    { key: 'trainer_leave', label: `My Leave Applications (${trainerLeaves.length})` },
    { key: 'availability', label: `Training Availability (${slots.length})` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/trainer/dashboard' }, { label: 'Leave & Availability' }]}
        title="Leave Management & Availability"
        subtitle="Approve or reject batch student leave requests, apply for trainer leave, and publish open teaching windows."
      />

      <Tabs items={tabs} activeKey={tab} onChange={setTab} />

      {tab === 'student_leaves' && (
        <Card className="p-5 space-y-3">
          {studentLeaves.length === 0 ? (
            <EmptyState icon={CalendarClock} title="No student leave requests" description="Leave requests submitted by students in your batches appear here." />
          ) : (
            <div className="divide-y divide-[#EDF1FE]">
              {studentLeaves.map((l) => (
                <div key={l.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-bold text-[#11156B]">{l.student?.name} ({l.student?.user_code}) · {l.batch?.name}</p>
                    <p className="text-slate-600">{formatDate(l.from_date)} to {formatDate(l.to_date)} · {l.reason}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge status={l.status}>{l.status}</Badge>
                    {l.status === 'pending' && (
                      <>
                        <Button size="sm" onClick={() => reviewStudentLeave(l.id, 'approved')}>
                          <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => reviewStudentLeave(l.id, 'rejected')}>
                          <XCircle className="h-3.5 w-3.5" /> Reject
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'trainer_leave' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="p-6">
            <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Apply for Trainer Leave</h2>
            <form onSubmit={submitTrainerLeave} className="space-y-3.5">
              <Select label="Affected Batch (Optional)" value={leaveForm.batch_id} onChange={(e) => setLeaveForm({ ...leaveForm, batch_id: e.target.value })}>
                <option value="">All My Batches</option>
                {batches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.batch_code})</option>)}
              </Select>
              <Input label="From Date" type="date" value={leaveForm.from_date} onChange={(e) => setLeaveForm({ ...leaveForm, from_date: e.target.value })} required />
              <Input label="To Date" type="date" value={leaveForm.to_date} onChange={(e) => setLeaveForm({ ...leaveForm, to_date: e.target.value })} required />
              <Textarea label="Reason" rows={2} value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} required />
              <Button type="submit" loading={saving} className="w-full"><Plus className="h-4 w-4" /> Submit Leave Request</Button>
            </form>
          </Card>

          <Card className="p-6 lg:col-span-2 space-y-3">
            <h2 className="font-display text-base font-bold text-[#11156B]">My Submitted Leave Requests</h2>
            {trainerLeaves.length === 0 ? (
              <p className="text-xs text-slate-500">No trainer leave requests submitted yet.</p>
            ) : (
              <div className="divide-y divide-[#EDF1FE]">
                {trainerLeaves.map((tl) => (
                  <div key={tl.id} className="py-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold text-[#11156B]">{formatDate(tl.from_date)} to {formatDate(tl.to_date)} {tl.batch ? `· ${tl.batch.name}` : ''}</p>
                      <p className="text-slate-600">{tl.reason}</p>
                    </div>
                    <Badge status={tl.status}>{tl.status}</Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'availability' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="p-6">
            <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Add Availability Window</h2>
            <form onSubmit={addSlot} className="space-y-3.5">
              <Input label="From Date" type="date" value={form.available_from} onChange={(e) => setForm({ ...form, available_from: e.target.value })} required />
              <Input label="To Date" type="date" value={form.available_to} onChange={(e) => setForm({ ...form, available_to: e.target.value })} required />
              <div className="grid grid-cols-2 gap-3">
                <Input label="Start Time" type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} />
                <Input label="End Time" type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} />
              </div>
              <Textarea label="Notes" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              <Button type="submit" loading={saving} className="w-full"><Plus className="h-4 w-4" />Save Availability</Button>
            </form>
          </Card>

          <Card className="p-6 lg:col-span-2">
            <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Published Availability Slots</h2>
            {slots.length === 0 ? (
              <EmptyState icon={CalendarClock} title="No availability windows" description="Publish your free training windows." />
            ) : (
              <div className="space-y-3">
                {slots.map((slot) => (
                  <div key={slot.id} className="flex items-center justify-between gap-3 rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3.5 text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[#11156B]">
                          {formatDate(slot.available_from)} → {formatDate(slot.available_to)}
                        </span>
                        <Badge status={slot.status}>{slot.status}</Badge>
                      </div>
                      <p className="mt-1 text-slate-500">
                        {slot.start_time || '09:30'} – {slot.end_time || '17:30'} {slot.notes ? `· ${slot.notes}` : ''}
                      </p>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(slot)}>
                      <Trash2 className="h-4 w-4 text-rose-600" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmRemoveSlot}
        loading={saving}
        title="Remove Availability Slot"
        message="Remove this training availability window?"
      />
    </div>
  );
}
