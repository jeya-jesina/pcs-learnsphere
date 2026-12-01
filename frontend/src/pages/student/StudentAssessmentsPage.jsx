import { useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCheck, FileSpreadsheet, Send } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function StudentAssessmentsPage() {
  const [assignments, setAssignments] = useState([]);
  const [quizzes, setQuizzes] = useState([]);
  const [loading, setLoading] = useState(true);

  const [submitModal, setSubmitModal] = useState(null);
  const [subText, setSubText] = useState('');
  const [subFile, setSubFile] = useState(null);

  const [activeQuiz, setActiveQuiz] = useState(null);
  const [answers, setAnswers] = useState({});
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    try {
      const [aRes, qRes] = await Promise.all([api.get('/assignments'), api.get('/quizzes')]);
      setAssignments(aRes.data.assignments || []);
      setQuizzes(qRes.data.quizzes || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-[#11156B]">Assignments & Quizzes</h1>
        <p className="text-sm text-[#5c638a]">Complete coursework and evaluate your mastery with interactive quizzes.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6 space-y-4">
          <div className="flex items-center gap-2 text-[#11156B]">
            <ClipboardCheck className="h-5 w-5 text-[#2638A8]" />
            <h2 className="font-bold">Assignments</h2>
          </div>
          {assignments.length === 0 ? (
            <p className="text-xs text-[#5c638a]">No assignments published for your enrolled courses.</p>
          ) : (
            assignments.map((a) => (
              <div key={a.id} className="rounded-xl border border-[#EDF1FE] bg-[#F5F7FF]/60 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="blue">{a.course?.title}</Badge>
                  <Badge status={a.my_submission?.status || 'pending'}>
                    {a.my_submission ? a.my_submission.status : 'Not Submitted'}
                  </Badge>
                </div>
                <h3 className="font-bold text-[#11156B] text-sm">{a.title}</h3>
                <p className="text-xs text-[#5c638a]">{a.description}</p>
                <p className="text-[11px] text-[#5c638a]">Due: {formatDate(a.due_date)} · Max Score: {a.max_score}</p>
                {a.my_submission?.score !== null && a.my_submission?.score !== undefined && (
                  <p className="text-xs font-bold text-emerald-700">
                    Grade: {a.my_submission.score}/{a.max_score} — {a.my_submission.feedback}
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

        <Card className="p-6 space-y-4">
          <div className="flex items-center gap-2 text-[#11156B]">
            <FileSpreadsheet className="h-5 w-5 text-[#2638A8]" />
            <h2 className="font-bold">Quizzes & Assessments</h2>
          </div>
          {quizzes.length === 0 ? (
            <p className="text-xs text-[#5c638a]">No quizzes available yet.</p>
          ) : (
            quizzes.map((q) => (
              <div key={q.id} className="rounded-xl border border-[#EDF1FE] bg-[#F5F7FF]/60 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="blue">{q.course?.title}</Badge>
                  {q.latest_attempt && (
                    <Badge status={q.latest_attempt.passed ? 'approved' : 'rejected'}>
                      {q.latest_attempt.percentage}% ({q.latest_attempt.passed ? 'Passed' : 'Try Again'})
                    </Badge>
                  )}
                </div>
                <h3 className="font-bold text-[#11156B] text-sm">{q.title}</h3>
                <p className="text-xs text-[#5c638a]">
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
      </div>

      <Modal open={Boolean(submitModal)} onClose={() => setSubmitModal(null)} title="Submit Assignment" subtitle={submitModal?.title}>
        <form onSubmit={submitAssignment} className="space-y-4">
          <Textarea label="Submission Notes / Answer" rows={4} value={subText} onChange={(e) => setSubText(e.target.value)} placeholder="Describe your solution or paste repo link..." />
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
              <div key={q.id} className="rounded-xl border border-[#EDF1FE] bg-[#F5F7FF] p-4 space-y-2.5">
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
