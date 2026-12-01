import { useEffect, useState } from 'react';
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [attendanceModal, setAttendanceModal] = useState(null);
  const [roster, setRoster] = useState([]);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    course_id: '',
    title: '',
    description: '',
    meeting_url: '',
    scheduled_at: '',
    duration_minutes: '60',
  });

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [clsRes, crsRes] = await Promise.all([api.get('/live-classes'), api.get('/courses')]);
      setClasses(clsRes.data.live_classes || []);
      const list = crsRes.data.courses || [];
      setCourses(list);
      setForm((p) => (!p.course_id && list.length ? { ...p, course_id: String(list[0].id) } : p));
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
    Promise.all([api.get('/live-classes'), api.get('/courses')])
      .then(([clsRes, crsRes]) => {
        if (!active) return;
        setClasses(clsRes.data.live_classes || []);
        const list = crsRes.data.courses || [];
        setCourses(list);
        setForm((p) => (!p.course_id && list.length ? { ...p, course_id: String(list[0].id) } : p));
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

  const createClass = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/live-classes', {
        ...form,
        course_id: Number(form.course_id),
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
        subtitle="Schedule interactive virtual sessions and mark learner attendance."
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
          description="Schedule your first live session for an assigned course."
          action={<Button onClick={() => setCreateOpen(true)}><CalendarPlus className="h-4 w-4" />Schedule Live Class</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {classes.map((cls) => (
            <Card key={cls.id} hover className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Badge tone="blue">{cls.company?.company_name}</Badge>
                  <h3 className="mt-2 font-display text-base font-extrabold text-[#11156B]">{cls.title}</h3>
                  <p className="text-xs text-slate-500">{cls.course?.title}</p>
                </div>
                <Badge status={cls.status}>{cls.status}</Badge>
              </div>
              <p className="text-xs text-[#171A35]">{cls.description}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF1FE] pt-3 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#11156B]">
                  <Video className="h-4 w-4 text-[#4F6BED]" />
                  {formatDate(cls.scheduled_at, true)} ({cls.duration_minutes}m)
                </span>
                <div className="flex items-center gap-2">
                  {cls.meeting_url && (
                    <a
                      href={cls.meeting_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-[#EEF2FF] px-2.5 py-1.5 font-semibold text-[#2638A8]"
                    >
                      Join <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => openAttendance(cls)}>
                    <CheckSquare className="h-3.5 w-3.5" /> Attendance
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Schedule Live Class">
        <form onSubmit={createClass} className="space-y-3.5">
          <Select label="Course" value={form.course_id} onChange={(e) => setForm({ ...form, course_id: e.target.value })} required>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </Select>
          <Input label="Session Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Date & Time" type="datetime-local" value={form.scheduled_at} onChange={(e) => setForm({ ...form, scheduled_at: e.target.value })} required />
            <Input label="Duration (min)" type="number" value={form.duration_minutes} onChange={(e) => setForm({ ...form, duration_minutes: e.target.value })} required />
          </div>
          <Input label="Meeting Link (Optional)" placeholder="https://meet..." value={form.meeting_url} onChange={(e) => setForm({ ...form, meeting_url: e.target.value })} />
          <Textarea label="Agenda" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Schedule</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(attendanceModal)}
        onClose={() => setAttendanceModal(null)}
        title="Mark Session Attendance"
        subtitle={attendanceModal?.title}
      >
        <div className="space-y-3">
          {roster.length === 0 ? (
            <p className="text-sm text-slate-500">No enrolled students found for this course yet.</p>
          ) : (
            roster.map((student, idx) => (
              <div key={student.student_id} className="flex items-center justify-between gap-3 rounded-xl border border-[#EDF1FE] p-3">
                <div>
                  <p className="text-sm font-bold text-[#11156B]">{student.name}</p>
                  <p className="text-xs text-slate-500">{student.email}</p>
                </div>
                <Select
                  value={student.status}
                  onChange={(e) => {
                    const next = [...roster];
                    next[idx] = { ...student, status: e.target.value };
                    setRoster(next);
                  }}
                  className="w-32"
                >
                  <option value="present">Present</option>
                  <option value="late">Late</option>
                  <option value="absent">Absent</option>
                </Select>
              </div>
            ))
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setAttendanceModal(null)}>Cancel</Button>
            {roster.length > 0 && <Button onClick={submitAttendance} loading={saving}>Save Attendance</Button>}
          </div>
        </div>
      </Modal>
    </div>
  );
}
