import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Edit3, Layers, Plus, Search, Trash2, UserPlus } from 'lucide-react';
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
import { formatCurrency, getApiErrorMessage } from '../../utils/formatters';

export function CourseManagementPage() {
  const { user } = useAuth();
  const [courses, setCourses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [instructors, setInstructors] = useState([]);
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [courseModal, setCourseModal] = useState(false);
  const [editingCourse, setEditingCourse] = useState(null);
  const [enrollModal, setEnrollModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [enrollStudentId, setEnrollStudentId] = useState('');
  const [saving, setSaving] = useState(false);

  const defaultForm = {
    title: '',
    description: '',
    prerequisites: '',
    syllabus: '',
    category_id: '',
    trainer_ids: [],
    duration: '20 Hours',
    price: '0',
    skill_level: 'intermediate',
    status: 'published',
    is_public: user?.role === 'super_admin',
    requires_approval: true,
    thumbnail: null,
  };
  const [form, setForm] = useState(defaultForm);

  const canCreateCourse = user?.role === 'super_admin' || user?.role === 'vendor';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const requests = [api.get('/courses'), api.get('/categories'), api.get('/instructors')];
      if (user?.role === 'vendor') {
        requests.push(api.get('/vendor/users', { params: { role: 'student' } }));
      }
      const results = await Promise.all(requests);
      setCourses(results[0].data.courses || []);
      const cats = results[1].data.categories || [];
      setCategories(cats);
      setInstructors(results[2].data.instructors || []);
      if (results[3]) setStudents(results[3].data.users || []);
      setForm((p) => (!p.category_id && cats.length > 0 ? { ...p, category_id: String(cats[0].id) } : p));
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [user?.role]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return courses.filter((c) => {
      if (categoryFilter && String(c.category_id) !== String(categoryFilter)) return false;
      if (statusFilter && c.status !== statusFilter) return false;
      if (q && !`${c.title} ${c.description} ${c.instructor?.name || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [courses, search, categoryFilter, statusFilter]);

  const openCreateModal = () => {
    setEditingCourse(null);
    setForm({ ...defaultForm, category_id: categories[0]?.id ? String(categories[0].id) : '' });
    setCourseModal(true);
  };

  const openEditModal = (course) => {
    setEditingCourse(course);
    setForm({
      title: course.title || '',
      description: course.description || '',
      prerequisites: course.prerequisites || '',
      syllabus: course.syllabus || '',
      category_id: String(course.category_id || ''),
      trainer_ids: (course.trainers || []).map((t) => String(t.id)),
      duration: course.duration || '20 Hours',
      price: String(course.price ?? 0),
      skill_level: course.skill_level || 'intermediate',
      status: course.status || 'published',
      is_public: Boolean(course.is_public),
      requires_approval: course.requires_approval !== false,
      thumbnail: null,
    });
    setCourseModal(true);
  };

  const saveCourse = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('title', form.title);
      fd.append('description', form.description);
      if (form.prerequisites) fd.append('prerequisites', form.prerequisites);
      if (form.syllabus) fd.append('syllabus', form.syllabus);
      fd.append('category_id', form.category_id);
      if (form.trainer_ids[0]) fd.append('instructor_id', form.trainer_ids[0]);
      form.trainer_ids.forEach((tid, idx) => fd.append(`trainer_ids[${idx}]`, tid));
      fd.append('duration', form.duration);
      fd.append('price', form.price);
      fd.append('skill_level', form.skill_level);
      fd.append('status', form.status);
      if (user?.role === 'super_admin') fd.append('is_public', form.is_public ? '1' : '0');
      fd.append('requires_approval', form.requires_approval ? '1' : '0');
      if (form.thumbnail) fd.append('thumbnail', form.thumbnail);

      if (editingCourse) {
        await api.post(`/courses/${editingCourse.id}`, fd);
        toast.success('Course updated.');
      } else {
        await api.post('/courses', fd);
        toast.success('Course created! Open Curriculum to add modules and structured lessons.');
      }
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

  const submitVendorEnrollment = async (e) => {
    e.preventDefault();
    if (!enrollModal || !enrollStudentId) return;
    setSaving(true);
    try {
      await api.post('/vendor/enrollments', {
        course_id: enrollModal.id,
        user_id: Number(enrollStudentId),
      });
      toast.success('Student enrolled in course.');
      setEnrollModal(null);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const basePath =
    user?.role === 'super_admin'
      ? '/super-admin/courses'
      : user?.role === 'vendor'
      ? '/vendor/courses'
      : '/trainer/courses';

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Course Management' }]}
        title="Course Management"
        subtitle="Create structured courses with notes, protected documents, multi-trainer assignments, and cohorts."
        actions={
          canCreateCourse && (
            <Button onClick={openCreateModal}>
              <Plus className="h-4 w-4" />
              Create Course
            </Button>
          )
        }
      />

      <Card className="p-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <Input placeholder="Search courses..." icon={Search} value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="">All Categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
          </Select>
        </div>
      </Card>

      {filteredCourses.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No courses found"
          description="Create a course or adjust your filters."
          action={canCreateCourse && <Button onClick={openCreateModal}><Plus className="h-4 w-4" />Create Course</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredCourses.map((course) => (
            <Card key={course.id} hover className="overflow-hidden flex flex-col justify-between">
              <div>
                <div className="h-36 bg-gradient-to-br from-[#11156B] via-[#2638A8] to-[#4F6BED] p-4 flex flex-col justify-between text-white relative">
                  {course.thumbnail_url && (
                    <img src={course.thumbnail_url} alt={course.title} className="absolute inset-0 h-full w-full object-cover opacity-25" />
                  )}
                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <Badge tone="blue">{course.category?.name}</Badge>
                    <Badge status={course.status}>{course.status}</Badge>
                  </div>
                  <h3 className="relative z-10 font-display text-base font-extrabold line-clamp-2">{course.title}</h3>
                </div>
                <div className="p-4 space-y-2.5 text-xs">
                  <p className="text-slate-600 line-clamp-2">{course.description}</p>
                  <div className="flex items-center justify-between text-slate-500">
                    <span>{course.modules_count || 0} modules · {course.lessons_count || 0} lessons</span>
                    <span className="font-bold text-[#11156B]">{Number(course.price) > 0 ? formatCurrency(course.price) : 'Free'}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">
                    Faculty: {course.trainers?.map((t) => t.name).join(', ') || course.instructor?.name}
                  </p>
                </div>
              </div>
              <div className="border-t border-[#EDF1FE] p-3.5 flex flex-wrap items-center gap-2 bg-[#F8FAFF]">
                <Link to={`${basePath}/${course.id}`} className="flex-1">
                  <Button size="sm" variant="primary" className="w-full">
                    <Layers className="h-3.5 w-3.5" />
                    Curriculum
                  </Button>
                </Link>
                <Button size="sm" variant="outline" onClick={() => openEditModal(course)}>
                  <Edit3 className="h-3.5 w-3.5" />
                </Button>
                {user?.role === 'vendor' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEnrollModal(course);
                      setEnrollStudentId(students[0]?.id ? String(students[0].id) : '');
                    }}
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                  </Button>
                )}
                {canCreateCourse && (
                  <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(course)}>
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
        title={editingCourse ? 'Edit Course' : 'Create New Course'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={saveCourse} className="space-y-3.5">
          <Input label="Course Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <Textarea label="Description" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select label="Category" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} required>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Select label="Difficulty Level" value={form.skill_level} onChange={(e) => setForm({ ...form, skill_level: e.target.value })}>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </Select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input label="Duration" value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })} required />
            <Input label="Fee (INR)" type="number" min="0" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required />
            <Select label="Status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="published">Published</option>
              <option value="draft">Draft</option>
              <option value="archived">Archived</option>
            </Select>
          </div>
          <Input label="Prerequisites (Optional)" value={form.prerequisites} onChange={(e) => setForm({ ...form, prerequisites: e.target.value })} />
          <div>
            <label className="block text-xs font-semibold text-[#171A35] mb-1">Assign Course Trainers (Multi-select)</label>
            <div className="max-h-28 overflow-y-auto rounded-xl border border-[#d8dff8] p-2.5 space-y-1 bg-[#F8FAFF]">
              {instructors.map((inst) => (
                <label key={inst.id} className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.trainer_ids.includes(String(inst.id))}
                    onChange={(e) => {
                      const id = String(inst.id);
                      setForm((p) => ({
                        ...p,
                        trainer_ids: e.target.checked
                          ? [...p.trainer_ids, id]
                          : p.trainer_ids.filter((x) => x !== id),
                      }));
                    }}
                  />
                  <span className="font-medium text-[#11156B]">{inst.name}</span>
                  <span className="text-slate-400">({inst.expertise || inst.email})</span>
                </label>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#171A35] mb-1">Course Banner Image</label>
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setForm({ ...form, thumbnail: e.target.files?.[0] || null })} className="text-xs" />
          </div>
          <div className="flex flex-wrap gap-4 text-xs">
            {user?.role === 'super_admin' && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={form.is_public} onChange={(e) => setForm({ ...form, is_public: e.target.checked })} />
                <span>Publish to Global Shared Catalog</span>
              </label>
            )}
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.requires_approval} onChange={(e) => setForm({ ...form, requires_approval: e.target.checked })} />
              <span>Require Admin Enrollment Approval</span>
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCourseModal(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editingCourse ? 'Update Course' : 'Create Course'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(enrollModal)} onClose={() => setEnrollModal(null)} title="Enroll Company Student" subtitle={enrollModal?.title}>
        <form onSubmit={submitVendorEnrollment} className="space-y-4">
          <Select label="Select Student" value={enrollStudentId} onChange={(e) => setEnrollStudentId(e.target.value)} required>
            {students.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.email})</option>)}
          </Select>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEnrollModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Enroll Student</Button>
          </div>
        </form>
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
