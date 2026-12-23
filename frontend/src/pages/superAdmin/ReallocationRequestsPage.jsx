import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, RefreshCw, Users, XCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { extractUniqueOptions, matchesSearch } from '../../utils/filters';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toMinutes(timeStr) {
  if (!timeStr) return null;
  const parts = String(timeStr).trim().split(':');
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function formatTime12(timeStr) {
  const mins = toMinutes(timeStr);
  if (mins === null) return '';
  const h24 = Math.floor(mins / 60) % 24;
  const m = String(mins % 60).padStart(2, '0');
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${m} ${ampm}`;
}

function describeBatchTiming(batch) {
  if (!batch) return 'Schedule not configured';
  if (batch.schedule_summary) return batch.schedule_summary;
  const days = Array.isArray(batch.class_days) && batch.class_days.length > 0 ? batch.class_days.join(' / ') : '';
  const time = batch.start_time
    ? `${formatTime12(batch.start_time)}${batch.end_time ? ` - ${formatTime12(batch.end_time)}` : ''}`
    : '';
  return [days, time].filter(Boolean).join(' · ') || 'Schedule not configured';
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function schedulesOverlap(batch, candidate) {
  if (!batch?.start_time || !candidate?.start_time || !candidate?.end_time) return false;
  if (candidate.start_date && batch.end_date && candidate.start_date > String(batch.end_date).slice(0, 10)) return false;
  if (batch.start_date && candidate.end_date && String(batch.start_date).slice(0, 10) > candidate.end_date) return false;
  const bDays = Array.isArray(batch.class_days) ? batch.class_days.map((d) => String(d).slice(0, 3).toLowerCase()) : [];
  const cDays = Array.isArray(candidate.class_days) ? candidate.class_days.map((d) => String(d).slice(0, 3).toLowerCase()) : [];
  if (bDays.length > 0 && cDays.length > 0 && !bDays.some((d) => cDays.includes(d))) return false;
  const bStart = toMinutes(batch.start_time);
  const bEnd = batch.end_time ? toMinutes(batch.end_time) : (bStart !== null ? bStart + 60 : null);
  const cStart = toMinutes(candidate.start_time);
  const cEnd = toMinutes(candidate.end_time);
  if (bStart === null || bEnd === null || cStart === null || cEnd === null) return false;
  return bStart < cEnd && cStart < bEnd;
}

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
    catchup_start_date: todayIso(),
    catchup_end_date: addDaysIso(14),
    catchup_days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    catchup_start_time: '14:00',
    catchup_end_time: '16:00',
    catchup_platform: 'google_meet',
    catchup_meeting_url: '',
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
    const regStart = toMinutes(req.current_batch?.start_time);
    const regEnd = toMinutes(req.current_batch?.end_time);
    // Suggest a non-overlapping default slot (if regular batch ends before 17:00, start 1 hour after; else morning 08:00-10:00)
    let defStart = '14:00';
    let defEnd = '16:00';
    if (regStart !== null && regEnd !== null) {
      if (regEnd <= 16 * 60) {
        const s = Math.min(regEnd + 60, 20 * 60);
        const e = Math.min(s + 120, 22 * 60);
        defStart = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
        defEnd = `${String(Math.floor(e / 60)).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}`;
      } else {
        defStart = '08:00';
        defEnd = '10:00';
      }
    }
    const defaultDays =
      Array.isArray(req.current_batch?.class_days) && req.current_batch.class_days.length > 0
        ? req.current_batch.class_days
        : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    setResolveForm({
      action: hasBatches ? 'reallocate_batch' : 'assign_trainer',
      target_batch_id: req.suitable_batches?.[0]?.id ? String(req.suitable_batches[0].id) : '',
      assigned_trainer_id: req.qualified_trainers?.[0]?.id ? String(req.qualified_trainers[0].id) : '',
      catchup_start_date: todayIso(),
      catchup_end_date: addDaysIso(14),
      catchup_days: defaultDays,
      catchup_start_time: defStart,
      catchup_end_time: defEnd,
      catchup_platform: 'google_meet',
      catchup_meeting_url: '',
      admin_notes: '',
    });
  };

  const toggleCatchupDay = (day) => {
    setResolveForm((prev) => {
      const exists = prev.catchup_days.includes(day);
      return {
        ...prev,
        catchup_days: exists ? prev.catchup_days.filter((d) => d !== day) : [...prev.catchup_days, day],
      };
    });
  };

  const liveTimingConflict = useMemo(() => {
    if (!resolveModal || resolveForm.action !== 'assign_trainer') return null;
    if (!resolveForm.catchup_days.length || !resolveForm.catchup_start_time || !resolveForm.catchup_end_time) return null;
    const candidate = {
      start_date: resolveForm.catchup_start_date,
      end_date: resolveForm.catchup_end_date,
      class_days: resolveForm.catchup_days,
      start_time: resolveForm.catchup_start_time,
      end_time: resolveForm.catchup_end_time,
    };
    const batches =
      Array.isArray(resolveModal.student_active_schedules) && resolveModal.student_active_schedules.length > 0
        ? resolveModal.student_active_schedules
        : resolveModal.current_batch
          ? [resolveModal.current_batch]
          : [];
    return batches.find((b) => schedulesOverlap(b, candidate)) || null;
  }, [resolveModal, resolveForm]);

  const handleResolve = async (e) => {
    e.preventDefault();
    if (!resolveModal) return;
    if (resolveForm.action === 'assign_trainer') {
      if (!resolveForm.catchup_days.length) {
        toast.error('Please select at least one catch-up class day.');
        return;
      }
      if (resolveForm.catchup_end_time <= resolveForm.catchup_start_time) {
        toast.error('Catch-up end time must be after start time.');
        return;
      }
    }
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
        payload.catchup_start_date = resolveForm.catchup_start_date;
        payload.catchup_end_date = resolveForm.catchup_end_date;
        payload.catchup_days = resolveForm.catchup_days;
        payload.catchup_start_time = resolveForm.catchup_start_time;
        payload.catchup_end_time = resolveForm.catchup_end_time;
        payload.catchup_platform = resolveForm.catchup_platform || undefined;
        payload.catchup_meeting_url = resolveForm.catchup_meeting_url.trim() || undefined;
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
                  <p className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#2638A8]">
                    <CalendarClock className="h-3.5 w-3.5" />
                    Regular Batch Timing: {describeBatchTiming(req.current_batch)}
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
                {req.catchup_schedule_summary && (
                  <p className="text-emerald-700 font-semibold">
                    Catch-up Schedule: {req.catchup_schedule_summary}
                    {req.catchup_start_date && req.catchup_end_date
                      ? ` (${formatDate(req.catchup_start_date)} to ${formatDate(req.catchup_end_date)})`
                      : ''}
                    {req.catchup_meeting_url ? ` · Link: ${req.catchup_meeting_url}` : ''}
                  </p>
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

          {resolveModal?.current_batch && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <p className="font-bold flex items-center gap-1.5">
                <CalendarClock className="h-3.5 w-3.5" />
                Regular Batch Timing (Avoid Clash): {resolveModal.current_batch.name}
              </p>
              <p className="mt-0.5 text-amber-800">
                {describeBatchTiming(resolveModal.current_batch)} — Pick a different timing for catch-up classes so the student can attend both regular and missed sessions.
              </p>
            </div>
          )}

          {resolveForm.action === 'assign_trainer' && (
            <div className="space-y-3 rounded-xl border border-[#E2E7FB] bg-[#F8FAFC] p-3.5">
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Catch-up Start Date"
                  type="date"
                  value={resolveForm.catchup_start_date}
                  onChange={(e) => setResolveForm({ ...resolveForm, catchup_start_date: e.target.value })}
                  required
                />
                <Input
                  label="Catch-up End Date"
                  type="date"
                  value={resolveForm.catchup_end_date}
                  onChange={(e) => setResolveForm({ ...resolveForm, catchup_end_date: e.target.value })}
                  required
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-[#171A35]">Catch-up Class Days</label>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((day) => {
                    const selected = resolveForm.catchup_days.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleCatchupDay(day)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                          selected
                            ? 'border-[#11156B] bg-[#11156B] text-white'
                            : 'border-[#CBD5E1] bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Catch-up Start Time"
                  type="time"
                  value={resolveForm.catchup_start_time}
                  onChange={(e) => setResolveForm({ ...resolveForm, catchup_start_time: e.target.value })}
                  required
                />
                <Input
                  label="Catch-up End Time"
                  type="time"
                  value={resolveForm.catchup_end_time}
                  onChange={(e) => setResolveForm({ ...resolveForm, catchup_end_time: e.target.value })}
                  required
                />
              </div>

              {liveTimingConflict && (
                <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    Timing clash! This slot overlaps with regular batch <strong>{liveTimingConflict.name}</strong> ({describeBatchTiming(liveTimingConflict)}). Choose a different timing.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select
                  label="Meeting Platform (Optional)"
                  value={resolveForm.catchup_platform}
                  onChange={(e) => setResolveForm({ ...resolveForm, catchup_platform: e.target.value })}
                >
                  <option value="google_meet">Google Meet</option>
                  <option value="zoom">Zoom</option>
                  <option value="teams">Microsoft Teams</option>
                  <option value="other">Other</option>
                </Select>
                <Input
                  label="Meeting Link (Optional)"
                  type="url"
                  placeholder="https://meet.google.com/..."
                  value={resolveForm.catchup_meeting_url}
                  onChange={(e) => setResolveForm({ ...resolveForm, catchup_meeting_url: e.target.value })}
                />
              </div>
            </div>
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
            <Button type="submit" loading={saving} disabled={Boolean(liveTimingConflict)}>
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
