import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  FileText,
  Lock,
  PlayCircle,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { formatCurrency, getApiErrorMessage } from '../../utils/formatters';

export function CourseDetailPlayerPage() {
  const { courseId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [course, setCourse] = useState(null);
  const [hasFullAccess, setHasFullAccess] = useState(false);
  const [enrollment, setEnrollment] = useState(null);
  const [activeLesson, setActiveLesson] = useState(null);
  const [loading, setLoading] = useState(true);

  const [moduleModal, setModuleModal] = useState(false);
  const [lessonModalModule, setLessonModalModule] = useState(null);
  const [checkoutOrder, setCheckoutOrder] = useState(null);
  const [processing, setProcessing] = useState(false);

  const [moduleForm, setModuleForm] = useState({ title: '', description: '' });
  const [lessonForm, setLessonForm] = useState({
    title: '',
    lesson_type: 'video',
    content: '',
    video_url: '',
    duration_minutes: '20',
    is_preview: false,
    video_file: null,
    document_file: null,
  });

  const loadCourse = async () => {
    try {
      const { data } = await api.get(`/courses/${courseId}`);
      setCourse(data.course);
      setHasFullAccess(data.has_full_access);
      setEnrollment(data.enrollment);

      if (!activeLesson && data.course?.modules?.length) {
        const firstLesson = data.course.modules.flatMap((m) => m.lessons || [])[0];
        if (firstLesson) setActiveLesson(firstLesson);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCourse();
  }, [courseId]);

  const canManage = user?.role !== 'student';

  const handleAddModule = async (e) => {
    e.preventDefault();
    setProcessing(true);
    try {
      await api.post(`/courses/${courseId}/modules`, moduleForm);
      toast.success('Module added.');
      setModuleModal(false);
      setModuleForm({ title: '', description: '' });
      loadCourse();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  const handleAddLesson = async (e) => {
    e.preventDefault();
    if (!lessonModalModule) return;
    setProcessing(true);
    try {
      const fd = new FormData();
      fd.append('title', lessonForm.title);
      fd.append('lesson_type', lessonForm.lesson_type);
      fd.append('content', lessonForm.content);
      fd.append('duration_minutes', lessonForm.duration_minutes);
      fd.append('is_preview', lessonForm.is_preview ? '1' : '0');
      if (lessonForm.video_url) fd.append('video_url', lessonForm.video_url);
      if (lessonForm.video_file) fd.append('video_file', lessonForm.video_file);
      if (lessonForm.document_file) fd.append('document_file', lessonForm.document_file);

      await api.post(`/modules/${lessonModalModule.id}/lessons`, fd);
      toast.success('Lesson uploaded successfully.');
      setLessonModalModule(null);
      setLessonForm({
        title: '',
        lesson_type: 'video',
        content: '',
        video_url: '',
        duration_minutes: '20',
        is_preview: false,
        video_file: null,
        document_file: null,
      });
      loadCourse();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  const handleCompleteLesson = async (lessonId) => {
    try {
      const { data } = await api.post(`/lessons/${lessonId}/complete`);
      toast.success(
        data.certificate
          ? `Course 100% completed! Certificate ${data.certificate.certificate_number} issued!`
          : `Progress updated: ${data.progress_percent}%`
      );
      loadCourse();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const initiateEnroll = async () => {
    setProcessing(true);
    try {
      if (Number(course.price) <= 0) {
        await api.post(`/courses/${course.id}/enroll`);
        toast.success('Enrolled successfully!');
        loadCourse();
      } else {
        const { data } = await api.post('/payments/course-order', { course_id: course.id });
        setCheckoutOrder(data.order);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  const completeCoursePayment = async () => {
    if (!checkoutOrder) return;
    setProcessing(true);
    try {
      await api.post('/payments/course-verify', { payment_id: checkoutOrder.payment_id });
      toast.success('Payment verified! Full course unlocked.');
      setCheckoutOrder(null);
      loadCourse();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  if (loading || !course) return <PageLoader />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={() => navigate(-1)}>
            <ArrowLeft className="h-4 w-4" />
            Back
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <Badge tone="blue">{course.category?.name}</Badge>
              <Badge status={course.status}>{course.skill_level}</Badge>
            </div>
            <h1 className="mt-1 font-display text-2xl font-extrabold text-[#11156B]">{course.title}</h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {canManage && (
            <Button onClick={() => setModuleModal(true)}>
              <Plus className="h-4 w-4" />
              Add Module
            </Button>
          )}
          {user?.role === 'student' && !hasFullAccess && (
            <Button onClick={initiateEnroll} loading={processing}>
              <CreditCard className="h-4 w-4" />
              {Number(course.price) > 0 ? `Enroll for ${formatCurrency(course.price)}` : 'Enroll Free'}
            </Button>
          )}
        </div>
      </div>

      {/* Student Progress Bar */}
      {enrollment && (
        <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex-1">
            <div className="flex items-center justify-between text-xs font-bold text-[#11156B]">
              <span>Your Course Progress</span>
              <span>{enrollment.progress_percent}%</span>
            </div>
            <div className="mt-2 h-2.5 w-full rounded-full bg-[#E9EDFF] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#2638A8] transition-all duration-500"
                style={{ width: `${enrollment.progress_percent}%` }}
              />
            </div>
          </div>
          <Badge status={enrollment.status}>{enrollment.status}</Badge>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Curriculum Sidebar */}
        <Card className="p-5 lg:col-span-4 space-y-4 h-fit">
          <h2 className="font-bold text-[#11156B]">Course Curriculum</h2>
          {course.modules?.length === 0 ? (
            <p className="text-xs text-[#5c638a]">No modules added yet.</p>
          ) : (
            course.modules.map((mod) => (
              <div key={mod.id} className="rounded-xl border border-[#EDF1FE] bg-[#F5F7FF] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-[#11156B]">{mod.title}</p>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => setLessonModalModule(mod)}
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-[#2638A8] border border-[#d8dff8] hover:bg-[#E9EDFF] cursor-pointer"
                    >
                      <Plus className="h-3 w-3" /> Lesson
                    </button>
                  )}
                </div>
                <div className="space-y-1.5">
                  {(mod.lessons || []).map((lesson) => {
                    const isActive = activeLesson?.id === lesson.id;
                    return (
                      <button
                        key={lesson.id}
                        type="button"
                        onClick={() => setActiveLesson(lesson)}
                        className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                          isActive
                            ? 'bg-[#2638A8] text-white'
                            : 'bg-white text-[#171A35] hover:bg-[#E9EDFF]/70'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {lesson.locked ? (
                            <Lock className="h-3.5 w-3.5 shrink-0 opacity-70" />
                          ) : lesson.is_completed ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          ) : (
                            <PlayCircle className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span className="truncate font-medium">{lesson.title}</span>
                        </div>
                        <span className="text-[10px] opacity-80 shrink-0">{lesson.duration_minutes}m</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </Card>

        {/* Lesson Viewer */}
        <Card className="p-6 lg:col-span-8 space-y-4">
          {!activeLesson ? (
            <div className="py-12 text-center text-sm text-[#5c638a]">
              Select a lesson from the curriculum to begin learning.
            </div>
          ) : activeLesson.locked ? (
            <div className="py-12 text-center space-y-3">
              <Lock className="mx-auto h-10 w-10 text-[#4F6BED]" />
              <h3 className="font-display text-lg font-bold text-[#11156B]">Lesson Locked</h3>
              <p className="text-sm text-[#5c638a]">Enroll in this course to unlock all videos, documents, quizzes, and certificates.</p>
              <Button onClick={initiateEnroll} loading={processing}>
                {Number(course.price) > 0 ? `Unlock for ${formatCurrency(course.price)}` : 'Enroll Free'}
              </Button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF1FE] pb-4">
                <div>
                  <Badge tone="blue">{activeLesson.lesson_type}</Badge>
                  <h2 className="mt-1.5 font-display text-xl font-extrabold text-[#11156B]">{activeLesson.title}</h2>
                </div>
                {user?.role === 'student' && hasFullAccess && (
                  <Button
                    size="sm"
                    variant={activeLesson.is_completed ? 'secondary' : 'primary'}
                    onClick={() => handleCompleteLesson(activeLesson.id)}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {activeLesson.is_completed ? 'Completed' : 'Mark Lesson Complete'}
                  </Button>
                )}
              </div>

              {activeLesson.video_url && (
                <div className="overflow-hidden rounded-2xl bg-[#11156B]">
                  <video
                    key={activeLesson.video_url}
                    src={activeLesson.video_url}
                    controls
                    className="w-full max-h-[380px] object-contain"
                  />
                </div>
              )}

              {activeLesson.document_url && (
                <a
                  href={activeLesson.document_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl border border-[#d8dff8] bg-[#F5F7FF] px-4 py-2.5 text-xs font-bold text-[#2638A8] hover:bg-[#E9EDFF]"
                >
                  <FileText className="h-4 w-4" />
                  Download / View Attached Learning Material
                </a>
              )}

              <div className="rounded-xl bg-[#F5F7FF] p-5 text-sm leading-relaxed text-[#171A35]">
                {activeLesson.content || course.description}
              </div>
            </>
          )}
        </Card>
      </div>

      {/* Add Module Modal */}
      <Modal open={moduleModal} onClose={() => setModuleModal(false)} title="Add Course Module">
        <form onSubmit={handleAddModule} className="space-y-3.5">
          <Input label="Module Title" value={moduleForm.title} onChange={(e) => setModuleForm({ ...moduleForm, title: e.target.value })} required />
          <Textarea label="Module Overview" rows={2} value={moduleForm.description} onChange={(e) => setModuleForm({ ...moduleForm, description: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setModuleModal(false)}>Cancel</Button>
            <Button type="submit" loading={processing}>Save Module</Button>
          </div>
        </form>
      </Modal>

      {/* Add Lesson Modal */}
      <Modal
        open={Boolean(lessonModalModule)}
        onClose={() => setLessonModalModule(null)}
        title="Add Lesson"
        subtitle={lessonModalModule?.title}
      >
        <form onSubmit={handleAddLesson} className="space-y-3.5">
          <Input label="Lesson Title" value={lessonForm.title} onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Select label="Lesson Type" value={lessonForm.lesson_type} onChange={(e) => setLessonForm({ ...lessonForm, lesson_type: e.target.value })}>
              <option value="video">Video</option>
              <option value="document">Document / PDF</option>
              <option value="text">Reading / Guide</option>
            </Select>
            <Input label="Duration (minutes)" type="number" value={lessonForm.duration_minutes} onChange={(e) => setLessonForm({ ...lessonForm, duration_minutes: e.target.value })} />
          </div>
          <Input label="External Video URL (Optional)" placeholder="https://..." value={lessonForm.video_url} onChange={(e) => setLessonForm({ ...lessonForm, video_url: e.target.value })} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#171A35] mb-1">Upload Video (mp4/webm)</label>
              <input type="file" accept="video/mp4,video/webm,video/quicktime" onChange={(e) => setLessonForm({ ...lessonForm, video_file: e.target.files?.[0] || null })} className="text-xs" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#171A35] mb-1">Upload Document (PDF/PPT/DOC)</label>
              <input type="file" accept=".pdf,.doc,.docx,.ppt,.pptx,.txt" onChange={(e) => setLessonForm({ ...lessonForm, document_file: e.target.files?.[0] || null })} className="text-xs" />
            </div>
          </div>
          <Textarea label="Lesson Notes / Content" rows={3} value={lessonForm.content} onChange={(e) => setLessonForm({ ...lessonForm, content: e.target.value })} />
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={lessonForm.is_preview} onChange={(e) => setLessonForm({ ...lessonForm, is_preview: e.target.checked })} />
            <span>Allow free preview before enrollment</span>
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setLessonModalModule(null)}>Cancel</Button>
            <Button type="submit" loading={processing}>Upload Lesson</Button>
          </div>
        </form>
      </Modal>

      {/* Course Razorpay Test Checkout */}
      <Modal
        open={Boolean(checkoutOrder)}
        onClose={() => setCheckoutOrder(null)}
        title="Razorpay Test Checkout"
        subtitle="Complete enrollment payment to unlock full access"
      >
        {checkoutOrder && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#F5F7FF] p-4 border border-[#E2E7FB]">
              <p className="text-xs font-semibold uppercase text-[#4F6BED]">Order {checkoutOrder.gateway_order_id}</p>
              <p className="mt-1 font-display text-lg font-extrabold text-[#11156B]">{checkoutOrder.course_title}</p>
              <p className="mt-1 text-base font-bold text-[#2638A8]">{formatCurrency(checkoutOrder.amount)}</p>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#5c638a]">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>Test-mode gateway. Transaction ref: {checkoutOrder.transaction_reference}</span>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCheckoutOrder(null)}>Cancel</Button>
              <Button onClick={completeCoursePayment} loading={processing}>Pay & Enroll Now</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
