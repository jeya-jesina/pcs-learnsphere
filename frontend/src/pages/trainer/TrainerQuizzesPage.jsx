import { useEffect, useState } from 'react';
import { FileSpreadsheet, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

export function TrainerQuizzesPage() {
  const [quizzes, setQuizzes] = useState([]);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    course_id: '',
    title: '',
    time_limit_minutes: '15',
    passing_score: '60',
    question_text: '',
    opt1: '',
    opt2: '',
    opt3: '',
    correct_index: '0',
  });

  const loadData = async () => {
    try {
      const [qRes, cRes] = await Promise.all([api.get('/quizzes'), api.get('/courses')]);
      setQuizzes(qRes.data.quizzes || []);
      const list = cRes.data.courses || [];
      setCourses(list);
      if (!form.course_id && list.length) setForm((p) => ({ ...p, course_id: String(list[0].id) }));
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const createQuiz = async (e) => {
    e.preventDefault();
    const options = [form.opt1, form.opt2, form.opt3].map((s) => s.trim()).filter(Boolean);
    const correctOption = options[Number(form.correct_index)] || options[0];
    setSaving(true);
    try {
      await api.post('/quizzes', {
        course_id: Number(form.course_id),
        title: form.title,
        time_limit_minutes: Number(form.time_limit_minutes),
        passing_score: Number(form.passing_score),
        questions: [
          {
            question_text: form.question_text,
            options,
            correct_option: correctOption,
            points: 100,
          },
        ],
      });
      toast.success('Quiz assessment published!');
      setModalOpen(false);
      setForm((p) => ({ ...p, title: '', question_text: '', opt1: '', opt2: '', opt3: '' }));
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#11156B]">Quizzes & Assessments</h1>
          <p className="text-sm text-[#5c638a]">Create timed knowledge checks for your enrolled learners.</p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          Create Quiz
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {quizzes.map((q) => (
          <Card key={q.id} className="p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <Badge tone="blue">{q.course?.title}</Badge>
              <Badge status="published">{q.questions?.length || 0} Questions</Badge>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <FileSpreadsheet className="h-5 w-5 text-[#2638A8]" />
              <h3 className="font-display text-base font-extrabold text-[#11156B]">{q.title}</h3>
            </div>
            <p className="text-xs text-[#5c638a]">
              Time Limit: {q.time_limit_minutes} mins · Passing Score: {q.passing_score}%
            </p>
          </Card>
        ))}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Quiz Assessment">
        <form onSubmit={createQuiz} className="space-y-3.5">
          <Select label="Course" value={form.course_id} onChange={(e) => setForm({ ...form, course_id: e.target.value })} required>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </Select>
          <Input label="Quiz Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Time Limit (mins)" type="number" value={form.time_limit_minutes} onChange={(e) => setForm({ ...form, time_limit_minutes: e.target.value })} required />
            <Input label="Passing Score (%)" type="number" value={form.passing_score} onChange={(e) => setForm({ ...form, passing_score: e.target.value })} required />
          </div>
          <Input label="Question" value={form.question_text} onChange={(e) => setForm({ ...form, question_text: e.target.value })} required />
          <div className="grid grid-cols-1 gap-2">
            <Input label="Option A" value={form.opt1} onChange={(e) => setForm({ ...form, opt1: e.target.value })} required />
            <Input label="Option B" value={form.opt2} onChange={(e) => setForm({ ...form, opt2: e.target.value })} required />
            <Input label="Option C" value={form.opt3} onChange={(e) => setForm({ ...form, opt3: e.target.value })} />
          </div>
          <Select label="Correct Option" value={form.correct_index} onChange={(e) => setForm({ ...form, correct_index: e.target.value })}>
            <option value="0">Option A</option>
            <option value="1">Option B</option>
            <option value="2">Option C</option>
          </Select>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Publish Quiz</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
