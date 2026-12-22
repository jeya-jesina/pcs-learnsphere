import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, ListTodo, Plus, RotateCcw, Search } from 'lucide-react';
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

export function TrainerAssignmentsPage() {
  const [tasks, setTasks] = useState([]);
  const [courses, setCourses] = useState([]);
  const [batches, setBatches] = useState([]);
  const [search, setSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [reviewFilter, setReviewFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [gradeModal, setGradeModal] = useState(null); // { sub }
  const [saving, setSaving] = useState(false);

  const [taskForm, setTaskForm] = useState({ course_id: '', batch_id: '', title: '', description: '', instructions: '', submission_type: 'text', due_date: '' });
  const [gradeForm, setGradeForm] = useState({ feedback: '', status: 'reviewed' });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, cRes, bRes] = await Promise.all([
        api.get('/daily-tasks'),
        api.get('/courses'),
        api.get('/batches'),
      ]);
      setTasks(tRes.data.daily_tasks || []);
      const list = cRes.data.courses || [];
      setCourses(list);
      setBatches(bRes.data.batches || []);
      if (list.length) {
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

  const createDailyTask = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/daily-tasks', {
        ...taskForm,
        course_id: Number(taskForm.course_id),
        batch_id: taskForm.batch_id ? Number(taskForm.batch_id) : null,
      });
      toast.success('Task published.');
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
      await api.post(`/daily-task-submissions/${gradeModal.sub.id}/grade`, {
        feedback: gradeForm.feedback,
        status: gradeForm.status,
      });
      toast.success('Submission reviewed!');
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

  const courseOptions = useMemo(
    () => extractUniqueOptions(tasks, (t) => t.course?.id ?? t.course_id, (t) => t.course?.title),
    [tasks]
  );

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (courseFilter && String(t.course?.id ?? t.course_id ?? '') !== String(courseFilter)) return false;
      const subs = t.submissions || [];
      const isReviewed = (s) => ['graded', 'reviewed', 'completed'].includes(s.status);
      if (reviewFilter === 'pending_review' && !subs.some((s) => !isReviewed(s))) {
        return false;
      }
      if (reviewFilter === 'graded' && (subs.length === 0 || subs.some((s) => !isReviewed(s)))) {
        return false;
      }
      if (reviewFilter === 'no_submissions' && subs.length > 0) return false;
      return matchesSearch(
        [t.title, t.description, t.course?.title, ...subs.map((s) => s.student?.name)],
        search
      );
    });
  }, [tasks, courseFilter, reviewFilter, search]);

  const hasActiveFilters = Boolean(search.trim() || courseFilter || reviewFilter);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/trainer/dashboard' }, { label: 'Tasks' }]}
        title="Tasks"
        subtitle="Create practical tasks and evaluate learner submissions."
        actions={
          <Button onClick={() => setCreateTaskOpen(true)}>
            <Plus className="h-4 w-4" />
            New Task
          </Button>
        }
      />

      {tasks.length > 0 && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="flex flex-col sm:flex-row gap-3 md:shrink-0">
              <div className="w-full sm:w-48">
                <Select
                  value={courseFilter}
                  onChange={(e) => setCourseFilter(e.target.value)}
                  aria-label="All Courses"
                >
                  <option value="">All Courses</option>
                  {courseOptions.map((opt) => {
                    const value = typeof opt === 'string' ? opt : opt.value;
                    const label = typeof opt === 'string' ? opt : opt.label;
                    return (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    );
                  })}
                </Select>
              </div>
              <div className="w-full sm:w-52">
                <Select
                  value={reviewFilter}
                  onChange={(e) => setReviewFilter(e.target.value)}
                  aria-label="All Submission States"
                >
                  <option value="">All Submission States</option>
                  <option value="pending_review">Has Pending Review</option>
                  <option value="graded">All Reviewed</option>
                  <option value="no_submissions">No Submissions</option>
                </Select>
              </div>
            </div>

            <div className="w-full md:flex-1 min-w-0">
              <Input
                icon={Search}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search task title, description, course, or student..."
                aria-label="Search task title, description, course, or student..."
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Showing {filteredTasks.length} of {tasks.length} items
            </span>
            {hasActiveFilters && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSearch('');
                  setCourseFilter('');
                  setReviewFilter('');
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Clear Filters
              </Button>
            )}
          </div>
        </Card>
      )}

      {filteredTasks.length === 0 ? (
        <EmptyState
          icon={ListTodo}
          title={tasks.length === 0 ? 'No tasks published yet' : 'No matching tasks'}
          description={
            tasks.length === 0
              ? 'Create tasks to track day-to-day learner practice.'
              : 'Try adjusting your search or filter criteria.'
          }
          action={tasks.length === 0 && <Button onClick={() => setCreateTaskOpen(true)}><Plus className="h-4 w-4" />New Task</Button>}
        />
      ) : (
        <div className="space-y-5">
          {filteredTasks.map((t) => (
            <Card key={t.id} className="p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex gap-2">
                    <Badge tone="blue">{t.course?.title}</Badge>
                    <Badge tone="purple">{t.submission_type}</Badge>
                  </div>
                  <h2 className="mt-1.5 font-display text-lg font-extrabold text-[#11156B]">{t.title}</h2>
                  <p className="mt-1 text-xs text-slate-500">Due: {formatDate(t.due_date)}</p>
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
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {sub.file_path && (
                          <Button size="sm" variant="outline" onClick={() => downloadPrivateFile(`/daily-task-submissions/${sub.id}/file`, `task-${sub.id}`)}>
                            <Download className="h-3.5 w-3.5" /> File
                          </Button>
                        )}
                        <Badge status={sub.status}>{sub.status}</Badge>
                        <Button size="sm" onClick={() => { setGradeModal({ sub }); setGradeForm({ feedback: sub.feedback || '', status: sub.status === 'resubmit' ? 'resubmit' : 'reviewed' }); }}>
                          Review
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

      {/* Create Task Modal */}
      <Modal open={createTaskOpen} onClose={() => setCreateTaskOpen(false)} title="Create Task">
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
          <Input label="Task Title" placeholder="Enter task title" value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} required />
          <Textarea label="Task Description" rows={2} placeholder="Describe the task requirements and instructions" value={taskForm.description} onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} required />
          <div className="grid grid-cols-2 gap-2.5">
            <Select label="Submission Type" value={taskForm.submission_type} onChange={(e) => setTaskForm({ ...taskForm, submission_type: e.target.value })} required>
              <option value="text">Text</option>
              <option value="code">Code</option>
              <option value="file">File</option>
              <option value="link">Link</option>
            </Select>
            <Input label="Due Date" type="date" value={taskForm.due_date} onChange={(e) => setTaskForm({ ...taskForm, due_date: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateTaskOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Publish Task</Button>
          </div>
        </form>
      </Modal>

      {/* Review Modal */}
      <Modal open={Boolean(gradeModal)} onClose={() => setGradeModal(null)} title="Review Submission" subtitle={gradeModal?.sub?.student?.name}>
        <form onSubmit={submitGrade} className="space-y-3.5">
          <Select label="Status" value={gradeForm.status} onChange={(e) => setGradeForm({ ...gradeForm, status: e.target.value })} required>
            <option value="reviewed">Reviewed</option>
            <option value="resubmit">Request Resubmission</option>
          </Select>
          <Textarea label="Feedback for Student" rows={3} placeholder="Enter constructive feedback for the student" value={gradeForm.feedback} onChange={(e) => setGradeForm({ ...gradeForm, feedback: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setGradeModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Review</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
