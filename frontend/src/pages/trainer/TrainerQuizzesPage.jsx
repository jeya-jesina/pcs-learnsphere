import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { extractUniqueOptions, matchesSearch } from '../../utils/filters';
import { getApiErrorMessage } from '../../utils/formatters';

const EMPTY_Q = {
  question_type: 'mcq',
  question_text: '',
  code_snippet: '',
  options_text: 'Option A\nOption B\nOption C',
  correct_option: 'Option A',
  points: 20,
};

export function TrainerQuizzesPage() {
  const [quizzes, setQuizzes] = useState([]);
  const [courses, setCourses] = useState([]);
  const [search, setSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [markingFilter, setMarkingFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    course_id: '',
    title: '',
    time_limit_minutes: '20',
    passing_score: '60',
    max_attempts: '3',
    shuffle_questions: false,
    negative_marking: '0',
    questions: [{ ...EMPTY_Q }],
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [qRes, cRes] = await Promise.all([api.get('/quizzes'), api.get('/courses')]);
      setQuizzes(qRes.data.quizzes || []);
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
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateQuestion = (index, patch) => {
    setForm((prev) => {
      const next = [...prev.questions];
      next[index] = { ...next[index], ...patch };
      return { ...prev, questions: next };
    });
  };

  const createQuiz = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payloadQuestions = form.questions.map((q) => ({
        question_type: q.question_type,
        question_text: q.question_text,
        code_snippet: q.code_snippet || null,
        options: ['mcq', 'multi_select'].includes(q.question_type)
          ? q.options_text.split('\n').map((s) => s.trim()).filter(Boolean)
          : q.question_type === 'true_false'
          ? ['True', 'False']
          : [],
        correct_option: q.correct_option,
        points: Number(q.points || 10),
      }));

      await api.post('/quizzes', {
        course_id: Number(form.course_id),
        title: form.title,
        time_limit_minutes: Number(form.time_limit_minutes),
        passing_score: Number(form.passing_score),
        max_attempts: Number(form.max_attempts),
        shuffle_questions: form.shuffle_questions,
        negative_marking: Number(form.negative_marking || 0),
        questions: payloadQuestions,
      });
      toast.success('Quiz assessment published!');
      setModalOpen(false);
      setForm((p) => ({ ...p, title: '', questions: [{ ...EMPTY_Q }] }));
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const courseOptions = useMemo(
    () => extractUniqueOptions(quizzes, (q) => q.course?.id ?? q.course_id, (q) => q.course?.title),
    [quizzes]
  );

  const filteredQuizzes = useMemo(() => {
    return quizzes.filter((q) => {
      if (courseFilter && String(q.course?.id ?? q.course_id ?? '') !== String(courseFilter)) return false;
      const neg = Number(q.negative_marking || 0);
      if (markingFilter === 'negative' && neg <= 0) return false;
      if (markingFilter === 'standard' && neg > 0) return false;
      return matchesSearch([q.title, q.course?.title], search);
    });
  }, [quizzes, courseFilter, markingFilter, search]);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/trainer/dashboard' }, { label: 'Quizzes & Assessments' }]}
        title="Quizzes & Examination Engine"
        subtitle="Create multi-format assessments (MCQ, Multi-select, True/False, Fill-in-Blank, Coding & Short/Long Answer)."
        actions={
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" /> Create Quiz
          </Button>
        }
      />

      {quizzes.length > 0 && (
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search quiz title or course..."
          selects={[
            {
              key: 'course',
              value: courseFilter,
              onChange: setCourseFilter,
              allLabel: 'All Courses',
              options: courseOptions,
            },
            {
              key: 'marking',
              value: markingFilter,
              onChange: setMarkingFilter,
              allLabel: 'All Marking Rules',
              options: [
                { value: 'standard', label: 'No Negative Marking' },
                { value: 'negative', label: 'Negative Marking Enabled' },
              ],
            },
          ]}
          resultCount={filteredQuizzes.length}
          totalCount={quizzes.length}
          onClear={() => {
            setSearch('');
            setCourseFilter('');
            setMarkingFilter('');
          }}
        />
      )}

      {filteredQuizzes.length === 0 ? (
        <EmptyState
          icon={FileSpreadsheet}
          title={quizzes.length === 0 ? 'No quizzes published yet' : 'No matching quizzes'}
          description={
            quizzes.length === 0
              ? 'Create your first multi-question assessment to test learner understanding.'
              : 'Try adjusting your search or filter criteria.'
          }
          action={quizzes.length === 0 && <Button onClick={() => setModalOpen(true)}><Plus className="h-4 w-4" />Create Quiz</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredQuizzes.map((q) => (
            <Card key={q.id} hover className="p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <Badge tone="blue">{q.course?.title}</Badge>
                <Badge status="published">{q.questions?.length || 0} Questions</Badge>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <FileSpreadsheet className="h-5 w-5 text-[#2638A8]" />
                <h3 className="font-display text-base font-extrabold text-[#11156B]">{q.title}</h3>
              </div>
              <p className="text-xs text-slate-500">
                Time: {q.time_limit_minutes}m · Pass: {q.passing_score}% · Attempts: {q.max_attempts || 3} · Neg: {q.negative_marking || 0}
              </p>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Assessment" maxWidth="max-w-2xl">
        <form onSubmit={createQuiz} className="space-y-4">
          <Select label="Course" value={form.course_id} onChange={(e) => setForm({ ...form, course_id: e.target.value })} required>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </Select>
          <Input label="Quiz Title" placeholder="Enter quiz title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <Input label="Time (mins)" type="number" min="1" placeholder="e.g. 30" value={form.time_limit_minutes} onChange={(e) => setForm({ ...form, time_limit_minutes: e.target.value })} required />
            <Input label="Pass (%)" type="number" min="1" max="100" placeholder="e.g. 60" value={form.passing_score} onChange={(e) => setForm({ ...form, passing_score: e.target.value })} required />
            <Input label="Max Attempts" type="number" min="1" placeholder="e.g. 1" value={form.max_attempts} onChange={(e) => setForm({ ...form, max_attempts: e.target.value })} required />
            <Input label="Negative Mark" type="number" step="0.5" min="0" placeholder="e.g. 0" value={form.negative_marking} onChange={(e) => setForm({ ...form, negative_marking: e.target.value })} />
          </div>

          <div className="space-y-3 max-h-[45vh] overflow-y-auto pr-1">
            {form.questions.map((q, idx) => (
              <div key={idx} className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#11156B]">Question {idx + 1}</span>
                  {form.questions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, questions: p.questions.filter((_, i) => i !== idx) }))}
                      className="text-rose-600 text-xs inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <Select label="Type" value={q.question_type} onChange={(e) => updateQuestion(idx, { question_type: e.target.value })} required>
                    <option value="mcq">Multiple Choice</option>
                    <option value="multi_select">Multiple Select</option>
                    <option value="true_false">True / False</option>
                    <option value="fill_blank">Fill in the Blank</option>
                    <option value="output_prediction">Output Prediction</option>
                    <option value="short_answer">Short Answer (Manual)</option>
                    <option value="long_answer">Long Answer (Manual)</option>
                    <option value="coding">Coding Question (Manual)</option>
                  </Select>
                  <Input label="Points" type="number" min="1" placeholder="e.g. 1" value={q.points} onChange={(e) => updateQuestion(idx, { points: e.target.value })} />
                </div>
                <Input label="Question Prompt" placeholder="Enter question text" value={q.question_text} onChange={(e) => updateQuestion(idx, { question_text: e.target.value })} required />
                {['coding', 'output_prediction'].includes(q.question_type) && (
                  <Textarea label="Code Snippet (Optional)" rows={2} placeholder="Paste code snippet (optional)" value={q.code_snippet} onChange={(e) => updateQuestion(idx, { code_snippet: e.target.value })} className="font-mono text-xs" />
                )}
                {['mcq', 'multi_select'].includes(q.question_type) && (
                  <Textarea label="Options (One per line)" rows={3} placeholder="Enter one option per line" value={q.options_text} onChange={(e) => updateQuestion(idx, { options_text: e.target.value })} />
                )}
                {!['short_answer', 'long_answer', 'coding'].includes(q.question_type) && (
                  <Input
                    label={q.question_type === 'multi_select' ? 'Correct Options (comma-separated)' : 'Correct Answer'}
                    placeholder={q.question_type === 'multi_select' ? 'e.g. Option A, Option C' : 'Enter correct answer'}
                    value={q.correct_option}
                    onChange={(e) => updateQuestion(idx, { correct_option: e.target.value })}
                    required
                  />
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setForm((p) => ({ ...p, questions: [...p.questions, { ...EMPTY_Q }] }))}>
              <Plus className="h-3.5 w-3.5" /> Add Another Question
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button type="submit" loading={saving}>Publish Quiz</Button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
