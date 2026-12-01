import { useEffect, useState } from 'react';
import { CalendarClock, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Textarea } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function TrainerAvailabilityPage() {
  const [slots, setSlots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    available_from: '',
    available_to: '',
    start_time: '09:30',
    end_time: '17:30',
    notes: '',
  });

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/trainer-availability');
      setSlots(data.availability || []);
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
    api
      .get('/trainer-availability')
      .then(({ data }) => {
        if (active) setSlots(data.availability || []);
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

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/trainer/dashboard' }, { label: 'Availability & Schedule' }]}
        title="Trainer Availability & Schedule"
        subtitle="Publish your open training windows for PCS Trainer Sharing requests."
      />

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
          <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Published Slots</h2>
          {slots.length === 0 ? (
            <EmptyState
              icon={CalendarClock}
              title="No availability slots published"
              description="Add your available date range on the left so PCS Super Admin can schedule you for cohorts."
            />
          ) : (
            <div className="space-y-3">
              {slots.map((s) => (
                <div key={s.id} className="flex items-center justify-between rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-4">
                  <div className="flex items-start gap-3">
                    <CalendarClock className="h-5 w-5 text-[#2638A8] mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-[#11156B]">
                        {formatDate(s.available_from)} – {formatDate(s.available_to)}
                      </p>
                      <p className="text-xs text-slate-500">{s.start_time} – {s.end_time} · {s.notes || 'Open for cohorts'}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge status={s.status}>{s.status}</Badge>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(s)}
                      className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      aria-label="Remove availability slot"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmRemoveSlot}
        title="Remove Availability Slot"
        message="Remove this training availability window from your schedule?"
        confirmLabel="Remove"
        loading={saving}
      />
    </div>
  );
}
