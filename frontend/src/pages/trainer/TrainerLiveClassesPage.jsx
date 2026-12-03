import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCheck, ExternalLink, Video } from 'lucide-react';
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
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function TrainerLiveClassesPage() {
  const [classes, setClasses] = useState([]);
  const [classUpdates, setClassUpdates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [completeModal, setCompleteModal] = useState(null);
  const [roster, setRoster] = useState([]);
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
      setRoster(data.roster || []);
      setCompleteModal(liveClass);
      const startDt = liveClass.scheduled_at ? new Date(liveClass.scheduled_at) : new Date();
      setCompleteForm({
        topic_covered: liveClass.topic_title || liveClass.lesson?.title || liveClass.title || '',
        day_number: liveClass.lesson?.day_number ? String(liveClass.lesson.day_number) : '',
        class_date: startDt.toISOString().slice(0, 10),
        actual_start_time: startDt.toTimeString().slice(0, 5),
        actual_end_time: liveClass.end_time ? new Date(liveClass.end_time).toTimeString().slice(0, 5) : '',
        class_summary: '',
        note_title: `Notes — ${liveClass.topic_title || liveClass.title}`,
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

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/trainer/dashboard' }, { label: 'Class Schedule & Updates' }]}
        title="Weekend Live Classes & Daily Class Updates"
        subtitle="Conduct Super Admin scheduled Saturday/Sunday classes, record attendance (Student Name & ID only), upload view-only notes, and submit Class Completion Updates."
      />

      {classes.length === 0 ? (
        <EmptyState
          icon={Video}
          title="No scheduled classes assigned"
          description="Weekend classes scheduled by PCS Super Admin for your assigned batches will appear here."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {classes.map((cls) => {
            const updateRec = classUpdates.find((u) => Number(u.live_class_id) === Number(cls.id));
            return (
              <Card key={cls.id} hover className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="blue">{cls.course?.title}</Badge>
                      <Badge tone="purple">{cls.platform === 'google_meet' ? 'Google Meet' : 'Zoom'}</Badge>
                      {updateRec && <Badge status={updateRec.review_status}>Report: {updateRec.review_status}</Badge>}
                    </div>
                    <h3 className="mt-2 font-display text-base font-extrabold text-[#11156B]">{cls.title}</h3>
                    <p className="text-xs text-slate-500">
                      {formatDate(cls.scheduled_at, true)} ({cls.duration_minutes}m)
                      {cls.batch ? ` · ${cls.batch.name}` : ''}
                    </p>
                    {cls.replacement_trainer && (
                      <p className="text-[11px] font-semibold text-amber-700 mt-0.5">
                        Substitute Trainer: {cls.replacement_trainer.name}
                      </p>
                    )}
                  </div>
                  <Badge status={cls.status}>{cls.status}</Badge>
                </div>

                {cls.cancellation_reason && <p className="text-xs text-rose-700">Note: {cls.cancellation_reason}</p>}

                <div className="flex flex-wrap items-center gap-2 border-t border-[#EDF1FE] pt-3">
                  {!['cancelled', 'holiday', 'completed'].includes(cls.status) && (
                    <>
                      {cls.access_state?.state !== 'expired' && (
                        <Button size="sm" onClick={() => handleJoinAsTrainer(cls)}>
                          <ExternalLink className="h-3.5 w-3.5" /> Start / Join Class
                        </Button>
                      )}
                      <Button size="sm" variant="secondary" onClick={() => openCompleteWorkflow(cls)}>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {updateRec ? 'Update Class Report & Attendance' : 'Submit Class Completion Update'}
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {classUpdates.length > 0 && (
        <Card className="p-5 space-y-3">
          <h3 className="font-bold text-[#11156B] flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-[#2638A8]" /> Submitted Class Completion Updates
          </h3>
          <div className="divide-y divide-[#EDF1FE] text-xs">
            {classUpdates.map((u) => (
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
                value={completeForm.topic_covered}
                onChange={(e) => setCompleteForm({ ...completeForm, topic_covered: e.target.value })}
                required
              />
            </div>
            <Input
              label="Lesson / Day Number"
              type="number"
              min="1"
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
            >
              <option value="completed">Completed</option>
              <option value="partial">Partial</option>
              <option value="needs_followup">Needs Follow-up</option>
            </Select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#171A35] mb-1.5">
              Student Attendance (Student Name & ID Only)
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
            value={completeForm.class_summary}
            onChange={(e) => setCompleteForm({ ...completeForm, class_summary: e.target.value })}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Class Notes Title (Shared to Batch)"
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
            value={completeForm.note_content}
            onChange={(e) => setCompleteForm({ ...completeForm, note_content: e.target.value })}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Tasks Assigned"
              value={completeForm.tasks_assigned}
              onChange={(e) => setCompleteForm({ ...completeForm, tasks_assigned: e.target.value })}
            />
            <Input
              label="Publish Follow-up Daily Task Title (Optional)"
              value={completeForm.task_title}
              onChange={(e) => setCompleteForm({ ...completeForm, task_title: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Student Participation"
              value={completeForm.student_participation}
              onChange={(e) => setCompleteForm({ ...completeForm, student_participation: e.target.value })}
            />
            <Input
              label="Additional Remarks"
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
    </div>
  );
}
