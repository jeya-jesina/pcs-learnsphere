import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Layers, ListPlus, Plus, Search, Trash2, Upload } from 'lucide-react';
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
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

function parseDelimitedLine(line, delimiter) {
  if (delimiter === '|') {
    return line.split('|').map((col) => col.trim());
  }
  const cols = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cols.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cols.push(current.trim());
  return cols;
}

function parseBulkDaysText(rawText, startDay = 1) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const parsed = [];
  let nextDay = startDay;

  lines.forEach((line, index) => {
    const delimiter = line.includes('|') ? '|' : line.includes('\t') ? '\t' : ',';
    const hasDelimiter = line.includes('|') || line.includes('\t') || line.includes(',');
    const cols = hasDelimiter ? parseDelimitedLine(line, delimiter) : [line];

    // Skip header line like: Day,Topic,Subtopics,Mins,Notes
    if (
      index === 0 &&
      /^(day|day_number|day\s*#|sno|sl\.?\s*no)$/i.test(cols[0] || '') &&
      /topic|title|lesson/i.test(cols[1] || '')
    ) {
      return;
    }

    let dayNumber = nextDay;
    let topic = '';
    let subtopics = '';
    let mins = '60';
    let notes = '';

    if (cols.length === 1) {
      topic = cols[0];
    } else if (/^\d+$/.test(cols[0])) {
      dayNumber = Number(cols[0]) || nextDay;
      topic = cols[1] || '';
      subtopics = (cols[2] || '').replace(/;/g, ', ');
      if (cols[3] && /^\d+$/.test(cols[3])) {
        mins = cols[3];
        notes = cols.slice(4).join(', ');
      } else {
        notes = cols.slice(3).join(', ');
      }
    } else {
      topic = cols[0] || '';
      subtopics = (cols[1] || '').replace(/;/g, ', ');
      if (cols[2] && /^\d+$/.test(cols[2])) {
        mins = cols[2];
        notes = cols.slice(3).join(', ');
      } else {
        notes = cols.slice(2).join(', ');
      }
    }

    if (topic.trim()) {
      parsed.push({
        day_number: String(dayNumber),
        topic: topic.trim(),
        subtopics_text: subtopics.trim(),
        duration_minutes: String(Math.max(10, Number(mins) || 60)),
        notes_content: notes.trim(),
      });
      nextDay = dayNumber + 1;
    }
  });

  return parsed;
}

export function CourseManagementPage() {
  const { user } = useAuth();
  const [categoryGroups, setCategoryGroups] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const [courseModal, setCourseModal] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteGroupTarget, setDeleteGroupTarget] = useState(null);
  const [saving, setSaving] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [generateCount, setGenerateCount] = useState('5');
  const fileInputRef = useRef(null);

  const emptyDay = (dayNum = 1) => ({
    day_number: String(dayNum),
    topic: '',
    subtopics_text: '',
    duration_minutes: '60',
    notes_content: '',
  });

  const buildDefaultForm = (defaultCatId = '') => ({
    title: '',
    description: '',
    category_id: defaultCatId,
    total_days: '',
    thumbnail: null,
    feedback_enabled: true,
    certificate_enabled: true,
    requires_approval: true,
    daily_plan: [emptyDay(1)],
  });

  const [form, setForm] = useState(buildDefaultForm());

  const canCreateCourse = user?.role === 'super_admin';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [coursesRes, catsRes] = await Promise.all([api.get('/courses'), api.get('/categories')]);
      setCategoryGroups(coursesRes.data.category_groups || []);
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

  const displayedGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const byId = new Map();

    categoryGroups.forEach((group) => {
      if (categoryFilter && String(group.id) !== String(categoryFilter)) return;
      const allCourses = group.courses || [];
      if (allCourses.length === 0) return;

      const filteredCourses = q
        ? allCourses.filter((c) => `${c.title} ${c.description} ${group.name}`.toLowerCase().includes(q))
        : allCourses;

      if (filteredCourses.length === 0) return;

      const totalDurationDays = filteredCourses.reduce(
        (sum, c) => sum + (Number(c.duration_days ?? c.total_days ?? 0) || 0),
        0
      );
      const totalLessons = filteredCourses.reduce(
        (sum, c) => sum + (Number(c.lessons_count || 0) || 0),
        0
      );
      const courseNames = filteredCourses.map((c) => c.title).filter(Boolean).join(', ');
      const bannerThumb = filteredCourses.find((c) => c.thumbnail_url)?.thumbnail_url || null;

      byId.set(group.id, {
        ...group,
        courses: filteredCourses,
        course_names: courseNames,
        modules_count: filteredCourses.length,
        total_lessons: totalLessons,
        total_duration_days: totalDurationDays,
        banner_thumb: bannerThumb,
      });
    });

    return Array.from(byId.values());
  }, [categoryGroups, search, categoryFilter]);

  const openCreateModal = (preselectedCategoryId = '') => {
    setBulkText('');
    setShowPasteBox(false);
    setGenerateCount('5');
    const catId = preselectedCategoryId
      ? String(preselectedCategoryId)
      : (categories[0]?.id ? String(categories[0].id) : '');
    setForm(buildDefaultForm(catId));
    setCourseModal(true);
  };

  const generateDayRows = (countInput) => {
    const count = Math.max(1, Math.min(100, Number(countInput) || 1));
    setForm((p) => {
      const existing = p.daily_plan.filter((d) => d.topic.trim() !== '');
      const next = [...existing];
      const existingNums = new Set(existing.map((d) => Number(d.day_number)));
      let dayNum = 1;
      while (next.length < count) {
        while (existingNums.has(dayNum)) dayNum += 1;
        next.push(emptyDay(dayNum));
        existingNums.add(dayNum);
        dayNum += 1;
      }
      return {
        ...p,
        daily_plan: next,
        total_days: p.total_days || String(next.length),
      };
    });
    toast.success(`Prepared ${count} day rows ready to fill.`);
  };

  const addDayRow = () => {
    setForm((p) => {
      const next = [...p.daily_plan, emptyDay(p.daily_plan.length + 1)];
      return {
        ...p,
        daily_plan: next,
        total_days: p.total_days || String(next.length),
      };
    });
  };

  const updateDayRow = (idx, field, value) => {
    setForm((p) => ({
      ...p,
      daily_plan: p.daily_plan.map((d, i) => (i === idx ? { ...d, [field]: value } : d)),
    }));
  };

  const removeDayRow = (idx) => {
    setForm((p) => ({
      ...p,
      daily_plan: p.daily_plan.filter((_, i) => i !== idx),
    }));
  };

  const applyBulkDays = (rawText, mode = 'replace') => {
    const existingFilled = form.daily_plan.filter((d) => d.topic.trim() !== '');
    const startNum = mode === 'append' ? existingFilled.length + 1 : 1;
    const parsed = parseBulkDaysText(rawText, startNum);

    if (parsed.length === 0) {
      toast.error('No valid day topics found. Paste one topic per line or upload a CSV/TXT file.');
      return;
    }

    const nextPlan = mode === 'append' ? [...existingFilled, ...parsed] : parsed;
    setForm((p) => ({
      ...p,
      daily_plan: nextPlan,
      total_days: String(nextPlan.length),
    }));
    setBulkText('');
    setShowPasteBox(false);
    toast.success(`Loaded ${parsed.length} day(s) into the Daily Lesson Plan.`);
  };

  const handleBulkFileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      applyBulkDays(content, 'replace');
    } catch {
      toast.error('Unable to read uploaded file.');
    }
  };

  const saveCourse = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const validDays = form.daily_plan.filter((d) => d.topic.trim() !== '');
      const fd = new FormData();
      fd.append('title', form.title);
      fd.append('description', form.description);
      fd.append('category_id', form.category_id);
      if (form.total_days) {
        fd.append('total_days', form.total_days);
      } else if (validDays.length > 0) {
        fd.append('total_days', String(validDays.length));
      }
      if (user?.role === 'super_admin') fd.append('is_public', '1');
      fd.append('requires_approval', form.requires_approval ? '1' : '0');
      fd.append('feedback_enabled', form.feedback_enabled ? '1' : '0');
      fd.append('certificate_enabled', form.certificate_enabled ? '1' : '0');
      if (form.thumbnail) fd.append('thumbnail', form.thumbnail);

      validDays.forEach((d, idx) => {
        fd.append(`daily_plan[${idx}][day_number]`, d.day_number || String(idx + 1));
        fd.append(`daily_plan[${idx}][topic]`, d.topic.trim());
        fd.append(`daily_plan[${idx}][subtopics_text]`, d.subtopics_text || '');
        fd.append(`daily_plan[${idx}][duration_minutes]`, d.duration_minutes || '60');
        fd.append(`daily_plan[${idx}][notes_content]`, d.notes_content || '');
      });

      await api.post('/courses', fd);
      toast.success('Course created successfully.');
      setCourseModal(false);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const openDeleteAction = (group) => {
    if ((group.courses || []).length === 1) {
      setDeleteTarget(group.courses[0]);
      return;
    }
    setDeleteGroupTarget(group);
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

  const deleteCourseFromGroupModal = async (course) => {
    setSaving(true);
    try {
      await api.delete(`/courses/${course.id}`);
      toast.success(`"${course.title}" deleted.`);
      setDeleteGroupTarget((prev) => {
        if (!prev) return null;
        const remaining = (prev.courses || []).filter((c) => c.id !== course.id);
        return remaining.length > 0 ? { ...prev, courses: remaining } : null;
      });
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const deleteAllCoursesInGroup = async () => {
    if (!deleteGroupTarget) return;
    setSaving(true);
    try {
      await Promise.all((deleteGroupTarget.courses || []).map((c) => api.delete(`/courses/${c.id}`)));
      toast.success(`All courses under "${deleteGroupTarget.name}" deleted.`);
      setDeleteGroupTarget(null);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const categoryBasePath =
    user?.role === 'super_admin'
      ? '/super-admin/categories'
      : user?.role === 'vendor'
      ? '/vendor/categories'
      : user?.role === 'trainer'
      ? '/trainer/categories'
      : '/student/categories';

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: canCreateCourse ? 'Course Management' : 'Course Catalog' }]}
        title={canCreateCourse ? 'Course & Curriculum Management' : user?.role === 'vendor' ? 'Platform Course Catalog' : 'Assigned Courses & Curriculum'}
        subtitle={
          canCreateCourse
            ? 'Create courses with descriptions, categories, thumbnails, and bulk-uploaded daily lesson plans.'
            : 'Explore courses managed by PCS Super Admin and review daily lesson plans.'
        }
        actions={
          canCreateCourse && (
            <Button onClick={() => openCreateModal()}>
              <Plus className="h-4 w-4" />
              Create Course
            </Button>
          )
        }
      />

      <Card className="p-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2">
            <Input placeholder="Search courses..." icon={Search} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="">All Categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </div>
      </Card>

      {displayedGroups.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No categories or courses found"
          description="Create a category in Settings or add a new course to get started."
          action={canCreateCourse && <Button onClick={() => openCreateModal()}><Plus className="h-4 w-4" />Create Course</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {displayedGroups.map((group) => (
            <Card key={group.id} hover className="overflow-hidden flex flex-col justify-between">
              <div>
                <div className="h-36 bg-gradient-to-br from-[#11156B] via-[#2638A8] to-[#4F6BED] p-4 flex flex-col justify-between text-white relative">
                  {group.banner_thumb && (
                    <img src={group.banner_thumb} alt={group.name} className="absolute inset-0 h-full w-full object-cover opacity-25" />
                  )}
                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <Badge tone="blue">{group.name}</Badge>
                  </div>
                  <div className="relative z-10">
                    <h3 className="font-display text-base font-extrabold line-clamp-2" title={group.course_names}>
                      {group.course_names}
                    </h3>
                  </div>
                </div>
                <div className="p-4 space-y-2 text-xs">
                  <p className="text-slate-600 line-clamp-2">
                    {group.description || `Includes ${group.course_names}.`}
                  </p>
                  <div className="flex items-center justify-between text-slate-500">
                    <span>
                      {group.courses.length} {group.courses.length === 1 ? 'Course' : 'Courses'} · {group.total_lessons}{' '}
                      {group.total_lessons === 1 ? 'Lesson' : 'Lessons'}
                    </span>
                    <span className="font-semibold text-[#11156B]">
                      {group.total_duration_days} {group.total_duration_days === 1 ? 'Day' : 'Days'}
                    </span>
                  </div>
                </div>
              </div>
              <div className="border-t border-[#EDF1FE] p-3.5 flex flex-wrap items-center gap-2 bg-[#F8FAFF]">
                <Link to={`${categoryBasePath}/${group.id}`} className="flex-1">
                  <Button size="sm" variant="primary" className="w-full">
                    <Layers className="h-3.5 w-3.5" />
                    Curriculum & Daily Plan
                  </Button>
                </Link>
                {canCreateCourse && (
                  <Button size="sm" variant="ghost" onClick={() => openDeleteAction(group)} title={`Delete from ${group.name}`}>
                    <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={courseModal}
        onClose={() => setCourseModal(false)}
        title="Create Course & Bulk Daily Plan"
        maxWidth="max-w-3xl"
      >
        <form onSubmit={saveCourse} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Course Name"
              placeholder="e.g. Python, Deep Learning, LLMs & GenAI"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              required
            />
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
              onChange={(e) => setForm({ ...form, total_days: e.target.value })}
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

          {/* Neat Bulk Daily Lesson Plan Builder */}
          <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-[#11156B]">
                  Daily Lesson Plan (Bulk Entry)
                  <span className="ml-2 rounded-full bg-[#EEF2FF] px-2 py-0.5 text-[11px] font-semibold text-[#2638A8]">
                    {form.daily_plan.filter((d) => d.topic.trim()).length} / {form.daily_plan.length} day(s)
                  </span>
                </p>
                <p className="text-[11px] text-slate-500">
                  Generate multiple day rows at once, fill them in the table below, and save everything together.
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
                  <Upload className="h-3.5 w-3.5" /> CSV
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.txt"
                  onChange={handleBulkFileUpload}
                  className="hidden"
                />
              </div>
            </div>

            {showPasteBox && (
              <div className="rounded-xl border border-dashed border-[#C7D2FE] bg-white p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#11156B]">
                    Paste Topics (One day per line)
                  </label>
                  <span className="text-[11px] text-slate-400">
                    Topic OR Day, Topic, Subtopics, Mins, Notes
                  </span>
                </div>
                <Textarea
                  rows={4}
                  placeholder={'Introduction to Python\nVariables and Data Types\nOperators and Control Flow'}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                />
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!bulkText.trim()}
                    onClick={() => applyBulkDays(bulkText, 'append')}
                  >
                    Append to Table
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!bulkText.trim()}
                    onClick={() => applyBulkDays(bulkText, 'replace')}
                  >
                    Fill Table
                  </Button>
                </div>
              </div>
            )}

            {form.daily_plan.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-[#E2E7FB] bg-white max-h-72 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-[#EEF2FF] text-[11px] font-bold text-[#11156B] border-b border-[#D8E1FB]">
                    <tr>
                      <th className="px-2.5 py-2 w-16">Day #</th>
                      <th className="px-2.5 py-2 min-w-[170px]">Topic / Lesson Name *</th>
                      <th className="px-2.5 py-2 min-w-[160px]">Subtopics</th>
                      <th className="px-2.5 py-2 w-20">Mins</th>
                      <th className="px-2.5 py-2 min-w-[150px]">Notes</th>
                      <th className="px-2 py-2 w-10 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1FE]">
                    {form.daily_plan.map((day, idx) => (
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
              {form.daily_plan.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setForm((p) => ({ ...p, daily_plan: [], total_days: '' }))}
                >
                  Clear All
                </Button>
              )}
            </div>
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

      <Modal
        open={Boolean(deleteGroupTarget)}
        onClose={() => setDeleteGroupTarget(null)}
        title={`Delete Courses in ${deleteGroupTarget?.name || 'Category'}`}
        subtitle="Select a specific course to remove, or delete all courses in this category."
        maxWidth="max-w-lg"
      >
        {deleteGroupTarget && (
          <div className="space-y-4">
            <div className="divide-y divide-[#EDF1FE] rounded-xl border border-[#E2E7FB] bg-[#F8FAFF]">
              {(deleteGroupTarget.courses || []).map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-[#11156B] truncate">{c.title}</p>
                    <p className="text-[11px] text-slate-500">
                      {c.duration_days || c.total_days || 0} {(c.duration_days || c.total_days || 0) === 1 ? 'Day' : 'Days'} · {c.lessons_count || 0} lessons
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={saving}
                    onClick={() => deleteCourseFromGroupModal(c)}
                    title={`Delete ${c.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                  </Button>
                </div>
              ))}
            </div>
            <div className="flex justify-between gap-2">
              <Button variant="danger" size="sm" loading={saving} onClick={deleteAllCoursesInGroup}>
                <Trash2 className="h-3.5 w-3.5" /> Delete All ({deleteGroupTarget.courses?.length || 0})
              </Button>
              <Button variant="outline" size="sm" onClick={() => setDeleteGroupTarget(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDeleteCourse}
        loading={saving}
        title="Delete Course"
        message={`Are you sure you want to delete "${deleteTarget?.title}"?`}
      />
    </div>
  );
}
