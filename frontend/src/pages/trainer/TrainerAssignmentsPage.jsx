import { useEffect, useState } from 'react';
import { ClipboardCheck, Plus } from 'lucide-react';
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

export function TrainerAssignmentsPage() {
  const [assignments, setAssignments] = useState([]);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [gradeModal, setGradeModal] = useState(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({ course_id: '', title: '', description: '', due_date: '', max_score: '100' });
  const [gradeForm, setGradeForm] = useState({ score: '90', feedback: '', status: 'graded' });

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [aRes, cRes] = await Promise.all([api.get('/assignments'), api.get('/courses')]);
      setAssignments(aRes.data.assignments || []);
      const list = cRes.data.courses || [];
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
    Promise.all([api.get('/assignments'), api.get('/courses')])
      .then(([aRes, cRes]) => {
        if (!active) return;
        setAssignments(aRes.data.assignments || []);
        const list = cRes.data.courses || [];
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

  const submitGrade = async (e) => {
    e.preventDefault();
    if (!gradeModal) return;
    setSaving(true);
    try {
      await api.post(`/submissions/${gradeModal.id}/grade`, {
        score: Number(gradeForm.score),
        feedback: gradeForm.feedback,
        status: gradeForm.status,
      });
      toast.success('Submission evaluated!');
      setGradeModal(null);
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
        breadcrumbs={[{ label: 'Dashboard', to: '/trainer/dashboard' }, { label: 'Assignments & Grading' }]}
        title="Assignments & Evaluation"
        subtitle="Create practical coursework and grade student submissions."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            New Assignment
          </Button>
        }
      />

      {assignments.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="No assignments published yet"
          description="Create your first practical assignment for learners."
          action={<Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" />New Assignment</Button>}
        />
      ) : (
        <div className="space-y-5">
          {assignments.map((a) => (
            <Card key={a.id} className="p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <Badge tone="blue">{a.course?.title}</Badge>
                  <h2 className="mt-1.5 font-display text-lg font-extrabold text-[#11156B]">{a.title}</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Due: {formatDate(a.due_date)} · Max Score: {a.max_score}
                  </p>
                </div>
                <Badge status={a.status}>{a.submissions?.length || 0} submissions</Badge>
              </div>
              <p className="text-sm text-[#171A35]">{a.description}</p>

              {a.submissions?.length > 0 && (
                <div className="border-t border-[#EDF1FE] pt-4 space-y-2.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Student Submissions</p>
                  {a.submissions.map((sub) => (
                    <div key={sub.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-[#F8FAFF] p-3.5 border border-[#E2E7FB]">
                      <div>
                        <p className="text-sm font-bold text-[#11156B]">{sub.student?.name} ({sub.student?.email})</p>
                        <p className="mt-1 text-xs text-[#171A35]">{sub.submission_text}</p>
                        {sub.score !== null && (
                          <p className="mt-1 text-xs font-semibold text-emerald-700">
                            Score: {sub.score}/{a.max_score} {sub.feedback ? `· ${sub.feedback}` : ''}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Badge status={sub.status}>{sub.status}</Badge>
                        <Button
                          size="sm"
                          onClick={() => {
                            setGradeModal(sub);
                            setGradeForm({
                              score: String(sub.score ?? Math.round(a.max_score * 0.9)),
                              feedback: sub.feedback || '',
                              status: 'graded',
                            });
                          }}
                        >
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
      )}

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

      <Modal open={Boolean(gradeModal)} onClose={() => setGradeModal(null)} title="Evaluate Submission" subtitle={gradeModal?.student?.name}>
        <form onSubmit={submitGrade} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Score" type="number" min="0" value={gradeForm.score} onChange={(e) => setGradeForm({ ...gradeForm, score: e.target.value })} required />
            <Select label="Status" value={gradeForm.status} onChange={(e) => setGradeForm({ ...gradeForm, status: e.target.value })}>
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
