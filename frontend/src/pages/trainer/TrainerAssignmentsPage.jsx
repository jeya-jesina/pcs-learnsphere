import { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, Download, ListTodo, Plus } from 'lucide-react';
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
import { Tabs } from '../../components/ui/Tabs';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function TrainerAssignmentsPage() {
  const [tab, setTab] = useState('assignments');
  const [assignments, setAssignments] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [courses, setCourses] = useState([]);
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [gradeModal, setGradeModal] = useState(null); // { type: 'assignment'|'task', sub, max }
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({ course_id: '', title: '', description: '', due_date: '', max_score: '100' });
  const [taskForm, setTaskForm] = useState({ course_id: '', batch_id: '', title: '', description: '', instructions: '', submission_type: 'text', due_date: '', max_marks: '100' });
  const [gradeForm, setGradeForm] = useState({ score: '90', feedback: '', status: 'graded' });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [aRes, tRes, cRes, bRes] = await Promise.all([
        api.get('/assignments'),
        api.get('/daily-tasks'),
        api.get('/courses'),
        api.get('/batches'),
      ]);
      setAssignments(aRes.data.assignments || []);
      setTasks(tRes.data.daily_tasks || []);
      const list = cRes.data.courses || [];
      setCourses(list);
      setBatches(bRes.data.batches || []);
      if (list.length) {
        setForm((p) => (!p.course_id ? { ...p, course_id: String(list[0].id) } : p));
        setTaskForm((p) => (!p.course_id ? { ...p, course_id: String(list[0].id) } : p));
      }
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

  const createAssignment = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/assignments', {
        ...form,
        course_id: Number(form.course_id),
        max_score: Number(form.max_score),
      });
      toast.success('Assignment published.');
      setCreateOpen(false);
      setForm((p) => ({ ...p, title: '', description: '' }));
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const createDailyTask = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/daily-tasks', {
        ...taskForm,
        course_id: Number(taskForm.course_id),
        batch_id: taskForm.batch_id ? Number(taskForm.batch_id) : null,
        max_marks: Number(taskForm.max_marks),
      });
      toast.success('Daily task published.');
      setCreateTaskOpen(false);
      setTaskForm((p) => ({ ...p, title: '', description: '', instructions: '' }));
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const submitGrade = async (e) => {
    e.preventDefault();
    if (!gradeModal) return;
    setSaving(true);
    try {
      if (gradeModal.type === 'task') {
        await api.post(`/daily-task-submissions/${gradeModal.sub.id}/grade`, {
          marks: Number(gradeForm.score),
          feedback: gradeForm.feedback,
          status: gradeForm.status,
        });
      } else {
        await api.post(`/submissions/${gradeModal.sub.id}/grade`, {
          score: Number(gradeForm.score),
          feedback: gradeForm.feedback,
          status: gradeForm.status,
        });
      }
      toast.success('Submission evaluated!');
      setGradeModal(null);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const downloadPrivateFile = async (endpoint, filename) => {
    try {
      const res = await api.get(endpoint, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to download attachment.'));
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/trainer/dashboard' }, { label: 'Tasks & Assignments' }]}
        title="Assignments & Daily Tasks"
        subtitle="Create practical assignments and daily tasks, and evaluate learner submissions."
        actions={
          <div className="flex flex-wrap gap-2">
            <Tabs
              activeTab={tab}
              onChange={setTab}
              tabs={[
                { value: 'assignments', label: `Assignments (${assignments.length})` },
                { value: 'tasks', label: `Daily Tasks (${tasks.length})` },
              ]}
            />
            {tab === 'assignments' ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" />
                New Assignment
              </Button>
            ) : (
              <Button onClick={() => setCreateTaskOpen(true)}>
                <Plus className="h-4 w-4" />
                New Daily Task
              </Button>
            )}
          </div>
        }
      />

      {tab === 'assignments' ? (
        assignments.length === 0 ? (
          <EmptyState icon={ClipboardCheck} title="No assignments published yet" description="Create your first practical assignment for learners." action={<Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" />New Assignment</Button>} />
        ) : (
          <div className="space-y-5">
            {assignments.map((a) => (
              <Card key={a.id} className="p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <Badge tone="blue">{a.course?.title}</Badge>
                    <h2 className="mt-1.5 font-display text-lg font-extrabold text-[#11156B]">{a.title}</h2>
                    <p className="mt-1 text-xs text-slate-500">Due: {formatDate(a.due_date)} · Max Score: {a.max_score}</p>
                  </div>
                  <Badge status={a.status}>{a.submissions?.length || 0} submissions</Badge>
                </div>
                <p className="text-sm text-[#171A35]">{a.description}</p>
                {a.submissions?.length > 0 && (
                  <div className="border-t border-[#EDF1FE] pt-4 space-y-2.5">
                    {a.submissions.map((sub) => (
                      <div key={sub.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-[#F8FAFF] p-3.5 border border-[#E2E7FB]">
                        <div>
                          <p className="text-sm font-bold text-[#11156B]">{sub.student?.name}{sub.student?.user_code ? ` (${sub.student.user_code})` : ''}</p>
                          <p className="mt-1 text-xs text-[#171A35]">{sub.submission_text}</p>
                          {sub.score !== null && (
                            <p className="mt-1 text-xs font-semibold text-emerald-700">Score: {sub.score}/{a.max_score}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {sub.file_path && (
                            <Button size="sm" variant="outline" onClick={() => downloadPrivateFile(`/submissions/${sub.id}/file`, `submission-${sub.id}`)}>
                              <Download className="h-3.5 w-3.5" /> File
                            </Button>
                          )}
                          <Badge status={sub.status}>{sub.status}</Badge>
                          <Button size="sm" onClick={() => { setGradeModal({ type: 'assignment', sub, max: a.max_score }); setGradeForm({ score: String(sub.score ?? Math.round(a.max_score * 0.9)), feedback: sub.feedback || '', status: 'graded' }); }}>
                            <ClipboardCheck className="h-3.5 w-3.5" /> Grade
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            ))}
          </div>
        )
      ) : tasks.length === 0 ? (
        <EmptyState icon={ListTodo} title="No daily tasks published yet" description="Create daily tasks to track day-to-day learner practice." action={<Button onClick={() => setCreateTaskOpen(true)}><Plus className="h-4 w-4" />New Daily Task</Button>} />
      ) : (
        <div className="space-y-5">
          {tasks.map((t) => (
            <Card key={t.id} className="p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex gap-2">
                    <Badge tone="blue">{t.course?.title}</Badge>
                    <Badge tone="purple">{t.submission_type}</Badge>
                  </div>
                  <h2 className="mt-1.5 font-display text-lg font-extrabold text-[#11156B]">{t.title}</h2>
                  <p className="mt-1 text-xs text-slate-500">Due: {formatDate(t.due_date)} · Max Marks: {t.max_marks}</p>
                </div>
                <Badge status={t.status}>{t.submissions?.length || 0} submissions</Badge>
              </div>
              <p className="text-sm text-[#171A35]">{t.description}</p>
              {t.submissions?.length > 0 && (
                <div className="border-t border-[#EDF1FE] pt-4 space-y-2.5">
                  {t.submissions.map((sub) => (
                    <div key={sub.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-[#F8FAFF] p-3.5 border border-[#E2E7FB]">
                      <div>
                        <p className="text-sm font-bold text-[#11156B]">{sub.student?.name} (Attempt #{sub.attempt_number})</p>
                        {sub.submission_text && <p className="mt-1 text-xs text-[#171A35]">{sub.submission_text}</p>}
                        {sub.code_snippet && <pre className="mt-1 rounded bg-slate-900 p-2 text-[11px] text-slate-100">{sub.code_snippet}</pre>}
                        {sub.marks !== null && <p className="mt-1 text-xs font-semibold text-emerald-700">Marks: {sub.marks}/{t.max_marks}</p>}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {sub.file_path && (
                          <Button size="sm" variant="outline" onClick={() => downloadPrivateFile(`/daily-task-submissions/${sub.id}/file`, `task-${sub.id}`)}>
                            <Download className="h-3.5 w-3.5" /> File
                          </Button>
                        )}
                        <Badge status={sub.status}>{sub.status}</Badge>
                        <Button size="sm" onClick={() => { setGradeModal({ type: 'task', sub, max: t.max_marks }); setGradeForm({ score: String(sub.marks ?? Math.round(t.max_marks * 0.9)), feedback: sub.feedback || '', status: 'graded' }); }}>
                          Grade
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {/* Create Assignment Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Assignment">
        <form onSubmit={createAssignment} className="space-y-3.5">
          <Select label="Course" value={form.course_id} onChange={(e) => setForm({ ...form, course_id: e.target.value })} required>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </Select>
          <Input label="Assignment Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <Textarea label="Instructions" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Due Date" type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
            <Input label="Max Score" type="number" value={form.max_score} onChange={(e) => setForm({ ...form, max_score: e.target.value })} required />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Publish Assignment</Button>
          </div>
        </form>
      </Modal>

      {/* Create Daily Task Modal */}
      <Modal open={createTaskOpen} onClose={() => setCreateTaskOpen(false)} title="Create Daily Task">
        <form onSubmit={createDailyTask} className="space-y-3.5">
          <Select label="Course" value={taskForm.course_id} onChange={(e) => setTaskForm({ ...taskForm, course_id: e.target.value })} required>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </Select>
          <Select label="Batch (Optional)" value={taskForm.batch_id} onChange={(e) => setTaskForm({ ...taskForm, batch_id: e.target.value })}>
            <option value="">All Course Learners</option>
            {batches.filter((b) => String(b.course_id) === String(taskForm.course_id)).map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </Select>
          <Input label="Task Title" value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} required />
          <Textarea label="Task Description" rows={2} value={taskForm.description} onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} required />
          <div className="grid grid-cols-3 gap-2.5">
            <Select label="Submission Type" value={taskForm.submission_type} onChange={(e) => setTaskForm({ ...taskForm, submission_type: e.target.value })} required>
              <option value="text">Text</option>
              <option value="code">Code</option>
              <option value="file">File</option>
              <option value="link">Link</option>
            </Select>
            <Input label="Due Date" type="date" value={taskForm.due_date} onChange={(e) => setTaskForm({ ...taskForm, due_date: e.target.value })} />
            <Input label="Max Marks" type="number" value={taskForm.max_marks} onChange={(e) => setTaskForm({ ...taskForm, max_marks: e.target.value })} required />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateTaskOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Publish Task</Button>
          </div>
        </form>
      </Modal>

      {/* Grade Modal */}
      <Modal open={Boolean(gradeModal)} onClose={() => setGradeModal(null)} title="Evaluate Submission" subtitle={gradeModal?.sub?.student?.name}>
        <form onSubmit={submitGrade} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Input label={`Score (Max ${gradeModal?.max || 100})`} type="number" min="0" max={gradeModal?.max || 100} value={gradeForm.score} onChange={(e) => setGradeForm({ ...gradeForm, score: e.target.value })} required />
            <Select label="Status" value={gradeForm.status} onChange={(e) => setGradeForm({ ...gradeForm, status: e.target.value })} required>
              <option value="graded">Graded</option>
              <option value="resubmit">Request Resubmission</option>
            </Select>
          </div>
          <Textarea label="Feedback for Student" rows={3} value={gradeForm.feedback} onChange={(e) => setGradeForm({ ...gradeForm, feedback: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setGradeModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Evaluation</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
