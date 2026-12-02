import { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, CheckSquare, ExternalLink, Video } from 'lucide-react';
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
  const [courses, setCourses] = useState([]);
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [attendanceModal, setAttendanceModal] = useState(null);
  const [roster, setRoster] = useState([]);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    course_id: '',
    batch_id: '',
    title: '',
    description: '',
    platform: 'zoom',
    meeting_url: '',
    scheduled_at: '',
    duration_minutes: '60',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [clsRes, crsRes, bRes] = await Promise.all([
        api.get('/live-classes'),
        api.get('/courses'),
        api.get('/batches'),
      ]);
      setClasses(clsRes.data.live_classes || []);
      const list = crsRes.data.courses || [];
      setCourses(list);
      setBatches(bRes.data.batches || []);
      setForm((p) => (!p.course_id && list.length ? { ...p, course_id: String(list[0].id) } : p));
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

  const createClass = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/live-classes', {
        ...form,
        course_id: Number(form.course_id),
        batch_id: form.batch_id ? Number(form.batch_id) : null,
        duration_minutes: Number(form.duration_minutes),
      });
      toast.success('Live class scheduled.');
      setCreateOpen(false);
      setForm((p) => ({ ...p, title: '', description: '', meeting_url: '', scheduled_at: '' }));
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (cls, status) => {
    try {
      await api.patch(`/live-classes/${cls.id}/status`, { status });
      toast.success(`Session marked ${status}.`);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const openAttendance = async (liveClass) => {
    try {
      const { data } = await api.get(`/live-classes/${liveClass.id}/attendance`);
      setRoster(data.roster || []);
      setAttendanceModal(liveClass);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const submitAttendance = async () => {
    if (!attendanceModal) return;
    setSaving(true);
    try {
      await api.post(`/live-classes/${attendanceModal.id}/attendance`, {
        records: roster.map((r) => ({ student_id: r.student_id, status: r.status, remarks: r.remarks })),
      });
      toast.success('Attendance saved!');
      setAttendanceModal(null);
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
        breadcrumbs={[{ label: 'Dashboard', to: '/trainer/dashboard' }, { label: 'Live Classes & Attendance' }]}
        title="Live Classes & Attendance"
        subtitle="Schedule Zoom or Google Meet sessions for your batches and record learner attendance."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <CalendarPlus className="h-4 w-4" />
            Schedule Live Class
          </Button>
        }
      />

      {classes.length === 0 ? (
        <EmptyState
          icon={Video}
          title="No live classes scheduled"
          description="Schedule your first Zoom or Google Meet session for an assigned course or batch."
          action={<Button onClick={() => setCreateOpen(true)}><CalendarPlus className="h-4 w-4" />Schedule Live Class</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {classes.map((cls) => (
            <Card key={cls.id} hover className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="blue">{cls.course?.title}</Badge>
                    <Badge tone="purple">{cls.platform === 'google_meet' ? 'Google Meet' : 'Zoom'}</Badge>
                  </div>
                  <h3 className="mt-2 font-display text-base font-extrabold text-[#11156B]">{cls.title}</h3>
                  <p className="text-xs text-slate-500">
                    {formatDate(cls.scheduled_at, true)} ({cls.duration_minutes}m)
                    {cls.batch ? ` · ${cls.batch.name}` : ''}
                  </p>
                </div>
                <Badge status={cls.status}>{cls.status}</Badge>
              </div>
              {cls.description && <p className="text-xs text-slate-600">{cls.description}</p>}
              <div className="flex flex-wrap items-center gap-2 border-t border-[#EDF1FE] pt-3">
                <a
                  href={cls.meeting_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#2638A8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#11156B]"
                >
                  Open {cls.platform === 'google_meet' ? 'Meet' : 'Zoom'} <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <Button size="sm" variant="outline" onClick={() => openAttendance(cls)}>
                  <CheckSquare className="h-3.5 w-3.5" />
                  Attendance
                </Button>
                {cls.status === 'scheduled' && (
                  <Button size="sm" variant="secondary" onClick={() => updateStatus(cls, 'live')}>
                    Start Session
                  </Button>
                )}
                {cls.status !== 'completed' && cls.status !== 'cancelled' && (
                  <Button size="sm" variant="ghost" onClick={() => updateStatus(cls, 'cancelled')}>
                    Cancel
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Schedule Live Class (Zoom / Google Meet)">
        <form onSubmit={createClass} className="space-y-3.5">
          <Select label="Course" value={form.course_id} onChange={(e) => setForm({ ...form, course_id: e.target.value })} required>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </Select>
          <Select label="Batch (Optional)" value={form.batch_id} onChange={(e) => setForm({ ...form, batch_id: e.target.value })}>
            <option value="">All Course Learners</option>
            {batches.filter((b) => String(b.course_id) === String(form.course_id)).map((b) => (
              <option key={b.id} value={b.id}>{b.name} ({b.batch_code})</option>
            ))}
          </Select>
          <Input label="Session Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Select label="Meeting Platform" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
              <option value="zoom">Zoom</option>
              <option value="google_meet">Google Meet</option>
            </Select>
            <Input label="Duration (mins)" type="number" min="15" value={form.duration_minutes} onChange={(e) => setForm({ ...form, duration_minutes: e.target.value })} required />
          </div>
          <Input
            label={form.platform === 'zoom' ? 'Zoom Meeting URL' : 'Google Meet URL'}
            type="url"
            placeholder={form.platform === 'zoom' ? 'https://zoom.us/j/123456789' : 'https://meet.google.com/abc-defg-hij'}
            value={form.meeting_url}
            onChange={(e) => setForm({ ...form, meeting_url: e.target.value })}
            required
          />
          <Input label="Scheduled Date & Time" type="datetime-local" value={form.scheduled_at} onChange={(e) => setForm({ ...form, scheduled_at: e.target.value })} required />
          <Textarea label="Agenda / Description" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Schedule Session</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(attendanceModal)} onClose={() => setAttendanceModal(null)} title="Mark Attendance" subtitle={attendanceModal?.title} maxWidth="max-w-xl">
        <div className="space-y-3">
          {roster.length === 0 ? (
            <p className="text-xs text-slate-500">No active students enrolled in this course/batch yet.</p>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-[#EDF1FE] rounded-xl border border-[#E2E7FB]">
              {roster.map((student, idx) => (
                <div key={student.student_id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                  <div>
                    <p className="font-bold text-[#11156B]">{student.name}</p>
                    <p className="text-[11px] text-slate-400">{student.email}</p>
                  </div>
                  <Select
                    value={student.status}
                    onChange={(e) => {
                      const next = [...roster];
                      next[idx] = { ...next[idx], status: e.target.value };
                      setRoster(next);
                    }}
                    className="w-32 py-1 text-xs"
                  >
                    <option value="present">Present</option>
                    <option value="late">Late</option>
                    <option value="absent">Absent</option>
                    <option value="excused">Excused</option>
                  </Select>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAttendanceModal(null)}>Cancel</Button>
            {roster.length > 0 && <Button onClick={submitAttendance} loading={saving}>Save Attendance</Button>}
          </div>
        </div>
      </Modal>
    </div>
  );
}
