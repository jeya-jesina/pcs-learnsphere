import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  Layers,
  Lock,
  MessageSquare,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Breadcrumbs } from '../../components/ui/Breadcrumbs';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { PageLoader } from '../../components/ui/Skeleton';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

const EMPTY_LESSON_FORM = {
  title: '',
  day_number: '',
  lesson_type: 'notes',
  content: '',
  notes_content: '',
  learning_objectives: '',
  expected_completion: '',
  topics_text: '',
  external_links_text: '',
  duration_minutes: '60',
  is_preview: false,
  is_mandatory: true,
  document_file: null,
};

export function CourseDetailPlayerPage() {
  const { courseId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [course, setCourse] = useState(null);
  const [hasFullAccess, setHasFullAccess] = useState(false);
  const [enrollment, setEnrollment] = useState(null);
  const [categories, setCategories] = useState([]);
  const [activeLesson, setActiveLesson] = useState(null);
  const [viewMode, setViewMode] = useState(searchParams.get('mode') === 'learn' ? 'player' : 'overview');
  const [playerTab, setPlayerTab] = useState('notes');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [lessonModalModule, setLessonModalModule] = useState(null);
  const [editingLesson, setEditingLesson] = useState(null);
  const [deleteLessonTarget, setDeleteLessonTarget] = useState(null);
  const [lessonForm, setLessonForm] = useState(EMPTY_LESSON_FORM);

  const [moduleModalOpen, setModuleModalOpen] = useState(false);
  const [editingModule, setEditingModule] = useState(null);
  const [deleteModuleTarget, setDeleteModuleTarget] = useState(null);
  const [moduleForm, setModuleForm] = useState({
    title: '',
    description: '',
    daily_plan: [],
    original_lesson_ids: [],
  });

  const [editCourseOpen, setEditCourseOpen] = useState(false);
  const [courseEditForm, setCourseEditForm] = useState({
    title: '',
    description: '',
    category_id: '',
    total_days: '',
    thumbnail: null,
  });

  const [monitorData, setMonitorData] = useState(null);
  const [viewerDoc, setViewerDoc] = useState(null);
  const [processing, setProcessing] = useState(false);

  const canManage = user?.role === 'super_admin';

  const loadCourse = useCallback(async () => {
    setError(null);
    try {
      const reqs = [api.get(`/courses/${courseId}`)];
      if (canManage) {
        reqs.push(api.get('/categories'));
      }
      const [res, catsRes] = await Promise.all(reqs);
      const loadedCourse = res.data.course;
      setCourse(loadedCourse);
      setHasFullAccess(Boolean(res.data.has_full_access));
      setEnrollment(res.data.enrollment);
      if (catsRes?.data?.categories) {
        setCategories(catsRes.data.categories);
      }

      const allLessons = (loadedCourse?.modules || []).flatMap((m, idx) =>
        (m.lessons || []).map((l) => ({
          ...l,
          moduleTitle: `Module ${m.module_number || idx + 1} — ${m.title}`,
        }))
      );
      if (allLessons.length > 0) {
        setActiveLesson((prev) => {
          if (prev) {
            const updated = allLessons.find((l) => l.id === prev.id);
            if (updated) return updated;
          }
          return allLessons.find((l) => !l.is_completed && !l.locked) || allLessons[0];
        });
      } else {
        setActiveLesson(null);
      }
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [courseId, canManage]);

  useEffect(() => {
    loadCourse();
  }, [loadCourse]);

  const modules = useMemo(() => course?.modules || [], [course]);
  const flatLessons = useMemo(
    () =>
      modules.flatMap((m, idx) =>
        (m.lessons || []).map((l) => ({
          ...l,
          moduleTitle: `Module ${m.module_number || idx + 1} — ${m.title}`,
        }))
      ),
    [modules]
  );

  const currentIndex = flatLessons.findIndex((l) => l.id === activeLesson?.id);
  const prevLesson = currentIndex > 0 ? flatLessons[currentIndex - 1] : null;
  const nextLesson = currentIndex >= 0 && currentIndex < flatLessons.length - 1 ? flatLessons[currentIndex + 1] : null;

  const switchMode = (mode) => {
    setViewMode(mode);
    setSearchParams(mode === 'player' ? { mode: 'learn' } : {});
  };

  const syncCourseTitleFromModules = async (updatedTitles) => {
    const cleanTitles = updatedTitles.map((t) => t.trim()).filter(Boolean);
    if (cleanTitles.length === 0) return;
    await api.post(`/courses/${courseId}`, { title: cleanTitles.join(', ') });
  };

  const openAddModuleModal = () => {
    setEditingModule(null);
    setModuleForm({
      title: '',
      description: '',
      daily_plan: [
        {
          id: null,
          day_number: '1',
          topic: '',
          subtopics_text: '',
          duration_minutes: '60',
          notes_content: '',
          lesson_type: 'notes',
        },
      ],
      original_lesson_ids: [],
    });
    setModuleModalOpen(true);
  };

  const openEditModuleModal = (mod) => {
    const existingLessons = (mod.lessons || []).map((l, idx) => ({
      id: l.id,
      day_number: l.day_number ? String(l.day_number) : String(idx + 1),
      topic: l.title || '',
      subtopics_text: Array.isArray(l.subtopics) ? l.subtopics.join(', ') : '',
      duration_minutes: l.duration_minutes ? String(l.duration_minutes) : '60',
      notes_content: l.notes_content || l.content || '',
      lesson_type: l.lesson_type || 'notes',
    }));

    setEditingModule(mod);
    setModuleForm({
      title: mod.title || '',
      description: mod.description || '',
      daily_plan: existingLessons,
      original_lesson_ids: (mod.lessons || []).map((l) => l.id),
    });
    setModuleModalOpen(true);
  };

  const closeModuleModal = () => {
    setModuleModalOpen(false);
    setEditingModule(null);
    setModuleForm({ title: '', description: '', daily_plan: [], original_lesson_ids: [] });
  };

  const addModuleDayRow = () => {
    setModuleForm((p) => ({
      ...p,
      daily_plan: [
        ...p.daily_plan,
        {
          id: null,
          day_number: String(p.daily_plan.length + 1),
          topic: '',
          subtopics_text: '',
          duration_minutes: '60',
          notes_content: '',
          lesson_type: 'notes',
        },
      ],
    }));
  };

  const updateModuleDayRow = (idx, field, value) => {
    setModuleForm((p) => ({
      ...p,
      daily_plan: p.daily_plan.map((r, i) => (i === idx ? { ...r, [field]: value } : r)),
    }));
  };

  const removeModuleDayRow = (idx) => {
    setModuleForm((p) => ({
      ...p,
      daily_plan: p.daily_plan.filter((_, i) => i !== idx),
    }));
  };

  const handleSaveModule = async (e) => {
    e.preventDefault();
    if (!moduleForm.title.trim()) {
      toast.error('Module name is required.');
      return;
    }
    setProcessing(true);
    try {
      let targetModuleId = editingModule?.id;
      if (editingModule) {
        await api.post(`/modules/${editingModule.id}`, {
          title: moduleForm.title.trim(),
          description: moduleForm.description || null,
        });
      } else {
        const res = await api.post(`/courses/${courseId}/modules`, {
          title: moduleForm.title.trim(),
          description: moduleForm.description || null,
        });
        targetModuleId = res.data.module?.id;
      }

      if (targetModuleId) {
        const keptIds = new Set(moduleForm.daily_plan.map((r) => r.id).filter(Boolean));
        const deletedIds = (moduleForm.original_lesson_ids || []).filter((id) => !keptIds.has(id));
        for (const delId of deletedIds) {
          await api.delete(`/lessons/${delId}`);
        }

        for (let i = 0; i < moduleForm.daily_plan.length; i += 1) {
          const row = moduleForm.daily_plan[i];
          const title = String(row.topic || '').trim();
          if (!title) continue;
          const subtopics = String(row.subtopics_text || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);

          const lessonPayload = {
            title,
            day_number: Number(row.day_number) || i + 1,
            lesson_type: row.lesson_type || 'notes',
            duration_minutes: Math.max(1, Number(row.duration_minutes) || 60),
            notes_content: row.notes_content || '',
            content: row.notes_content || '',
            subtopics,
          };

          if (row.id) {
            await api.post(`/lessons/${row.id}`, lessonPayload);
          } else {
            await api.post(`/modules/${targetModuleId}/lessons`, lessonPayload);
          }
        }
      }

      const nextTitles = editingModule
        ? modules.map((m) => (m.id === editingModule.id ? moduleForm.title.trim() : m.title))
        : [...modules.map((m) => m.title), moduleForm.title.trim()];
      await syncCourseTitleFromModules(nextTitles);

      toast.success(editingModule ? `Module "${moduleForm.title.trim()}" updated.` : `Module "${moduleForm.title.trim()}" added.`);
      closeModuleModal();
      await loadCourse();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  const confirmDeleteModule = async () => {
    if (!deleteModuleTarget) return;
    setProcessing(true);
    try {
      await api.delete(`/modules/${deleteModuleTarget.id}`);
      const remainingTitles = modules
        .filter((m) => m.id !== deleteModuleTarget.id)
        .map((m) => m.title);
      if (remainingTitles.length > 0) {
        await syncCourseTitleFromModules(remainingTitles);
      }
      toast.success(`Module "${deleteModuleTarget.title}" removed.`);
      setDeleteModuleTarget(null);
      await loadCourse();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  const openEditCourseDetailsModal = () => {
    setCourseEditForm({
      title: course?.title || '',
      description: course?.description || '',
      category_id: String(course?.category_id || ''),
      total_days: course?.total_days ? String(course.total_days) : '',
      thumbnail: null,
    });
    setEditCourseOpen(true);
  };

  const handleSaveCourseDetails = async (e) => {
    e.preventDefault();
    setProcessing(true);
    try {
      const fd = new FormData();
      fd.append('title', courseEditForm.title);
      fd.append('description', courseEditForm.description);
      if (courseEditForm.category_id) fd.append('category_id', courseEditForm.category_id);
      if (courseEditForm.total_days) fd.append('total_days', courseEditForm.total_days);
      if (courseEditForm.thumbnail) fd.append('thumbnail', courseEditForm.thumbnail);
      await api.post(`/courses/${courseId}`, fd);
      toast.success('Course details updated.');
      setEditCourseOpen(false);
      await loadCourse();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  const openAddLessonModal = (mod) => {
    setEditingLesson(null);
    setLessonModalModule(mod);
    setLessonForm({
      ...EMPTY_LESSON_FORM,
      day_number: String((mod.lessons?.length || 0) + 1),
    });
  };

  const openEditLessonModal = (mod, lesson) => {
    setEditingLesson(lesson);
    setLessonModalModule(mod);
    setLessonForm({
      title: lesson.title || '',
      day_number: lesson.day_number ? String(lesson.day_number) : '',
      lesson_type: lesson.lesson_type || 'notes',
      content: lesson.content || lesson.notes_content || '',
      notes_content: lesson.notes_content || lesson.content || '',
      learning_objectives: lesson.learning_objectives || '',
      expected_completion: lesson.expected_completion || '',
      topics_text: Array.isArray(lesson.topics) && lesson.topics.length > 0
        ? lesson.topics.join('\n')
        : Array.isArray(lesson.subtopics)
        ? lesson.subtopics.join('\n')
        : '',
      external_links_text: Array.isArray(lesson.external_links) ? lesson.external_links.join('\n') : '',
      duration_minutes: lesson.duration_minutes ? String(lesson.duration_minutes) : '60',
      is_preview: Boolean(lesson.is_preview),
      is_mandatory: lesson.is_mandatory !== false,
      document_file: null,
    });
  };

  const closeLessonModal = () => {
    setLessonModalModule(null);
    setEditingLesson(null);
    setLessonForm(EMPTY_LESSON_FORM);
  };

  const handleSaveLesson = async (e) => {
    e.preventDefault();
    if (!lessonModalModule) return;
    setProcessing(true);
    try {
      const fd = new FormData();
      fd.append('title', lessonForm.title);
      if (lessonForm.day_number) fd.append('day_number', lessonForm.day_number);
      fd.append('lesson_type', lessonForm.lesson_type);
      fd.append('content', lessonForm.content);
      fd.append('notes_content', lessonForm.notes_content || lessonForm.content);
      if (lessonForm.learning_objectives) fd.append('learning_objectives', lessonForm.learning_objectives);
      if (lessonForm.expected_completion) fd.append('expected_completion', lessonForm.expected_completion);
      fd.append('duration_minutes', lessonForm.duration_minutes || '60');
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

      if (editingLesson) {
        await api.post(`/lessons/${editingLesson.id}`, fd);
        toast.success('Lesson updated.');
      } else {
        await api.post(`/modules/${lessonModalModule.id}/lessons`, fd);
        toast.success('Structured lesson saved.');
      }

      closeLessonModal();
      await loadCourse();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  const confirmDeleteLesson = async () => {
    if (!deleteLessonTarget) return;
    setProcessing(true);
    try {
      await api.delete(`/lessons/${deleteLessonTarget.id}`);
      toast.success('Lesson deleted.');
      setDeleteLessonTarget(null);
      await loadCourse();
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

  const openProtectedDocument = async (lessonId, title = 'Protected Lesson Material') => {
    try {
      const res = await api.get(`/lessons/${lessonId}/resource`, { responseType: 'blob' });
      const mime = res.headers?.['content-type'] || res.data?.type || 'application/pdf';
      const url = URL.createObjectURL(res.data);
      setViewerDoc({ url, mime, title });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to open protected document.'));
    }
  };

  const closeViewerDoc = () => {
    if (viewerDoc?.url) URL.revokeObjectURL(viewerDoc.url);
    setViewerDoc(null);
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

  const modulesCount = Number(course.modules_count ?? modules.length);
  const totalDurationDays = Number(course.duration_days ?? course.total_days ?? flatLessons.length);
  const totalLessonsCount = Number(course.total_lessons_count ?? flatLessons.length);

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

  return (
    <div className="space-y-6">
      <Breadcrumbs items={[{ label: 'Courses', to: listRoute }, { label: course.title }]} />

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Button variant="outline" size="sm" onClick={() => navigate(listRoute)} className="mt-1 shrink-0">
            <ArrowLeft className="h-4 w-4" />
            Back
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              {course.category?.name && <Badge tone="blue">{course.category.name}</Badge>}
              <Badge tone="navy">
                {modulesCount} {modulesCount === 1 ? 'Module' : 'Modules'}
              </Badge>
              <span className="text-xs font-semibold text-slate-600">
                {totalDurationDays} {totalDurationDays === 1 ? 'Day' : 'Days'}
              </span>
              <Badge status={course.status}>{course.status}</Badge>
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
          {canManage && (
            <>
              <Button variant="outline" size="sm" onClick={openEditCourseDetailsModal}>
                <Edit3 className="h-4 w-4" />
                Edit Course
              </Button>
              <Button variant="outline" size="sm" onClick={loadMonitor}>
                <Layers className="h-4 w-4" />
                Course Monitor
              </Button>
            </>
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
                    Structured Curriculum · {modulesCount} {modulesCount === 1 ? 'Module' : 'Modules'} · {totalLessonsCount} Lessons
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
                  <h3 className="font-display text-base font-bold text-[#11156B]">Curriculum Modules</h3>
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {modules.length === 0 ? (
                      <div className="sm:col-span-2 rounded-xl bg-[#F6F8FC] p-3 text-xs text-slate-500">
                        No modules added under this course yet.
                      </div>
                    ) : (
                      modules.map((mod, idx) => {
                        const modDays = Number(mod.duration_days ?? mod.lessons?.length ?? 0);
                        return (
                          <div key={mod.id} className="flex items-start gap-2 rounded-xl bg-[#F6F8FC] p-3 text-xs text-slate-700">
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2638A8] mt-0.5" />
                            <span>
                              <strong>Module {mod.module_number || idx + 1} — {mod.title}</strong>
                              {modDays > 0 ? ` (${modDays} ${modDays === 1 ? 'Day' : 'Days'})` : ''}
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </Card>

            <Card className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#11156B]">Course Curriculum</h3>
                  <span className="text-xs font-semibold text-slate-500">
                    {modulesCount} {modulesCount === 1 ? 'module' : 'modules'} · {totalLessonsCount} lessons
                  </span>
                </div>
                {canManage && (
                  <Button size="sm" variant="outline" onClick={openAddModuleModal}>
                    <Plus className="h-3.5 w-3.5" /> Add Module
                  </Button>
                )}
              </div>

              {modules.length === 0 ? (
                <p className="text-sm text-slate-500">No modules added to this course yet.</p>
              ) : (
                <div className="space-y-3">
                  {modules.map((mod, mIdx) => {
                    const modNumber = mod.module_number || mIdx + 1;
                    const modDays = Number(mod.duration_days ?? mod.lessons?.length ?? 0);
                    return (
                      <div key={mod.id} className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-bold text-[#11156B]">
                                Module {modNumber} — {mod.title}
                              </p>
                              {modDays > 0 && (
                                <Badge tone="blue">{modDays} {modDays === 1 ? 'Day' : 'Days'}</Badge>
                              )}
                            </div>
                            {mod.description && <p className="mt-0.5 text-xs text-slate-500">{mod.description}</p>}
                          </div>
                          {canManage && (
                            <div className="flex items-center gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openEditModuleModal(mod)}
                                title={`Edit ${mod.title}`}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                Edit Module
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => openAddLessonModal(mod)}>
                                <Plus className="h-3.5 w-3.5" /> Add Lesson
                              </Button>
                              {modules.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteModuleTarget(mod)}
                                  className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                                  title={`Delete ${mod.title}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {(mod.lessons || []).length === 0 ? (
                          <p className="rounded-lg bg-white px-3 py-2.5 text-xs text-slate-500 border border-[#EDF1FE]">
                            No lessons added under {mod.title} yet.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {(mod.lessons || []).map((lesson, lIdx) => (
                              <div
                                key={lesson.id}
                                className="flex w-full items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-xs border border-[#EDF1FE] transition hover:border-[#4F6BED]"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveLesson({
                                      ...lesson,
                                      moduleTitle: `Module ${modNumber} — ${mod.title}`,
                                    });
                                    switchMode('player');
                                  }}
                                  className="flex flex-1 items-center gap-2 text-left font-medium text-[#171A35] cursor-pointer min-w-0"
                                >
                                  {lesson.locked ? (
                                    <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                  ) : lesson.is_completed ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                  ) : (
                                    <FileText className="h-3.5 w-3.5 shrink-0 text-[#2638A8]" />
                                  )}
                                  <span className="text-slate-400 shrink-0">
                                    {lesson.day_number ? `Day ${lesson.day_number}` : `${lIdx + 1}.`}
                                  </span>
                                  <span className="truncate">{lesson.title}</span>
                                  {lesson.subtopics?.length > 0 && (
                                    <span className="hidden sm:inline truncate text-[11px] text-slate-400">
                                      — {lesson.subtopics.join(', ')}
                                    </span>
                                  )}
                                  {lesson.is_preview && !hasFullAccess && <Badge tone="blue">Preview</Badge>}
                                </button>
                                <div className="flex items-center gap-2 shrink-0">
                                  {lesson.is_completed ? (
                                    <Badge tone="green">Completed</Badge>
                                  ) : lesson.locked ? (
                                    <Badge tone="slate">Locked</Badge>
                                  ) : lesson.lesson_status === 'in_progress' ? (
                                    <Badge tone="blue">Open</Badge>
                                  ) : null}
                                  {lesson.duration_minutes ? (
                                    <span className="text-slate-400">{lesson.duration_minutes}m</span>
                                  ) : null}
                                  {canManage && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => openEditLessonModal(mod, lesson)}
                                        className="rounded-md p-1 text-slate-500 hover:bg-[#EEF2FF] hover:text-[#2638A8] cursor-pointer"
                                        title={`Edit ${lesson.title}`}
                                      >
                                        <Edit3 className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setDeleteLessonTarget(lesson)}
                                        className="rounded-md p-1 text-rose-500 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                                        title={`Delete ${lesson.title}`}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          <div className="lg:col-span-4 space-y-6">
            <Card className="p-6 space-y-4">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-semibold uppercase text-slate-500">Course Summary</span>
                {course.category?.name && <Badge tone="blue">{course.category.name}</Badge>}
              </div>
              <div className="space-y-2.5 rounded-xl bg-[#F6F8FC] p-4 text-xs text-slate-600">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5"><Layers className="h-3.5 w-3.5 text-[#4F6BED]" /> Total Modules</span>
                  <span className="font-bold text-[#11156B]">{modulesCount} {modulesCount === 1 ? 'Module' : 'Modules'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5 text-[#4F6BED]" /> Total Duration</span>
                  <span className="font-bold text-[#11156B]">{totalDurationDays} {totalDurationDays === 1 ? 'Day' : 'Days'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5"><FileText className="h-3.5 w-3.5 text-[#4F6BED]" /> Total Lessons</span>
                  <span className="font-bold text-[#11156B]">{totalLessonsCount} Lessons</span>
                </div>
              </div>
              {hasFullAccess && flatLessons.length > 0 && (
                <Button className="w-full" size="lg" onClick={() => switchMode('player')}>
                  <BookOpen className="h-5 w-5" />
                  {user?.role === 'student' ? 'Continue Learning' : 'Open Study Workspace'}
                </Button>
              )}
            </Card>

            <Card className="p-6 space-y-3">
              <h3 className="font-display text-sm font-bold uppercase tracking-wider text-slate-500">
                Modules in Course ({modulesCount})
              </h3>
              {modules.length === 0 ? (
                <p className="text-xs text-slate-500">No modules added yet.</p>
              ) : (
                modules.map((mod, idx) => {
                  const modNumber = mod.module_number || idx + 1;
                  const modLessonsCount = Number(mod.lessons_count ?? mod.lessons?.length ?? 0);
                  const modDays = Number(mod.duration_days ?? modLessonsCount);
                  return (
                    <div key={mod.id} className="flex items-center justify-between gap-2 rounded-xl bg-[#F8FAFF] p-3 border border-[#EDF1FE] text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-[#11156B] truncate">Module {modNumber} — {mod.title}</p>
                        <p className="text-[11px] text-slate-500">{modLessonsCount} lessons</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Badge tone="blue">{modDays}d</Badge>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openEditModuleModal(mod)}
                            className="rounded-md p-1 text-slate-500 hover:bg-[#EEF2FF] hover:text-[#2638A8] cursor-pointer"
                            title={`Edit ${mod.title}`}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </Card>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-5">
            <Card className="p-5 sm:p-6 space-y-5">
              {!activeLesson ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  Select a lesson from the daily lesson plan sidebar to start studying.
                </div>
              ) : activeLesson.locked ? (
                <div className="py-12 text-center space-y-3">
                  <Lock className="mx-auto h-10 w-10 text-[#4F6BED]" />
                  <h3 className="font-display text-lg font-bold text-[#11156B]">Lesson Locked</h3>
                  <p className="text-sm text-slate-500">
                    Lessons unlock sequentially after the Trainer submits the Daily Class Completion Update and Super Admin confirms it.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EDF1FE] pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="navy">{activeLesson.moduleTitle}</Badge>
                        <Badge tone="blue">{activeLesson.lesson_type}</Badge>
                        {activeLesson.day_number && <Badge tone="navy">Day {activeLesson.day_number}</Badge>}
                        <span className="text-xs text-slate-500">{activeLesson.duration_minutes} mins</span>
                      </div>
                      <h2 className="mt-1.5 font-display text-xl font-extrabold text-[#11156B]">
                        {activeLesson.title}
                      </h2>
                    </div>
                    <Badge
                      tone={
                        activeLesson.lesson_status === 'completed'
                          ? 'green'
                          : activeLesson.lesson_status === 'in_progress'
                          ? 'blue'
                          : 'amber'
                      }
                    >
                      {activeLesson.lesson_status === 'completed'
                        ? 'Completed'
                        : activeLesson.lesson_status === 'in_progress'
                        ? 'In Progress'
                        : 'Pending'}
                    </Badge>
                  </div>

                  <Tabs
                    activeTab={playerTab}
                    onChange={setPlayerTab}
                    tabs={[
                      { value: 'notes', label: 'Lesson Notes & Material', icon: FileText },
                      { value: 'topics', label: `Daily Topics (${activeLesson.topics?.length || activeLesson.subtopics?.length || 0})`, icon: CheckCircle2 },
                      { value: 'resources', label: `Links & Docs (${(activeLesson.external_links?.length || 0) + (activeLesson.has_document ? 1 : 0)})`, icon: ExternalLink },
                      { value: 'activities', label: 'Tasks, Quizzes & Live', icon: ClipboardCheck },
                    ]}
                  />

                  {playerTab === 'notes' && (
                    <div className="space-y-4">
                      {activeLesson.learning_objectives && (
                        <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-3.5 text-xs">
                          <p className="font-bold text-[#11156B]">Learning Objectives</p>
                          <p className="mt-1 text-slate-600">{activeLesson.learning_objectives}</p>
                        </div>
                      )}
                      <div
                        onContextMenu={(e) => e.preventDefault()}
                        className="select-none rounded-2xl border border-[#D8E1FB] bg-gradient-to-b from-[#F8FAFF] to-white p-5 space-y-3"
                      >
                        <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#2638A8]">
                          <span>Protected Learning Content</span>
                          <span>In-App Viewer Only</span>
                        </div>
                        <div className="prose prose-sm max-w-none whitespace-pre-line text-slate-700 leading-relaxed">
                          {activeLesson.notes_content || activeLesson.content || 'Detailed lesson notes will appear here.'}
                        </div>
                      </div>
                      {activeLesson.has_document && (
                        <Button variant="secondary" onClick={() => openProtectedDocument(activeLesson.id, activeLesson.title)}>
                          <FileText className="h-4 w-4" />
                          Open Protected Lesson Document (View Only)
                        </Button>
                      )}
                    </div>
                  )}

                  {playerTab === 'topics' && (
                    <div className="space-y-2.5">
                      {(activeLesson.topics?.length ? activeLesson.topics : activeLesson.subtopics || []).length === 0 ? (
                        <p className="text-xs text-slate-500">No sub-topics listed for this lesson.</p>
                      ) : (
                        (activeLesson.topics?.length ? activeLesson.topics : activeLesson.subtopics || []).map((topic) => {
                          const checked = (activeLesson.completed_topics || []).includes(topic);
                          return (
                            <label
                              key={topic}
                              className="flex items-center justify-between rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3 text-xs cursor-pointer"
                            >
                              <span className="flex items-center gap-2.5 font-medium text-[#171A35]">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={user?.role !== 'student'}
                                  onChange={() => handleToggleTopic(activeLesson.id, topic)}
                                />
                                <span className={checked ? 'line-through text-slate-400' : ''}>{topic}</span>
                              </span>
                              <Badge tone={checked ? 'green' : 'slate'}>{checked ? 'Reviewed' : 'Pending'}</Badge>
                            </label>
                          );
                        })
                      )}
                    </div>
                  )}

                  {playerTab === 'resources' && (
                    <div className="space-y-3">
                      {activeLesson.has_document && (
                        <div className="flex items-center justify-between rounded-xl border border-[#E2E7FB] p-3.5 text-xs">
                          <span className="font-semibold text-[#11156B]">Protected Study Material (No Download)</span>
                          <Button size="sm" onClick={() => openProtectedDocument(activeLesson.id, activeLesson.title)}>
                            View Inside LMS
                          </Button>
                        </div>
                      )}
                      {(activeLesson.external_links || []).map((link, idx) => (
                        <a
                          key={idx}
                          href={link}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between rounded-xl border border-[#EDF1FE] p-3 text-xs font-semibold text-[#2638A8] hover:bg-[#F8FAFF]"
                        >
                          <span className="truncate">{link}</span>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        </a>
                      ))}
                      {!activeLesson.has_document && (activeLesson.external_links || []).length === 0 && (
                        <p className="text-xs text-slate-500">No documents or external links attached to this lesson.</p>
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
                      {(course.daily_tasks || []).length === 0 && (course.assignments || []).length === 0 && (course.quizzes || []).length === 0 && (
                        <p className="text-xs text-slate-500">No tasks, assignments, or quizzes linked yet.</p>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-4 border-t border-[#EDF1FE]">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!prevLesson}
                      onClick={() => prevLesson && setActiveLesson(prevLesson)}
                    >
                      <ChevronLeft className="h-4 w-4" /> Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!nextLesson}
                      onClick={() => nextLesson && setActiveLesson(nextLesson)}
                    >
                      Next <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </>
              )}
            </Card>
          </div>

          <div className="lg:col-span-4 space-y-4">
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[#11156B]">Daily Lesson Plan</h3>
                <Badge tone="blue">{flatLessons.length} Lessons</Badge>
              </div>
              <div className="max-h-[34rem] space-y-4 overflow-y-auto pr-1">
                {modules.map((mod, mIdx) => {
                  const modNumber = mod.module_number || mIdx + 1;
                  return (
                    <div key={mod.id} className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold uppercase tracking-wider text-[#2638A8]">
                          Module {modNumber} — {mod.title}
                        </p>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openAddLessonModal(mod)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2638A8] hover:underline cursor-pointer"
                          >
                            <Plus className="h-3 w-3" /> Lesson
                          </button>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        {(mod.lessons || []).length === 0 ? (
                          <p className="text-[11px] text-slate-400 px-2">No lessons yet.</p>
                        ) : (
                          (mod.lessons || []).map((l) => {
                            const isCurrent = activeLesson?.id === l.id;
                            return (
                              <button
                                key={l.id}
                                type="button"
                                onClick={() =>
                                  setActiveLesson({
                                    ...l,
                                    moduleTitle: `Module ${modNumber} — ${mod.title}`,
                                  })
                                }
                                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition cursor-pointer ${
                                  isCurrent
                                    ? 'border-[#2638A8] bg-[#EEF2FF] font-semibold text-[#11156B]'
                                    : 'border-[#EDF1FE] bg-white text-slate-600 hover:bg-[#F8FAFF]'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  {l.locked ? (
                                    <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                  ) : l.is_completed ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                  ) : (
                                    <FileText className="h-3.5 w-3.5 shrink-0 text-[#4F6BED]" />
                                  )}
                                  <span className="truncate">
                                    {l.day_number ? `Day ${l.day_number}: ` : ''}{l.title}
                                  </span>
                                </span>
                                <span className="flex items-center gap-1.5 shrink-0">
                                  {l.is_completed ? (
                                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-1.5 py-0.5">Done</span>
                                  ) : l.locked ? (
                                    <span className="text-[10px] font-semibold text-slate-400">Locked</span>
                                  ) : l.lesson_status === 'in_progress' ? (
                                    <span className="text-[10px] font-bold text-[#2638A8] bg-[#EEF2FF] rounded-full px-1.5 py-0.5">Current</span>
                                  ) : null}
                                  <span className="text-[11px] text-slate-400">{l.duration_minutes}m</span>
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* Add / Edit Structured Lesson Modal */}
      <Modal
        open={Boolean(lessonModalModule)}
        onClose={closeLessonModal}
        title={editingLesson ? 'Edit Structured Lesson' : 'Add Structured Lesson'}
        subtitle={lessonModalModule ? `Module ${lessonModalModule.module_number || ''} — ${lessonModalModule.title}` : ''}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveLesson} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Input
              label="Day #"
              type="number"
              min="1"
              placeholder="1"
              value={lessonForm.day_number}
              onChange={(e) => setLessonForm({ ...lessonForm, day_number: e.target.value })}
            />
            <div className="sm:col-span-3">
              <Input
                label="Lesson Title"
                value={lessonForm.title}
                onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })}
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Lesson Type"
              value={lessonForm.lesson_type}
              onChange={(e) => setLessonForm({ ...lessonForm, lesson_type: e.target.value })}
            >
              <option value="notes">Structured Notes</option>
              <option value="document">Protected Document (PDF/PPT/DOC)</option>
              <option value="text">Reading Guide</option>
              <option value="link">External Learning Links</option>
              <option value="task">Practice Exercise</option>
            </Select>
            <Input
              label="Duration (minutes)"
              type="number"
              value={lessonForm.duration_minutes}
              onChange={(e) => setLessonForm({ ...lessonForm, duration_minutes: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Learning Objectives"
              value={lessonForm.learning_objectives}
              onChange={(e) => setLessonForm({ ...lessonForm, learning_objectives: e.target.value })}
            />
            <Input
              label="Expected Completion"
              value={lessonForm.expected_completion}
              onChange={(e) => setLessonForm({ ...lessonForm, expected_completion: e.target.value })}
            />
          </div>
          <Textarea
            label="Lesson Summary / Notes Content (In-App Viewer)"
            rows={4}
            value={lessonForm.notes_content}
            onChange={(e) => setLessonForm({ ...lessonForm, notes_content: e.target.value, content: e.target.value })}
            required
          />
          <Textarea
            label="Sub-Topics (One per line)"
            rows={2}
            placeholder={'Topic 1\nTopic 2'}
            value={lessonForm.topics_text}
            onChange={(e) => setLessonForm({ ...lessonForm, topics_text: e.target.value })}
          />
          <Textarea
            label="External Resource Links (One URL per line, optional)"
            rows={2}
            placeholder="https://docs.python.org/..."
            value={lessonForm.external_links_text}
            onChange={(e) => setLessonForm({ ...lessonForm, external_links_text: e.target.value })}
          />
          <div>
            <label className="block text-xs font-medium text-[#171A35] mb-1">
              Attach Protected Document (PDF/PPT/DOC/Image)
            </label>
            <input
              type="file"
              accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.png,.jpg,.jpeg"
              onChange={(e) => setLessonForm({ ...lessonForm, document_file: e.target.files?.[0] || null })}
              className="text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={lessonForm.is_preview}
                onChange={(e) => setLessonForm({ ...lessonForm, is_preview: e.target.checked })}
              />
              <span>Free preview</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={lessonForm.is_mandatory}
                onChange={(e) => setLessonForm({ ...lessonForm, is_mandatory: e.target.checked })}
              />
              <span>Mandatory for certificate</span>
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={closeLessonModal}>Cancel</Button>
            <Button type="submit" loading={processing}>
              {editingLesson ? 'Update Lesson' : 'Save Lesson'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit Module & Daily Plan Modal */}
      <Modal
        open={moduleModalOpen}
        onClose={closeModuleModal}
        title={editingModule ? `Edit Module — ${editingModule.title}` : 'Add New Module'}
        subtitle="Manage module name and its daily lesson plan."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSaveModule} className="space-y-4">
          <Input
            label="Module Name"
            placeholder="e.g. Python"
            value={moduleForm.title}
            onChange={(e) => setModuleForm({ ...moduleForm, title: e.target.value })}
            required
          />
          <Textarea
            label="Module Description (Optional)"
            rows={2}
            value={moduleForm.description}
            onChange={(e) => setModuleForm({ ...moduleForm, description: e.target.value })}
          />

          <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#11156B]">
                Daily Lesson Plan ({moduleForm.daily_plan.length} {moduleForm.daily_plan.length === 1 ? 'Day' : 'Days'})
              </p>
              <Button type="button" size="sm" variant="outline" onClick={addModuleDayRow}>
                <Plus className="h-3.5 w-3.5" /> Add Day
              </Button>
            </div>

            {moduleForm.daily_plan.length === 0 ? (
              <p className="rounded-lg bg-white p-3 text-xs text-slate-500 border border-[#EDF1FE]">
                No daily lessons yet. Click "+ Add Day" to add lessons to this module.
              </p>
            ) : (
              <div className="max-h-64 overflow-y-auto rounded-lg border border-[#E2E7FB] bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                    <tr>
                      <th className="px-2.5 py-2 w-14">Day</th>
                      <th className="px-2.5 py-2">Topic <span className="text-rose-600" aria-hidden="true">*</span></th>
                      <th className="px-2.5 py-2">Subtopics</th>
                      <th className="px-2.5 py-2 w-20">Mins</th>
                      <th className="px-2.5 py-2">Notes</th>
                      <th className="px-2 py-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1FE]">
                    {moduleForm.daily_plan.map((row, idx) => (
                      <tr key={row.id || `new-${idx}`}>
                        <td className="p-1.5">
                          <input
                            type="number"
                            min="1"
                            value={row.day_number}
                            onChange={(e) => updateModuleDayRow(idx, 'day_number', e.target.value)}
                            className="w-12 rounded-md border border-[#D8E1FB] px-2 py-1 text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            placeholder="Lesson topic"
                            value={row.topic}
                            onChange={(e) => updateModuleDayRow(idx, 'topic', e.target.value)}
                            className="w-full rounded-md border border-[#D8E1FB] px-2 py-1 text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            placeholder="Comma separated"
                            value={row.subtopics_text}
                            onChange={(e) => updateModuleDayRow(idx, 'subtopics_text', e.target.value)}
                            className="w-full rounded-md border border-[#D8E1FB] px-2 py-1 text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            min="5"
                            value={row.duration_minutes}
                            onChange={(e) => updateModuleDayRow(idx, 'duration_minutes', e.target.value)}
                            className="w-16 rounded-md border border-[#D8E1FB] px-2 py-1 text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            placeholder="Notes"
                            value={row.notes_content}
                            onChange={(e) => updateModuleDayRow(idx, 'notes_content', e.target.value)}
                            className="w-full rounded-md border border-[#D8E1FB] px-2 py-1 text-xs"
                          />
                        </td>
                        <td className="p-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => removeModuleDayRow(idx)}
                            className="rounded p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                            title="Remove day"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={closeModuleModal}>Cancel</Button>
            <Button type="submit" loading={processing}>{editingModule ? 'Save Module' : 'Add Module'}</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Course Details Modal */}
      <Modal
        open={editCourseOpen}
        onClose={() => setEditCourseOpen(false)}
        title="Edit Course Details"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveCourseDetails} className="space-y-4">
          <Input
            label="Course Display Title"
            value={courseEditForm.title}
            onChange={(e) => setCourseEditForm({ ...courseEditForm, title: e.target.value })}
            required
          />
          <Select
            label="Category"
            value={courseEditForm.category_id}
            onChange={(e) => setCourseEditForm({ ...courseEditForm, category_id: e.target.value })}
            required
          >
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Textarea
            label="Course Description"
            rows={3}
            value={courseEditForm.description}
            onChange={(e) => setCourseEditForm({ ...courseEditForm, description: e.target.value })}
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <Input
              label="Total Course Days"
              type="number"
              min="1"
              value={courseEditForm.total_days}
              onChange={(e) => setCourseEditForm({ ...courseEditForm, total_days: e.target.value })}
            />
            <div>
              <label className="block text-xs font-medium text-[#171A35] mb-1">Course Thumbnail (Optional)</label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setCourseEditForm({ ...courseEditForm, thumbnail: e.target.files?.[0] || null })}
                className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2638A8]"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEditCourseOpen(false)}>Cancel</Button>
            <Button type="submit" loading={processing}>Save Course</Button>
          </div>
        </form>
      </Modal>

      {/* In-App Protected Material Preview Modal */}
      <Modal open={Boolean(viewerDoc)} onClose={closeViewerDoc} title={viewerDoc?.title || 'Protected Material'} subtitle="View-only document preview" maxWidth="max-w-4xl">
        {viewerDoc && (
          <div onContextMenu={(e) => e.preventDefault()} className="select-none space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-500 border-b border-[#EDF1FE] pb-2">
              <span>Protected In-App Viewer · Viewing as {user?.user_code || user?.email}</span>
              <span>View Only</span>
            </div>
            {viewerDoc.mime?.startsWith('image/') ? (
              <img src={viewerDoc.url} alt={viewerDoc.title} className="max-h-[70vh] mx-auto rounded-xl border border-[#E2E7FB]" />
            ) : (
              <iframe
                title={viewerDoc.title}
                src={`${viewerDoc.url}#toolbar=0&navpanes=0`}
                className="w-full h-[70vh] rounded-xl border border-[#E2E7FB] bg-slate-50"
              />
            )}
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

      <ConfirmDialog
        open={Boolean(deleteLessonTarget)}
        onClose={() => setDeleteLessonTarget(null)}
        onConfirm={confirmDeleteLesson}
        loading={processing}
        title="Delete Lesson"
        message={`Are you sure you want to delete "${deleteLessonTarget?.title}"?`}
      />

      <ConfirmDialog
        open={Boolean(deleteModuleTarget)}
        onClose={() => setDeleteModuleTarget(null)}
        onConfirm={confirmDeleteModule}
        loading={processing}
        title="Delete Module"
        message={`Are you sure you want to delete module "${deleteModuleTarget?.title}" and all its lessons?`}
      />
    </div>
  );
}
