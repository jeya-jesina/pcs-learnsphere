import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ListTodo, RotateCcw, Search, Send } from 'lucide-react';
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

export function StudentAssessmentsPage() {
  const mountedRef = useRef(true);
  const fileInputRef = useRef(null);
  const [tasks, setTasks] = useState([]);
  const [search, setSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [taskModal, setTaskModal] = useState(null);
  const [taskForm, setTaskForm] = useState({ submission_text: '', code_snippet: '', resource_link: '', file: null });
  const [saving, setSaving] = useState(false);

  const resetTaskForm = () => {
    setTaskForm({ submission_text: '', code_snippet: '', resource_link: '', file: null });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const openTaskModal = (task) => {
    resetTaskForm();
    setTaskModal(task);
  };

  const closeTaskModal = () => {
    setTaskModal(null);
    resetTaskForm();
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const tRes = await api.get('/daily-tasks');
      if (!mountedRef.current) return;
      setTasks(tRes.data.daily_tasks || []);
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = showApiErrorToast(err);
      setError(msg);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const submitDailyTask = async (e) => {
    e.preventDefault();
    if (!taskModal) return;
    setSaving(true);
    try {
      const fd = new FormData();
      if (taskForm.submission_text) fd.append('submission_text', taskForm.submission_text);
      if (taskForm.code_snippet) fd.append('code_snippet', taskForm.code_snippet);
      if (taskForm.resource_link) fd.append('resource_link', taskForm.resource_link);
      if (taskForm.file instanceof File) fd.append('file', taskForm.file);

      await api.post(`/daily-tasks/${taskModal.id}/submit`, fd);
      toast.success('Task submitted!');
      closeTaskModal();
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const courseOptions = useMemo(
    () => extractUniqueOptions(tasks, (t) => t.course?.id ?? t.course_id, (t) => t.course?.title),
    [tasks]
  );

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (courseFilter && String(t.course?.id ?? t.course_id ?? '') !== String(courseFilter)) return false;
      const subStatus = t.my_submission?.status || 'pending';
      if (statusFilter && subStatus !== statusFilter) return false;
      return matchesSearch([t.title, t.description, t.course?.title], search);
    });
  }, [tasks, courseFilter, statusFilter, search]);

  const hasActiveFilters = Boolean(search.trim() || courseFilter || statusFilter);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/student/dashboard' }, { label: 'Tasks' }]}
        title="Tasks"
        subtitle="Complete guided tasks and submit your work for trainer evaluation."
      />

      {tasks.length > 0 && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
              <div className="w-full sm:w-48">
                <Select
                  value={courseFilter}
                  onChange={(e) => setCourseFilter(e.target.value)}
                  aria-label="All Courses"
                >
                  <option value="">All Courses</option>
                  {courseOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="w-full sm:w-52">
                <Select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label="All Submission Statuses"
                >
                  <option value="">All Submission Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="submitted">Submitted</option>
                  <option value="graded">Graded</option>
                  <option value="reviewed">Reviewed</option>
                  <option value="resubmit">Resubmit Requested</option>
                </Select>
              </div>
            </div>

            <div className="w-full md:flex-1 min-w-0">
              <Input
                icon={Search}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search task title, description, or course..."
                aria-label="Search task title, description, or course..."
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
                  setStatusFilter('');
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Clear Filters
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* Tasks */}
      <div className="space-y-3">
        <h2 className="font-display text-base font-bold text-[#11156B] flex items-center gap-2">
          <ListTodo className="h-4 w-4 text-[#2638A8]" /> Tasks ({filteredTasks.length})
        </h2>
        {filteredTasks.length === 0 ? (
          <EmptyState
            icon={ListTodo}
            title={tasks.length === 0 ? 'No tasks assigned yet' : 'No matching tasks'}
            description={
              tasks.length === 0
                ? 'Tasks posted by your trainers will appear here.'
                : 'Try adjusting your search or filter criteria.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredTasks.map((t) => {
              const sub = t.my_submission;
              return (
                <Card key={t.id} hover className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Badge tone="blue">{t.course?.title}</Badge>
                      <h3 className="mt-1.5 font-display text-base font-extrabold text-[#11156B]">{t.title}</h3>
                    </div>
                    <Badge status={sub?.status || 'pending'}>{sub?.status || 'Pending'}</Badge>
                  </div>
                  <p className="text-xs text-slate-600">{t.description}</p>
                  <div className="flex items-center justify-between text-xs text-slate-500 border-t border-[#EDF1FE] pt-3">
                    <span>Due: {formatDate(t.due_date)}</span>
                    {(!sub || sub.status === 'resubmit' || t.allow_resubmit) && (
                      <Button size="sm" onClick={() => openTaskModal(t)}>
                        <Send className="h-3.5 w-3.5" />
                        {sub ? 'Resubmit' : 'Submit Task'}
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Task Submission Modal */}
      <Modal open={Boolean(taskModal)} onClose={closeTaskModal} title="Submit Task" subtitle={taskModal?.title}>
        <form onSubmit={submitDailyTask} className="space-y-3.5">
          {taskModal?.instructions && <p className="rounded-xl bg-[#F6F8FC] p-3 text-xs text-slate-600">{taskModal.instructions}</p>}
          <Textarea label="Written Answer / Notes" rows={3} placeholder="Enter your answer or notes" value={taskForm.submission_text} onChange={(e) => setTaskForm({ ...taskForm, submission_text: e.target.value })} />
          {(taskModal?.submission_type === 'code' || taskForm.code_snippet) && (
            <Textarea label="Code Submission" rows={4} placeholder="Paste your source code here" value={taskForm.code_snippet} onChange={(e) => setTaskForm({ ...taskForm, code_snippet: e.target.value })} className="font-mono text-xs" />
          )}
          <Input label="Resource / GitHub / Solution Link (Optional)" type="url" placeholder="https://github.com/username/repo" value={taskForm.resource_link} onChange={(e) => setTaskForm({ ...taskForm, resource_link: e.target.value })} />
          <div>
            <label className="block text-xs font-medium text-[#171A35] mb-1">Attach File (Optional)</label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.doc,.docx,.zip,.txt,.c,.cpp,.h,.hpp,.py,.js,.ts,.html,.css,.php,.java,.sql,.json,.csv,.md,.png,.jpg,.jpeg"
                onChange={(e) => setTaskForm({ ...taskForm, file: e.target.files?.[0] || null })}
                className="text-xs"
              />
              {taskForm.file && (
                <button
                  type="button"
                  onClick={() => {
                    setTaskForm({ ...taskForm, file: null });
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="text-xs font-medium text-rose-600 hover:underline"
                >
                  Remove
                </button>
              )}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Allowed: pdf, doc, docx, zip, txt, c, cpp, h, py, js, ts, html, css, php, java, sql, json, csv, md, png, jpg (max 15 MB)
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={closeTaskModal}>Cancel</Button>
            <Button type="submit" loading={saving}>Submit Task</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
