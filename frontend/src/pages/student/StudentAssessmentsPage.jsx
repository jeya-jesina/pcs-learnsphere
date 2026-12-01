import { useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCheck, FileSpreadsheet, Send } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { Tabs } from '../../components/ui/Tabs';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function StudentAssessmentsPage() {
  const [assignments, setAssignments] = useState([]);
  const [quizzes, setQuizzes] = useState([]);
  const [activeTab, setActiveTab] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [submitModal, setSubmitModal] = useState(null);
  const [subText, setSubText] = useState('');
  const [subFile, setSubFile] = useState(null);

  const [activeQuiz, setActiveQuiz] = useState(null);
  const [answers, setAnswers] = useState({});
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [aRes, qRes] = await Promise.all([api.get('/assignments'), api.get('/quizzes')]);
      setAssignments(aRes.data.assignments || []);
      setQuizzes(qRes.data.quizzes || []);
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
    Promise.all([api.get('/assignments'), api.get('/quizzes')])
      .then(([aRes, qRes]) => {
        if (!active) return;
        setAssignments(aRes.data.assignments || []);
        setQuizzes(qRes.data.quizzes || []);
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

  const submitQuiz = async (e) => {
    e.preventDefault();
    if (!activeQuiz) return;
    setSaving(true);
    try {
      const { data } = await api.post(`/quizzes/${activeQuiz.id}/attempt`, { answers });
      toast.success(
        `${data.message} Score: ${data.attempt.score}/${data.attempt.total_points} (${data.attempt.percentage}%)`
      );
      setActiveQuiz(null);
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
        breadcrumbs={[{ label: 'Student Dashboard', to: '/student/dashboard' }, { label: 'Assignments & Quizzes' }]}
        title="Assignments & Quizzes"
        subtitle="Submit coursework, review trainer feedback, and take timed assessments."
        actions={
          <Tabs
            activeTab={activeTab}
            onChange={setActiveTab}
            tabs={[
              { value: 'all', label: 'All', count: assignments.length + quizzes.length },
              { value: 'assignments', label: 'Assignments', count: assignments.length },
              { value: 'quizzes', label: 'Quizzes', count: quizzes.length },
            ]}
          />
        }
      />

      <div className={`grid grid-cols-1 ${activeTab === 'all' ? 'lg:grid-cols-2' : ''} gap-6`}>
        {(activeTab === 'all' || activeTab === 'assignments') && (
          <Card className="p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#11156B]">
              <ClipboardCheck className="h-5 w-5 text-[#2638A8]" />
              <h2 className="font-display text-base font-bold">Assignments</h2>
            </div>
            {assignments.length === 0 ? (
              <EmptyState
                icon={ClipboardCheck}
                title="No assignments yet"
                description="Assignments published for your enrolled courses will appear here."
              />
            ) : (
              assignments.map((a) => (
                <div key={a.id} className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="blue">{a.course?.title}</Badge>
                    <Badge status={a.my_submission?.status || 'pending'}>
                      {a.my_submission ? a.my_submission.status : 'Not Submitted'}
                    </Badge>
                  </div>
                  <h3 className="font-bold text-[#11156B] text-sm">{a.title}</h3>
                  <p className="text-xs text-slate-600">{a.description}</p>
                  <p className="text-[11px] text-slate-500">Due: {formatDate(a.due_date)} · Max Score: {a.max_score}</p>
                  {a.my_submission?.score !== null && a.my_submission?.score !== undefined && (
                    <p className="text-xs font-bold text-emerald-700">
                      Grade: {a.my_submission.score}/{a.max_score} {a.my_submission.feedback ? `— ${a.my_submission.feedback}` : ''}
                    </p>
                  )}
                  <Button size="sm" variant={a.my_submission ? 'secondary' : 'primary'} onClick={() => setSubmitModal(a)}>
                    <Send className="h-3.5 w-3.5" />
                    {a.my_submission ? 'Update Submission' : 'Submit Assignment'}
                  </Button>
                </div>
              ))
            )}
          </Card>
        )}

        {(activeTab === 'all' || activeTab === 'quizzes') && (
          <Card className="p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#11156B]">
              <FileSpreadsheet className="h-5 w-5 text-[#2638A8]" />
              <h2 className="font-display text-base font-bold">Quizzes & Assessments</h2>
            </div>
            {quizzes.length === 0 ? (
              <EmptyState
                icon={FileSpreadsheet}
                title="No quizzes available"
                description="Quizzes for your enrolled courses will show up here once published."
              />
            ) : (
              quizzes.map((q) => (
                <div key={q.id} className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="blue">{q.course?.title}</Badge>
                    {q.latest_attempt && (
                      <Badge status={q.latest_attempt.passed ? 'approved' : 'rejected'}>
                        {q.latest_attempt.percentage}% ({q.latest_attempt.passed ? 'Passed' : 'Try Again'})
                      </Badge>
                    )}
                  </div>
                  <h3 className="font-bold text-[#11156B] text-sm">{q.title}</h3>
                  <p className="text-xs text-slate-500">
                    {q.questions?.length || 0} Questions · {q.time_limit_minutes} mins · Pass: {q.passing_score}%
                  </p>
                  <Button
                    size="sm"
                    onClick={() => {
                      setActiveQuiz(q);
                      setAnswers({});
                    }}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {q.latest_attempt ? 'Retake Quiz' : 'Start Quiz'}
                  </Button>
                </div>
              ))
            )}
          </Card>
        )}
      </div>

      <Modal open={Boolean(submitModal)} onClose={() => setSubmitModal(null)} title="Submit Assignment" subtitle={submitModal?.title}>
        <form onSubmit={submitAssignment} className="space-y-4">
          <Textarea label="Submission Notes / Answer" rows={4} value={subText} onChange={(e) => setSubText(e.target.value)} placeholder="Describe your solution or paste repository link..." />
          <div>
            <label className="block text-xs font-medium text-[#171A35] mb-1">Attach File (Optional PDF/ZIP/DOC)</label>
            <input type="file" onChange={(e) => setSubFile(e.target.files?.[0] || null)} className="text-xs" />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setSubmitModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Submit Work</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(activeQuiz)} onClose={() => setActiveQuiz(null)} title={activeQuiz?.title} subtitle={`Passing score: ${activeQuiz?.passing_score}%`}>
        {activeQuiz && (
          <form onSubmit={submitQuiz} className="space-y-4">
            {(activeQuiz.questions || []).map((q, idx) => (
              <div key={q.id} className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-4 space-y-2.5">
                <p className="text-sm font-bold text-[#11156B]">
                  {idx + 1}. {q.question_text}
                </p>
                <div className="space-y-1.5">
                  {(q.options || []).map((opt) => (
                    <label key={opt} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs border border-[#E2E7FB] cursor-pointer hover:border-[#4F6BED]">
                      <input
                        type="radio"
                        name={`q-${q.id}`}
                        value={opt}
                        checked={answers[q.id] === opt}
                        onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                        required
                      />
                      <span>{opt}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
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
