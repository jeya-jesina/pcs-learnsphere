import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Calendar, Edit3, Eye, Layers, Plus, Trash2, UserPlus, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { extractUniqueOptions, matchesSearch } from '../../utils/filters';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';
import { getActiveTimezone, getTimezoneOptions, resolveUserTimezone } from '../../utils/timezone';

const WEEK_DAYS = [
  { value: 'Mon', label: 'Monday (Mon)' },
  { value: 'Tue', label: 'Tuesday (Tue)' },
  { value: 'Wed', label: 'Wednesday (Wed)' },
  { value: 'Thu', label: 'Thursday (Thu)' },
  { value: 'Fri', label: 'Friday (Fri)' },
  { value: 'Sat', label: 'Saturday (Sat)' },
  { value: 'Sun', label: 'Sunday (Sun)' },
];

const getDefaultCategoryId = (groups) => {
  const defaultCat = groups.find((g) => (g.courses || []).length > 0) || groups[0];
  return defaultCat ? String(defaultCat.id) : '';
};

const buildDefaultForm = (categoryId = '', defaultTimezone = getActiveTimezone()) => ({
  category_id: categoryId,
  name: '',
  start_date: new Date().toISOString().slice(0, 10),
  end_date: '',
  class_days: ['Mon', 'Wed', 'Fri'],
  start_time: '10:00',
  end_time: '11:30',
  timezone: defaultTimezone,
  platform: 'google_meet',
  meeting_url: '',
  max_capacity: '50',
  status: 'active',
  trainer_ids: [],
  student_ids: [],
});

export function BatchesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'super_admin';
  const basePath =
    user?.role === 'super_admin'
      ? '/super-admin'
      : user?.role === 'vendor'
      ? '/vendor'
      : user?.role === 'trainer'
      ? '/trainer'
      : '/student';

  const [batches, setBatches] = useState([]);
  const [categoryGroups, setCategoryGroups] = useState([]);
  const [eligibleTrainers, setEligibleTrainers] = useState([]);
  const [eligibleStudents, setEligibleStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingBatch, setEditingBatch] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState(() => buildDefaultForm());

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [batchRes, courseRes] = await Promise.all([
        api.get('/batches'),
        api.get('/courses', { params: user?.role === 'vendor' ? { catalog: 1 } : {} }),
      ]);
      setBatches(batchRes.data.batches || []);
      const groups = courseRes.data.category_groups || [];
      setCategoryGroups(groups);
      setForm((p) => {
        if (p.category_id && groups.some((g) => String(g.id) === String(p.category_id))) {
          return p;
        }
        const defaultCat = groups.find((g) => (g.courses || []).length > 0) || groups[0];
        if (!defaultCat) return p;
        return {
          ...p,
          category_id: String(defaultCat.id),
        };
      });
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

  useEffect(() => {
    if (!isAdmin || (!form.category_id && !editingBatch?.course_id)) {
      setEligibleTrainers([]);
      setEligibleStudents([]);
      return;
    }
    const scheduleParams = {
      category_id: form.category_id || undefined,
      course_id: !form.category_id && editingBatch?.course_id ? editingBatch.course_id : undefined,
      exclude_batch_id: editingBatch?.id || undefined,
      start_date: form.start_date || undefined,
      end_date: form.end_date || undefined,
      class_days: (form.class_days || []).join(',') || undefined,
      start_time: form.start_time || undefined,
      end_time: form.end_time || undefined,
      timezone: form.timezone || undefined,
    };
    Promise.all([
      api.get('/instructors', { params: scheduleParams }),
      api.get('/batches/eligible-students', { params: scheduleParams }),
    ])
      .then(([instRes, studRes]) => {
        setEligibleTrainers(instRes.data.instructors || []);
        setEligibleStudents(studRes.data.students || []);
      })
      .catch(() => {
        setEligibleTrainers([]);
        setEligibleStudents([]);
      });
  }, [
    form.category_id,
    form.start_date,
    form.end_date,
    form.class_days,
    form.start_time,
    form.end_time,
    form.timezone,
    editingBatch?.id,
    editingBatch?.course_id,
    isAdmin,
  ]);

  const toggleArr = (field, val) => {
    setForm((p) => ({
      ...p,
      [field]: p[field].includes(val) ? p[field].filter((x) => x !== val) : [...p[field], val],
    }));
  };

  const handleCategoryChange = (nextCategoryId) => {
    setForm((p) => ({
      ...p,
      category_id: nextCategoryId,
      trainer_ids: [],
      student_ids: [],
    }));
  };

  const openCreateModal = () => {
    setEditingBatch(null);
    setStudentSearch('');
    setForm(buildDefaultForm(getDefaultCategoryId(categoryGroups)));
    setCreateOpen(true);
  };

  const openEditModal = (batch) => {
    setEditingBatch(batch);
    setStudentSearch('');
    setForm({
      category_id: String(batch.course?.category_id || batch.course?.category?.id || getDefaultCategoryId(categoryGroups)),
      name: batch.name || '',
      start_date: batch.start_date ? String(batch.start_date).slice(0, 10) : new Date().toISOString().slice(0, 10),
      end_date: batch.end_date ? String(batch.end_date).slice(0, 10) : '',
      class_days: Array.isArray(batch.class_days) && batch.class_days.length > 0 ? batch.class_days : ['Mon', 'Wed', 'Fri'],
      start_time: batch.start_time ? String(batch.start_time).slice(0, 5) : '10:00',
      end_time: batch.end_time ? String(batch.end_time).slice(0, 5) : '11:30',
      timezone: batch.timezone || resolveUserTimezone(user),
      platform: batch.platform || 'google_meet',
      meeting_url: batch.meeting_url || '',
      max_capacity: String(batch.max_capacity ?? 50),
      status: batch.status || 'active',
      trainer_ids: (batch.trainers || []).map((t) => String(t.id)),
      student_ids: (batch.student_ids || []).map((id) => String(id)),
    });
    setCreateOpen(true);
  };

  const closeFormModal = () => {
    setCreateOpen(false);
    setEditingBatch(null);
    setStudentSearch('');
  };

  const handleSaveBatch = async (e) => {
    e.preventDefault();
    const selectedCategory = categoryGroups.find((g) => String(g.id) === String(form.category_id));
    if ((!editingBatch || form.category_id) && (!form.category_id || !selectedCategory || (selectedCategory.courses || []).length === 0)) {
      toast.error('Please select a category that has at least one course.');
      return;
    }
    if (!form.class_days || form.class_days.length === 0) {
      toast.error('Please select at least one class day.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...form,
        category_id: form.category_id ? Number(form.category_id) : undefined,
        end_date: form.end_date || null,
        meeting_url: form.meeting_url?.trim() || null,
        max_capacity: Number(form.max_capacity),
        trainer_ids: form.trainer_ids.map(Number),
        student_ids: form.student_ids.map(Number),
      };

      const { data } = editingBatch
        ? await api.put(`/batches/${editingBatch.id}`, payload)
        : await api.post('/batches', payload);

      toast.success(data.message);
      closeFormModal();
      setForm(buildDefaultForm(getDefaultCategoryId(categoryGroups)));
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBatch = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const { data } = await api.delete(`/batches/${deleteTarget.id}`);
      toast.success(data.message || 'Batch deleted successfully.');
      setDeleteTarget(null);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const visibleStudentsForForm = eligibleStudents.filter((s) => {
    if (user?.role === 'vendor' && Number(s.company_id) !== Number(user.company_id)) {
      return false;
    }
    const q = studentSearch.trim().toLowerCase();
    if (q && !`${s.name} ${s.user_code} ${s.company?.company_name || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const categoryOptions = useMemo(
    () =>
      extractUniqueOptions(
        batches,
        (b) => b.course?.category?.id ?? b.course?.category_id,
        (b) => b.course?.category?.name
      ),
    [batches]
  );

  const filteredBatches = useMemo(() => {
    return batches.filter((b) => {
      if (categoryFilter && String(b.course?.category?.id ?? b.course?.category_id ?? '') !== String(categoryFilter)) {
        return false;
      }
      if (typeFilter && b.batch_type !== typeFilter) return false;
      if (statusFilter && b.status !== statusFilter) return false;
      return matchesSearch(
        [
          b.name,
          b.batch_code,
          b.course?.title,
          b.course?.category?.name,
          b.owner_company?.company_name,
          b.institution?.name,
          ...(b.participating_companies || []).map((c) => c.company_name),
          ...(b.trainers || []).map((t) => t.name),
        ],
        search
      );
    });
  }, [batches, categoryFilter, typeFilter, statusFilter, search]);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: `${basePath}/dashboard` }, { label: 'Batches & Cohorts' }]}
        title="Batch Management"
        subtitle="Manage single-company and cross-company student batches with course-eligible trainers, schedules, chat, and attendance."
        actions={
          isAdmin && (
            <Button onClick={openCreateModal}>
              <Plus className="h-4 w-4" />
              Create Batch
            </Button>
          )
        }
      />

      {batches.length > 0 && (
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search batch name, code, course, trainer, or organization..."
          selects={[
            {
              key: 'category',
              value: categoryFilter,
              onChange: setCategoryFilter,
              allLabel: 'All Categories',
              options: categoryOptions,
            },
            {
              key: 'type',
              value: typeFilter,
              onChange: setTypeFilter,
              allLabel: 'All Batch Types',
              options: [
                { value: 'single_company', label: 'Single Company' },
                { value: 'cross_company', label: 'Cross-Company Cohort' },
                { value: 'institution', label: 'Institution / Internship' },
              ],
            },
            {
              key: 'status',
              value: statusFilter,
              onChange: setStatusFilter,
              allLabel: 'All Statuses',
              options: [
                { value: 'active', label: 'Active' },
                { value: 'upcoming', label: 'Upcoming' },
                { value: 'completed', label: 'Completed' },
                { value: 'cancelled', label: 'Cancelled' },
              ],
            },
          ]}
          resultCount={filteredBatches.length}
          totalCount={batches.length}
          onClear={() => {
            setSearch('');
            setCategoryFilter('');
            setTypeFilter('');
            setStatusFilter('');
          }}
        />
      )}

      {filteredBatches.length === 0 ? (
        <EmptyState
          icon={Layers}
          title={batches.length === 0 ? 'No batches found' : 'No matching batches'}
          description={
            batches.length === 0
              ? 'Create a batch to group enrolled students, assign qualified trainers, and unlock live classes and batch chat.'
              : 'Try adjusting your search or filter criteria.'
          }
          action={batches.length === 0 && isAdmin && <Button onClick={openCreateModal}><Plus className="h-4 w-4" />Create First Batch</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredBatches.map((batch) => (
            <Card key={batch.id} hover className="p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Badge tone={batch.batch_type === 'cross_company' || batch.batch_type === 'institution' ? 'navy' : 'blue'}>
                      {batch.batch_type === 'cross_company'
                        ? 'Cross-Company Cohort'
                        : batch.batch_type === 'institution'
                        ? (batch.institution?.name || 'Institution / Internship')
                        : 'Single Company'}
                    </Badge>
                    <Link to={`${basePath}/batches/${batch.id}`} className="block mt-2 font-display text-lg font-extrabold text-[#11156B] hover:text-[#2638A8] hover:underline">
                      {batch.name}
                    </Link>
                    <p className="text-xs font-mono text-[#4F6BED]">
                      {batch.batch_code} · {batch.course?.category?.name || batch.course?.title}
                    </p>
                    {(batch.batch_modules?.length > 0 || batch.course?.title) && (
                      <p
                        className="text-[11px] font-medium text-slate-600 mt-0.5 line-clamp-1"
                        title={batch.batch_modules?.length > 0 ? batch.batch_modules.map((m) => m.title).join(', ') : batch.course?.title}
                      >
                        Modules: {batch.batch_modules?.length > 0 ? batch.batch_modules.map((m) => m.title).join(', ') : batch.course?.title}
                      </p>
                    )}
                  </div>
                  <Badge status={batch.status}>{batch.status}</Badge>
                </div>

                <div className="space-y-1.5 text-xs text-slate-600">
                  <p className="flex items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5 text-[#4F6BED]" />
                    <span>{batch.participating_companies?.map((c) => c.company_name).join(', ') || batch.owner_company?.company_name}</span>
                  </p>
                  <p className="flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-[#4F6BED]" />
                    <span>{formatDate(batch.start_date)} · {batch.schedule_summary || 'Flexible'}</span>
                  </p>
                  <p className="flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-[#4F6BED]" />
                    <span>{batch.visible_students_count ?? batch.enrollments_count} / {batch.max_capacity} students · {batch.live_classes_count} sessions</span>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Trainers: <span className="font-semibold text-[#11156B]">{batch.trainers?.map((t) => t.name).join(', ') || 'Unassigned'}</span>
                  </p>
                </div>

                <ProgressBar value={batch.course_completion_percent || 0} label="Session Completion" />
              </div>

              <div className="space-y-2 border-t border-[#EDF1FE] pt-3">
                <Link to={`${basePath}/batches/${batch.id}`} className="block">
                  <Button size="sm" variant="primary" className="w-full">
                    <Eye className="h-3.5 w-3.5" /> Open Batch Details
                  </Button>
                </Link>
                {isAdmin && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openEditModal(batch)}
                      className="w-full"
                    >
                      <Edit3 className="h-3.5 w-3.5" /> Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDeleteTarget(batch)}
                      className="w-full text-rose-600 border-rose-200 hover:bg-rose-50 hover:border-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={closeFormModal}
        title={editingBatch ? `Edit Batch — ${editingBatch.batch_code}` : 'Create Training Batch'}
        subtitle={editingBatch ? 'Update batch details, schedule, trainers, or enrolled students.' : 'Supports single-company and cross-company student cohorts.'}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSaveBatch} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Batch Name" placeholder="e.g. Python Enterprise Batch A" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <Select label="Category" value={form.category_id} onChange={(e) => handleCategoryChange(e.target.value)} required>
              {categoryGroups.length === 0 && <option value="">No categories available</option>}
              {categoryGroups.map((cat) => {
                const modTotal = (cat.courses || []).reduce((s, c) => s + Number(c.modules_count || 1), 0);
                return (
                  <option key={cat.id} value={cat.id}>
                    {cat.name} ({modTotal} {modTotal === 1 ? 'Module' : 'Modules'})
                  </option>
                );
              })}
            </Select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input label="Start Date" type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} required />
            <Input label="Planned End Date" type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
            <Input label="Max Capacity" type="number" min="1" value={form.max_capacity} onChange={(e) => setForm({ ...form, max_capacity: e.target.value })} />
          </div>

          <div className={`grid grid-cols-1 ${editingBatch ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-3`}>
            <Input label="Start Time" type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} required />
            <Input label="End Time" type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} required />
            <Select label="Live Platform" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })} required>
              <option value="zoom">Zoom</option>
              <option value="google_meet">Google Meet</option>
            </Select>
            {editingBatch && (
              <Select label="Batch Status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} required>
                <option value="active">Active</option>
                <option value="upcoming">Upcoming</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </Select>
            )}
          </div>

          <Select label="Time Zone" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} required>
            {getTimezoneOptions([form.timezone]).map((tz) => (
              <option key={tz.value} value={tz.value}>{tz.label}</option>
            ))}
          </Select>

          <Input label="Class Meeting Link" placeholder="https://zoom.us/j/... or https://meet.google.com/..." value={form.meeting_url} onChange={(e) => setForm({ ...form, meeting_url: e.target.value })} required={!editingBatch} />
          <p className="text-[11px] text-slate-500 -mt-2">
            Automated scheduling ({form.timezone || getActiveTimezone()}): meeting links activate automatically 2 hours before class start time and deactivate 1 hour after class end time on each scheduled class day.
          </p>

          <div>
            <label className="block text-xs font-semibold text-[#171A35] mb-1.5">Class Days (Monday to Sunday)</label>
            <div className="flex flex-wrap gap-2">
              {WEEK_DAYS.map((day) => (
                <button
                  key={day.value}
                  type="button"
                  onClick={() => toggleArr('class_days', day.value)}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold border cursor-pointer ${
                    form.class_days.includes(day.value) ? 'bg-[#2638A8] text-white border-[#2638A8]' : 'bg-white text-slate-600 border-[#d8dff8]'
                  }`}
                >
                  {day.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#171A35] mb-1">Course-Eligible Trainers</label>
            <div className="max-h-32 overflow-y-auto rounded-xl border border-[#d8dff8] bg-[#F8FAFF] p-2.5 space-y-1">
              {eligibleTrainers.length === 0 ? (
                <p className="text-xs text-rose-600">No trainers mapped to this course yet.</p>
              ) : (
                eligibleTrainers.map((t) => (
                  <label
                    key={t.id}
                    className={`flex items-start justify-between gap-2 text-xs rounded-lg px-2 py-1 cursor-pointer ${
                      t.has_schedule_conflict ? 'bg-rose-50/80 border border-rose-200' : ''
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={form.trainer_ids.includes(String(t.id))}
                        onChange={() => {
                          if (t.has_schedule_conflict && !form.trainer_ids.includes(String(t.id))) {
                            toast.error(t.conflict_message || 'Already this trainer is added to another batch at the same time.');
                            return;
                          }
                          toggleArr('trainer_ids', String(t.id));
                        }}
                      />
                      <span className="font-semibold text-[#11156B] truncate">{t.name}</span>
                      <span className="text-slate-400 shrink-0">({t.user_code})</span>
                      {t.status === 'pending' && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 shrink-0">
                          Pending Allocation
                        </span>
                      )}
                    </span>
                    {t.has_schedule_conflict && (
                      <span className="text-[10px] font-semibold text-rose-700 shrink-0" title={t.conflict_message}>
                        Same time batch
                      </span>
                    )}
                  </label>
                ))
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-[#171A35]">Select Students to Enroll in Batch ({form.student_ids.length} selected)</label>
              <input
                type="text"
                placeholder="Filter students..."
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                className="rounded-lg border border-[#d8dff8] px-2.5 py-1 text-xs"
              />
            </div>
            <div className="max-h-36 overflow-y-auto rounded-xl border border-[#d8dff8] bg-[#F8FAFF] p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {visibleStudentsForForm.map((s) => (
                <label
                  key={s.id}
                  className={`flex items-center justify-between gap-2 text-xs rounded-lg px-2 py-1 cursor-pointer ${
                    s.has_schedule_conflict ? 'bg-rose-50/80 border border-rose-200' : ''
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={form.student_ids.includes(String(s.id))}
                      onChange={() => {
                        if (s.has_schedule_conflict && !form.student_ids.includes(String(s.id))) {
                          toast.error(s.conflict_message || 'Already this student is added to another batch at the same time.');
                          return;
                        }
                        toggleArr('student_ids', String(s.id));
                      }}
                    />
                    <span className="truncate font-medium text-[#11156B]">{s.name}</span>
                    <span className="text-[10px] text-slate-400 truncate">({s.user_code} · {s.company?.company_name})</span>
                  </span>
                  {s.has_schedule_conflict && (
                    <span className="text-[10px] font-semibold text-rose-700 shrink-0" title={s.conflict_message}>
                      Same time
                    </span>
                  )}
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={closeFormModal}>Cancel</Button>
            <Button type="submit" loading={saving}>
              <UserPlus className="h-4 w-4" /> {editingBatch ? 'Save Changes' : 'Create Batch & Notify'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={handleDeleteBatch}
        loading={deleting}
        title="Delete Batch"
        confirmLabel="Delete Batch"
        message={`Are you sure you want to delete "${deleteTarget?.name}" (${deleteTarget?.batch_code})? This will remove its scheduled sessions, batch notes, and group chat, and unlink enrolled students from this batch.`}
      />
    </div>
  );
}
