import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CreditCard,
  Download,
  FileText,
  Layers,
  Lock,
  PlayCircle,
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
  };

  useEffect(() => {
    let active = true;
    api
      .get(`/courses/${courseId}`)
      .then(({ data }) => {
        if (!active) return;
        setCourse(data.course);
        setHasFullAccess(data.has_full_access);
        setEnrollment(data.enrollment);
        const allLessons = (data.course?.modules || []).flatMap((m) => m.lessons || []);
        if (allLessons.length > 0) {
          setActiveLesson(allLessons.find((l) => !l.is_completed && !l.locked) || allLessons[0]);
        }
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
  }, [courseId]);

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
      await loadCourse();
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
        await loadCourse();
        switchMode('player');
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
      await loadCourse();
      switchMode('player');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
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

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: 'Courses', to: listRoute },
          { label: course.title },
        ]}
      />

      {/* Top Bar with Mode Switcher */}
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
              { value: 'player', label: 'Learning Player', icon: PlayCircle },
            ]}
          />
          {canManage && (
            <Button onClick={() => setModuleModal(true)}>
              <Plus className="h-4 w-4" />
              Add Module
            </Button>
          )}
          {user?.role === 'student' && !hasFullAccess && (
            <Button onClick={initiateEnroll} loading={processing}>
              <CreditCard className="h-4 w-4" />
              {Number(course.price) > 0 ? `Enroll ${formatCurrency(course.price)}` : 'Enroll Free'}
            </Button>
          )}
        </div>
      </div>

      {/* Student Enrollment Progress Bar */}
      {enrollment && (
        <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex-1">
            <ProgressBar value={enrollment.progress_percent} label="Course Completion Progress" />
          </div>
          <Badge status={enrollment.status}>{enrollment.status}</Badge>
        </Card>
      )}

      {viewMode === 'overview' ? (
        /* COURSE DETAILS & OVERVIEW VIEW */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-6">
            <Card className="overflow-hidden">
              <div className="relative h-52 bg-gradient-to-br from-[#11156B] via-[#1D2D8A] to-[#2638A8] p-6 flex flex-col justify-end text-white">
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

                <div>
                  <h3 className="font-display text-base font-bold text-[#11156B]">What You Will Learn</h3>
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(course.modules?.length > 0
                      ? course.modules.map((m) => m.description || m.title)
                      : ['Core architecture principles', 'Hands-on implementation exercises', 'Assessments & practical assignments', 'Verified completion credential']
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

            {/* Full Curriculum Preview */}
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
                                <PlayCircle className="h-3.5 w-3.5 text-[#2638A8]" />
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

          {/* Right Sidebar: Enrollment CTA & Instructor Card */}
          <div className="lg:col-span-4 space-y-6">
            <Card className="p-6 space-y-4">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-semibold uppercase text-slate-500">Course Fee</span>
                <span className="font-display text-2xl font-extrabold text-[#11156B]">
                  {Number(course.price) > 0 ? formatCurrency(course.price) : 'Free'}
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
                  <span className="inline-flex items-center gap-1.5"><Video className="h-3.5 w-3.5 text-[#4F6BED]" /> Lessons</span>
                  <span className="font-bold text-[#11156B]">{flatLessons.length}</span>
                </div>
              </div>
              {hasFullAccess ? (
                <Button className="w-full" size="lg" onClick={() => switchMode('player')}>
                  <PlayCircle className="h-5 w-5" />
                  {user?.role === 'student' ? 'Continue Learning' : 'Open Course Player'}
                </Button>
              ) : (
                <Button className="w-full" size="lg" onClick={initiateEnroll} loading={processing}>
                  <CreditCard className="h-5 w-5" />
                  {Number(course.price) > 0 ? `Enroll for ${formatCurrency(course.price)}` : 'Enroll Free Now'}
                </Button>
              )}
            </Card>

            <Card className="p-6 space-y-3">
              <h3 className="font-display text-sm font-bold uppercase tracking-wider text-slate-500">Course Instructor</h3>
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
                  <User className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-bold text-[#11156B]">{course.instructor?.name}</p>
                  <p className="text-xs text-slate-500">{course.instructor?.email}</p>
                </div>
              </div>
              {course.instructor?.expertise && (
                <p className="rounded-xl bg-[#F6F8FC] p-3 text-xs text-slate-600">
                  <span className="font-semibold text-[#11156B]">Expertise:</span> {course.instructor.expertise}
                </p>
              )}
            </Card>
          </div>
        </div>
      ) : (
        /* DISTRACTION-FREE LEARNING PLAYER VIEW */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Player Main Area */}
          <div className="lg:col-span-8 space-y-5">
            <Card className="p-5 sm:p-6 space-y-5">
              {!activeLesson ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  Select a lesson from the curriculum sidebar to start learning.
                </div>
              ) : activeLesson.locked ? (
                <div className="py-12 text-center space-y-3">
                  <Lock className="mx-auto h-10 w-10 text-[#4F6BED]" />
                  <h3 className="font-display text-lg font-bold text-[#11156B]">Lesson Locked</h3>
                  <p className="text-sm text-slate-500">
                    Enroll in this course to unlock all videos, downloadable guides, quizzes, and certificates.
                  </p>
                  <Button onClick={initiateEnroll} loading={processing}>
                    {Number(course.price) > 0 ? `Unlock for ${formatCurrency(course.price)}` : 'Enroll Free'}
                  </Button>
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

                  {activeLesson.video_url && (
                    <div className="overflow-hidden rounded-2xl bg-[#0F172A] shadow-inner">
                      <video
                        key={activeLesson.video_url}
                        src={activeLesson.video_url}
                        controls
                        className="w-full max-h-[420px] object-contain"
                      />
                    </div>
                  )}

                  {/* Player Sub-Tabs: Notes, Resources, Activities */}
                  <Tabs
                    activeTab={playerTab}
                    onChange={setPlayerTab}
                    tabs={[
                      { value: 'notes', label: 'Lesson Notes', icon: FileText },
                      { value: 'resources', label: 'Materials & Downloads', icon: Download },
                      { value: 'activities', label: 'Course Quizzes & Tasks', icon: ClipboardCheck },
                    ]}
                  />

                  {playerTab === 'notes' && (
                    <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-5 text-sm leading-relaxed text-slate-700">
                      {activeLesson.content || course.description}
                    </div>
                  )}

                  {playerTab === 'resources' && (
                    <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-5 space-y-3">
                      {activeLesson.document_url ? (
                        <a
                          href={activeLesson.document_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-2 rounded-xl border border-[#CBD5F5] bg-white px-4 py-3 text-xs font-bold text-[#2638A8] transition hover:bg-[#EEF2FF]"
                        >
                          <Download className="h-4 w-4" />
                          Download Attached Material ({activeLesson.title})
                        </a>
                      ) : (
                        <p className="text-xs text-slate-500">No downloadable files attached to this specific lesson.</p>
                      )}
                    </div>
                  )}

                  {playerTab === 'activities' && (
                    <div className="space-y-3">
                      {(!course.quizzes?.length && !course.assignments?.length && !course.live_classes?.length) ? (
                        <p className="text-xs text-slate-500 py-2">No quizzes, assignments, or live classes linked yet.</p>
                      ) : (
                        <>
                          {(course.assignments || []).map((a) => (
                            <div key={a.id} className="flex items-center justify-between rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3.5 text-xs">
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
                            <div key={q.id} className="flex items-center justify-between rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3.5 text-xs">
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
                        </>
                      )}
                    </div>
                  )}

                  {/* Previous / Next Lesson Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EDF1FE] pt-4">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!prevLesson}
                      onClick={() => prevLesson && setActiveLesson(prevLesson)}
                    >
                      <ArrowLeft className="h-4 w-4" />
                      Previous Lesson
                    </Button>
                    <span className="text-xs font-semibold text-slate-500">
                      Lesson {currentIndex + 1} of {flatLessons.length}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!nextLesson}
                      onClick={() => nextLesson && setActiveLesson(nextLesson)}
                    >
                      Next Lesson
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </div>
                </>
              )}
            </Card>
          </div>

          {/* Curriculum Navigation Sidebar */}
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
            <div className="rounded-xl bg-[#F6F8FC] p-4 border border-[#E2E7FB]">
              <p className="text-xs font-semibold uppercase text-[#4F6BED]">Order {checkoutOrder.gateway_order_id}</p>
              <p className="mt-1 font-display text-lg font-extrabold text-[#11156B]">{checkoutOrder.course_title}</p>
              <p className="mt-1 text-base font-bold text-[#2638A8]">{formatCurrency(checkoutOrder.amount)}</p>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-600">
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
