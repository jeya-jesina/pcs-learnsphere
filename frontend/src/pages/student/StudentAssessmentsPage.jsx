import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCheck, FileSpreadsheet, ListTodo, Send } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { Tabs } from '../../components/ui/Tabs';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function StudentAssessmentsPage() {
  const [tasks, setTasks] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [quizzes, setQuizzes] = useState([]);
  const [activeTab, setActiveTab] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [submitModal, setSubmitModal] = useState(null);
  const [subText, setSubText] = useState('');
  const [subFile, setSubFile] = useState(null);

  const [taskModal, setTaskModal] = useState(null);
  const [taskForm, setTaskForm] = useState({ submission_text: '', code_snippet: '', resource_link: '', file: null });

  const [activeQuiz, setActiveQuiz] = useState(null);
  const [quizQuestions, setQuizQuestions] = useState([]);
  const [quizStartedAt, setQuizStartedAt] = useState(null);
  const [answers, setAnswers] = useState({});
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, aRes, qRes] = await Promise.all([
        api.get('/daily-tasks'),
        api.get('/assignments'),
        api.get('/quizzes'),
      ]);
      setTasks(tRes.data.daily_tasks || []);
      setAssignments(aRes.data.assignments || []);
      setQuizzes(qRes.data.quizzes || []);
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

  const submitAssignment = async (e) => {
    e.preventDefault();
    if (!submitModal) return;
    setSaving(true);
    try {
      const fd = new FormData();
      if (subText) fd.append('submission_text', subText);
      if (subFile) fd.append('file', subFile);
      await api.post(`/assignments/${submitModal.id}/submit`, fd);
      toast.success('Assignment submitted!');
      setSubmitModal(null);
      setSubText('');
      setSubFile(null);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const submitDailyTask = async (e) => {
    e.preventDefault();
    if (!taskModal) return;
    setSaving(true);
    try {
      const fd = new FormData();
      if (taskForm.submission_text) fd.append('submission_text', taskForm.submission_text);
      if (taskForm.code_snippet) fd.append('code_snippet', taskForm.code_snippet);
      if (taskForm.resource_link) fd.append('resource_link', taskForm.resource_link);
      if (taskForm.file) fd.append('file', taskForm.file);

      await api.post(`/daily-tasks/${taskModal.id}/submit`, fd);
      toast.success('Daily task submitted!');
      setTaskModal(null);
      setTaskForm({ submission_text: '', code_snippet: '', resource_link: '', file: null });
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const startQuizAttempt = async (quiz) => {
    setSaving(true);
    try {
      const { data } = await api.post(`/quizzes/${quiz.id}/start`);
      setActiveQuiz(data.quiz);
      setQuizQuestions(data.questions || []);
      setQuizStartedAt(data.started_at);
      setAnswers({});
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const submitQuiz = async (e) => {
    e.preventDefault();
    if (!activeQuiz) return;
    setSaving(true);
    try {
      const { data } = await api.post(`/quizzes/${activeQuiz.id}/attempt`, {
        answers,
        started_at: quizStartedAt,
      });
      toast.success(
        `${data.message} Score: ${data.attempt.score}/${data.attempt.total_points} (${data.attempt.percentage}%)`
      );
      setActiveQuiz(null);
      setQuizQuestions([]);
      setAnswers({});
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
        breadcrumbs={[{ label: 'Student Dashboard', to: '/student/dashboard' }, { label: 'Tasks, Assignments & Quizzes' }]}
        title="Daily Tasks, Assignments & Quizzes"
        subtitle="Complete daily guided tasks, upload coursework, and take timed assessments."
        actions={
          <Tabs
            activeTab={activeTab}
            onChange={setActiveTab}
            tabs={[
              { value: 'all', label: 'All' },
              { value: 'tasks', label: `Daily Tasks (${tasks.length})` },
              { value: 'assignments', label: `Assignments (${assignments.length})` },
              { value: 'quizzes', label: `Quizzes (${quizzes.length})` },
            ]}
          />
        }
      />

      {/* Daily Tasks */}
      {(activeTab === 'all' || activeTab === 'tasks') && (
        <div className="space-y-3">
          <h2 className="font-display text-base font-bold text-[#11156B] flex items-center gap-2">
            <ListTodo className="h-4 w-4 text-[#2638A8]" /> Daily Tasks
          </h2>
          {tasks.length === 0 ? (
            <EmptyState icon={ListTodo} title="No daily tasks assigned yet" description="Daily tasks posted by your trainers will appear here." />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {tasks.map((t) => {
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
                      <span>Due: {formatDate(t.due_date)} · Max: {t.max_marks}</span>
                      {sub?.marks !== null && sub?.marks !== undefined && (
                        <span className="font-bold text-emerald-700">Marks: {sub.marks}/{t.max_marks}</span>
                      )}
                      {(!sub || sub.status === 'resubmit' || t.allow_resubmit) && (
                        <Button size="sm" onClick={() => setTaskModal(t)}>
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
      )}

      {/* Assignments */}
      {(activeTab === 'all' || activeTab === 'assignments') && (
        <div className="space-y-3">
          <h2 className="font-display text-base font-bold text-[#11156B] flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-[#2638A8]" /> Course Assignments
          </h2>
          {assignments.length === 0 ? (
            <EmptyState icon={ClipboardCheck} title="No assignments yet" description="Assignments for your enrolled courses will appear here." />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {assignments.map((a) => {
                const sub = a.my_submission;
                return (
                  <Card key={a.id} hover className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Badge tone="blue">{a.course?.title}</Badge>
                        <h3 className="mt-1.5 font-display text-base font-extrabold text-[#11156B]">{a.title}</h3>
                      </div>
                      <Badge status={sub?.status || 'pending'}>{sub?.status || 'Pending'}</Badge>
                    </div>
                    <p className="text-xs text-slate-600">{a.description}</p>
                    <div className="flex items-center justify-between text-xs text-slate-500 border-t border-[#EDF1FE] pt-3">
                      <span>Due: {formatDate(a.due_date)} · Max: {a.max_score}</span>
                      {sub?.score !== null && sub?.score !== undefined && (
                        <span className="font-bold text-emerald-700">Score: {sub.score}/{a.max_score}</span>
                      )}
                      {(!sub || sub.status === 'resubmit') && (
                        <Button size="sm" onClick={() => setSubmitModal(a)}>
                          <Send className="h-3.5 w-3.5" />
                          {sub ? 'Resubmit' : 'Submit'}
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Quizzes */}
      {(activeTab === 'all' || activeTab === 'quizzes') && (
        <div className="space-y-3">
          <h2 className="font-display text-base font-bold text-[#11156B] flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-[#2638A8]" /> Quizzes & Examinations
          </h2>
          {quizzes.length === 0 ? (
            <EmptyState icon={FileSpreadsheet} title="No quizzes published yet" description="Quizzes for your enrolled courses will appear here." />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {quizzes.map((q) => {
                const att = q.latest_attempt;
                return (
                  <Card key={q.id} hover className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Badge tone="blue">{q.course?.title}</Badge>
                        <h3 className="mt-1.5 font-display text-base font-extrabold text-[#11156B]">{q.title}</h3>
                      </div>
                      {att ? (
                        <Badge tone={att.needs_manual_grading ? 'warning' : att.passed ? 'success' : 'danger'}>
                          {att.needs_manual_grading ? 'Pending Grading' : att.passed ? `Passed ${att.percentage}%` : `Score ${att.percentage}%`}
                        </Badge>
                      ) : (
                        <Badge tone="neutral">{q.questions?.length || 0} Qs</Badge>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      Time Limit: {q.time_limit_minutes} mins · Pass: {q.passing_score}% · Attempts: {q.attempts_count || 0}/{q.max_attempts || 3}
                    </p>
                    <Button size="sm" variant={att?.passed ? 'outline' : 'primary'} onClick={() => startQuizAttempt(q)} loading={saving}>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {att ? 'Retake Assessment' : 'Start Assessment'}
                    </Button>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Daily Task Modal */}
      <Modal open={Boolean(taskModal)} onClose={() => setTaskModal(null)} title="Submit Daily Task" subtitle={taskModal?.title}>
        <form onSubmit={submitDailyTask} className="space-y-3.5">
          {taskModal?.instructions && <p className="rounded-xl bg-[#F6F8FC] p-3 text-xs text-slate-600">{taskModal.instructions}</p>}
          <Textarea label="Written Answer / Notes" rows={3} value={taskForm.submission_text} onChange={(e) => setTaskForm({ ...taskForm, submission_text: e.target.value })} />
          {(taskModal?.submission_type === 'code' || taskForm.code_snippet) && (
            <Textarea label="Code Submission" rows={4} value={taskForm.code_snippet} onChange={(e) => setTaskForm({ ...taskForm, code_snippet: e.target.value })} className="font-mono text-xs" />
          )}
          <Input label="Resource / GitHub / Solution Link (Optional)" type="url" value={taskForm.resource_link} onChange={(e) => setTaskForm({ ...taskForm, resource_link: e.target.value })} />
          <div>
            <label className="block text-xs font-medium text-[#171A35] mb-1">Attach File (Optional)</label>
            <input type="file" onChange={(e) => setTaskForm({ ...taskForm, file: e.target.files?.[0] || null })} className="text-xs" />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setTaskModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Submit Daily Task</Button>
          </div>
        </form>
      </Modal>

      {/* Assignment Modal */}
      <Modal open={Boolean(submitModal)} onClose={() => setSubmitModal(null)} title="Submit Assignment" subtitle={submitModal?.title}>
        <form onSubmit={submitAssignment} className="space-y-3.5">
          <Textarea label="Answer / GitHub Link / Summary" rows={4} value={subText} onChange={(e) => setSubText(e.target.value)} />
          <div>
            <label className="block text-xs font-medium text-[#171A35] mb-1">Attachment (PDF/ZIP/DOC)</label>
            <input type="file" accept=".pdf,.doc,.docx,.zip,.txt" onChange={(e) => setSubFile(e.target.files?.[0] || null)} className="text-xs" />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setSubmitModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Submit Assignment</Button>
          </div>
        </form>
      </Modal>

      {/* Quiz Runner Modal */}
      <Modal open={Boolean(activeQuiz)} onClose={() => setActiveQuiz(null)} title={activeQuiz?.title || 'Quiz'} subtitle={`Time Limit: ${activeQuiz?.time_limit_minutes || 20} mins · Passing: ${activeQuiz?.passing_score || 60}%`} maxWidth="max-w-2xl">
        {activeQuiz && (
          <form onSubmit={submitQuiz} className="space-y-4">
            <div className="max-h-[60vh] overflow-y-auto space-y-4 pr-1">
              {quizQuestions.map((q, idx) => {
                const qType = q.question_type || 'mcq';
                return (
                  <div key={q.id} className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 space-y-2.5">
                    <p className="text-xs font-bold text-[#11156B]">
                      Q{idx + 1}. {q.question_text} <span className="text-[#4F6BED]">({q.points} pts · {qType})</span>
                    </p>
                    {q.code_snippet && (
                      <pre className="rounded-lg bg-slate-900 p-3 text-[11px] text-slate-100 overflow-x-auto">{q.code_snippet}</pre>
                    )}
                    {qType === 'multi_select' ? (
                      <div className="space-y-1.5">
                        {(q.options || []).map((opt) => {
                          const current = Array.isArray(answers[q.id]) ? answers[q.id] : [];
                          return (
                            <label key={opt} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs border border-[#EDF1FE] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={current.includes(opt)}
                                onChange={(e) => {
                                  const next = e.target.checked ? [...current, opt] : current.filter((x) => x !== opt);
                                  setAnswers({ ...answers, [q.id]: next });
                                }}
                              />
                              <span>{opt}</span>
                            </label>
                          );
                        })}
                      </div>
                    ) : ['mcq', 'true_false'].includes(qType) ? (
                      <div className="space-y-1.5">
                        {(q.options?.length ? q.options : qType === 'true_false' ? ['True', 'False'] : []).map((opt) => (
                          <label key={opt} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs border border-[#EDF1FE] cursor-pointer">
                            <input
                              type="radio"
                              name={`q_${q.id}`}
                              checked={answers[q.id] === opt}
                              onChange={() => setAnswers({ ...answers, [q.id]: opt })}
                            />
                            <span>{opt}</span>
                          </label>
                        ))}
                      </div>
                    ) : (
                      <Textarea
                        rows={qType === 'long_answer' || qType === 'coding' ? 4 : 2}
                        placeholder="Enter your answer..."
                        value={answers[q.id] || ''}
                        onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setActiveQuiz(null)}>Cancel</Button>
              <Button type="submit" loading={saving}>Submit Assessment</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
