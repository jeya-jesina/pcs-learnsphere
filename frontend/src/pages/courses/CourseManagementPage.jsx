import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Clock,
  Edit3,
  Layers,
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
import { getApiErrorMessage } from '../../utils/formatters';

export function CourseManagementPage() {
  const { user } = useAuth();
  const reduced = useReducedMotion();
  const [courses, setCourses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({
    title: '',
    category_id: '',
    description: '',
    total_days: '',
    status: 'published',
    thumbnail: null,
  });
  const [saving, setSaving] = useState(false);

  const canCreateCourse = user?.role === 'super_admin';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [coursesRes, catsRes] = await Promise.all([api.get('/courses'), api.get('/categories')]);
      setCourses(coursesRes.data.courses || []);
      setCategories(catsRes.data.categories || []);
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

  const openEditCourse = (course) => {
    setEditTarget(course);
    setEditForm({
      title: course.title || course.module_names || '',
      category_id: course.category_id ? String(course.category_id) : (categories[0]?.id ? String(categories[0].id) : ''),
      description: course.description || '',
      total_days: course.total_days ? String(course.total_days) : (course.duration_days ? String(course.duration_days) : ''),
      status: course.status || 'published',
      thumbnail: null,
    });
  };

  const handleUpdateCourse = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('title', editForm.title.trim());
      fd.append('description', editForm.description.trim() || editForm.title.trim());
      if (editForm.category_id) fd.append('category_id', editForm.category_id);
      if (editForm.total_days) fd.append('total_days', editForm.total_days);
      if (editForm.status) fd.append('status', editForm.status);
      if (editForm.thumbnail) fd.append('thumbnail', editForm.thumbnail);

      await api.post(`/courses/${editTarget.id}`, fd);
      toast.success('Course updated.');
      setEditTarget(null);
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
      : user?.role === 'organization'
      ? '/organization/courses'
      : user?.role === 'trainer'
      ? '/trainer/courses'
      : '/student/courses';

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
        title={canCreateCourse ? 'Course & Curriculum Management' : user?.role === 'organization' ? 'Platform Course Catalog' : 'Assigned Courses'}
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
              <Link to="/super-admin/courses/new">
                <Button className="shadow-md shadow-[#2638A8]/25">
                  <Plus className="h-4 w-4" />
                  Create Course
                </Button>
              </Link>
            </motion.div>
          )
        }
      />

      {user?.role !== 'super_admin' && (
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
      )}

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
                <Link to="/super-admin/courses/new">
                  <Button>
                    <Plus className="h-4 w-4" />
                    Create Course
                  </Button>
                </Link>
              )
            )
          }
        />
      ) : (
        <motion.div layout={!reduced} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          <AnimatePresence mode="popLayout">
            {filteredCourses.map((course, idx) => {
              const displayTitle = course.title || course.module_names;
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

                  <div className="border-t border-[#EDF1FE] p-3.5 space-y-2 bg-[#F8FAFF]/80">
                    <Link to={`${courseBasePath}/${course.id}`} className="block">
                      <Button size="sm" variant="primary" className="w-full justify-between px-3.5">
                        <span className="inline-flex items-center gap-1.5">
                          <Layers className="h-3.5 w-3.5" />
                          Curriculum & Daily Plan
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                      </Button>
                    </Link>
                    {canCreateCourse && (
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openEditCourse(course)}
                          title={`Edit ${displayTitle}`}
                          className="w-full"
                        >
                          <Edit3 className="h-3.5 w-3.5 text-[#2638A8]" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setDeleteTarget(course)}
                          title={`Delete ${displayTitle}`}
                          className="w-full border-rose-200 text-rose-600 hover:bg-rose-50 hover:border-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </Button>
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </motion.div>
      )}

      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit Course"
        subtitle={editTarget?.course_code ? `Course Code: ${editTarget.course_code}` : 'Update course details'}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleUpdateCourse} className="space-y-4">
          <Input
            label="Course Title"
            value={editForm.title}
            onChange={(e) => setEditForm((prev) => ({ ...prev, title: e.target.value }))}
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Category"
              value={editForm.category_id}
              onChange={(e) => setEditForm((prev) => ({ ...prev, category_id: e.target.value }))}
              required
            >
              <option value="">Select Category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
            <Select
              label="Status"
              value={editForm.status}
              onChange={(e) => setEditForm((prev) => ({ ...prev, status: e.target.value }))}
              required
            >
              <option value="published">Published</option>
              <option value="draft">Draft</option>
              <option value="archived">Archived</option>
            </Select>
          </div>
          <Textarea
            label="Course Description"
            rows={3}
            value={editForm.description}
            onChange={(e) => setEditForm((prev) => ({ ...prev, description: e.target.value }))}
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <Input
              label="Total Course Days"
              type="number"
              min="1"
              value={editForm.total_days}
              onChange={(e) => setEditForm((prev) => ({ ...prev, total_days: e.target.value }))}
            />
            <div>
              <label className="block text-xs font-medium text-[#171A35] mb-1">
                Course Thumbnail (Optional)
              </label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setEditForm((prev) => ({ ...prev, thumbnail: e.target.files?.[0] || null }))}
                className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2638A8]"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDeleteCourse}
        loading={saving}
        title="Delete Course"
        message={`Are you sure you want to delete "${deleteTarget?.title || deleteTarget?.module_names}"?`}
      />
    </div>
  );
}
