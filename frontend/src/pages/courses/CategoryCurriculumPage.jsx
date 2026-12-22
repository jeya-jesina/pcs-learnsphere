import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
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
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { getApiErrorMessage, showApiErrorToast } from '../../utils/formatters';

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
  duration_minutes: '20',
  is_preview: false,
  is_mandatory: true,
  document_file: null,
};

export function CategoryCurriculumPage() {
  const { categoryId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();

  const [data, setData] = useState(null);
  const [activeLesson, setActiveLesson] = useState(null);
  const [viewMode, setViewMode] = useState(searchParams.get('mode') === 'learn' ? 'player' : 'overview');
  const [playerTab, setPlayerTab] = useState('notes');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [lessonModalCourse, setLessonModalCourse] = useState(null);
  const [editingLesson, setEditingLesson] = useState(null);
  const [deleteLessonTarget, setDeleteLessonTarget] = useState(null);
  const [editingCourse, setEditingCourse] = useState(null);
  const [categories, setCategories] = useState([]);
  const [courseForm, setCourseForm] = useState({
    title: '',
    description: '',
    category_id: '',
    total_days: '',
    thumbnail: null,
    daily_plan: [],
    original_lesson_ids: [],
  });
  const [viewerDoc, setViewerDoc] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [lessonForm, setLessonForm] = useState(EMPTY_LESSON_FORM);

  const mountedRef = useRef(true);
  const canManage = user?.role === 'super_admin';

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadCategory = useCallback(async () => {
    setError(null);
    try {
      const reqs = [api.get(`/categories/${categoryId}`)];
      if (canManage) {
        reqs.push(api.get('/categories'));
      }
      const [res, catsRes] = await Promise.all(reqs);
      if (!mountedRef.current) return;
      setData(res.data);
      if (catsRes?.data?.categories) {
        setCategories(catsRes.data.categories);
      }

      const allLessons = (res.data?.modules || []).flatMap((m) =>
        (m.lessons || []).map((l) => ({ ...l, moduleTitle: `Module ${m.module_number} — ${m.title}` }))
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
      if (!mountedRef.current) return;
      const msg = showApiErrorToast(err);
      setError(msg);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [categoryId, canManage]);

  useEffect(() => {
    loadCategory();
  }, [loadCategory]);

  const modules = useMemo(() => data?.modules || [], [data]);
  const flatLessons = useMemo(
    () =>
      modules.flatMap((m) =>
        (m.lessons || []).map((l) => ({
          ...l,
          moduleTitle: `Module ${m.module_number} — ${m.title}`,
        }))
      ),
    [modules]
  );

  const currentIndex = flatLessons.findIndex((l) => l.id === activeLesson?.id);
  const prevLesson = currentIndex > 0 ? flatLessons[currentIndex - 1] : null;
  const nextLesson = currentIndex >= 0 && currentIndex < flatLessons.length - 1 ? flatLessons[currentIndex + 1] : null;

  const hasFullAccess = Boolean(data?.has_full_access);

  const openEditCourseModal = (mod) => {
    const existingLessons = (mod.lessons || []).map((l, idx) => ({
      id: l.id,
      day_number: l.day_number ? String(l.day_number) : String(idx + 1),
      topic: l.title || '',
      subtopics_text: Array.isArray(l.subtopics) ? l.subtopics.join(', ') : '',
      duration_minutes: l.duration_minutes ? String(l.duration_minutes) : '60',
      notes_content: l.notes_content || l.content || '',
      lesson_type: l.lesson_type || 'notes',
    }));

    setEditingCourse(mod);
    setCourseForm({
      title: mod.title || '',
      description: mod.description || '',
      category_id: String(data?.category?.id || categoryId || ''),
      total_days: mod.duration_days ? String(mod.duration_days) : (mod.total_days ? String(mod.total_days) : ''),
      thumbnail: null,
      daily_plan: existingLessons,
      original_lesson_ids: (mod.lessons || []).map((l) => l.id),
    });
  };

  const closeEditCourseModal = () => {
    setEditingCourse(null);
    setCourseForm({
      title: '',
      description: '',
      category_id: '',
      total_days: '',
      thumbnail: null,
      daily_plan: [],
      original_lesson_ids: [],
    });
  };

  const addCourseDayRow = () => {
    setCourseForm((p) => ({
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

  const updateCourseDayRow = (idx, field, value) => {
    setCourseForm((p) => ({
      ...p,
      daily_plan: p.daily_plan.map((row, i) => (i === idx ? { ...row, [field]: value } : row)),
    }));
  };

  const removeCourseDayRow = (idx) => {
    setCourseForm((p) => ({
      ...p,
      daily_plan: p.daily_plan.filter((_, i) => i !== idx),
    }));
  };

  const handleSaveCourseEdit = async (e) => {
    e.preventDefault();
    if (!editingCourse) return;
    setProcessing(true);
    try {
      const fd = new FormData();
      fd.append('title', courseForm.title);
      fd.append('description', courseForm.description);
      if (courseForm.category_id) fd.append('category_id', courseForm.category_id);
      if (courseForm.total_days) fd.append('total_days', courseForm.total_days);
      if (courseForm.thumbnail) fd.append('thumbnail', courseForm.thumbnail);

      await api.post(`/courses/${editingCourse.id}`, fd);

      const keptIds = new Set(courseForm.daily_plan.map((r) => r.id).filter(Boolean));
      const deletedIds = (courseForm.original_lesson_ids || []).filter((id) => !keptIds.has(id));

      for (const delId of deletedIds) {
        await api.delete(`/lessons/${delId}`);
      }

      for (let i = 0; i < courseForm.daily_plan.length; i += 1) {
        const row = courseForm.daily_plan[i];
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
          await api.post(`/courses/${editingCourse.id}/lessons`, lessonPayload);
        }
      }

      toast.success(`"${courseForm.title}" updated.`);
      const nextCatId = courseForm.category_id;
      closeEditCourseModal();

      if (nextCatId && String(nextCatId) !== String(categoryId)) {
        const prefix =
          user?.role === 'super_admin'
            ? '/super-admin/categories'
            : user?.role === 'organization'
            ? '/organization/categories'
            : user?.role === 'trainer'
            ? '/trainer/categories'
            : '/student/categories';
        navigate(`${prefix}/${nextCatId}`);
      } else {
        await loadCategory();
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  const switchMode = (mode) => {
    setViewMode(mode);
    setSearchParams(mode === 'player' ? { mode: 'learn' } : {});
  };

  const openAddLessonModal = (mod) => {
    setEditingLesson(null);
    setLessonModalCourse(mod);
    setLessonForm({
      ...EMPTY_LESSON_FORM,
      day_number: String((mod.lessons?.length || 0) + 1),
    });
  };

  const openEditLessonModal = (mod, lesson) => {
    setEditingLesson(lesson);
    setLessonModalCourse(mod);
    setLessonForm({
      title: lesson.title || '',
      day_number: lesson.day_number ? String(lesson.day_number) : '',
      lesson_type: lesson.lesson_type || 'notes',
      content: lesson.content || lesson.notes_content || '',
      notes_content: lesson.notes_content || lesson.content || '',
      learning_objectives: lesson.learning_objectives || '',
      expected_completion: lesson.expected_completion || '',
      topics_text: Array.isArray(lesson.topics) ? lesson.topics.join('\n') : '',
      external_links_text: Array.isArray(lesson.external_links) ? lesson.external_links.join('\n') : '',
      duration_minutes: lesson.duration_minutes ? String(lesson.duration_minutes) : '20',
      is_preview: Boolean(lesson.is_preview),
      is_mandatory: lesson.is_mandatory !== false,
      document_file: null,
    });
  };

  const closeLessonModal = () => {
    setLessonModalCourse(null);
    setEditingLesson(null);
    setLessonForm(EMPTY_LESSON_FORM);
  };

  const handleSaveLesson = async (e) => {
    e.preventDefault();
    if (!lessonModalCourse) return;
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
      fd.append('duration_minutes', lessonForm.duration_minutes || '20');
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
        await api.post(`/courses/${lessonModalCourse.id}/lessons`, fd);
        toast.success('Structured lesson saved.');
      }

      closeLessonModal();
      await loadCategory();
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
      await loadCategory();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  const handleToggleTopic = async (lessonId, topic) => {
    try {
      await api.post(`/lessons/${lessonId}/topics`, { topic });
      await loadCategory();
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

  if (loading) return <PageLoader />;
  if (error || !data?.category) return <ErrorState message={error} onRetry={loadCategory} />;

  const { category, modules_count = 0, total_duration_days = 0, total_lessons_count = 0 } = data;

  const dashboardRoute =
    user?.role === 'super_admin'
      ? '/super-admin/dashboard'
      : user?.role === 'organization'
      ? '/organization/dashboard'
      : user?.role === 'trainer'
      ? '/trainer/dashboard'
      : '/student/dashboard';

  const listRoute =
    user?.role === 'super_admin'
      ? '/super-admin/courses'
      : user?.role === 'organization'
      ? '/organization/courses'
      : user?.role === 'trainer'
      ? '/trainer/courses'
      : '/student/courses';

  const discussionsRoute =
    user?.role === 'super_admin'
      ? '/super-admin/discussions'
      : user?.role === 'organization'
      ? '/organization/discussions'
      : user?.role === 'trainer'
      ? '/trainer/discussions'
      : '/student/discussions';

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', to: dashboardRoute },
          { label: user?.role === 'super_admin' ? 'Course Management' : 'Courses', to: listRoute },
          { label: category.name },
        ]}
        title={category.name}
        subtitle={category.description || 'Explore modules, daily lesson plans, and learning resources in this course curriculum.'}
      />

      <div className="rounded-2xl border border-[#E2E7FB] bg-white p-4 sm:p-5 shadow-[0_4px_20px_-6px_rgba(17,21,107,0.08)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => navigate(listRoute)} className="shrink-0">
            <ArrowLeft className="h-4 w-4" />
            Back
          </Button>
          <span className="hidden sm:inline-block h-4 w-px bg-[#E2E7FB] mx-0.5" aria-hidden="true" />
          <Badge tone="blue">{category.name}</Badge>
          <Badge tone="navy">
            {modules_count} {modules_count === 1 ? 'Module' : 'Modules'}
          </Badge>
          <span className="inline-flex items-center rounded-full border border-[#E2E7FB] bg-[#F5F7FF] px-2.5 py-0.5 text-xs font-semibold text-[#11156B]">
            {total_duration_days} {total_duration_days === 1 ? 'Day' : 'Days'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {hasFullAccess && (
            <Link to={discussionsRoute}>
              <Button variant="outline" size="sm">
                <MessageSquare className="h-4 w-4" />
                Cohort Chat
              </Button>
            </Link>
          )}
          <Tabs
            activeTab={viewMode}
            onChange={switchMode}
            tabs={[
              { value: 'overview', label: 'Course Overview', icon: BookOpen },
              { value: 'player', label: 'Study Workspace', icon: FileText },
            ]}
          />
        </div>
      </div>

      {viewMode === 'overview' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-6">
            <Card className="overflow-hidden">
              <div className="relative h-48 bg-gradient-to-br from-[#11156B] via-[#1D2D8A] to-[#2638A8] p-6 flex flex-col justify-end text-white">
                <div className="relative z-10 space-y-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
                    <Sparkles className="h-3.5 w-3.5" />
                    Structured Curriculum · {modules_count} {modules_count === 1 ? 'Module' : 'Modules'} · {total_lessons_count} Lessons
                  </span>
                  <h2 className="font-display text-2xl font-extrabold">{category.name}</h2>
                </div>
              </div>
              <div className="p-6 space-y-5">
                <div>
                  <h3 className="font-display text-base font-bold text-[#11156B]">About This Category Curriculum</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    {category.description || `Complete training curriculum for ${category.name} organized by course modules.`}
                  </p>
                </div>

                <div>
                  <h3 className="font-display text-base font-bold text-[#11156B]">Curriculum Modules</h3>
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {modules.length === 0 ? (
                      <div className="sm:col-span-2 rounded-xl bg-[#F6F8FC] p-3 text-xs text-slate-500">
                        No courses added under this category yet.
                      </div>
                    ) : (
                      modules.map((mod) => (
                        <div key={mod.id} className="flex items-start gap-2 rounded-xl bg-[#F6F8FC] p-3 text-xs text-slate-700">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2638A8] mt-0.5" />
                          <span>
                            <strong>Module {mod.module_number} — {mod.title}</strong>
                            {mod.duration_days > 0 ? ` (${mod.duration_days} Days)` : ''}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </Card>

            <Card className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-[#11156B]">Course Curriculum</h3>
                <span className="text-xs font-semibold text-slate-500">
                  {modules_count} {modules_count === 1 ? 'module' : 'modules'} · {total_lessons_count} lessons
                </span>
              </div>
              {modules.length === 0 ? (
                <p className="text-sm text-slate-500">No courses added to this category yet.</p>
              ) : (
                <div className="space-y-3">
                  {modules.map((mod) => (
                    <div key={mod.id} className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-[#11156B]">
                              Module {mod.module_number} — {mod.title}
                            </p>
                            {mod.duration_days > 0 && (
                              <Badge tone="blue">{mod.duration_days} {mod.duration_days === 1 ? 'Day' : 'Days'}</Badge>
                            )}
                          </div>
                          {mod.description && <p className="mt-0.5 text-xs text-slate-500">{mod.description}</p>}
                        </div>
                        {canManage && (
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openEditCourseModal(mod)}
                              title={`Edit ${mod.title}`}
                              aria-label={`Edit ${mod.title}`}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Edit Course
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => openAddLessonModal(mod)}>
                              <Plus className="h-3.5 w-3.5" /> Add Lesson
                            </Button>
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
                                    moduleTitle: `Module ${mod.module_number} — ${mod.title}`,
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
                                      aria-label={`Edit ${lesson.title}`}
                                    >
                                      <Edit3 className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDeleteLessonTarget(lesson)}
                                      className="rounded-md p-1 text-rose-500 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                                      title={`Delete ${lesson.title}`}
                                      aria-label={`Delete ${lesson.title}`}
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
                  ))}
                </div>
              )}
            </Card>
          </div>

          <div className="lg:col-span-4 space-y-6">
            <Card className="p-6 space-y-4">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-semibold uppercase text-slate-500">Category Summary</span>
                <Badge tone="blue">{category.name}</Badge>
              </div>
              <div className="space-y-2.5 rounded-xl bg-[#F6F8FC] p-4 text-xs text-slate-600">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5"><Layers className="h-3.5 w-3.5 text-[#4F6BED]" /> Total Modules</span>
                  <span className="font-bold text-[#11156B]">{modules_count} {modules_count === 1 ? 'Module' : 'Modules'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5 text-[#4F6BED]" /> Total Duration</span>
                  <span className="font-bold text-[#11156B]">{total_duration_days} {total_duration_days === 1 ? 'Day' : 'Days'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5"><FileText className="h-3.5 w-3.5 text-[#4F6BED]" /> Total Lessons</span>
                  <span className="font-bold text-[#11156B]">{total_lessons_count} Lessons</span>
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
                Courses in Category ({modules_count})
              </h3>
              {modules.length === 0 ? (
                <p className="text-xs text-slate-500">No courses added yet.</p>
              ) : (
                modules.map((mod) => (
                  <div key={mod.id} className="flex items-center justify-between gap-2 rounded-xl bg-[#F8FAFF] p-3 border border-[#EDF1FE] text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-[#11156B] truncate">Module {mod.module_number} — {mod.title}</p>
                      <p className="text-[11px] text-slate-500">{mod.lessons_count} lessons</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge tone="blue">{mod.duration_days > 0 ? `${mod.duration_days}d` : mod.duration}</Badge>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => openEditCourseModal(mod)}
                          className="rounded-md p-1 text-slate-500 hover:bg-[#EEF2FF] hover:text-[#2638A8] cursor-pointer"
                          title={`Edit ${mod.title}`}
                          aria-label={`Edit ${mod.title}`}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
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
                      { value: 'notes', label: 'Lesson Notes & Material' },
                      { value: 'topics', label: `Daily Topics (${activeLesson.topics?.length || activeLesson.subtopics?.length || 0})` },
                      { value: 'resources', label: `Links & Docs (${(activeLesson.external_links?.length || 0) + (activeLesson.has_document ? 1 : 0)})` },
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
                {modules.map((mod) => (
                  <div key={mod.id} className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#2638A8]">
                        Module {mod.module_number} — {mod.title}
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
                                  moduleTitle: `Module ${mod.module_number} — ${mod.title}`,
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
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* Add / Edit Structured Lesson Modal */}
      <Modal
        open={Boolean(lessonModalCourse)}
        onClose={closeLessonModal}
        title={editingLesson ? 'Edit Structured Lesson' : 'Add Structured Lesson'}
        subtitle={
          lessonModalCourse
            ? `Module ${lessonModalCourse.module_number} — ${lessonModalCourse.title}`
            : ''
        }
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
                placeholder="Enter lesson title"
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
              min="1"
              placeholder="e.g. 60"
              value={lessonForm.duration_minutes}
              onChange={(e) => setLessonForm({ ...lessonForm, duration_minutes: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Learning Objectives"
              placeholder="Enter learning objectives"
              value={lessonForm.learning_objectives}
              onChange={(e) => setLessonForm({ ...lessonForm, learning_objectives: e.target.value })}
            />
            <Input
              label="Expected Completion"
              placeholder="e.g. 1 Day / 60 mins"
              value={lessonForm.expected_completion}
              onChange={(e) => setLessonForm({ ...lessonForm, expected_completion: e.target.value })}
            />
          </div>
          <Textarea
            label="Lesson Summary / Notes Content (In-App Viewer)"
            rows={4}
            placeholder="Enter lesson summary or notes content"
            value={lessonForm.notes_content}
            onChange={(e) =>
              setLessonForm({ ...lessonForm, notes_content: e.target.value, content: e.target.value })
            }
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

      {/* In-App Protected Material Preview Modal */}
      <Modal
        open={Boolean(viewerDoc)}
        onClose={closeViewerDoc}
        title={viewerDoc?.title || 'Protected Material'}
        subtitle="View-only document preview"
        maxWidth="max-w-4xl"
      >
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

      {/* Edit Course & Daily Plan Modal */}
      <Modal
        open={Boolean(editingCourse)}
        onClose={closeEditCourseModal}
        title={editingCourse ? `Edit Course — ${editingCourse.title}` : 'Edit Course'}
        subtitle="Update course details and its daily lesson plan independently."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSaveCourseEdit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Course Name"
              placeholder="Enter course name"
              value={courseForm.title}
              onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })}
              required
            />
            <Select
              label="Category"
              value={courseForm.category_id}
              onChange={(e) => setCourseForm({ ...courseForm, category_id: e.target.value })}
              required
            >
              {categories.length === 0 ? (
                <option value={category.id}>{category.name}</option>
              ) : (
                categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)
              )}
            </Select>
          </div>

          <Textarea
            label="Course Description"
            rows={2}
            placeholder="Enter course description"
            value={courseForm.description}
            onChange={(e) => setCourseForm({ ...courseForm, description: e.target.value })}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <Input
              label="Total Course Days"
              type="number"
              min="1"
              placeholder="e.g. 30"
              value={courseForm.total_days}
              onChange={(e) => setCourseForm({ ...courseForm, total_days: e.target.value })}
              required
            />
            <div>
              <label className="block text-xs font-medium text-[#171A35] mb-1">Course Thumbnail (Optional)</label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setCourseForm({ ...courseForm, thumbnail: e.target.files?.[0] || null })}
                className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2638A8] hover:file:bg-[#E2E7FB]"
              />
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#11156B]">
                Daily Lesson Plan ({courseForm.daily_plan.length} {courseForm.daily_plan.length === 1 ? 'Day' : 'Days'})
              </p>
              <Button type="button" size="sm" variant="outline" onClick={addCourseDayRow}>
                <Plus className="h-3.5 w-3.5" /> Add Day
              </Button>
            </div>

            {courseForm.daily_plan.length === 0 ? (
              <p className="rounded-lg bg-white p-3 text-xs text-slate-500 border border-[#EDF1FE]">
                No daily lessons yet. Click "+ Add Day" to add lessons to this course.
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
                    {courseForm.daily_plan.map((row, idx) => (
                      <tr key={row.id || `new-${idx}`}>
                        <td className="p-1.5">
                          <input
                            type="number"
                            min="1"
                            value={row.day_number}
                            onChange={(e) => updateCourseDayRow(idx, 'day_number', e.target.value)}
                            className="w-12 rounded-md border border-[#D8E1FB] px-2 py-1 text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            placeholder="Lesson topic"
                            value={row.topic}
                            onChange={(e) => updateCourseDayRow(idx, 'topic', e.target.value)}
                            className="w-full rounded-md border border-[#D8E1FB] px-2 py-1 text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            placeholder="Comma separated"
                            value={row.subtopics_text}
                            onChange={(e) => updateCourseDayRow(idx, 'subtopics_text', e.target.value)}
                            className="w-full rounded-md border border-[#D8E1FB] px-2 py-1 text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            min="5"
                            value={row.duration_minutes}
                            onChange={(e) => updateCourseDayRow(idx, 'duration_minutes', e.target.value)}
                            className="w-16 rounded-md border border-[#D8E1FB] px-2 py-1 text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            placeholder="Notes"
                            value={row.notes_content}
                            onChange={(e) => updateCourseDayRow(idx, 'notes_content', e.target.value)}
                            className="w-full rounded-md border border-[#D8E1FB] px-2 py-1 text-xs"
                          />
                        </td>
                        <td className="p-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => removeCourseDayRow(idx)}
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
            <Button variant="outline" onClick={closeEditCourseModal}>Cancel</Button>
            <Button type="submit" loading={processing}>Save Course Changes</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteLessonTarget)}
        onClose={() => setDeleteLessonTarget(null)}
        onConfirm={confirmDeleteLesson}
        loading={processing}
        title="Delete Lesson"
        message={`Are you sure you want to delete "${deleteLessonTarget?.title}"?`}
      />
    </div>
  );
}
