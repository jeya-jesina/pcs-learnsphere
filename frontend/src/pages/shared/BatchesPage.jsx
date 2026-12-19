import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, BookOpen, Calendar, Layers, Plus, RotateCcw, Search, UserCheck, UserPlus, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { extractUniqueOptions, matchesSearch } from '../../utils/filters';
import { formatDate, getApiErrorMessage, showApiErrorToast } from '../../utils/formatters';
import { getActiveTimezone } from '../../utils/timezone';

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
  start_date: new Intl.DateTimeFormat('en-CA', { timeZone: defaultTimezone || 'Asia/Kolkata' }).format(new Date()),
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

const formatBatchStatus = (status) => {
  const s = String(status || '').toLowerCase();
  if (s === 'cancelled' || s === 'inactive') return 'Inactive';
  if (s === 'completed') return 'Completed';
  if (s === 'upcoming') return 'Upcoming';
  return 'Active';
};

export function BatchesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'super_admin';
  const canViewRosterSummary = isAdmin || user?.role === 'organization';
  const basePath =
    user?.role === 'super_admin'
      ? '/super-admin'
      : user?.role === 'organization'
      ? '/organization'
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
  const [studentSearch, setStudentSearch] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [saving, setSaving] = useState(false);

  const mountedRef = useRef(true);
  const [form, setForm] = useState(() => buildDefaultForm());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const reqs = [api.get('/batches')];
      if (user?.role === 'super_admin' || user?.role === 'organization') {
        reqs.push(api.get('/courses', { params: user?.role === 'organization' ? { catalog: 1 } : {} }));
      }
      const [batchRes, courseRes] = await Promise.all(reqs);
      if (!mountedRef.current) return;
      setBatches(batchRes.data.batches || []);
      const groups = courseRes?.data?.category_groups || [];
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
      if (!mountedRef.current) return;
      const msg = showApiErrorToast(err);
      setError(msg);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [user?.role]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!isAdmin || !form.category_id) {
      setEligibleTrainers([]);
      setEligibleStudents([]);
      return;
    }
    const scheduleParams = {
      category_id: form.category_id || undefined,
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
    setStudentSearch('');
    setForm(buildDefaultForm(getDefaultCategoryId(categoryGroups)));
    setCreateOpen(true);
  };

  const closeFormModal = () => {
    setCreateOpen(false);
    setStudentSearch('');
  };

  const handleSaveBatch = async (e) => {
    e.preventDefault();
    const selectedCategory = categoryGroups.find((g) => String(g.id) === String(form.category_id));
    if (!form.category_id || !selectedCategory || (selectedCategory.courses || []).length === 0) {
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

      const { data } = await api.post('/batches', payload);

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

  const visibleStudentsForForm = eligibleStudents.filter((s) => {
    if (user?.role === 'organization' && Number(s.company_id) !== Number(user.company_id)) {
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
  }, [batches, categoryFilter, statusFilter, search]);

  const hasActiveFilters = Boolean(search.trim() || categoryFilter || statusFilter);

  const pageSize = 9;
  const pagedBatches = filteredBatches.slice((page - 1) * pageSize, page * pageSize);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: `${basePath}/dashboard` }, { label: user?.role === 'student' ? 'My Batches' : 'Batches' }]}
        title={user?.role === 'student' ? 'My Batches' : 'Batch Management'}
        subtitle={
          user?.role === 'student'
            ? 'View your assigned batches, class schedules, trainer details, and live session status.'
            : 'Manage single-company and cross-company student batches with course-eligible trainers, schedules, chat, and attendance.'
        }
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
        <Card className="p-4 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="w-full md:w-48 lg:w-52 shrink-0">
              <Select
                value={categoryFilter}
                onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
                aria-label="All Courses"
              >
                <option value="">All Courses</option>
                {categoryOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="w-full md:w-40 lg:w-44 shrink-0">
              <Select
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                aria-label="All Statuses"
              >
                <option value="">All Statuses</option>
                <option value="active">Active</option>
                <option value="upcoming">Upcoming</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </Select>
            </div>

            <div className="w-full md:flex-1 min-w-0">
              <Input
                icon={Search}
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search batch name, code, course, trainer, or organization..."
                aria-label="Search batch name, code, course, trainer, or organization..."
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Showing {filteredBatches.length} of {batches.length} items
            </span>
            {hasActiveFilters && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSearch('');
                  setCategoryFilter('');
                  setStatusFilter('');
                  setPage(1);
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Clear Filters
              </Button>
            )}
          </div>
        </Card>
      )}

      {filteredBatches.length === 0 ? (
        <EmptyState
          icon={Layers}
          title={batches.length === 0 ? 'No batches found' : 'No matching batches'}
          description={
            batches.length === 0
              ? user?.role === 'student'
                ? 'You have not been allocated to a batch yet. Contact your organization or administrator for batch assignment.'
                : 'Create a batch to group enrolled students, assign qualified trainers, and unlock live classes and batch chat.'
              : 'Try adjusting your search or filter criteria.'
          }
          action={batches.length === 0 && isAdmin && <Button onClick={openCreateModal}><Plus className="h-4 w-4" />Create First Batch</Button>}
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {pagedBatches.map((batch) => {
              const studentCount = batch.visible_students_count ?? batch.enrollments_count ?? 0;
              const trainerNames = batch.trainers?.map((t) => t.name).join(', ') || '';
              const courseName = batch.course?.category?.name || batch.course?.title || '';
              const typeLabel =
                batch.batch_type === 'cross_company'
                  ? 'Cross-Company Cohort'
                  : batch.batch_type === 'institution'
                  ? (batch.institution?.name || 'Institution / Internship')
                  : 'Single Company';
              const accentClass =
                batch.status === 'cancelled' || batch.status === 'inactive'
                  ? 'bg-slate-300'
                  : 'bg-gradient-to-r from-[#11156B] via-[#2638A8] to-[#4F6BED]';

              return (
                <Card
                  key={batch.id}
                  hover
                  className="overflow-hidden flex flex-col justify-between h-full p-0 border-[#DCE3FA]"
                >
                  <div>
                    <div className={`h-1.5 w-full ${accentClass}`} />
                    <div className="p-5 space-y-4">
                      {/* Batch Name + Batch ID + Status */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
                            <Layers className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <Link
                              to={`${basePath}/batches/${batch.id}`}
                              className="block font-display text-base font-extrabold text-[#11156B] hover:text-[#2638A8] hover:underline line-clamp-1"
                              title={batch.name}
                            >
                              {batch.name}
                            </Link>
                            {batch.batch_code && (
                              <span className="mt-1 inline-block rounded-md bg-[#F1F4FF] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#2638A8]">
                                {batch.batch_code}
                              </span>
                            )}
                          </div>
                        </div>
                        <Badge status={batch.status} className="shrink-0">
                          {formatBatchStatus(batch.status)}
                        </Badge>
                      </div>

                      {/* Course & Batch Type */}
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] px-3.5 py-2.5 text-xs">
                        {courseName && (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#11156B] min-w-0">
                            <BookOpen className="h-3.5 w-3.5 text-[#4F6BED] shrink-0" />
                            <span className="truncate" title={courseName}>{courseName}</span>
                          </span>
                        )}
                        <Badge tone="blue" className="shrink-0">{typeLabel}</Badge>
                      </div>

                      {/* Trainer, Students (Admin/Org) or Schedule & Platform (Student/Trainer) + Dates */}
                      <div className="grid grid-cols-2 gap-2.5 text-xs">
                        {canViewRosterSummary ? (
                          <>
                            <div className="rounded-xl border border-[#EDF1FE] bg-[#FAFBFD] px-3 py-2.5 min-w-0">
                              <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                <UserCheck className="h-3 w-3 text-[#4F6BED] shrink-0" />
                                <span>Trainer(s)</span>
                              </p>
                              <p className="mt-0.5 font-semibold text-[#11156B] truncate" title={trainerNames || 'Unassigned'}>
                                {trainerNames || 'Unassigned'}
                              </p>
                            </div>

                            <div className="rounded-xl border border-[#EDF1FE] bg-[#FAFBFD] px-3 py-2.5 min-w-0">
                              <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                <Users className="h-3 w-3 text-[#4F6BED] shrink-0" />
                                <span>Total Students</span>
                              </p>
                              <p className="mt-0.5 font-semibold text-[#11156B]">
                                {studentCount} {studentCount === 1 ? 'Student' : 'Students'}
                              </p>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="rounded-xl border border-[#EDF1FE] bg-[#FAFBFD] px-3 py-2.5 min-w-0">
                              <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                <Calendar className="h-3 w-3 text-[#4F6BED] shrink-0" />
                                <span>Class Days</span>
                              </p>
                              <p className="mt-0.5 font-semibold text-[#11156B] truncate">
                                {Array.isArray(batch.class_days) && batch.class_days.length > 0
                                  ? batch.class_days.join(', ')
                                  : 'Scheduled'}
                              </p>
                            </div>

                            <div className="rounded-xl border border-[#EDF1FE] bg-[#FAFBFD] px-3 py-2.5 min-w-0">
                              <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                <BookOpen className="h-3 w-3 text-[#4F6BED] shrink-0" />
                                <span>Class Time</span>
                              </p>
                              <p className="mt-0.5 font-semibold text-[#11156B] truncate">
                                {batch.start_time && batch.end_time
                                  ? `${batch.start_time} – ${batch.end_time}`
                                  : 'See schedule'}
                              </p>
                            </div>
                          </>
                        )}

                        {batch.start_date && (
                          <div className="rounded-xl border border-[#EDF1FE] bg-[#FAFBFD] px-3 py-2.5 min-w-0">
                            <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              <Calendar className="h-3 w-3 text-[#4F6BED] shrink-0" />
                              <span>Start Date</span>
                            </p>
                            <p className="mt-0.5 font-semibold text-[#11156B] truncate">
                              {formatDate(batch.start_date)}
                            </p>
                          </div>
                        )}

                        {batch.end_date && (
                          <div className="rounded-xl border border-[#EDF1FE] bg-[#FAFBFD] px-3 py-2.5 min-w-0">
                            <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              <Calendar className="h-3 w-3 text-[#4F6BED] shrink-0" />
                              <span>End Date</span>
                            </p>
                            <p className="mt-0.5 font-semibold text-[#11156B] truncate">
                              {formatDate(batch.end_date)}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-[#EDF1FE] bg-[#FAFBFD] px-5 py-3">
                    <Link to={`${basePath}/batches/${batch.id}`} className="block">
                      <Button size="sm" variant="primary" className="w-full">
                        <ArrowUpRight className="h-3.5 w-3.5" /> View Details
                      </Button>
                    </Link>
                  </div>
                </Card>
              );
            })}
          </div>
          {filteredBatches.length > pageSize && (
            <Card className="overflow-hidden">
              <Pagination
                currentPage={page}
                totalItems={filteredBatches.length}
                pageSize={pageSize}
                onPageChange={setPage}
              />
            </Card>
          )}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={closeFormModal}
        title="Create Training Batch"
        subtitle="Supports single-company and cross-company student cohorts."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSaveBatch} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Batch Name" placeholder="e.g. Python Enterprise Batch A" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <Select label="Course" value={form.category_id} onChange={(e) => handleCategoryChange(e.target.value)} required>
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input label="Start Time" type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} required />
            <Input label="End Time" type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} required />
            <Select label="Live Platform" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })} required>
              <option value="zoom">Zoom</option>
              <option value="google_meet">Google Meet</option>
            </Select>
          </div>

          <Input label="Class Meeting Link" placeholder="https://zoom.us/j/... or https://meet.google.com/..." value={form.meeting_url} onChange={(e) => setForm({ ...form, meeting_url: e.target.value })} required />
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
              <UserPlus className="h-4 w-4" /> Create Batch &amp; Notify
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
