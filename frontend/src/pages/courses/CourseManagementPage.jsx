import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Edit3, Layers, Plus, Search, Trash2 } from 'lucide-react';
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

export function CourseManagementPage() {
  const { user } = useAuth();
  const [courses, setCourses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [instructors, setInstructors] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [courseModal, setCourseModal] = useState(false);
  const [editingCourse, setEditingCourse] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [saving, setSaving] = useState(false);

  const emptyDay = (dayNum = 1) => ({
    day_number: String(dayNum),
    topic: '',
    subtopics_text: '',
    learning_objectives: '',
    duration_minutes: '60',
    notes_content: '',
    expected_completion: '100% topic review & practice',
  });

  const defaultForm = {
    title: '',
    course_code: '',
    description: '',
    prerequisites: '',
    syllabus: '',
    category_id: '',
    trainer_ids: [],
    offered_company_ids: [],
    duration: '4 Weeks',
    total_days: '20',
    total_hours: '40',
    price: '0',
    skill_level: 'intermediate',
    status: 'published',
    is_public: user?.role === 'super_admin',
    requires_approval: true,
    feedback_enabled: true,
    certificate_enabled: true,
    thumbnail: null,
    daily_plan: [emptyDay(1)],
  };
  const [form, setForm] = useState(defaultForm);

  const canCreateCourse = user?.role === 'super_admin';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const requests = [api.get('/courses'), api.get('/categories'), api.get('/instructors')];
      if (user?.role === 'super_admin') {
        requests.push(api.get('/super-admin/companies'));
      }
      const results = await Promise.all(requests);
      setCourses(results[0].data.courses || []);
      const cats = results[1].data.categories || [];
      setCategories(cats);
      setInstructors(results[2].data.instructors || []);
      if (results[3]) {
        setCompanies((results[3].data.companies || []).filter((c) => c.company_type === 'vendor'));
      }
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
      if (q && !`${c.title} ${c.course_code || ''} ${c.description} ${c.instructor?.name || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [courses, search, categoryFilter, statusFilter]);

  const openCreateModal = () => {
    setEditingCourse(null);
    setForm({ ...defaultForm, category_id: categories[0]?.id ? String(categories[0].id) : '', daily_plan: [emptyDay(1)] });
    setCourseModal(true);
  };

  const openEditModal = (course) => {
    setEditingCourse(course);
    setForm({
      title: course.title || '',
      course_code: course.course_code || '',
      description: course.description || '',
      prerequisites: course.prerequisites || '',
      syllabus: course.syllabus || '',
      category_id: String(course.category_id || ''),
      trainer_ids: (course.trainers || []).map((t) => String(t.id)),
      offered_company_ids: [],
      duration: course.duration || '20 Hours',
      total_days: course.total_days ? String(course.total_days) : '',
      total_hours: course.total_hours ? String(course.total_hours) : '',
      price: String(course.price ?? 0),
      skill_level: course.skill_level || 'intermediate',
      status: course.status || 'published',
      is_public: Boolean(course.is_public),
      requires_approval: course.requires_approval !== false,
      feedback_enabled: course.feedback_enabled !== false,
      certificate_enabled: course.certificate_enabled !== false,
      thumbnail: null,
      daily_plan: [],
    });
    setCourseModal(true);
  };

  const addDayRow = () => {
    setForm((p) => ({
      ...p,
      daily_plan: [...p.daily_plan, emptyDay(p.daily_plan.length + 1)],
    }));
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

  const saveCourse = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('title', form.title);
      if (form.course_code) fd.append('course_code', form.course_code);
      fd.append('description', form.description);
      if (form.prerequisites) fd.append('prerequisites', form.prerequisites);
      if (form.syllabus) fd.append('syllabus', form.syllabus);
      fd.append('category_id', form.category_id);
      if (form.trainer_ids[0]) fd.append('instructor_id', form.trainer_ids[0]);
      form.trainer_ids.forEach((tid, idx) => fd.append(`trainer_ids[${idx}]`, tid));
      form.offered_company_ids.forEach((cid, idx) => fd.append(`offered_company_ids[${idx}]`, cid));
      fd.append('duration', form.duration);
      if (form.total_days) fd.append('total_days', form.total_days);
      if (form.total_hours) fd.append('total_hours', form.total_hours);
      fd.append('price', form.price || '0');
      fd.append('skill_level', form.skill_level);
      fd.append('status', form.status);
      if (user?.role === 'super_admin') fd.append('is_public', form.is_public ? '1' : '0');
      fd.append('requires_approval', form.requires_approval ? '1' : '0');
      fd.append('feedback_enabled', form.feedback_enabled ? '1' : '0');
      fd.append('certificate_enabled', form.certificate_enabled ? '1' : '0');
      if (form.thumbnail) fd.append('thumbnail', form.thumbnail);

      const validDays = form.daily_plan.filter((d) => d.topic.trim() !== '');
      validDays.forEach((d, idx) => {
        fd.append(`daily_plan[${idx}][day_number]`, d.day_number || String(idx + 1));
        fd.append(`daily_plan[${idx}][topic]`, d.topic.trim());
        fd.append(`daily_plan[${idx}][subtopics_text]`, d.subtopics_text || '');
        fd.append(`daily_plan[${idx}][learning_objectives]`, d.learning_objectives || '');
        fd.append(`daily_plan[${idx}][duration_minutes]`, d.duration_minutes || '60');
        fd.append(`daily_plan[${idx}][notes_content]`, d.notes_content || '');
        fd.append(`daily_plan[${idx}][expected_completion]`, d.expected_completion || '');
      });

      if (editingCourse) {
        await api.post(`/courses/${editingCourse.id}`, fd);
        toast.success('Course updated.');
      } else {
        await api.post('/courses', fd);
        toast.success('Course created with curriculum and eligible trainers.');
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
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: canCreateCourse ? 'Course Management' : 'Course Catalog' }]}
        title={canCreateCourse ? 'Course & Curriculum Management' : user?.role === 'vendor' ? 'Platform Course Catalog' : 'Assigned Courses & Curriculum'}
        subtitle={
          canCreateCourse
            ? 'Define full course curriculum, daily lesson plans, eligible trainer mappings, and certificate/feedback rules.'
            : 'Explore courses managed by PCS Super Admin, review daily lesson plans, and request trainers or batches.'
        }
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
          <Input placeholder="Search courses or codes..." icon={Search} value={search} onChange={(e) => setSearch(e.target.value)} />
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
          description="Create a course with topics, daily lesson plan, and qualified trainers."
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
                  <div className="relative z-10">
                    {course.course_code && <p className="text-[10px] font-mono opacity-80">{course.course_code}</p>}
                    <h3 className="font-display text-base font-extrabold line-clamp-2">{course.title}</h3>
                  </div>
                </div>
                <div className="p-4 space-y-2 text-xs">
                  <p className="text-slate-600 line-clamp-2">{course.description}</p>
                  <div className="flex items-center justify-between text-slate-500">
                    <span>{course.modules_count || 0} modules · {course.lessons_count || 0} lessons</span>
                    <span className="font-semibold text-[#11156B]">
                      {course.duration}{course.total_days ? ` · ${course.total_days}d` : ''}{course.total_hours ? `/${course.total_hours}h` : ''}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">
                    Eligible Trainers: {course.trainers?.map((t) => t.name).join(', ') || course.instructor?.name || 'None mapped'}
                  </p>
                </div>
              </div>
              <div className="border-t border-[#EDF1FE] p-3.5 flex flex-wrap items-center gap-2 bg-[#F8FAFF]">
                <Link to={`${basePath}/${course.id}`} className="flex-1">
                  <Button size="sm" variant="primary" className="w-full">
                    <Layers className="h-3.5 w-3.5" />
                    Curriculum & Daily Plan
                  </Button>
                </Link>
                {canCreateCourse && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => openEditModal(course)}>
                      <Edit3 className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(course)}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                    </Button>
                  </>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={courseModal}
        onClose={() => setCourseModal(false)}
        title={editingCourse ? 'Edit Course & Eligible Trainers' : 'Create Course & Daily Lesson Plan'}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={saveCourse} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <Input label="Course Name" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
            </div>
            <Input label="Course Code (Optional)" placeholder="CRS-2026-PY" value={form.course_code} onChange={(e) => setForm({ ...form, course_code: e.target.value })} />
          </div>

          <Textarea label="Course Description" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select label="Category" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} required>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Select label="Course Level" value={form.skill_level} onChange={(e) => setForm({ ...form, skill_level: e.target.value })}>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </Select>
            <Select label="Course Status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="published">Published</option>
              <option value="draft">Draft</option>
              <option value="archived">Archived</option>
            </Select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input label="Duration Label" placeholder="e.g. 4 Weeks" value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })} required />
            <Input label="Total Course Days" type="number" min="1" value={form.total_days} onChange={(e) => setForm({ ...form, total_days: e.target.value })} />
            <Input label="Total Hours" type="number" min="1" value={form.total_hours} onChange={(e) => setForm({ ...form, total_hours: e.target.value })} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#171A35] mb-1">Eligible Trainers (Only selected appear during allocation)</label>
              <div className="max-h-32 overflow-y-auto rounded-xl border border-[#d8dff8] p-2.5 space-y-1 bg-[#F8FAFF]">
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
                    <span className="text-slate-400">({inst.user_code})</span>
                  </label>
                ))}
              </div>
            </div>

            {user?.role === 'super_admin' && companies.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-[#171A35] mb-1">Offer Course to Companies (Optional)</label>
                <div className="max-h-32 overflow-y-auto rounded-xl border border-[#d8dff8] p-2.5 space-y-1 bg-[#F8FAFF]">
                  {companies.map((comp) => (
                    <label key={comp.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.offered_company_ids.includes(String(comp.id))}
                        onChange={(e) => {
                          const id = String(comp.id);
                          setForm((p) => ({
                            ...p,
                            offered_company_ids: e.target.checked
                              ? [...p.offered_company_ids, id]
                              : p.offered_company_ids.filter((x) => x !== id),
                          }));
                        }}
                      />
                      <span className="font-medium text-[#11156B]">{comp.company_name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Daily Lesson Plan Builder */}
          <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-[#11156B]">Daily Lesson Plan ({editingCourse ? 'Add More Days' : 'Day-by-Day Curriculum'})</p>
                <p className="text-[11px] text-slate-500">Define Day Number, Topic, Subtopics, Objectives, Duration, and Notes.</p>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={addDayRow}>
                <Plus className="h-3.5 w-3.5" /> Add Day Topic
              </Button>
            </div>

            {form.daily_plan.map((day, idx) => (
              <div key={idx} className="rounded-xl border border-[#E2E7FB] bg-white p-3 space-y-2">
                <div className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-3 sm:col-span-2">
                    <Input label="Day #" type="number" min="1" value={day.day_number} onChange={(e) => updateDayRow(idx, 'day_number', e.target.value)} />
                  </div>
                  <div className="col-span-9 sm:col-span-7">
                    <Input label="Topic" placeholder="e.g. Python Introduction" value={day.topic} onChange={(e) => updateDayRow(idx, 'topic', e.target.value)} />
                  </div>
                  <div className="col-span-9 sm:col-span-2">
                    <Input label="Mins" type="number" min="10" value={day.duration_minutes} onChange={(e) => updateDayRow(idx, 'duration_minutes', e.target.value)} />
                  </div>
                  <div className="col-span-3 sm:col-span-1 flex justify-end pt-4">
                    <button type="button" onClick={() => removeDayRow(idx)} className="text-rose-500 hover:text-rose-700 text-xs font-bold cursor-pointer">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input label="Subtopics (comma-separated)" placeholder="Syntax, Setup, REPL" value={day.subtopics_text} onChange={(e) => updateDayRow(idx, 'subtopics_text', e.target.value)} />
                  <Input label="Learning Objectives" placeholder="Understand Python runtime basics" value={day.learning_objectives} onChange={(e) => updateDayRow(idx, 'learning_objectives', e.target.value)} />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input label="Notes / Resources Summary" value={day.notes_content} onChange={(e) => updateDayRow(idx, 'notes_content', e.target.value)} />
                  <Input label="Expected Completion" value={day.expected_completion} onChange={(e) => updateDayRow(idx, 'expected_completion', e.target.value)} />
                </div>
              </div>
            ))}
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
            <Button type="submit" loading={saving}>{editingCourse ? 'Update Course' : 'Create Course'}</Button>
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
