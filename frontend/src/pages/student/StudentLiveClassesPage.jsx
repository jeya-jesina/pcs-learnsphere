import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, CalendarOff, Clock, ExternalLink, Lock, Plus, RefreshCw, RotateCcw, Search, Video } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { extractUniqueOptions, matchesSearch } from '../../utils/filters';
import { formatDate, getApiErrorMessage, showApiErrorToast } from '../../utils/formatters';

export function StudentLiveClassesPage() {
  const mountedRef = useRef(true);
  const [classes, setClasses] = useState([]);
  const [batches, setBatches] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [reallocations, setReallocations] = useState([]);
  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [reallocOpen, setReallocOpen] = useState(false);
  const [leaveForm, setLeaveForm] = useState({ batch_id: '', from_date: '', to_date: '', reason: '' });
  const [reallocForm, setReallocForm] = useState({
    current_batch_id: '',
    missed_from_date: '',
    missed_to_date: '',
    reason: '',
    request_details: '',
  });
  const [saving, setSaving] = useState(false);
  const [docViewer, setDocViewer] = useState(null);

  const openViewOnlyNote = async (note) => {
    try {
      const res = await api.get(`/batch-notes/${note.id}/view`, { responseType: 'blob' });
      const completedViaMaterials = res.headers?.['x-lesson-completed'] === '1';
      const progressPct = res.headers?.['x-course-progress'];
      if (completedViaMaterials) {
        toast.success(
          progressPct !== undefined
            ? `Lesson marked Completed through Study Materials (${progressPct}% course progress). Attendance remains unchanged.`
            : 'Lesson marked Completed through Study Materials. Attendance remains unchanged.'
        );
      }
      const mime = res.headers?.['content-type'] || note.file_mime || 'application/pdf';
      if (mime.startsWith('text/')) {
        const textContent = await res.data.text();
        setDocViewer({ title: note.title, mime, textContent, url: null });
        return;
      }
      const url = URL.createObjectURL(res.data);
      setDocViewer({ title: note.title, mime, url, textContent: null });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to open notes document.'));
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadData = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([
      api.get('/live-classes'),
      api.get('/batches'),
      api.get('/student-leaves'),
      api.get('/reallocation-requests'),
    ])
      .then(([clsRes, bRes, lRes, rRes]) => {
        if (!mountedRef.current) return;
        setClasses(clsRes.data.live_classes || []);
        const bList = bRes.data.batches || [];
        setBatches(bList);
        setLeaves(lRes.data.student_leaves || []);
        setReallocations(rRes.data.reallocation_requests || []);
        if (bList.length) {
          setLeaveForm((p) => (p.batch_id ? p : { ...p, batch_id: String(bList[0].id) }));
          setReallocForm((p) => (p.current_batch_id ? p : { ...p, current_batch_id: String(bList[0].id) }));
        }
      })
      .catch((err) => {
        if (!mountedRef.current) return;
        const msg = showApiErrorToast(err);
        setError(msg);
      })
      .finally(() => {
        if (mountedRef.current) setLoading(false);
      });
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleJoinClass = async (cls) => {
    try {
      const { data } = await api.post(`/live-classes/${cls.id}/join`);
      window.open(data.meeting_url, '_blank', 'noopener,noreferrer');
      toast.success('Join recorded. Opening class meeting room...');
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const submitLeave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.post('/student-leaves', {
        ...leaveForm,
        batch_id: Number(leaveForm.batch_id),
      });
      toast.success(data.message);
      setLeaveOpen(false);
      setLeaveForm((p) => ({ ...p, from_date: '', to_date: '', reason: '' }));
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const submitReallocation = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.post('/reallocation-requests', {
        ...reallocForm,
        current_batch_id: Number(reallocForm.current_batch_id),
      });
      toast.success(data.message);
      setReallocOpen(false);
      setReallocForm((p) => ({ ...p, missed_from_date: '', missed_to_date: '', reason: '', request_details: '' }));
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const batchOptions = useMemo(
    () => extractUniqueOptions(classes, (c) => c.batch?.id ?? c.batch_id, (c) => c.batch?.name),
    [classes]
  );

  const filteredClasses = useMemo(() => {
    return classes.filter((cls) => {
      if (batchFilter && String(cls.batch?.id ?? cls.batch_id ?? '') !== String(batchFilter)) return false;
      if (statusFilter) {
        const access = cls.access_state || {};
        const canJoin = Boolean(access.can_join && cls.meeting_url);
        if (statusFilter === 'active' && !canJoin && cls.status !== 'live') return false;
        if (statusFilter === 'scheduled' && !['scheduled', 'upcoming'].includes(access.state) && cls.status !== 'scheduled' && cls.status !== 'rescheduled') return false;
        if (statusFilter === 'completed' && cls.status !== 'completed') return false;
        if (statusFilter === 'inactive' && !['expired', 'inactive', 'cancelled'].includes(access.state) && !['cancelled', 'holiday'].includes(cls.status)) return false;
      }
      return matchesSearch(
        [
          cls.title,
          cls.current_topic_title,
          cls.category_name,
          cls.current_module_title,
          cls.course?.title,
          cls.batch?.name,
          cls.current_day_number ? `Day ${cls.current_day_number}` : '',
          ...(cls.current_topics || []),
        ],
        search
      );
    });
  }, [classes, batchFilter, statusFilter, search]);

  const hasActiveFilters = Boolean(search.trim() || batchFilter || statusFilter);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/student/dashboard' }, { label: 'Classes, Leave & Reallocation' }]}
        title="Live Classes, Attendance & Notes"
        subtitle="Meeting links unlock strictly during your scheduled class window and deactivate after class ends. View Trainer-uploaded Day & Topic materials inside the portal (no download)."
        actions={
          batches.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setLeaveOpen(true)}>
                <Plus className="h-4 w-4" /> Apply for Leave
              </Button>
              <Button variant="secondary" onClick={() => setReallocOpen(true)}>
                <RefreshCw className="h-4 w-4" /> Long Absence Reallocation
              </Button>
            </div>
          )
        }
      />

      {classes.length > 0 && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="w-full md:w-48 lg:w-52 shrink-0">
              <Select
                value={batchFilter}
                onChange={(e) => setBatchFilter(e.target.value)}
                aria-label="All Batches"
              >
                <option value="">All Batches</option>
                {batchOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="w-full md:w-48 lg:w-52 shrink-0">
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="All Statuses"
              >
                <option value="">All Statuses</option>
                <option value="active">Active (Join Now)</option>
                <option value="scheduled">Scheduled / Upcoming</option>
                <option value="completed">Completed</option>
                <option value="inactive">Inactive / Cancelled</option>
              </Select>
            </div>

            <div className="w-full md:flex-1 min-w-0">
              <Input
                icon={Search}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search topic, module, course, or batch..."
                aria-label="Search topic, module, course, or batch..."
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Showing {filteredClasses.length} of {classes.length} items
            </span>
            {hasActiveFilters && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSearch('');
                  setBatchFilter('');
                  setStatusFilter('');
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Clear Filters
              </Button>
            )}
          </div>
        </Card>
      )}

      {filteredClasses.length === 0 ? (
        <EmptyState
          icon={Video}
          title={classes.length === 0 ? 'No live classes scheduled yet' : 'No matching live classes'}
          description={
            classes.length === 0
              ? 'Scheduled live classes for your allocated batch categories will appear here.'
              : 'Try adjusting your search or filter criteria.'
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredClasses.map((cls) => {
            const access = cls.access_state || {};
            const canJoin = Boolean(access.can_join && cls.meeting_url);
            const joinedAt = cls.my_attendance?.join_clicked_at;
            const attStatus = cls.my_attendance?.status;
            const moduleLabel = cls.current_module_number
              ? `Module ${cls.current_module_number} — ${cls.current_module_title}`
              : (cls.current_module_title && cls.current_module_title !== (cls.category_name || cls.course?.title)
                  ? cls.current_module_title
                  : null);

            return (
              <Card key={cls.id} hover className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="navy">{cls.category_name || cls.course?.title}</Badge>
                      {moduleLabel && <Badge tone="blue">{moduleLabel}</Badge>}
                      {cls.current_day_number && <Badge tone="purple">Day {cls.current_day_number}</Badge>}
                      <Badge tone="slate">{cls.platform === 'google_meet' ? 'Google Meet' : 'Zoom'}</Badge>
                      {attStatus && <Badge status={attStatus}>{attStatus.replace('_', ' ')}</Badge>}
                    </div>
                    <h3 className="mt-2 font-display text-base font-extrabold text-[#11156B]">
                      {cls.current_topic_title || cls.title}
                    </h3>
                    {cls.batch?.name && (
                      <p className="text-xs text-slate-500">
                        {cls.batch.name}
                      </p>
                    )}
                    {(cls.replacement_trainer?.name || cls.trainer?.name) && (
                      <p className="text-xs text-slate-600">
                        Trainer: {(cls.replacement_trainer || cls.trainer).name}
                        {(cls.replacement_trainer || cls.trainer).user_code
                          ? ` (${(cls.replacement_trainer || cls.trainer).user_code})`
                          : ''}
                      </p>
                    )}
                    {cls.current_topics?.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {cls.current_topics.map((topic) => (
                          <span key={topic} className="rounded-md bg-[#EEF2FF] px-2 py-0.5 text-[11px] font-medium text-[#2638A8]">
                            {topic}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <Badge status={access.state || cls.status}>{access.state || cls.status}</Badge>
                </div>

                {cls.cancellation_reason && (
                  <p className="text-xs rounded-lg bg-rose-50 border border-rose-200 px-3 py-1.5 text-rose-700">
                    {cls.status.toUpperCase()}: {cls.cancellation_reason}
                  </p>
                )}

                {cls.batch_notes?.length > 0 && (
                  <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-2.5 space-y-1.5">
                    <p className="text-[11px] font-bold text-[#11156B]">Day Notes & Documents (View Only)</p>
                    <div className="flex flex-wrap gap-1.5">
                      {cls.batch_notes.map((n) => (
                        <Button
                          key={n.id}
                          size="sm"
                          variant="outline"
                          onClick={() => n.has_file ? openViewOnlyNote(n) : setDocViewer({ title: n.title, mime: 'text/plain', textContent: n.content || 'No additional notes.', url: null })}
                        >
                          <ArrowUpRight className="h-3 w-3" /> {n.title}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF1FE] pt-3 text-xs">
                  <div>
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#11156B]">
                      <Video className="h-4 w-4 text-[#4F6BED]" />
                      {formatDate(cls.scheduled_at, true, cls.timezone || access.timezone || 'Asia/Kolkata')} ({cls.duration_minutes}m)
                    </span>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {canJoin
                        ? (joinedAt ? `Joined at ${formatDate(joinedAt, true, cls.timezone || access.timezone || 'Asia/Kolkata')}` : 'Meeting link is Active — Join Class available')
                        : (access.state === 'upcoming' || access.state === 'scheduled')
                        ? (access.activate_at ? `Scheduled — Link activates at ${formatDate(access.activate_at, true, cls.timezone || access.timezone || 'Asia/Kolkata')}` : 'Scheduled — Join Class button activates at class start time')
                        : (access.state === 'expired' || access.state === 'inactive' || cls.status === 'completed')
                        ? 'Inactive — Meeting link deactivated'
                        : `Session ${access.state || cls.status}`}
                    </p>
                  </div>

                  {canJoin ? (
                    <Button size="sm" onClick={() => handleJoinClass(cls)}>
                      {joinedAt ? 'Rejoin Class' : 'Join Class'}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" disabled>
                      {(access.state === 'upcoming' || access.state === 'scheduled') ? <Clock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                      {(access.state === 'upcoming' || access.state === 'scheduled') ? 'Scheduled (Locked)' : access.state === 'cancelled' || cls.status === 'cancelled' ? 'Cancelled' : 'Inactive'}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {leaves.length > 0 && (
        <Card className="p-5 space-y-3">
          <h3 className="font-bold text-[#11156B] flex items-center gap-2"><CalendarOff className="h-4 w-4 text-[#2638A8]" /> My Leave Requests</h3>
          <div className="divide-y divide-[#EDF1FE]">
            {leaves.map((l) => (
              <div key={l.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold text-[#11156B]">{l.batch?.name} · {formatDate(l.from_date)} to {formatDate(l.to_date)}</p>
                  <p className="text-slate-500">{l.reason}{l.response_reason ? ` — Note: ${l.response_reason}` : ''}</p>
                </div>
                <Badge status={l.status}>{l.status}</Badge>
              </div>
            ))}
          </div>
        </Card>
      )}

      {reallocations.length > 0 && (
        <Card className="p-5 space-y-3">
          <h3 className="font-bold text-[#11156B] flex items-center gap-2"><RefreshCw className="h-4 w-4 text-[#2638A8]" /> Long-Absence Reallocation & Continuation Requests</h3>
          <div className="divide-y divide-[#EDF1FE]">
            {reallocations.map((r) => (
              <div key={r.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-[#11156B]">
                    {r.course?.title} · {r.current_batch?.name} ({formatDate(r.missed_from_date)} to {formatDate(r.missed_to_date)})
                  </p>
                  <p className="text-slate-500">{r.reason} — {r.request_details}</p>
                  {r.target_batch && <p className="text-emerald-700 font-semibold">Reallocated Batch: {r.target_batch.name} ({r.target_batch.batch_code})</p>}
                  {r.assigned_trainer && <p className="text-emerald-700 font-semibold">Continuation Trainer: {r.assigned_trainer.name}</p>}
                  {r.admin_notes && <p className="text-slate-500">Super Admin Note: {r.admin_notes}</p>}
                </div>
                <Badge status={r.status}>{r.status.replace('_', ' ')}</Badge>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Modal open={leaveOpen} onClose={() => setLeaveOpen(false)} title="Apply for Batch Leave">
        <form onSubmit={submitLeave} className="space-y-3.5">
          <Select label="Batch" value={leaveForm.batch_id} onChange={(e) => setLeaveForm({ ...leaveForm, batch_id: e.target.value })} required>
            {batches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.batch_code})</option>)}
          </Select>
          <div className="grid grid-cols-2 gap-3">
            <Input label="From Date" type="date" value={leaveForm.from_date} onChange={(e) => setLeaveForm({ ...leaveForm, from_date: e.target.value })} required />
            <Input label="To Date" type="date" value={leaveForm.to_date} onChange={(e) => setLeaveForm({ ...leaveForm, to_date: e.target.value })} required />
          </div>
          <Textarea label="Leave Reason" rows={3} placeholder="Explain the reason for your leave request" value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} required />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setLeaveOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Submit Leave Request</Button>
          </div>
        </form>
      </Modal>

      <Modal open={reallocOpen} onClose={() => setReallocOpen(false)} title="Long-Absence Reallocation / Continuation Request" subtitle="If you missed 10–14 days or consecutive sessions, request PCS Super Admin to assign a continuation trainer or suitable batch while preserving your history.">
        <form onSubmit={submitReallocation} className="space-y-3.5">
          <Select label="Current Batch" value={reallocForm.current_batch_id} onChange={(e) => setReallocForm({ ...reallocForm, current_batch_id: e.target.value })} required>
            {batches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.course?.title})</option>)}
          </Select>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Missed From Date" type="date" value={reallocForm.missed_from_date} onChange={(e) => setReallocForm({ ...reallocForm, missed_from_date: e.target.value })} required />
            <Input label="Missed To Date" type="date" value={reallocForm.missed_to_date} onChange={(e) => setReallocForm({ ...reallocForm, missed_to_date: e.target.value })} required />
          </div>
          <Input label="Reason for Missing Classes" placeholder="e.g., Medical emergency / University exams" value={reallocForm.reason} onChange={(e) => setReallocForm({ ...reallocForm, reason: e.target.value })} required />
          <Textarea label="Request Details" rows={3} placeholder="Explain what topics you missed and whether you need a continuation trainer or batch transfer..." value={reallocForm.request_details} onChange={(e) => setReallocForm({ ...reallocForm, request_details: e.target.value })} required />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReallocOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Submit to Super Admin</Button>
          </div>
        </form>
      </Modal>
      <Modal
        open={Boolean(docViewer)}
        onClose={() => {
          if (docViewer?.url) URL.revokeObjectURL(docViewer.url);
          setDocViewer(null);
        }}
        title={docViewer?.title || 'View-Only Class Material'}
        subtitle="Protected preview (downloads disabled)"
        maxWidth="max-w-4xl"
      >
        {docViewer && (
          <div onContextMenu={(e) => e.preventDefault()} className="select-none space-y-3">
            {docViewer.textContent ? (
              <pre className="whitespace-pre-wrap rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 text-xs text-slate-700 leading-relaxed max-h-[70vh] overflow-y-auto font-sans">
                {docViewer.textContent}
              </pre>
            ) : docViewer.mime?.startsWith('image/') ? (
              <img src={docViewer.url} alt={docViewer.title} className="max-h-[70vh] mx-auto rounded-xl" />
            ) : (
              <iframe title={docViewer.title} src={`${docViewer.url}#toolbar=0&navpanes=0`} className="w-full h-[70vh] rounded-xl border border-[#E2E7FB]" />
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
