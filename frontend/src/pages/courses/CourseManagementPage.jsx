import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Clock,
  Download,
  FileSpreadsheet,
  Layers,
  ListPlus,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import {
  createEmptyDayRow,
  downloadSampleCoursePlanExcel,
  parseBulkDaysText,
  parseCoursePlanFile,
} from '../../utils/coursePlanParser';
import { getApiErrorMessage } from '../../utils/formatters';

function countModuleValidDays(modules) {
  return (modules || []).reduce((sum, mod) => {
    const filled = (mod.daily_plan || []).filter((d) => String(d.topic || '').trim() !== '').length;
    return sum + filled;
  }, 0);
}

export function CourseManagementPage() {
  const { user } = useAuth();
  const reduced = useReducedMotion();
  const [courses, setCourses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const [courseModal, setCourseModal] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [saving, setSaving] = useState(false);

  const [moduleInput, setModuleInput] = useState('');
  const [activeModuleIdx, setActiveModuleIdx] = useState(0);
  const [draftBulkText, setDraftBulkText] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [generateCount, setGenerateCount] = useState('5');
  const [totalDaysManual, setTotalDaysManual] = useState(false);
  const fileInputRef = useRef(null);

  const buildDefaultForm = (defaultCatId = '') => ({
    modules: [],
    description: '',
    category_id: defaultCatId,
    total_days: '',
    thumbnail: null,
    feedback_enabled: true,
    certificate_enabled: true,
    requires_approval: true,
  });

  const [form, setForm] = useState(buildDefaultForm());

  const canCreateCourse = user?.role === 'super_admin';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [coursesRes, catsRes] = await Promise.all([api.get('/courses'), api.get('/categories')]);
      setCourses(coursesRes.data.courses || []);
      const cats = catsRes.data.categories || [];
      setCategories(cats);
      setForm((p) => (!p.category_id && cats.length > 0 ? { ...p, category_id: String(cats[0].id) } : p));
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

  const filteredCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return courses.filter((c) => {
      if (categoryFilter && String(c.category_id) !== String(categoryFilter)) return false;
      if (q) {
        const haystack = `${c.title || ''} ${c.module_names || ''} ${c.description || ''} ${c.category?.name || ''} ${c.course_code || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [courses, search, categoryFilter]);

  const openCreateModal = (preselectedCategoryId = '') => {
    setModuleInput('');
    setActiveModuleIdx(0);
    setDraftBulkText('');
    setShowPasteBox(false);
    setGenerateCount('5');
    setTotalDaysManual(false);
    const catId = preselectedCategoryId
      ? String(preselectedCategoryId)
      : (categories[0]?.id ? String(categories[0].id) : '');
    setForm(buildDefaultForm(catId));
    setCourseModal(true);
  };

  const syncAutoTotalDays = (nextModules, currentTotalDays, isManual) => {
    if (isManual) return currentTotalDays;
    const count = countModuleValidDays(nextModules);
    return count > 0 ? String(count) : '';
  };

  const addModuleTag = (rawName = moduleInput) => {
    const clean = String(rawName || '').trim();
    if (!clean) return;

    const existingIdx = form.modules.findIndex((m) => m.title.toLowerCase() === clean.toLowerCase());
    if (existingIdx !== -1) {
      setActiveModuleIdx(existingIdx);
      setModuleInput('');
      toast.error(`"${clean}" is already added.`);
      return;
    }

    const nextModules = [
      ...form.modules,
      {
        title: clean,
        daily_plan: [createEmptyDayRow(1)],
        pasteText: form.modules.length === 0 ? draftBulkText : '',
      },
    ];
    setForm((p) => ({
      ...p,
      modules: nextModules,
      total_days: syncAutoTotalDays(nextModules, p.total_days, totalDaysManual),
    }));
    if (form.modules.length === 0 && draftBulkText) {
      setDraftBulkText('');
    }
    setActiveModuleIdx(nextModules.length - 1);
    setModuleInput('');
  };

  const removeModuleTag = (idx) => {
    setForm((p) => {
      const nextModules = p.modules.filter((_, i) => i !== idx);
      return {
        ...p,
        modules: nextModules,
        total_days: syncAutoTotalDays(nextModules, p.total_days, totalDaysManual),
      };
    });
    setActiveModuleIdx((prev) => {
      if (prev === idx) return Math.max(0, idx - 1);
      if (prev > idx) return prev - 1;
      return prev;
    });
  };

  const activeModule = form.modules[activeModuleIdx] || null;
  const activeBulkText = activeModule ? (activeModule.pasteText || '') : draftBulkText;

  const updateActiveBulkText = (value) => {
    if (activeModuleIdx < 0 || !activeModule) {
      setDraftBulkText(value);
      return;
    }
    setForm((p) => ({
      ...p,
      modules: p.modules.map((m, i) => (i === activeModuleIdx ? { ...m, pasteText: value } : m)),
    }));
  };

  const ensureActiveModuleIndex = () => {
    if (form.modules.length > 0) return activeModuleIdx;
    const pending = moduleInput.trim();
    if (pending) {
      addModuleTag(pending);
      return 0;
    }
    return -1;
  };

  const updateModuleDailyPlan = (modIdx, updater) => {
    setForm((p) => {
      const nextModules = p.modules.map((m, i) => {
        if (i !== modIdx) return m;
        const nextPlan = typeof updater === 'function' ? updater(m.daily_plan) : updater;
        return { ...m, daily_plan: nextPlan };
      });
      return {
        ...p,
        modules: nextModules,
        total_days: syncAutoTotalDays(nextModules, p.total_days, totalDaysManual),
      };
    });
  };

  const generateDayRows = (countInput) => {
    const idx = ensureActiveModuleIndex();
    if (idx < 0) {
      toast.error('Please add at least one module name first (e.g. Python).');
      return;
    }
    const count = Math.max(1, Math.min(100, Number(countInput) || 1));
    updateModuleDailyPlan(idx, (plan) => {
      const existing = plan.filter((d) => d.topic.trim() !== '');
      const next = [...existing];
      const existingNums = new Set(existing.map((d) => Number(d.day_number)));
      let dayNum = 1;
      while (next.length < count) {
        while (existingNums.has(dayNum)) dayNum += 1;
        next.push(createEmptyDayRow(dayNum));
        existingNums.add(dayNum);
        dayNum += 1;
      }
      return next;
    });
    toast.success(`Prepared ${count} day rows for ${form.modules[idx]?.title || 'module'}.`);
  };

  const addDayRow = () => {
    const idx = ensureActiveModuleIndex();
    if (idx < 0) {
      toast.error('Please add at least one module name first.');
      return;
    }
    updateModuleDailyPlan(idx, (plan) => [...plan, createEmptyDayRow(plan.length + 1)]);
  };

  const updateDayRow = (rowIdx, field, value) => {
    if (activeModuleIdx < 0 || !activeModule) return;
    updateModuleDailyPlan(activeModuleIdx, (plan) =>
      plan.map((d, i) => (i === rowIdx ? { ...d, [field]: value } : d))
    );
  };

  const removeDayRow = (rowIdx) => {
    if (activeModuleIdx < 0 || !activeModule) return;
    updateModuleDailyPlan(activeModuleIdx, (plan) => plan.filter((_, i) => i !== rowIdx));
  };

  const applyBulkDays = (rawText, mode = 'replace') => {
    const idx = ensureActiveModuleIndex();
    if (idx < 0) {
      toast.error('Please add a module name first before pasting topics.');
      return;
    }
    const currentMod = form.modules[idx];
    const existingFilled = (currentMod?.daily_plan || []).filter((d) => d.topic.trim() !== '');
    const startNum = mode === 'append' ? existingFilled.length + 1 : 1;
    const parsed = parseBulkDaysText(rawText, startNum);

    if (parsed.length === 0) {
      toast.error('No valid day topics found. Paste one topic per line.');
      return;
    }

    const nextPlan = mode === 'append' ? [...existingFilled, ...parsed] : parsed;
    setForm((p) => {
      const nextModules = p.modules.map((m, i) =>
        i === idx ? { ...m, daily_plan: nextPlan, pasteText: '' } : m
      );
      return {
        ...p,
        modules: nextModules,
        total_days: syncAutoTotalDays(nextModules, p.total_days, totalDaysManual),
      };
    });
    setDraftBulkText('');
    setShowPasteBox(false);
    toast.success(`Loaded ${parsed.length} day(s) into "${currentMod?.title || moduleInput.trim() || 'module'}".`);
  };

  const handleBulkFileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const existingNames = form.modules.map((m) => m.title);
      const pendingName = moduleInput.trim();
      const activeName = activeModule?.title || pendingName || existingNames[0] || '';
      const splits = await parseCoursePlanFile(file, existingNames, activeName);

      if (!splits || splits.length === 0) {
        toast.error('No valid module topics found in the uploaded file.');
        return;
      }

      setForm((p) => {
        const nextModules = p.modules.map((m) => ({ ...m, daily_plan: [...m.daily_plan] }));
        if (pendingName && !nextModules.some((m) => m.title.toLowerCase() === pendingName.toLowerCase())) {
          nextModules.push({ title: pendingName, daily_plan: [], pasteText: '' });
        }

        splits.forEach(({ moduleName, lessons }) => {
          const cleanName = String(moduleName || '').trim();
          if (!cleanName || lessons.length === 0) return;

          const foundIdx = nextModules.findIndex(
            (m) => m.title.toLowerCase() === cleanName.toLowerCase()
          );

          if (foundIdx !== -1) {
            nextModules[foundIdx] = {
              ...nextModules[foundIdx],
              daily_plan: lessons,
            };
          } else {
            nextModules.push({
              title: cleanName,
              daily_plan: lessons,
              pasteText: '',
            });
          }
        });

        const totalLoadedDays = countModuleValidDays(nextModules);
        return {
          ...p,
          modules: nextModules,
          total_days: totalDaysManual ? p.total_days : (totalLoadedDays > 0 ? String(totalLoadedDays) : ''),
        };
      });

      setModuleInput('');
      setActiveModuleIdx(0);
      setShowPasteBox(false);

      const totalRows = splits.reduce((s, item) => s + item.lessons.length, 0);
      const namesList = splits.map((s) => s.moduleName).join(', ');
      toast.success(`Split ${totalRows} day(s) automatically into ${splits.length} module(s): ${namesList}`);
    } catch {
      toast.error('Unable to read uploaded Excel/CSV file. Check the format or download the sample file.');
    }
  };

  const saveCourse = async (e) => {
    e.preventDefault();

    // Include any pending text typed into the module tag input if user didn't press +
    const pendingName = moduleInput.trim();
    const finalModules = [...form.modules];
    if (pendingName && !finalModules.some((m) => m.title.toLowerCase() === pendingName.toLowerCase())) {
      finalModules.push({ title: pendingName, daily_plan: [createEmptyDayRow(1)] });
    }

    if (finalModules.length === 0) {
      toast.error('Please add at least one course/module name using the + button.');
      return;
    }

    setSaving(true);
    try {
      const fd = new FormData();
      const joinedTitle = finalModules.map((m) => m.title.trim()).filter(Boolean).join(', ');
      fd.append('title', joinedTitle);
      fd.append('description', form.description);
      fd.append('category_id', form.category_id);

      const autoDays = countModuleValidDays(finalModules);
      if (form.total_days) {
        fd.append('total_days', form.total_days);
      } else if (autoDays > 0) {
        fd.append('total_days', String(autoDays));
      }

      if (user?.role === 'super_admin') fd.append('is_public', '1');
      fd.append('requires_approval', form.requires_approval ? '1' : '0');
      fd.append('feedback_enabled', form.feedback_enabled ? '1' : '0');
      fd.append('certificate_enabled', form.certificate_enabled ? '1' : '0');
      if (form.thumbnail) fd.append('thumbnail', form.thumbnail);

      finalModules.forEach((mod, mIdx) => {
        fd.append(`modules[${mIdx}][title]`, mod.title.trim());
        const validLessons = (mod.daily_plan || []).filter((d) => String(d.topic || '').trim() !== '');
        validLessons.forEach((d, lIdx) => {
          fd.append(`modules[${mIdx}][lessons][${lIdx}][day_number]`, d.day_number || String(lIdx + 1));
          fd.append(`modules[${mIdx}][lessons][${lIdx}][topic]`, d.topic.trim());
          fd.append(`modules[${mIdx}][lessons][${lIdx}][subtopics_text]`, d.subtopics_text || '');
          fd.append(`modules[${mIdx}][lessons][${lIdx}][duration_minutes]`, d.duration_minutes || '60');
          fd.append(`modules[${mIdx}][lessons][${lIdx}][notes_content]`, d.notes_content || '');
        });
      });

      await api.post('/courses', fd);
      toast.success(`Course "${joinedTitle}" created with ${finalModules.length} module(s).`);
      setCourseModal(false);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteCourse = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await api.delete(`/courses/${deleteTarget.id}`);
      toast.success('Course deleted.');
      setDeleteTarget(null);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const courseBasePath =
    user?.role === 'super_admin'
      ? '/super-admin/courses'
      : user?.role === 'vendor'
      ? '/vendor/courses'
      : user?.role === 'trainer'
      ? '/trainer/courses'
      : '/student/courses';

  const totalEnteredDays = countModuleValidDays(form.modules);

  const courseStats = useMemo(() => {
    const totalModules = courses.reduce(
      (sum, c) => sum + Number(c.modules_count || (c.modules?.length ?? 0) || 1),
      0
    );
    const totalLessons = courses.reduce((sum, c) => sum + Number(c.lessons_count || 0), 0);
    const totalDays = courses.reduce(
      (sum, c) => sum + Number(c.duration_days ?? c.total_days ?? c.lessons_count ?? 0),
      0
    );
    return {
      totalCourses: courses.length,
      totalModules,
      totalLessons,
      totalDays,
    };
  }, [courses]);

  const hasActiveFilters = Boolean(search.trim() || categoryFilter);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: canCreateCourse ? 'Course Management' : 'Course Catalog' }]}
        title={canCreateCourse ? 'Course & Curriculum Management' : user?.role === 'vendor' ? 'Platform Course Catalog' : 'Assigned Courses & Curriculum'}
        subtitle={
          canCreateCourse
            ? 'Create courses with multiple modules, select a category, and auto-split Excel/CSV daily lesson plans.'
            : 'Explore courses managed by PCS Super Admin and review module-wise daily lesson plans.'
        }
        actions={
          canCreateCourse && (
            <motion.div
              whileHover={reduced ? undefined : { scale: 1.02 }}
              whileTap={reduced ? undefined : { scale: 0.98 }}
            >
              <Button onClick={() => openCreateModal()} className="shadow-md shadow-[#2638A8]/25">
                <Plus className="h-4 w-4" />
                Create Course
              </Button>
            </motion.div>
          )
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total Courses"
          value={courseStats.totalCourses}
          subtitle={`${categories.length} ${categories.length === 1 ? 'category' : 'categories'}`}
          icon={BookOpen}
          delay={0}
        />
        <StatCard
          title="Curriculum Modules"
          value={courseStats.totalModules}
          subtitle="Across all programs"
          icon={Layers}
          delay={0.05}
        />
        <StatCard
          title="Daily Lessons"
          value={courseStats.totalLessons}
          subtitle="Structured day plans"
          icon={CalendarDays}
          delay={0.1}
        />
        <StatCard
          title="Learning Days"
          value={courseStats.totalDays}
          subtitle={`${filteredCourses.length} showing in view`}
          icon={Clock}
          delay={0.15}
        />
      </div>

      <Card className="p-4 border-[#E2E7FB] bg-gradient-to-b from-white to-[#F8FAFF]/60">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
          <div className="md:col-span-2 relative">
            <Input
              placeholder="Search courses, modules, codes, or categories..."
              icon={Search}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-[#EEF2FF] hover:text-[#11156B] transition cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="">All Categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </div>
      </Card>

      {filteredCourses.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={hasActiveFilters ? 'No matching courses' : 'No courses found'}
          description={
            hasActiveFilters
              ? 'Try clearing your search or selecting another category filter.'
              : 'Create a category in Settings or add a new course with modules to get started.'
          }
          action={
            hasActiveFilters ? (
              <Button
                variant="outline"
                onClick={() => {
                  setSearch('');
                  setCategoryFilter('');
                }}
              >
                Clear Filters
              </Button>
            ) : (
              canCreateCourse && (
                <Button onClick={() => openCreateModal()}>
                  <Plus className="h-4 w-4" />
                  Create Course
                </Button>
              )
            )
          }
        />
      ) : (
        <motion.div layout={!reduced} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          <AnimatePresence mode="popLayout">
            {filteredCourses.map((course, idx) => {
              const displayTitle = course.module_names || course.title;
              const modulesCount = Number(course.modules_count || (course.modules?.length ?? 0) || 1);
              const lessonsCount = Number(course.lessons_count || 0);
              const durationDays = Number(course.duration_days ?? course.total_days ?? lessonsCount ?? 0);
              const moduleChips = Array.isArray(course.modules) && course.modules.length > 0
                ? course.modules.map((m) => m.title).filter(Boolean)
                : String(course.module_names || course.title || '')
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);

              return (
                <motion.div
                  key={course.id}
                  layout={!reduced}
                  initial={reduced ? false : { opacity: 0, y: 18, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduced ? undefined : { opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.28, delay: reduced ? 0 : Math.min(idx * 0.04, 0.24), ease: 'easeOut' }}
                  whileHover={reduced ? undefined : { y: -5 }}
                  className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-[#E2E7FB] bg-white shadow-[0_4px_20px_-6px_rgba(17,21,107,0.08)] transition-all duration-300 hover:border-[#4F6BED]/55 hover:shadow-[0_18px_38px_-12px_rgba(38,56,168,0.22)]"
                >
                  <div>
                    <div className="relative h-40 overflow-hidden bg-gradient-to-br from-[#11156B] via-[#2638A8] to-[#4F6BED] p-4 flex flex-col justify-between text-white">
                      {course.thumbnail_url && (
                        <img
                          src={course.thumbnail_url}
                          alt={displayTitle}
                          className="absolute inset-0 h-full w-full object-cover opacity-25 transition-transform duration-500 group-hover:scale-105"
                        />
                      )}
                      <div className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-white/10 blur-xl pcs-float-slow" />
                      <div className="pointer-events-none absolute -left-8 -bottom-10 h-24 w-24 rounded-full bg-[#4F6BED]/35 blur-xl pcs-float-reverse" />
                      <div className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/15 to-transparent transition-transform duration-700 group-hover:translate-x-full" />

                      <div className="relative z-10 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-md">
                          <Sparkles className="h-3 w-3 text-[#E9EDFF]" />
                          {course.category?.name || 'General'}
                        </span>
                        <Badge status={course.status}>{course.status}</Badge>
                      </div>

                      <div className="relative z-10 space-y-1">
                        {course.course_code && (
                          <span className="inline-block rounded-md bg-white/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/90 backdrop-blur-xs">
                            {course.course_code}
                          </span>
                        )}
                        <h3 className="font-display text-base font-extrabold leading-snug line-clamp-2 drop-shadow-xs" title={displayTitle}>
                          {displayTitle}
                        </h3>
                      </div>
                    </div>

                    <div className="p-4 space-y-3 text-xs">
                      <p className="text-slate-600 line-clamp-2 leading-relaxed min-h-[2.25rem]">
                        {course.description || `Includes ${displayTitle}.`}
                      </p>

                      {moduleChips.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {moduleChips.slice(0, 3).map((modTitle, mIdx) => (
                            <span
                              key={`${course.id}-mod-${mIdx}`}
                              className="inline-flex items-center rounded-md border border-[#E2E7FB] bg-[#F5F7FF] px-2 py-0.5 text-[11px] font-semibold text-[#2638A8]"
                            >
                              {modTitle}
                            </span>
                          ))}
                          {moduleChips.length > 3 && (
                            <span className="inline-flex items-center rounded-md bg-[#E9EDFF] px-2 py-0.5 text-[11px] font-semibold text-[#11156B]">
                              +{moduleChips.length - 3} more
                            </span>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-3 gap-2 pt-1">
                        <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] px-2.5 py-2 text-center">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Modules</p>
                          <p className="mt-0.5 font-display text-sm font-extrabold text-[#11156B]">{modulesCount}</p>
                        </div>
                        <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] px-2.5 py-2 text-center">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Lessons</p>
                          <p className="mt-0.5 font-display text-sm font-extrabold text-[#11156B]">{lessonsCount}</p>
                        </div>
                        <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] px-2.5 py-2 text-center">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Duration</p>
                          <p className="mt-0.5 font-display text-sm font-extrabold text-[#2638A8]">{durationDays}d</p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-[#EDF1FE] p-3.5 flex items-center gap-2 bg-[#F8FAFF]/80">
                    <Link to={`${courseBasePath}/${course.id}`} className="flex-1">
                      <Button size="sm" variant="primary" className="w-full justify-between px-3.5">
                        <span className="inline-flex items-center gap-1.5">
                          <Layers className="h-3.5 w-3.5" />
                          Curriculum & Daily Plan
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                      </Button>
                    </Link>
                    {canCreateCourse && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeleteTarget(course)}
                        title={`Delete ${displayTitle}`}
                        className="hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                      </Button>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </motion.div>
      )}

      <Modal
        open={courseModal}
        onClose={() => setCourseModal(false)}
        title="Create Course & Bulk Daily Plan"
        subtitle="Add one or more modules (like LinkedIn skills), choose a category, and upload a single Excel/CSV to auto-split into modules."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={saveCourse} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
            {/* LinkedIn-style multi-module tag input */}
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#171A35]">
                Course / Module Names <span className="text-rose-600" aria-hidden="true">*</span>
              </label>
              <div className="rounded-xl border border-[#d8dff8] bg-white p-2 focus-within:border-[#4F6BED] focus-within:ring-2 focus-within:ring-[#4F6BED]/20 space-y-2">
                {form.modules.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    <AnimatePresence initial={false}>
                      {form.modules.map((mod, idx) => (
                        <motion.span
                          key={`${mod.title}-${idx}`}
                          initial={reduced ? false : { opacity: 0, scale: 0.9 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={reduced ? undefined : { opacity: 0, scale: 0.85 }}
                          transition={{ duration: 0.16 }}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                            idx === activeModuleIdx
                              ? 'border-[#2638A8] bg-[#EEF2FF] text-[#11156B]'
                              : 'border-[#D8E1FB] bg-[#F8FAFF] text-[#171A35]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveModuleIdx(idx)}
                            className="cursor-pointer"
                            title={`Edit ${mod.title} lessons`}
                          >
                            {mod.title}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeModuleTag(idx)}
                            className="rounded-full p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                            aria-label={`Remove ${mod.title}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </motion.span>
                      ))}
                    </AnimatePresence>
                  </div>
                )}
                <div className="relative flex items-center">
                  <input
                    type="text"
                    placeholder={form.modules.length === 0 ? 'e.g. Python (click + to add)' : 'Add another module (e.g. Deep Learning)'}
                    value={moduleInput}
                    onChange={(e) => setModuleInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addModuleTag();
                      }
                    }}
                    aria-label="Course or Module Name input"
                    className="w-full bg-transparent py-1 pr-9 pl-1.5 text-sm text-[#171A35] placeholder-[#8991b6] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => addModuleTag()}
                    className="absolute right-1 flex h-7 w-7 items-center justify-center rounded-lg bg-[#2638A8] text-white hover:bg-[#1D2D8A] cursor-pointer"
                    title="Add module name"
                    aria-label="Add module name"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Type a name and click <strong>+</strong> (or press Enter) to add multiple modules.
              </p>
            </div>

            <Select label="Category" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} required>
              {categories.length === 0 ? (
                <option value="">Create a category in Settings first</option>
              ) : (
                categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)
              )}
            </Select>
          </div>

          <Textarea
            label="Course Description"
            rows={2}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <Input
              label="Total Course Days"
              type="number"
              min="1"
              placeholder="Auto-filled from bulk upload"
              value={form.total_days}
              onChange={(e) => {
                setTotalDaysManual(Boolean(e.target.value));
                setForm({ ...form, total_days: e.target.value });
              }}
            />
            <div>
              <label className="block text-xs font-medium text-[#171A35] mb-1">Course Thumbnail (Optional)</label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setForm({ ...form, thumbnail: e.target.files?.[0] || null })}
                className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2638A8] hover:file:bg-[#E2E7FB]"
              />
            </div>
          </div>

          {/* Neat Bulk Daily Lesson Plan Builder with Auto-Split Excel/CSV */}
          <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-[#11156B]">
                  Course Topics & Daily Lesson Plan (Auto-Split by Module)
                  <span className="ml-2 rounded-full bg-[#EEF2FF] px-2 py-0.5 text-[11px] font-semibold text-[#2638A8]">
                    {form.modules.length} {form.modules.length === 1 ? 'Module' : 'Modules'} · {totalEnteredDays} day(s)
                  </span>
                </p>
                <p className="text-[11px] text-slate-500">
                  Upload a single Excel (.xlsx/.xls) or CSV with Module/Course names & topics to auto-split into modules, or fill per module below.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-1 rounded-lg border border-[#D8E1FB] bg-white px-2 py-1">
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={generateCount}
                    onChange={(e) => setGenerateCount(e.target.value)}
                    aria-label="Number of days to generate"
                    className="w-12 text-xs font-semibold text-[#11156B] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => generateDayRows(generateCount)}
                    className="rounded-md bg-[#2638A8] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1D2D8A] cursor-pointer"
                  >
                    Generate Days
                  </button>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={showPasteBox ? 'primary' : 'outline'}
                  onClick={() => setShowPasteBox((v) => !v)}
                >
                  <ListPlus className="h-3.5 w-3.5" /> Paste List
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Excel / CSV
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => downloadSampleCoursePlanExcel(form.modules.map((m) => m.title))}
                  title="Download sample multi-module Excel template"
                >
                  <Download className="h-3.5 w-3.5" /> Sample
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.txt"
                  onChange={handleBulkFileUpload}
                  className="hidden"
                />
              </div>
            </div>

            {form.modules.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E2E7FB] pb-2">
                {form.modules.map((mod, mIdx) => {
                  const filledCount = (mod.daily_plan || []).filter((d) => d.topic.trim() !== '').length;
                  const isActive = mIdx === activeModuleIdx;
                  return (
                    <button
                      key={`${mod.title}-tab-${mIdx}`}
                      type="button"
                      onClick={() => setActiveModuleIdx(mIdx)}
                      className={`relative inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        isActive
                          ? 'text-white'
                          : 'bg-white text-[#171A35] border border-[#D8E1FB] hover:bg-[#EEF2FF]'
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId={reduced ? undefined : 'builderModuleTab'}
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-lg bg-[#2638A8] shadow-xs"
                        />
                      )}
                      <span className="relative z-10">Module {mIdx + 1}: {mod.title}</span>
                      <span className={`relative z-10 rounded-full px-1.5 py-0.5 text-[10px] ${isActive ? 'bg-white/20 text-white' : 'bg-[#EEF2FF] text-[#2638A8]'}`}>
                        {filledCount}d
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <AnimatePresence initial={false}>
              {showPasteBox && (
                <motion.div
                  initial={reduced ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={reduced ? undefined : { opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease: 'easeOut' }}
                  className="overflow-hidden"
                >
                  <div className="rounded-xl border border-dashed border-[#C7D2FE] bg-white p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#11156B]">
                        Paste Topics for {activeModule ? `"${activeModule.title}"` : 'Active Module'} (One day per line)
                      </label>
                      <span className="text-[11px] text-slate-400">
                        Topic OR Day, Topic, Subtopics, Mins, Notes
                      </span>
                    </div>
                    <Textarea
                      rows={4}
                      placeholder={'Introduction to Python\nVariables and Data Types\nOperators and Control Flow'}
                      value={activeBulkText}
                      onChange={(e) => updateActiveBulkText(e.target.value)}
                    />
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!activeBulkText.trim()}
                        onClick={() => applyBulkDays(activeBulkText, 'append')}
                      >
                        Append to Module
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={!activeBulkText.trim()}
                        onClick={() => applyBulkDays(activeBulkText, 'replace')}
                      >
                        Fill Module Table
                      </Button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {!activeModule ? (
              <div className="rounded-xl border border-dashed border-[#C7D2FE] bg-white p-4 text-center text-xs text-slate-500">
                Add module names above (e.g. <strong>Python</strong>, <strong>Deep Learning</strong>) or upload an Excel/CSV file to auto-create and split modules.
              </div>
            ) : (
              <>
                {activeModule.daily_plan.length > 0 && (
                  <div className="overflow-x-auto rounded-xl border border-[#E2E7FB] bg-white max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 z-10 bg-[#EEF2FF] text-[11px] font-bold text-[#11156B] border-b border-[#D8E1FB]">
                        <tr>
                          <th className="px-2.5 py-2 w-16">Day #</th>
                          <th className="px-2.5 py-2 min-w-[170px]">Topic / Lesson Name <span className="text-rose-600" aria-hidden="true">*</span></th>
                          <th className="px-2.5 py-2 min-w-[160px]">Subtopics / Summary</th>
                          <th className="px-2.5 py-2 w-20">Mins</th>
                          <th className="px-2.5 py-2 min-w-[150px]">Notes</th>
                          <th className="px-2 py-2 w-10 text-center"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF1FE]">
                        {activeModule.daily_plan.map((day, idx) => (
                          <tr key={idx} className="hover:bg-[#F8FAFF]">
                            <td className="px-2 py-1.5">
                              <input
                                type="number"
                                min="1"
                                value={day.day_number}
                                onChange={(e) => updateDayRow(idx, 'day_number', e.target.value)}
                                aria-label={`Row ${idx + 1} Day`}
                                className="w-full rounded-lg border border-[#D8E1FB] bg-white px-2 py-1.5 text-xs font-semibold text-[#11156B] focus:border-[#2638A8] focus:outline-none"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <input
                                type="text"
                                placeholder={`Day ${day.day_number || idx + 1} topic`}
                                value={day.topic}
                                onChange={(e) => updateDayRow(idx, 'topic', e.target.value)}
                                aria-label={`Row ${idx + 1} Topic`}
                                className="w-full rounded-lg border border-[#D8E1FB] bg-white px-2.5 py-1.5 text-xs text-[#171A35] focus:border-[#2638A8] focus:outline-none"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <input
                                type="text"
                                placeholder="Syntax, Variables"
                                value={day.subtopics_text}
                                onChange={(e) => updateDayRow(idx, 'subtopics_text', e.target.value)}
                                aria-label={`Row ${idx + 1} Subtopics`}
                                className="w-full rounded-lg border border-[#D8E1FB] bg-white px-2.5 py-1.5 text-xs text-[#171A35] focus:border-[#2638A8] focus:outline-none"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <input
                                type="number"
                                min="10"
                                value={day.duration_minutes}
                                onChange={(e) => updateDayRow(idx, 'duration_minutes', e.target.value)}
                                aria-label={`Row ${idx + 1} Minutes`}
                                className="w-full rounded-lg border border-[#D8E1FB] bg-white px-2 py-1.5 text-xs text-[#171A35] focus:border-[#2638A8] focus:outline-none"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <input
                                type="text"
                                placeholder="Optional notes"
                                value={day.notes_content}
                                onChange={(e) => updateDayRow(idx, 'notes_content', e.target.value)}
                                aria-label={`Row ${idx + 1} Notes`}
                                className="w-full rounded-lg border border-[#D8E1FB] bg-white px-2.5 py-1.5 text-xs text-[#171A35] focus:border-[#2638A8] focus:outline-none"
                              />
                            </td>
                            <td className="px-2 py-1.5 text-center">
                              <button
                                type="button"
                                onClick={() => removeDayRow(idx)}
                                className="rounded-md p-1 text-rose-500 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                                title="Remove row"
                                aria-label={`Remove row ${idx + 1}`}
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

                <div className="flex items-center justify-between pt-1">
                  <Button type="button" size="sm" variant="outline" onClick={addDayRow}>
                    <Plus className="h-3.5 w-3.5" /> Add Row
                  </Button>
                  {activeModule.daily_plan.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => updateModuleDailyPlan(activeModuleIdx, [])}
                    >
                      Clear Module Rows
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.feedback_enabled} onChange={(e) => setForm({ ...form, feedback_enabled: e.target.checked })} />
              <span>Enable Post-Completion Feedback</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.certificate_enabled} onChange={(e) => setForm({ ...form, certificate_enabled: e.target.checked })} />
              <span>Enable Automated Certificate</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.requires_approval} onChange={(e) => setForm({ ...form, requires_approval: e.target.checked })} />
              <span>Require Batch Allocation Approval</span>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCourseModal(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Create Course</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDeleteCourse}
        loading={saving}
        title="Delete Course"
        message={`Are you sure you want to delete "${deleteTarget?.module_names || deleteTarget?.title}"?`}
      />
    </div>
  );
}
