import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Layers, Plus, Search, Trash2, UserPlus, Video } from 'lucide-react';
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
  const [enrollModal, setEnrollModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [enrollStudentId, setEnrollStudentId] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    title: '',
    description: '',
    category_id: '',
    instructor_id: '',
    duration: '20 Hours',
    price: '0',
    skill_level: 'intermediate',
    status: 'published',
    is_public: user?.role === 'super_admin',
    thumbnail: null,
  });

  const loadData = async () => {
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
  };

  useEffect(() => {
    let active = true;
    const requests = [api.get('/courses'), api.get('/categories'), api.get('/instructors')];
    if (user?.role === 'vendor') {
      requests.push(api.get('/vendor/users', { params: { role: 'student' } }));
    }
    Promise.all(requests)
      .then((results) => {
        if (!active) return;
        setCourses(results[0].data.courses || []);
        const cats = results[1].data.categories || [];
        setCategories(cats);
        setInstructors(results[2].data.instructors || []);
        if (results[3]) setStudents(results[3].data.users || []);
        setForm((p) => (!p.category_id && cats.length > 0 ? { ...p, category_id: String(cats[0].id) } : p));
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
  }, [user?.role]);

  const filteredCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return courses.filter((c) => {
      if (categoryFilter && String(c.category_id) !== String(categoryFilter)) return false;
      if (statusFilter && c.status !== statusFilter) return false;
      if (q && !`${c.title} ${c.description} ${c.instructor?.name || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [courses, search, categoryFilter, statusFilter]);

  const createCourse = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('title', form.title);
      fd.append('description', form.description);
      fd.append('category_id', form.category_id);
      if (form.instructor_id) fd.append('instructor_id', form.instructor_id);
      fd.append('duration', form.duration);
      fd.append('price', form.price);
      fd.append('skill_level', form.skill_level);
      fd.append('status', form.status);
      fd.append('is_public', form.is_public ? '1' : '0');
      if (form.thumbnail) fd.append('thumbnail', form.thumbnail);

      await api.post('/courses', fd);
      toast.success('Course created! Open Curriculum to add modules and lessons.');
      setCourseModal(false);
      setForm((p) => ({ ...p, title: '', description: '', thumbnail: null }));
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
        subtitle="Create structured courses, upload video/PDF modules, and manage learner enrollments."
        actions={
          <Button onClick={() => setCourseModal(true)}>
            <Plus className="h-4 w-4" />
            Create Course
          </Button>
        }
      />

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Input
            icon={Search}
            placeholder="Search courses by title or instructor..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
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
          title={courses.length === 0 ? 'No courses created yet' : 'No matching courses'}
          description="Click Create Course to build your first curriculum with modules, lessons, and assessments."
          action={
            <Button onClick={() => setCourseModal(true)}>
              <Plus className="h-4 w-4" /> Create First Course
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredCourses.map((course) => (
            <Card key={course.id} hover className="overflow-hidden flex flex-col justify-between">
              <div>
                <div className="h-36 w-full bg-gradient-to-br from-[#11156B] to-[#2638A8] relative flex items-end p-4 text-white overflow-hidden">
                  {course.thumbnail_url && (
                    <img
                      src={course.thumbnail_url}
                      alt={course.title}
                      loading="lazy"
                      className="absolute inset-0 h-full w-full object-cover opacity-35"
                    />
                  )}
                  <div className="relative z-10 flex w-full items-center justify-between">
                    <Badge tone="navy">{course.category?.name || 'Course'}</Badge>
                    <Badge status={course.status}>{course.status}</Badge>
                  </div>
                </div>
                <div className="p-5 space-y-2.5">
                  <h3 className="font-display text-base font-extrabold text-[#11156B] line-clamp-2">
                    {course.title}
                  </h3>
                  <p className="text-xs text-slate-600 line-clamp-2">{course.description}</p>
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Layers className="h-3.5 w-3.5 text-[#4F6BED]" />
                      {course.modules_count} modules
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Video className="h-3.5 w-3.5 text-[#4F6BED]" />
                      {course.lessons_count} lessons
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#11156B]">
                      {Number(course.price) > 0 ? formatCurrency(course.price) : 'Free / Cohort'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Owner: <span className="font-semibold text-[#171A35]">{course.company?.company_name}</span> ·
                    Instructor: <span className="font-semibold text-[#171A35]">{course.instructor?.name}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-[#EDF1FE] px-5 py-3.5 bg-[#F8FAFF]">
                <Link to={`${basePath}/${course.id}`} className="flex-1">
                  <Button size="sm" variant="secondary" className="w-full">
                    <BookOpen className="h-3.5 w-3.5" />
                    Curriculum & Lessons
                  </Button>
                </Link>
                {user?.role === 'vendor' && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setEnrollModal(course);
                      setEnrollStudentId(students[0]?.id ? String(students[0].id) : '');
                    }}
                    title="Enroll company student"
                    aria-label="Enroll student"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                  </Button>
                )}
                {(user?.role === 'super_admin' || user?.role === 'vendor') && (
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(course)}
                    className="rounded-lg p-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
                    title="Delete course"
                    aria-label={`Delete ${course.title}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create Course Modal */}
      <Modal open={courseModal} onClose={() => setCourseModal(false)} title="Create New Course">
        <form onSubmit={createCourse} className="space-y-3.5">
          <Input label="Course Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <Textarea label="Description" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Select label="Category" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} required>
              {categories.length === 0 && <option value="">Create a category in Settings first</option>}
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Select label="Skill Level" value={form.skill_level} onChange={(e) => setForm({ ...form, skill_level: e.target.value })}>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Duration" placeholder="e.g. 24 Hours" value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })} required />
            <Input label="Price (INR)" type="number" min="0" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required />
          </div>
          {instructors.length > 0 && user?.role !== 'trainer' && (
            <Select label="Assign Instructor" value={form.instructor_id} onChange={(e) => setForm({ ...form, instructor_id: e.target.value })}>
              <option value="">Default (Current User)</option>
              {instructors.map((inst) => (
                <option key={inst.id} value={inst.id}>{inst.name} ({inst.email})</option>
              ))}
            </Select>
          )}
          <div>
            <label className="block text-sm font-medium text-[#171A35] mb-1">Course Thumbnail (Optional)</label>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => setForm({ ...form, thumbnail: e.target.files?.[0] || null })}
              className="w-full text-xs text-slate-500"
            />
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={form.is_public} onChange={(e) => setForm({ ...form, is_public: e.target.checked })} />
            <span>Visible in public student catalog</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCourseModal(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Create Course</Button>
          </div>
        </form>
      </Modal>

      {/* Vendor Enroll Student Modal */}
      <Modal
        open={Boolean(enrollModal)}
        onClose={() => setEnrollModal(null)}
        title="Enroll Company Student"
        subtitle={enrollModal?.title}
      >
        <form onSubmit={submitVendorEnrollment} className="space-y-4">
          <Select label="Select Company Student" value={enrollStudentId} onChange={(e) => setEnrollStudentId(e.target.value)} required>
            <option value="">Choose student...</option>
            {students.map((s) => (
              <option key={s.id} value={s.id}>{s.name} ({s.email})</option>
            ))}
          </Select>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEnrollModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Enroll Student</Button>
          </div>
        </form>
      </Modal>

      {/* Confirm Course Delete */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDeleteCourse}
        title="Delete Course"
        message={`Are you sure you want to delete "${deleteTarget?.title}"? All modules and lessons inside this course will be removed.`}
        confirmLabel="Delete Course"
        loading={saving}
      />
    </div>
  );
}
