import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CreditCard,
  ExternalLink,
  FileText,
  Layers,
  ListChecks,
  Lock,
  MessageSquare,
  Plus,
  ShieldCheck,
  Sparkles,
  User,
  Video,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Breadcrumbs } from '../../components/ui/Breadcrumbs';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { PageLoader } from '../../components/ui/Skeleton';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { formatCurrency, formatDate, getApiErrorMessage } from '../../utils/formatters';

export function CourseDetailPlayerPage() {
  const { courseId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [course, setCourse] = useState(null);
  const [hasFullAccess, setHasFullAccess] = useState(false);
  const [enrollment, setEnrollment] = useState(null);
  const [activeLesson, setActiveLesson] = useState(null);
  const [viewMode, setViewMode] = useState(searchParams.get('mode') === 'learn' ? 'player' : 'overview');
  const [playerTab, setPlayerTab] = useState('notes');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [moduleModal, setModuleModal] = useState(false);
  const [lessonModalModule, setLessonModalModule] = useState(null);
  const [checkoutOrder, setCheckoutOrder] = useState(null);
  const [monitorData, setMonitorData] = useState(null);
  const [processing, setProcessing] = useState(false);

  const [moduleForm, setModuleForm] = useState({ title: '', description: '', unlock_rule: 'always' });
  const [lessonForm, setLessonForm] = useState({
    title: '',
    lesson_type: 'notes',
    content: '',
    notes_content: '',
    topics_text: '',
    external_links_text: '',
    duration_minutes: '20',
    is_preview: false,
    is_mandatory: true,
    document_file: null,
  });

  const loadCourse = useCallback(async () => {
    setError(null);
    try {
      const { data } = await api.get(`/courses/${courseId}`);
      setCourse(data.course);
      setHasFullAccess(data.has_full_access);
      setEnrollment(data.enrollment);

      const allLessons = (data.course?.modules || []).flatMap((m) => m.lessons || []);
      if (allLessons.length > 0) {
        setActiveLesson((prev) => {
          if (prev) {
            const updated = allLessons.find((l) => l.id === prev.id);
            if (updated) return updated;
          }
          return allLessons.find((l) => !l.is_completed && !l.locked) || allLessons[0];
        });
      }
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    loadCourse();
  }, [loadCourse]);

  const flatLessons = useMemo(
    () => (course?.modules || []).flatMap((m) => (m.lessons || []).map((l) => ({ ...l, moduleTitle: m.title }))),
    [course]
  );

  const currentIndex = flatLessons.findIndex((l) => l.id === activeLesson?.id);
  const prevLesson = currentIndex > 0 ? flatLessons[currentIndex - 1] : null;
  const nextLesson = currentIndex >= 0 && currentIndex < flatLessons.length - 1 ? flatLessons[currentIndex + 1] : null;

  const canManage = user?.role !== 'student';

  const switchMode = (mode) => {
    setViewMode(mode);
    setSearchParams(mode === 'player' ? { mode: 'learn' } : {});
  };

  const handleAddModule = async (e) => {
    e.preventDefault();
    setProcessing(true);
    try {
      await api.post(`/courses/${courseId}/modules`, moduleForm);
      toast.success('Module added.');
      setModuleModal(false);
      setModuleForm({ title: '', description: '', unlock_rule: 'always' });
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
      fd.append('notes_content', lessonForm.notes_content || lessonForm.content);
      fd.append('duration_minutes', lessonForm.duration_minutes);
      fd.append('is_preview', lessonForm.is_preview ? '1' : '0');
      fd.append('is_mandatory', lessonForm.is_mandatory ? '1' : '0');

      const topics = lessonForm.topics_text
        .split('\n')
        .map((t) => t.trim())
        .filter(Boolean);
      topics.forEach((t, idx) => fd.append(`topics[${idx}]`, t));

      const links = lessonForm.external_links_text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      links.forEach((l, idx) => fd.append(`external_links[${idx}]`, l));

      if (lessonForm.document_file) fd.append('document_file', lessonForm.document_file);

      await api.post(`/modules/${lessonModalModule.id}/lessons`, fd);
      toast.success('Structured lesson saved.');
      setLessonModalModule(null);
      setLessonForm({
        title: '',
        lesson_type: 'notes',
        content: '',
        notes_content: '',
        topics_text: '',
        external_links_text: '',
        duration_minutes: '20',
        is_preview: false,
        is_mandatory: true,
        document_file: null,
      });
      loadCourse();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  const handleToggleTopic = async (lessonId, topic) => {
    try {
      await api.post(`/lessons/${lessonId}/topics`, { topic });
      await loadCourse();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleCompleteLesson = async (lessonId) => {
    try {
      const { data } = await api.post(`/lessons/${lessonId}/complete`);
      toast.success(
        data.certificate
          ? `Course completed! Certificate ${data.certificate.certificate_number} issued!`
          : `Progress updated: ${data.progress_percent}%`
      );
      await loadCourse();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const requestOrPayEnrollment = async () => {
    setProcessing(true);
    try {
      if (enrollment?.status === 'awaiting_payment') {
        const { data } = await api.post('/payments/course-order', { course_id: course.id });
        setCheckoutOrder(data.order);
      } else {
        const { data } = await api.post('/enrollments/request', {
          course_id: course.id,
          offering_id: course.offering?.id || null,
        });
        toast.success(data.message);
        await loadCourse();
        if (['active', 'enrolled'].includes(data.enrollment?.status)) {
          switchMode('player');
        }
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
      await loadCourse();
      switchMode('player');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  const openProtectedDocument = async (lessonId) => {
    try {
      const res = await api.get(`/lessons/${lessonId}/resource`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to open protected document.'));
    }
  };

  const loadMonitor = async () => {
    try {
      const { data } = await api.get(`/super-admin/courses/${courseId}/monitor`);
      setMonitorData(data);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  if (loading) return <PageLoader />;
  if (error || !course) return <ErrorState message={error} onRetry={loadCourse} />;

  const listRoute =
    user?.role === 'super_admin'
      ? '/super-admin/courses'
      : user?.role === 'vendor'
      ? '/vendor/courses'
      : user?.role === 'trainer'
      ? '/trainer/courses'
      : '/student/courses';

  const discussionsRoute =
    user?.role === 'super_admin'
      ? '/super-admin/discussions'
      : user?.role === 'vendor'
      ? '/vendor/discussions'
      : user?.role === 'trainer'
      ? '/trainer/discussions'
      : '/student/discussions';

  const effectivePrice = Number(course.effective_price ?? course.price ?? 0);

  return (
    <div className="space-y-6">
      <Breadcrumbs items={[{ label: 'Courses', to: listRoute }, { label: course.title }]} />

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Button variant="outline" size="sm" onClick={() => navigate(-1)} className="mt-1 shrink-0">
            <ArrowLeft className="h-4 w-4" />
            Back
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="blue">{course.category?.name}</Badge>
              <Badge status={course.status}>{course.skill_level}</Badge>
              <span className="text-xs text-slate-500">{course.company?.company_name}</span>
            </div>
            <h1 className="mt-1 font-display text-2xl font-extrabold text-[#11156B]">{course.title}</h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Tabs
            activeTab={viewMode}
            onChange={switchMode}
            tabs={[
              { value: 'overview', label: 'Course Overview', icon: BookOpen },
              { value: 'player', label: 'Study Workspace', icon: FileText },
            ]}
          />
          {hasFullAccess && (
            <Link to={discussionsRoute}>
              <Button variant="outline" size="sm">
                <MessageSquare className="h-4 w-4" />
                Cohort Chat
              </Button>
            </Link>
          )}
          {user?.role === 'super_admin' && (
            <Button variant="outline" size="sm" onClick={loadMonitor}>
              <Layers className="h-4 w-4" />
              Course Monitor
            </Button>
          )}
          {canManage && (
            <Button onClick={() => setModuleModal(true)}>
              <Plus className="h-4 w-4" />
              Add Module
            </Button>
          )}
          {user?.role === 'student' && !hasFullAccess && (
            <Button
              onClick={requestOrPayEnrollment}
              loading={processing}
              disabled={enrollment && ['pending', 'under_review', 'trainer_required', 'trainer_confirmed'].includes(enrollment.status)}
            >
              <CreditCard className="h-4 w-4" />
              {enrollment?.status === 'awaiting_payment'
                ? `Pay ${formatCurrency(effectivePrice)}`
                : enrollment
                ? `Status: ${enrollment.status.replace('_', ' ')}`
                : 'Request Enrollment'}
            </Button>
          )}
        </div>
      </div>

      {enrollment && (
        <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex-1">
            <ProgressBar value={enrollment.progress_percent} label="Course Completion Progress" />
            {enrollment.batch && (
              <p className="mt-1.5 text-xs text-slate-500">
                Cohort Batch: <strong className="text-[#11156B]">{enrollment.batch.name}</strong> ({enrollment.batch.batch_code})
              </p>
            )}
          </div>
          <Badge status={enrollment.status}>{enrollment.status?.replace('_', ' ')}</Badge>
        </Card>
      )}

      {viewMode === 'overview' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-6">
            <Card className="overflow-hidden">
              <div className="relative h-48 bg-gradient-to-br from-[#11156B] via-[#1D2D8A] to-[#2638A8] p-6 flex flex-col justify-end text-white">
                {course.thumbnail_url && (
                  <img
                    src={course.thumbnail_url}
                    alt={course.title}
                    className="absolute inset-0 h-full w-full object-cover opacity-30"
                  />
                )}
                <div className="relative z-10 space-y-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
                    <Sparkles className="h-3.5 w-3.5" />
                    Structured Curriculum · {course.modules?.length || 0} Modules · {flatLessons.length} Lessons
                  </span>
                  <h2 className="font-display text-2xl font-extrabold">{course.title}</h2>
                </div>
              </div>
              <div className="p-6 space-y-5">
                <div>
                  <h3 className="font-display text-base font-bold text-[#11156B]">About This Course</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">{course.description}</p>
                </div>

                {course.prerequisites && (
                  <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#2638A8]">Prerequisites</h4>
                    <p className="mt-1 text-xs text-slate-600">{course.prerequisites}</p>
                  </div>
                )}

                <div>
                  <h3 className="font-display text-base font-bold text-[#11156B]">Learning Objectives</h3>
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(course.learning_objectives?.length > 0
                      ? course.learning_objectives
                      : course.modules?.length > 0
                      ? course.modules.map((m) => m.description || m.title)
                      : ['Core architecture principles', 'Daily guided tasks & exercises', 'Quizzes & graded assignments', 'Verifiable completion certificate']
                    ).map((obj, idx) => (
                      <div key={idx} className="flex items-start gap-2 rounded-xl bg-[#F6F8FC] p-3 text-xs text-slate-700">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2638A8] mt-0.5" />
                        <span>{obj}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </Card>

            <Card className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-[#11156B]">Course Curriculum</h3>
                <span className="text-xs font-semibold text-slate-500">
                  {course.modules?.length || 0} modules · {flatLessons.length} lessons
                </span>
              </div>
              {course.modules?.length === 0 ? (
                <p className="text-sm text-slate-500">No modules added to this course yet.</p>
              ) : (
                <div className="space-y-3">
                  {course.modules.map((mod) => (
                    <div key={mod.id} className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-[#11156B]">{mod.title}</p>
                          {mod.description && <p className="text-xs text-slate-500">{mod.description}</p>}
                        </div>
                        {canManage && (
                          <Button size="sm" variant="outline" onClick={() => setLessonModalModule(mod)}>
                            <Plus className="h-3.5 w-3.5" /> Add Lesson
                          </Button>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        {(mod.lessons || []).map((lesson) => (
                          <button
                            key={lesson.id}
                            type="button"
                            onClick={() => {
                              setActiveLesson(lesson);
                              switchMode('player');
                            }}
                            className="flex w-full items-center justify-between rounded-lg bg-white px-3 py-2 text-left text-xs border border-[#EDF1FE] transition hover:border-[#4F6BED] cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-2 font-medium text-[#171A35]">
                              {lesson.locked ? (
                                <Lock className="h-3.5 w-3.5 text-slate-400" />
                              ) : lesson.is_completed ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <FileText className="h-3.5 w-3.5 text-[#2638A8]" />
                              )}
                              {lesson.title}
                              {lesson.is_preview && !hasFullAccess && <Badge tone="blue">Preview</Badge>}
                            </span>
                            <span className="text-slate-400">{lesson.duration_minutes}m</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <div className="lg:col-span-4 space-y-6">
            <Card className="p-6 space-y-4">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-semibold uppercase text-slate-500">Course Fee</span>
                <span className="font-display text-2xl font-extrabold text-[#11156B]">
                  {effectivePrice > 0 ? formatCurrency(effectivePrice) : 'Free'}
                </span>
              </div>
              <div className="space-y-2.5 rounded-xl bg-[#F6F8FC] p-4 text-xs text-slate-600">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5 text-[#4F6BED]" /> Duration</span>
                  <span className="font-bold text-[#11156B]">{course.duration}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5"><Layers className="h-3.5 w-3.5 text-[#4F6BED]" /> Skill Level</span>
                  <span className="font-bold capitalize text-[#11156B]">{course.skill_level}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5"><Video className="h-3.5 w-3.5 text-[#4F6BED]" /> Live Sessions</span>
                  <span className="font-bold text-[#11156B]">Zoom / Google Meet</span>
                </div>
              </div>
              {hasFullAccess ? (
                <Button className="w-full" size="lg" onClick={() => switchMode('player')}>
                  <BookOpen className="h-5 w-5" />
                  {user?.role === 'student' ? 'Continue Learning' : 'Open Study Workspace'}
                </Button>
              ) : (
                <Button
                  className="w-full"
                  size="lg"
                  onClick={requestOrPayEnrollment}
                  loading={processing}
                  disabled={enrollment && ['pending', 'under_review', 'trainer_required', 'trainer_confirmed'].includes(enrollment.status)}
                >
                  <CreditCard className="h-5 w-5" />
                  {enrollment?.status === 'awaiting_payment'
                    ? `Pay ${formatCurrency(effectivePrice)} to Unlock`
                    : enrollment
                    ? `Enrollment: ${enrollment.status.replace('_', ' ')}`
                    : 'Request Course Enrollment'}
                </Button>
              )}
            </Card>

            <Card className="p-6 space-y-3">
              <h3 className="font-display text-sm font-bold uppercase tracking-wider text-slate-500">
                Course Faculty ({course.trainers?.length || 1})
              </h3>
              {(course.trainers?.length > 0 ? course.trainers : [course.instructor].filter(Boolean)).map((tr) => (
                <div key={tr.id} className="flex items-center gap-3 rounded-xl bg-[#F8FAFF] p-2.5 border border-[#EDF1FE]">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
                    <User className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-[#11156B] truncate">{tr.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">{tr.expertise || tr.email}</p>
                  </div>
                </div>
              ))}
            </Card>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-5">
            <Card className="p-5 sm:p-6 space-y-5">
              {!activeLesson ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  Select a lesson from the curriculum sidebar to start studying.
                </div>
              ) : activeLesson.locked ? (
                <div className="py-12 text-center space-y-3">
                  <Lock className="mx-auto h-10 w-10 text-[#4F6BED]" />
                  <h3 className="font-display text-lg font-bold text-[#11156B]">Lesson Locked</h3>
                  <p className="text-sm text-slate-500">
                    Enrollment approval (and sequential module completion if enabled) is required to unlock this lesson.
                  </p>
                  {user?.role === 'student' && !hasFullAccess && (
                    <Button onClick={requestOrPayEnrollment} loading={processing}>
                      {enrollment?.status === 'awaiting_payment' ? `Pay ${formatCurrency(effectivePrice)}` : 'Request Enrollment'}
                    </Button>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EDF1FE] pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge tone="blue">{activeLesson.lesson_type}</Badge>
                        <span className="text-xs text-slate-500">{activeLesson.duration_minutes} mins</span>
                      </div>
                      <h2 className="mt-1.5 font-display text-xl font-extrabold text-[#11156B]">
                        {activeLesson.title}
                      </h2>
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

                  {/* Lesson Topics Checklist */}
                  {activeLesson.topics?.length > 0 && (
                    <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 space-y-2">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#2638A8] flex items-center gap-1.5">
                        <ListChecks className="h-4 w-4" />
                        Lesson Topics
                      </p>
                      <div className="space-y-1.5">
                        {activeLesson.topics.map((topic, idx) => {
                          const checked = (activeLesson.completed_topics || []).includes(topic);
                          return (
                            <label key={idx} className="flex items-center gap-2 text-xs text-[#171A35] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={user?.role !== 'student' || !hasFullAccess}
                                onChange={() => handleToggleTopic(activeLesson.id, topic)}
                              />
                              <span className={checked ? 'line-through text-slate-400' : 'font-medium'}>{topic}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <Tabs
                    activeTab={playerTab}
                    onChange={setPlayerTab}
                    tabs={[
                      { value: 'notes', label: 'Protected Notes', icon: FileText },
                      { value: 'resources', label: 'Materials & Links', icon: ExternalLink },
                      { value: 'activities', label: 'Tasks, Quizzes & Live', icon: ClipboardCheck },
                    ]}
                  />

                  {playerTab === 'notes' && (
                    <div
                      onContextMenu={(e) => e.preventDefault()}
                      className="select-none rounded-2xl border border-[#D8E1FB] bg-gradient-to-b from-[#F8FAFF] to-white p-5 space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-[#EDF1FE] pb-2 text-[11px] font-semibold text-[#4F6BED]">
                        <span>In-App Protected Reader · {user?.email}</span>
                        <span>View Only</span>
                      </div>
                      <div className="text-sm leading-relaxed text-slate-700 whitespace-pre-wrap">
                        {activeLesson.notes_content || activeLesson.content || course.description}
                      </div>
                    </div>
                  )}

                  {playerTab === 'resources' && (
                    <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-5 space-y-3">
                      {activeLesson.has_document ? (
                        <Button size="sm" variant="outline" onClick={() => openProtectedDocument(activeLesson.id)}>
                          <FileText className="h-4 w-4" />
                          Open Protected Material in Viewer
                        </Button>
                      ) : (
                        <p className="text-xs text-slate-500">No document attached to this lesson.</p>
                      )}
                      {activeLesson.external_links?.length > 0 && (
                        <div className="space-y-1.5 pt-2">
                          <p className="text-xs font-bold text-[#11156B]">Reference Links</p>
                          {activeLesson.external_links.map((link, idx) => (
                            <a
                              key={idx}
                              href={link}
                              target="_blank"
                              rel="noreferrer"
                              className="flex items-center gap-1.5 text-xs font-semibold text-[#2638A8] hover:underline"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              {link}
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {playerTab === 'activities' && (
                    <div className="space-y-3">
                      {(course.daily_tasks || []).map((t) => (
                        <div key={`task-${t.id}`} className="flex items-center justify-between rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3.5 text-xs">
                          <div>
                            <p className="font-bold text-[#11156B]">Daily Task: {t.title}</p>
                            <p className="text-slate-500">Due: {formatDate(t.due_date)}</p>
                          </div>
                          {user?.role === 'student' && (
                            <Button size="sm" variant="outline" onClick={() => navigate('/student/assessments')}>
                              Submit Task
                            </Button>
                          )}
                        </div>
                      ))}
                      {(course.assignments || []).map((a) => (
                        <div key={`assign-${a.id}`} className="flex items-center justify-between rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3.5 text-xs">
                          <div>
                            <p className="font-bold text-[#11156B]">Assignment: {a.title}</p>
                            <p className="text-slate-500">Due: {formatDate(a.due_date)}</p>
                          </div>
                          {user?.role === 'student' && (
                            <Button size="sm" variant="outline" onClick={() => navigate('/student/assessments')}>
                              Open
                            </Button>
                          )}
                        </div>
                      ))}
                      {(course.quizzes || []).map((q) => (
                        <div key={`quiz-${q.id}`} className="flex items-center justify-between rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3.5 text-xs">
                          <div>
                            <p className="font-bold text-[#11156B]">Quiz: {q.title}</p>
                            <p className="text-slate-500">{q.time_limit_minutes} mins · Pass {q.passing_score}%</p>
                          </div>
                          {user?.role === 'student' && (
                            <Button size="sm" variant="outline" onClick={() => navigate('/student/assessments')}>
                              Take Quiz
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EDF1FE] pt-4">
                    <Button variant="outline" size="sm" disabled={!prevLesson} onClick={() => prevLesson && setActiveLesson(prevLesson)}>
                      <ArrowLeft className="h-4 w-4" />
                      Previous Lesson
                    </Button>
                    <span className="text-xs font-semibold text-slate-500">
                      Lesson {currentIndex + 1} of {flatLessons.length}
                    </span>
                    <Button variant="secondary" size="sm" disabled={!nextLesson} onClick={() => nextLesson && setActiveLesson(nextLesson)}>
                      Next Lesson
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </div>
                </>
              )}
            </Card>
          </div>

          <Card className="p-5 lg:col-span-4 space-y-4 h-fit lg:sticky lg:top-4">
            <div className="flex items-center justify-between border-b border-[#EDF1FE] pb-3">
              <h2 className="font-display text-base font-bold text-[#11156B]">Course Curriculum</h2>
              <span className="text-xs font-semibold text-slate-500">{flatLessons.length} lessons</span>
            </div>
            {course.modules?.length === 0 ? (
              <p className="text-xs text-slate-500">No modules added yet.</p>
            ) : (
              <div className="space-y-3 max-h-[65vh] overflow-y-auto pr-1">
                {course.modules.map((mod) => (
                  <div key={mod.id} className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-extrabold text-[#11156B]">{mod.title}</p>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => setLessonModalModule(mod)}
                          className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-[#2638A8] border border-[#d8dff8] hover:bg-[#EEF2FF] cursor-pointer"
                        >
                          <Plus className="h-3 w-3" /> Lesson
                        </button>
                      )}
                    </div>
                    <div className="space-y-1">
                      {(mod.lessons || []).map((lesson) => {
                        const isActive = activeLesson?.id === lesson.id;
                        return (
                          <button
                            key={lesson.id}
                            type="button"
                            onClick={() => setActiveLesson(lesson)}
                            className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                              isActive
                                ? 'bg-[#2638A8] text-white shadow-xs'
                                : 'bg-white text-slate-700 hover:bg-[#EEF2FF]/70'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {lesson.locked ? (
                                <Lock className="h-3.5 w-3.5 shrink-0 opacity-70" />
                              ) : lesson.is_completed ? (
                                <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-emerald-300' : 'text-emerald-600'}`} />
                              ) : (
                                <FileText className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span className="truncate font-medium">{lesson.title}</span>
                            </div>
                            <span className="text-[10px] opacity-80 shrink-0">{lesson.duration_minutes}m</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Add Module Modal */}
      <Modal open={moduleModal} onClose={() => setModuleModal(false)} title="Add Course Module">
        <form onSubmit={handleAddModule} className="space-y-3.5">
          <Input label="Module Title" value={moduleForm.title} onChange={(e) => setModuleForm({ ...moduleForm, title: e.target.value })} required />
          <Textarea label="Module Overview" rows={2} value={moduleForm.description} onChange={(e) => setModuleForm({ ...moduleForm, description: e.target.value })} />
          <Select label="Unlock Rule" value={moduleForm.unlock_rule} onChange={(e) => setModuleForm({ ...moduleForm, unlock_rule: e.target.value })}>
            <option value="always">Always Unlocked</option>
            <option value="previous_module">Require Previous Module Completion</option>
          </Select>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setModuleModal(false)}>Cancel</Button>
            <Button type="submit" loading={processing}>Save Module</Button>
          </div>
        </form>
      </Modal>

      {/* Add Structured Lesson Modal (No Video Upload) */}
      <Modal
        open={Boolean(lessonModalModule)}
        onClose={() => setLessonModalModule(null)}
        title="Add Structured Lesson"
        subtitle={lessonModalModule?.title}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleAddLesson} className="space-y-3.5">
          <Input label="Lesson Title" value={lessonForm.title} onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Select label="Lesson Type" value={lessonForm.lesson_type} onChange={(e) => setLessonForm({ ...lessonForm, lesson_type: e.target.value })}>
              <option value="notes">Structured Notes</option>
              <option value="document">Protected Document (PDF/PPT/DOC)</option>
              <option value="text">Reading Guide</option>
              <option value="link">External Learning Links</option>
              <option value="task">Practice Exercise</option>
            </Select>
            <Input label="Duration (minutes)" type="number" value={lessonForm.duration_minutes} onChange={(e) => setLessonForm({ ...lessonForm, duration_minutes: e.target.value })} />
          </div>
          <Textarea label="Lesson Summary / Notes Content (In-App Viewer)" rows={4} value={lessonForm.notes_content} onChange={(e) => setLessonForm({ ...lessonForm, notes_content: e.target.value, content: e.target.value })} required />
          <Textarea label="Sub-Topics (One per line)" rows={2} placeholder="Topic 1&#10;Topic 2" value={lessonForm.topics_text} onChange={(e) => setLessonForm({ ...lessonForm, topics_text: e.target.value })} />
          <Textarea label="External Resource Links (One URL per line, optional)" rows={2} placeholder="https://docs.python.org/..." value={lessonForm.external_links_text} onChange={(e) => setLessonForm({ ...lessonForm, external_links_text: e.target.value })} />
          <div>
            <label className="block text-xs font-medium text-[#171A35] mb-1">Attach Protected Document (PDF/PPT/DOC/Image)</label>
            <input type="file" accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.png,.jpg,.jpeg" onChange={(e) => setLessonForm({ ...lessonForm, document_file: e.target.files?.[0] || null })} className="text-xs" />
          </div>
          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={lessonForm.is_preview} onChange={(e) => setLessonForm({ ...lessonForm, is_preview: e.target.checked })} />
              <span>Free preview</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={lessonForm.is_mandatory} onChange={(e) => setLessonForm({ ...lessonForm, is_mandatory: e.target.checked })} />
              <span>Mandatory for certificate</span>
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setLessonModalModule(null)}>Cancel</Button>
            <Button type="submit" loading={processing}>Save Lesson</Button>
          </div>
        </form>
      </Modal>

      {/* Course Payment Checkout */}
      <Modal
        open={Boolean(checkoutOrder)}
        onClose={() => setCheckoutOrder(null)}
        title="Course Fee Checkout"
        subtitle="Complete enrollment payment to unlock full access"
      >
        {checkoutOrder && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#F6F8FC] p-4 border border-[#E2E7FB]">
              <p className="text-xs font-semibold uppercase text-[#4F6BED]">Order {checkoutOrder.gateway_order_id}</p>
              <p className="mt-1 font-display text-lg font-extrabold text-[#11156B]">{checkoutOrder.course_title}</p>
              <p className="mt-1 text-base font-bold text-[#2638A8]">{formatCurrency(checkoutOrder.amount)}</p>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>Mode: {checkoutOrder.mode}. Ref: {checkoutOrder.transaction_reference}</span>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCheckoutOrder(null)}>Cancel</Button>
              <Button onClick={completeCoursePayment} loading={processing}>Confirm Payment</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Super Admin Course Monitor Modal */}
      <Modal
        open={Boolean(monitorData)}
        onClose={() => setMonitorData(null)}
        title="Super Admin Course Monitor"
        subtitle={monitorData?.course?.title}
        maxWidth="max-w-3xl"
      >
        {monitorData && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#F6F8FC] p-3">
                <p className="text-slate-500">Enrolled</p>
                <p className="font-display text-lg font-extrabold text-[#11156B]">{monitorData.summary.total_enrolled}</p>
              </div>
              <div className="rounded-xl bg-[#F6F8FC] p-3">
                <p className="text-slate-500">Avg Progress</p>
                <p className="font-display text-lg font-extrabold text-[#2638A8]">{monitorData.summary.avg_progress}%</p>
              </div>
              <div className="rounded-xl bg-[#F6F8FC] p-3">
                <p className="text-slate-500">Completed</p>
                <p className="font-display text-lg font-extrabold text-emerald-700">{monitorData.summary.completed_count}</p>
              </div>
              <div className="rounded-xl bg-[#F6F8FC] p-3">
                <p className="text-slate-500">Certificates</p>
                <p className="font-display text-lg font-extrabold text-[#11156B]">{monitorData.summary.certificates_count}</p>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-[#11156B] mb-2">Company-Wise Student Breakdown</h4>
              <div className="divide-y divide-[#EDF1FE] rounded-xl border border-[#E2E7FB]">
                {(monitorData.company_breakdown || []).map((cb) => (
                  <div key={cb.company_id} className="flex items-center justify-between px-3 py-2">
                    <span className="font-semibold text-[#11156B]">{cb.company_name}</span>
                    <span>{cb.total_students} learners · {cb.avg_progress}% avg · {cb.completed_students} completed</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
