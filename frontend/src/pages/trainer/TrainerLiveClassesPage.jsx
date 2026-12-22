import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, CheckCircle2, ClipboardCheck, Clock, ExternalLink, Lock, RotateCcw, Search, Video } from 'lucide-react';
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
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function TrainerLiveClassesPage() {
  const [classes, setClasses] = useState([]);
  const [classUpdates, setClassUpdates] = useState([]);
  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [completeModal, setCompleteModal] = useState(null);
  const [roster, setRoster] = useState([]);
  const [docViewer, setDocViewer] = useState(null);
  const [completeForm, setCompleteForm] = useState({
    topic_covered: '',
    day_number: '',
    class_date: '',
    actual_start_time: '',
    actual_end_time: '',
    class_summary: '',
    note_title: '',
    note_content: '',
    notes_file: null,
    tasks_assigned: '',
    task_title: '',
    student_participation: 'Active participation across cohort',
    completion_status: 'completed',
    additional_remarks: '',
  });
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [clsRes, updRes] = await Promise.all([
        api.get('/live-classes'),
        api.get('/class-updates'),
      ]);
      setClasses(clsRes.data.live_classes || []);
      setClassUpdates(updRes.data.class_updates || []);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCompleteWorkflow = async (liveClass) => {
    try {
      const { data } = await api.get(`/live-classes/${liveClass.id}/attendance`);
      setRoster((data.roster || []).map((r) => ({
        ...r,
        status: !r.status || r.status === 'joined_pending' ? 'present' : r.status,
      })));
      setCompleteModal(liveClass);
      const sessionTz = liveClass.timezone || liveClass.access_state?.timezone || 'Asia/Kolkata';
      const startDt = liveClass.scheduled_at ? new Date(liveClass.scheduled_at) : new Date();
      const formatLocalDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: sessionTz }).format(d);
      const formatLocalTime = (d) => new Intl.DateTimeFormat('en-GB', { timeZone: sessionTz, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
      const dayNum = liveClass.current_day_number || liveClass.lesson?.day_number || '';
      const topicTitle = liveClass.current_topic_title || liveClass.topic_title || liveClass.lesson?.title || liveClass.title || '';
      setCompleteForm({
        topic_covered: topicTitle,
        day_number: dayNum ? String(dayNum) : '',
        class_date: liveClass.class_date ? String(liveClass.class_date).slice(0, 10) : formatLocalDate(startDt),
        actual_start_time: formatLocalTime(startDt),
        actual_end_time: liveClass.end_time ? formatLocalTime(new Date(liveClass.end_time)) : '',
        class_summary: '',
        note_title: dayNum ? `Day ${dayNum} Notes — ${topicTitle}` : `Notes — ${topicTitle}`,
        note_content: '',
        notes_file: null,
        tasks_assigned: '',
        task_title: '',
        student_participation: 'Active participation across cohort',
        completion_status: 'completed',
        additional_remarks: '',
      });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const openViewOnlyNote = async (note) => {
    try {
      const res = await api.get(`/batch-notes/${note.id}/view`, { responseType: 'blob' });
      const mime = res.headers?.['content-type'] || note.file_mime || 'application/pdf';
      if (mime.startsWith('text/')) {
        const textContent = await res.data.text();
        setDocViewer({ title: note.title, mime, textContent, url: null });
        return;
      }
      const url = URL.createObjectURL(res.data);
      setDocViewer({ title: note.title, mime, url, textContent: null });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to open document.'));
    }
  };

  const submitCompleteSession = async (e) => {
    e.preventDefault();
    if (!completeModal) return;
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('topic_covered', completeForm.topic_covered);
      if (completeForm.day_number) fd.append('day_number', completeForm.day_number);
      if (completeForm.class_date) fd.append('class_date', completeForm.class_date);
      if (completeForm.actual_start_time) fd.append('actual_start_time', completeForm.actual_start_time);
      if (completeForm.actual_end_time) fd.append('actual_end_time', completeForm.actual_end_time);
      fd.append('class_summary', completeForm.class_summary);
      fd.append('session_notes', completeForm.class_summary);
      if (completeForm.note_title) fd.append('note_title', completeForm.note_title);
      if (completeForm.note_content) fd.append('note_content', completeForm.note_content);
      if (completeForm.notes_file) fd.append('notes_file', completeForm.notes_file);
      if (completeForm.tasks_assigned) fd.append('tasks_assigned', completeForm.tasks_assigned);
      if (completeForm.task_title) fd.append('task_title', completeForm.task_title);
      if (completeForm.student_participation) fd.append('student_participation', completeForm.student_participation);
      fd.append('completion_status', completeForm.completion_status);
      if (completeForm.additional_remarks) fd.append('additional_remarks', completeForm.additional_remarks);

      roster.forEach((r, idx) => {
        fd.append(`records[${idx}][student_id]`, String(r.student_id));
        fd.append(`records[${idx}][status]`, r.status);
        if (r.remarks) fd.append(`records[${idx}][remarks]`, r.remarks);
      });

      const { data } = await api.post(`/live-classes/${completeModal.id}/class-update`, fd);
      toast.success(data.message);
      setCompleteModal(null);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleJoinAsTrainer = async (cls) => {
    try {
      const { data } = await api.post(`/live-classes/${cls.id}/join`);
      window.open(data.meeting_url || cls.meeting_url, '_blank', 'noopener,noreferrer');
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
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
        const accessState = cls.access_state?.state || '';
        const meetingStatus = cls.access_state?.meeting_status || '';
        if (statusFilter === 'active' && meetingStatus !== 'active' && cls.status !== 'live') return false;
        if (statusFilter === 'scheduled' && !['scheduled', 'upcoming'].includes(accessState) && cls.status !== 'scheduled' && cls.status !== 'rescheduled') return false;
        if (statusFilter === 'completed' && cls.status !== 'completed') return false;
        if (statusFilter === 'cancelled' && !['cancelled', 'holiday'].includes(cls.status)) return false;
      }
      return matchesSearch(
        [
          cls.title,
          cls.current_topic_title,
          cls.category_name,
          cls.current_module_title,
          cls.course?.title,
          cls.batch?.name,
          cls.batch?.batch_code,
          ...(cls.current_topics || []),
        ],
        search
      );
    });
  }, [classes, batchFilter, statusFilter, search]);

  const filteredUpdates = useMemo(() => {
    return classUpdates.filter((u) => {
      if (batchFilter && String(u.batch?.id ?? u.batch_id ?? '') !== String(batchFilter)) return false;
      return matchesSearch([u.topic_covered, u.class_summary, u.batch?.name, u.course?.title], search);
    });
  }, [classUpdates, batchFilter, search]);

  const hasActiveFilters = Boolean(search.trim() || batchFilter || statusFilter);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/trainer/dashboard' }, { label: 'Class Schedule & Updates' }]}
        title="Live Classes, Attendance & Daily Notes"
        subtitle="Conduct scheduled category classes, record attendance (Student Name & ID), upload Day & Topic notes/documents (view-only for students), and share summaries."
      />

      {(classes.length > 0 || classUpdates.length > 0) && (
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
                <option value="active">Active / Live</option>
                <option value="scheduled">Scheduled / Upcoming</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled / Holiday</option>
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
          title={classes.length === 0 ? 'No scheduled classes assigned' : 'No matching live classes'}
          description={
            classes.length === 0
              ? 'Classes scheduled by PCS Super Admin for your assigned batches will appear here.'
              : 'Try adjusting your search or filter criteria.'
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredClasses.map((cls) => {
            const updateRec = classUpdates.find((u) => Number(u.live_class_id) === Number(cls.id));
            const access = cls.access_state || {};
            const sessionTz = cls.timezone || access.timezone || 'Asia/Kolkata';
            const canJoin = Boolean(access.can_join && cls.meeting_url);
            const hasStarted = Boolean(access.has_started);
            const hasEnded = Boolean(access.has_ended);
            const canComplete = Boolean(updateRec || access.can_complete || hasEnded);
            const endTimeLabel = access.ends_at
              ? new Intl.DateTimeFormat('en-US', { timeZone: sessionTz, hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(access.ends_at))
              : null;
            const meetingBadgeStatus = access.meeting_status || access.state || cls.status;
            const isExpiredOrDone = ['expired', 'inactive'].includes(access.state) || ['cancelled', 'holiday', 'completed'].includes(cls.status);
            const moduleLabel = cls.current_module_number
              ? `Module ${cls.current_module_number} — ${cls.current_module_title}`
              : (cls.current_module_title || cls.course?.title);

            return (
              <Card key={cls.id} hover className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="navy">{cls.category_name || cls.course?.title}</Badge>
                      {moduleLabel && <Badge tone="blue">{moduleLabel}</Badge>}
                      {cls.current_day_number && <Badge tone="purple">Day {cls.current_day_number}</Badge>}
                      <Badge tone="slate">{cls.platform === 'google_meet' ? 'Google Meet' : 'Zoom'}</Badge>
                      {updateRec && <Badge status={updateRec.review_status}>Report: {updateRec.review_status}</Badge>}
                    </div>
                    <h3 className="mt-2 font-display text-base font-extrabold text-[#11156B]">
                      {cls.current_topic_title || cls.title}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {formatDate(cls.scheduled_at, true, cls.timezone || access.timezone || 'Asia/Kolkata')} ({cls.duration_minutes}m)
                      {cls.batch ? ` · ${cls.batch.name}` : ''}
                    </p>
                    {cls.current_topics?.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {cls.current_topics.map((topic) => (
                          <span key={topic} className="rounded-md bg-[#EEF2FF] px-2 py-0.5 text-[11px] font-medium text-[#2638A8]">
                            {topic}
                          </span>
                        ))}
                      </div>
                    )}
                    {cls.replacement_trainer && (
                      <p className="text-[11px] font-semibold text-amber-700 mt-1">
                        Substitute Trainer: {cls.replacement_trainer.name}
                      </p>
                    )}
                  </div>
                  <Badge status={meetingBadgeStatus}>
                    {meetingBadgeStatus}
                  </Badge>
                </div>

                {cls.cancellation_reason && <p className="text-xs text-rose-700">Note: {cls.cancellation_reason}</p>}
                {access.activate_at && access.deactivate_at && (
                  <p className="text-[11px] text-slate-500">
                    Link Window: {formatDate(access.activate_at, true, cls.timezone || access.timezone || 'Asia/Kolkata')} – {formatDate(access.deactivate_at, true, cls.timezone || access.timezone || 'Asia/Kolkata')}
                  </p>
                )}

                {cls.batch_notes?.length > 0 && (
                  <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-2.5 space-y-1.5">
                    <p className="text-[11px] font-bold text-[#11156B]">Uploaded Day Notes / Documents</p>
                    <div className="flex flex-wrap gap-1.5">
                      {cls.batch_notes.map((n) => (
                        <Button key={n.id} size="sm" variant="outline" onClick={() => openViewOnlyNote(n)}>
                          <ArrowUpRight className="h-3 w-3" /> {n.title}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 border-t border-[#EDF1FE] pt-3">
                  {(!['cancelled', 'holiday', 'completed'].includes(cls.status) || updateRec?.review_status === 'revision_requested') && (
                    <>
                      {!['cancelled', 'holiday', 'completed'].includes(cls.status) && (canJoin ? (
                        <Button size="sm" onClick={() => handleJoinAsTrainer(cls)}>
                          <ExternalLink className="h-3.5 w-3.5" /> Start / Join Class
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" disabled>
                          {['scheduled', 'upcoming'].includes(access.state) ? <Clock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                          {['scheduled', 'upcoming'].includes(access.state) ? 'Scheduled (Locked)' : isExpiredOrDone ? 'Link Inactive' : 'Link Locked'}
                        </Button>
                      ))}
                      {canComplete || updateRec?.review_status === 'revision_requested' ? (
                        <Button size="sm" variant="secondary" onClick={() => openCompleteWorkflow(cls)}>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {updateRec?.review_status === 'revision_requested'
                            ? 'Resubmit Revised Report'
                            : updateRec
                            ? 'Update Class Report & Attendance'
                            : 'Complete Class & Upload Docs'}
                        </Button>
                      ) : hasStarted ? (
                        <Button size="sm" variant="outline" disabled>
                          <Clock className="h-3.5 w-3.5" />
                          {endTimeLabel ? `Unlocks after ${endTimeLabel}` : 'Available after class ends'}
                        </Button>
                      ) : null}
                    </>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {filteredUpdates.length > 0 && (
        <Card className="p-5 space-y-3">
          <h3 className="font-bold text-[#11156B] flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-[#2638A8]" /> Submitted Class Completion Updates
          </h3>
          <div className="divide-y divide-[#EDF1FE] text-xs">
            {filteredUpdates.map((u) => (
              <div key={u.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-[#11156B]">
                    {u.batch?.name} · {u.topic_covered} {u.day_number ? `(Day ${u.day_number})` : ''}
                  </p>
                  <p className="text-slate-500">
                    {formatDate(u.class_date)} · {u.actual_start_time || '—'} - {u.actual_end_time || '—'} · {u.class_summary}
                  </p>
                  {u.review_notes && <p className="text-amber-700 mt-0.5">Super Admin note: {u.review_notes}</p>}
                </div>
                <Badge status={u.review_status}>{u.review_status}</Badge>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(completeModal)}
        onClose={() => setCompleteModal(null)}
        title="Submit Daily Class Completion Update"
        subtitle={`${completeModal?.batch?.name || ''} · ${completeModal?.course?.title || ''}`}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={submitCompleteSession} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <Input
                label="Topic Covered"
                placeholder="Enter topic covered in class"
                value={completeForm.topic_covered}
                onChange={(e) => setCompleteForm({ ...completeForm, topic_covered: e.target.value })}
                required
              />
            </div>
            <Input
              label="Lesson / Day Number"
              type="number"
              min="1"
              placeholder="e.g. 1"
              value={completeForm.day_number}
              onChange={(e) => setCompleteForm({ ...completeForm, day_number: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Input
              label="Class Date"
              type="date"
              value={completeForm.class_date}
              onChange={(e) => setCompleteForm({ ...completeForm, class_date: e.target.value })}
              required
            />
            <Input
              label="Start Time"
              type="time"
              value={completeForm.actual_start_time}
              onChange={(e) => setCompleteForm({ ...completeForm, actual_start_time: e.target.value })}
            />
            <Input
              label="End Time"
              type="time"
              value={completeForm.actual_end_time}
              onChange={(e) => setCompleteForm({ ...completeForm, actual_end_time: e.target.value })}
            />
            <Select
              label="Completion Status"
              value={completeForm.completion_status}
              onChange={(e) => setCompleteForm({ ...completeForm, completion_status: e.target.value })}
              required
            >
              <option value="completed">Completed</option>
              <option value="partial">Partial</option>
              <option value="needs_followup">Needs Follow-up</option>
            </Select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#171A35] mb-1.5">
              Student Attendance (Student Name & ID Only) <span className="text-rose-600" aria-hidden="true">*</span>
            </label>
            {roster.length === 0 ? (
              <p className="text-xs text-slate-500">No active students enrolled in this batch yet.</p>
            ) : (
              <div className="max-h-48 overflow-y-auto divide-y divide-[#EDF1FE] rounded-xl border border-[#E2E7FB]">
                {roster.map((student, idx) => (
                  <div key={student.student_id} className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-xs">
                    <div>
                      <p className="font-bold text-[#11156B]">{student.name}</p>
                      <p className="font-mono text-[11px] text-[#2638A8]">{student.user_code}</p>
                    </div>
                    <Select
                      value={student.status}
                      onChange={(e) => {
                        const next = [...roster];
                        next[idx] = { ...next[idx], status: e.target.value };
                        setRoster(next);
                      }}
                      className="w-40 py-1 text-xs"
                    >
                      <option value="present">Present</option>
                      <option value="late">Late</option>
                      <option value="absent">Absent</option>
                      <option value="approved_leave">Approved Leave</option>
                    </Select>
                  </div>
                ))}
              </div>
            )}
          </div>

          <Textarea
            label="Class Summary"
            rows={2}
            placeholder="Summarize key concepts taught and progress"
            value={completeForm.class_summary}
            onChange={(e) => setCompleteForm({ ...completeForm, class_summary: e.target.value })}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Class Notes Title (Shared to Batch)"
              placeholder="Enter notes title"
              value={completeForm.note_title}
              onChange={(e) => setCompleteForm({ ...completeForm, note_title: e.target.value })}
            />
            <div>
              <label className="block text-xs font-medium text-[#171A35] mb-1">Upload Notes / Document (View-Only for Students)</label>
              <input
                type="file"
                accept=".pdf,.txt,.md,.png,.jpg,.jpeg,.doc,.docx,.ppt,.pptx"
                onChange={(e) => setCompleteForm({ ...completeForm, notes_file: e.target.files?.[0] || null })}
                className="text-xs w-full"
              />
            </div>
          </div>

          <Textarea
            label="Notes Summary / Catch-up Material"
            rows={2}
            placeholder="Add catch-up notes or revision instructions"
            value={completeForm.note_content}
            onChange={(e) => setCompleteForm({ ...completeForm, note_content: e.target.value })}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Tasks Assigned"
              placeholder="Describe practice tasks assigned"
              value={completeForm.tasks_assigned}
              onChange={(e) => setCompleteForm({ ...completeForm, tasks_assigned: e.target.value })}
            />
            <Input
              label="Publish Follow-up Daily Task Title (Optional)"
              placeholder="Enter follow-up task title"
              value={completeForm.task_title}
              onChange={(e) => setCompleteForm({ ...completeForm, task_title: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Student Participation"
              placeholder="Describe student engagement"
              value={completeForm.student_participation}
              onChange={(e) => setCompleteForm({ ...completeForm, student_participation: e.target.value })}
            />
            <Input
              label="Additional Remarks"
              placeholder="Add any extra remarks or follow-ups"
              value={completeForm.additional_remarks}
              onChange={(e) => setCompleteForm({ ...completeForm, additional_remarks: e.target.value })}
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCompleteModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Submit Report to Super Admin</Button>
          </div>
        </form>
      </Modal>
      <Modal
        open={Boolean(docViewer)}
        onClose={() => {
          if (docViewer?.url) URL.revokeObjectURL(docViewer.url);
          setDocViewer(null);
        }}
        title={docViewer?.title || 'View-Only Document'}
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
