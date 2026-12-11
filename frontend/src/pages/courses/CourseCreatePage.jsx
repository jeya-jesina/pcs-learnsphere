import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  Download,
  FileSpreadsheet,
  FolderPlus,
  ListPlus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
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

function buildDefaultForm(defaultCatId = '') {
  return {
    modules: [],
    description: '',
    category_id: defaultCatId,
    total_days: '',
    thumbnail: null,
    feedback_enabled: true,
    certificate_enabled: true,
    requires_approval: true,
  };
}

export function CourseCreatePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const reduced = useReducedMotion();
  const preselectedCategory = searchParams.get('categoryId') || '';

  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const [newCat, setNewCat] = useState({ name: '', description: '' });
  const [addingCat, setAddingCat] = useState(false);
  const [deleteCat, setDeleteCat] = useState(null);
  const [deletingCat, setDeletingCat] = useState(false);

  const [moduleInput, setModuleInput] = useState('');
  const [activeModuleIdx, setActiveModuleIdx] = useState(0);
  const [draftBulkText, setDraftBulkText] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [generateCount, setGenerateCount] = useState('5');
  const [totalDaysManual, setTotalDaysManual] = useState(false);
  const fileInputRef = useRef(null);

  const [form, setForm] = useState(() => buildDefaultForm(preselectedCategory));

  const fetchCategories = async (preferredCategoryId = null) => {
    const res = await api.get('/super-admin/categories');
    const cats = res.data.categories || [];
    setCategories(cats);
    setForm((prev) => {
      const targetId = preferredCategoryId ? String(preferredCategoryId) : prev.category_id;
      const exists = cats.some((c) => String(c.id) === String(targetId));
      return {
        ...prev,
        category_id: exists ? String(targetId) : (cats[0]?.id ? String(cats[0].id) : ''),
      };
    });
    return cats;
  };

  const loadCategories = () => {
    setLoading(true);
    setError(null);
    fetchCategories()
      .catch((err) => {
        const msg = getApiErrorMessage(err, 'Failed to load categories.');
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let active = true;
    api
      .get('/super-admin/categories')
      .then((res) => {
        if (!active) return;
        const cats = res.data.categories || [];
        setCategories(cats);
        setForm((prev) => ({
          ...prev,
          category_id: prev.category_id || (cats[0]?.id ? String(cats[0].id) : ''),
        }));
      })
      .catch((err) => {
        if (!active) return;
        const msg = getApiErrorMessage(err, 'Failed to load categories.');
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

  const handleAddCategory = async (e) => {
    e.preventDefault();
    setAddingCat(true);
    try {
      const { data } = await api.post('/super-admin/categories', newCat);
      toast.success('Category added.');
      setNewCat({ name: '', description: '' });
      const createdId = data?.category?.id || null;
      await fetchCategories(createdId);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setAddingCat(false);
    }
  };

  const confirmDeleteCategory = async () => {
    if (!deleteCat) return;
    setDeletingCat(true);
    try {
      await api.delete(`/super-admin/categories/${deleteCat.id}`);
      toast.success('Category removed.');
      setDeleteCat(null);
      await fetchCategories();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setDeletingCat(false);
    }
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

    const pendingName = moduleInput.trim();
    const finalModules = [...form.modules];
    if (pendingName && !finalModules.some((m) => m.title.toLowerCase() === pendingName.toLowerCase())) {
      finalModules.push({ title: pendingName, daily_plan: [createEmptyDayRow(1)] });
    }

    if (finalModules.length === 0) {
      toast.error('Please add at least one course/module name using the + button.');
      return;
    }

    if (!form.category_id) {
      toast.error('Please create and select a course category first.');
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
      navigate('/super-admin/courses');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadCategories} />;

  const totalEnteredDays = countModuleValidDays(form.modules);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', to: '/super-admin/dashboard' },
          { label: 'Course Management', to: '/super-admin/courses' },
          { label: 'Create Course' },
        ]}
        title="Create Course & Bulk Daily Plan"
        subtitle="Manage course categories, add one or more modules, and upload a single Excel/CSV to auto-split into modules."
        actions={
          <Link to="/super-admin/courses">
            <Button variant="outline">
              <ArrowLeft className="h-4 w-4" /> Back to Courses
            </Button>
          </Link>
        }
      />

      {/* Course Categories Management Section */}
      <Card className="p-6 space-y-4">
        <div className="flex items-center gap-2">
          <FolderPlus className="h-5 w-5 text-[#2638A8]" />
          <div>
            <h2 className="font-display text-base font-bold text-[#11156B]">Course Categories</h2>
            <p className="text-xs text-slate-500">
              Add a new course category or manage existing categories before creating a course.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          <form onSubmit={handleAddCategory} className="space-y-3 rounded-xl bg-[#F6F8FC] p-4 border border-[#E2E7FB]">
            <Input
              label="Category Name"
              placeholder="e.g. Full-Stack Development"
              value={newCat.name}
              onChange={(e) => setNewCat((prev) => ({ ...prev, name: e.target.value }))}
              required
            />
            <Input
              label="Description"
              placeholder="Optional short description"
              value={newCat.description}
              onChange={(e) => setNewCat((prev) => ({ ...prev, description: e.target.value }))}
            />
            <Button type="submit" size="sm" loading={addingCat}>
              <Plus className="h-4 w-4" /> Add Category
            </Button>
          </form>

          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {categories.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">No categories added yet.</p>
            ) : (
              categories.map((cat) => (
                <div
                  key={cat.id}
                  className={`flex items-center justify-between rounded-xl border px-4 py-3 transition ${
                    String(form.category_id) === String(cat.id)
                      ? 'border-[#4F6BED] bg-[#F8FAFF]'
                      : 'border-[#EDF1FE] bg-white'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#11156B] truncate">{cat.name}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {cat.courses_count || 0} {(cat.courses_count || 0) === 1 ? 'course' : 'courses'} · {cat.modules_count ?? 0} {(cat.modules_count ?? 0) === 1 ? 'module' : 'modules'} · {cat.description || '—'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteCat(cat)}
                    className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                    title="Delete category"
                    aria-label={`Delete ${cat.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </Card>

      <form onSubmit={saveCourse} className="space-y-6">
        <Card className="p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-bold text-[#11156B]">Course Details & Modules</h2>
            <p className="text-xs text-slate-500">
              Define the course modules, category, description, duration, and optional thumbnail.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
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
                <option value="">Add a category above first</option>
              ) : (
                categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)
              )}
            </Select>
          </div>

          <Textarea
            label="Course Description"
            rows={3}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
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
        </Card>

        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-display text-base font-bold text-[#11156B]">
                Course Topics & Daily Lesson Plan (Auto-Split by Module)
                <span className="ml-2 rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-xs font-semibold text-[#2638A8]">
                  {form.modules.length} {form.modules.length === 1 ? 'Module' : 'Modules'} · {totalEnteredDays} day(s)
                </span>
              </p>
              <p className="text-xs text-slate-500">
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
                <div className="rounded-xl border border-dashed border-[#C7D2FE] bg-[#F8FAFF] p-3 space-y-2">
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
            <div className="rounded-xl border border-dashed border-[#C7D2FE] bg-[#F8FAFF] p-6 text-center text-xs text-slate-500">
              Add module names above (e.g. <strong>Python</strong>, <strong>Deep Learning</strong>) or upload an Excel/CSV file to auto-create and split modules.
            </div>
          ) : (
            <>
              {activeModule.daily_plan.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-[#E2E7FB] bg-white max-h-[460px] overflow-y-auto">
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
        </Card>

        <div className="flex flex-wrap justify-end gap-3">
          <Link to="/super-admin/courses">
            <Button type="button" variant="outline">Cancel</Button>
          </Link>
          <Button type="submit" loading={saving}>Create Course</Button>
        </div>
      </form>

      <ConfirmDialog
        open={Boolean(deleteCat)}
        onClose={() => setDeleteCat(null)}
        onConfirm={confirmDeleteCategory}
        title="Remove Course Category"
        message={`Delete category "${deleteCat?.name}"? Categories with existing courses cannot be removed.`}
        confirmLabel="Remove"
        loading={deletingCat}
      />
    </div>
  );
}
