import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Layers, Plus, Trash2, UserPlus, Video } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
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

  const [courseModal, setCourseModal] = useState(false);
  const [enrollModal, setEnrollModal] = useState(null);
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
      if (results[3]) {
        setStudents(results[3].data.users || []);
      }
      if (!form.category_id && cats.length > 0) {
        setForm((p) => ({ ...p, category_id: String(cats[0].id) }));
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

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
      toast.success('Course created! Open it to add modules and lessons.');
      setCourseModal(false);
      setForm((p) => ({ ...p, title: '', description: '', thumbnail: null }));
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const deleteCourse = async (id) => {
    try {
      await api.delete(`/courses/${id}`);
      toast.success('Course deleted.');
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#11156B]">Course Management</h1>
          <p className="text-sm text-[#5c638a]">
            Create structured courses, upload video/PDF modules, and manage learner enrollments.
          </p>
        </div>
        <Button onClick={() => setCourseModal(true)}>
          <Plus className="h-4 w-4" />
          Create Course
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {courses.map((course) => (
          <Card key={course.id} hover className="overflow-hidden flex flex-col justify-between">
            <div>
              <div className="h-36 w-full pcs-gradient-primary relative flex items-end p-4 text-white overflow-hidden">
                {course.thumbnail_url && (
                  <img
                    src={course.thumbnail_url}
                    alt={course.title}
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
                <p className="text-xs text-[#5c638a] line-clamp-2">{course.description}</p>
                <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-[#424869]">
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
                <p className="text-[11px] text-[#5c638a]">
                  Owner: <span className="font-semibold text-[#171A35]">{course.company?.company_name}</span> ·
                  Instructor: <span className="font-semibold text-[#171A35]">{course.instructor?.name}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[#EDF1FE] px-5 py-3.5 bg-[#F5F7FF]/60">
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
                >
                  <UserPlus className="h-3.5 w-3.5" />
                </Button>
              )}
              {(user?.role === 'super_admin' || user?.role === 'vendor') && (
                <button
                  type="button"
                  onClick={() => deleteCourse(course.id)}
                  className="rounded-lg p-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
                  title="Delete course"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </Card>
        ))}
      </div>

      {/* Create Course Modal */}
      <Modal open={courseModal} onClose={() => setCourseModal(false)} title="Create New Course">
        <form onSubmit={createCourse} className="space-y-3.5">
          <Input label="Course Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <Textarea label="Description" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Select label="Category" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} required>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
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
              className="w-full text-xs text-[#5c638a]"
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
    </div>
  );
}
