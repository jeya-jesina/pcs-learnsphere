import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Calendar, Eye, Layers, Plus, UserPlus, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

const WEEK_DAYS = ['Sat', 'Sun'];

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
  const [courses, setCourses] = useState([]);
  const [eligibleTrainers, setEligibleTrainers] = useState([]);
  const [eligibleStudents, setEligibleStudents] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [institutions, setInstitutions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    course_id: '',
    name: '',
    batch_type: 'single_company',
    institution_id: '',
    start_date: new Date().toISOString().slice(0, 10),
    end_date: '',
    class_days: ['Sat', 'Sun'],
    start_time: '10:00',
    end_time: '11:30',
    timezone: 'Asia/Kolkata',
    platform: 'google_meet',
    meeting_url: '',
    max_capacity: '50',
    trainer_ids: [],
    company_ids: [],
    student_ids: [],
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const reqs = [api.get('/batches'), api.get('/courses', { params: user?.role === 'vendor' ? { catalog: 1 } : {} })];
      if (user?.role === 'super_admin') {
        reqs.push(api.get('/super-admin/companies'));
        reqs.push(api.get('/super-admin/institutions'));
      }
      const res = await Promise.all(reqs);
      setBatches(res[0].data.batches || []);
      const courseList = res[1].data.courses || [];
      setCourses(courseList);
      setForm((p) => (!p.course_id && courseList.length ? { ...p, course_id: String(courseList[0].id) } : p));
      if (user?.role === 'super_admin' && res[2]) setCompanies(res[2].data.companies || []);
      if (user?.role === 'super_admin' && res[3]) setInstitutions(res[3].data.institutions || []);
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
    if (!isAdmin || !form.course_id) return;
    Promise.all([
      api.get('/instructors', { params: { course_id: form.course_id } }),
      api.get('/batches/eligible-students', { params: { course_id: form.course_id } }),
    ])
      .then(([instRes, studRes]) => {
        setEligibleTrainers(instRes.data.instructors || []);
        setEligibleStudents(studRes.data.students || []);
      })
      .catch(() => {
        setEligibleTrainers([]);
        setEligibleStudents([]);
      });
  }, [form.course_id, isAdmin]);

  const toggleArr = (field, val) => {
    setForm((p) => ({
      ...p,
      [field]: p[field].includes(val) ? p[field].filter((x) => x !== val) : [...p[field], val],
    }));
  };

  const handleCreateBatch = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.post('/batches', {
        ...form,
        course_id: Number(form.course_id),
        institution_id: form.institution_id ? Number(form.institution_id) : null,
        max_capacity: Number(form.max_capacity),
        trainer_ids: form.trainer_ids.map(Number),
        company_ids: form.company_ids.map(Number),
        student_ids: form.student_ids.map(Number),
      });
      toast.success(data.message);
      setCreateOpen(false);
      setForm((p) => ({ ...p, name: '', institution_id: '', trainer_ids: [], company_ids: [], student_ids: [], meeting_url: '' }));
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const visibleStudentsForForm = eligibleStudents.filter((s) => {
    if (form.batch_type === 'single_company' && user?.role === 'vendor' && Number(s.company_id) !== Number(user.company_id)) {
      return false;
    }
    const q = studentSearch.trim().toLowerCase();
    if (q && !`${s.name} ${s.user_code} ${s.company?.company_name || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });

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
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Batch
            </Button>
          )
        }
      />

      {batches.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No batches found"
          description="Create a batch to group enrolled students, assign qualified trainers, and unlock live classes and batch chat."
          action={isAdmin && <Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" />Create First Batch</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {batches.map((batch) => (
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
                    <p className="text-xs font-mono text-[#4F6BED]">{batch.batch_code} · {batch.course?.title}</p>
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

              <div className="flex flex-wrap gap-2 border-t border-[#EDF1FE] pt-3">
                <Link to={`${basePath}/batches/${batch.id}`} className="flex-1">
                  <Button size="sm" variant="primary" className="w-full">
                    <Eye className="h-3.5 w-3.5" /> Open Batch Details
                  </Button>
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Training Batch" subtitle="Supports single-company and cross-company student cohorts." maxWidth="max-w-3xl">
        <form onSubmit={handleCreateBatch} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Batch Name" placeholder="e.g. Python Enterprise Batch A" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <Select label="Course" value={form.course_id} onChange={(e) => setForm({ ...form, course_id: e.target.value, trainer_ids: [], student_ids: [] })} required>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.title} ({c.course_code || ''})</option>)}
            </Select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Select label="Batch Type" value={form.batch_type} onChange={(e) => setForm({ ...form, batch_type: e.target.value })}>
              <option value="single_company">Single Company</option>
              <option value="cross_company">Cross-Company Mixed Batch</option>
              {user?.role === 'super_admin' && <option value="institution">College / Internship Batch</option>}
            </Select>
            {user?.role === 'super_admin' && form.batch_type === 'institution' && (
              <Select label="Institution / Program" value={form.institution_id} onChange={(e) => setForm({ ...form, institution_id: e.target.value })}>
                <option value="">Direct PCS Program</option>
                {institutions.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.institution_code})</option>)}
              </Select>
            )}
            <Input label="Start Date" type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} required />
            <Input label="Planned End Date" type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
            <Input label="Max Capacity" type="number" min="1" value={form.max_capacity} onChange={(e) => setForm({ ...form, max_capacity: e.target.value })} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Input label="Start Time" type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} />
            <Input label="End Time" type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} />
            <Select label="Time Zone" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
              <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
              <option value="UTC">UTC</option>
              <option value="America/New_York">America/New_York</option>
              <option value="Europe/London">Europe/London</option>
            </Select>
            <Select label="Live Platform" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
              <option value="zoom">Zoom</option>
              <option value="google_meet">Google Meet</option>
            </Select>
          </div>

          <Input label="Class Meeting Link (Optional)" placeholder="https://zoom.us/j/... or https://meet.google.com/..." value={form.meeting_url} onChange={(e) => setForm({ ...form, meeting_url: e.target.value })} />

          <div>
            <label className="block text-xs font-semibold text-[#171A35] mb-1.5">Class Days (Saturday & Sunday Only)</label>
            <div className="flex flex-wrap gap-2">
              {WEEK_DAYS.map((day) => (
                <button
                  key={day}
                  type="button"
                  onClick={() => toggleArr('class_days', day)}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold border cursor-pointer ${
                    form.class_days.includes(day) ? 'bg-[#2638A8] text-white border-[#2638A8]' : 'bg-white text-slate-600 border-[#d8dff8]'
                  }`}
                >
                  {day === 'Sat' ? 'Saturday (Sat)' : 'Sunday (Sun)'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#171A35] mb-1">Course-Eligible Trainers</label>
              <div className="max-h-32 overflow-y-auto rounded-xl border border-[#d8dff8] bg-[#F8FAFF] p-2.5 space-y-1">
                {eligibleTrainers.length === 0 ? (
                  <p className="text-xs text-rose-600">No trainers mapped to this course yet.</p>
                ) : (
                  eligibleTrainers.map((t) => (
                    <label key={t.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.trainer_ids.includes(String(t.id))}
                        onChange={() => toggleArr('trainer_ids', String(t.id))}
                      />
                      <span className="font-semibold text-[#11156B]">{t.name}</span>
                      <span className="text-slate-400">({t.user_code})</span>
                    </label>
                  ))
                )}
              </div>
            </div>

            {user?.role === 'super_admin' && form.batch_type === 'cross_company' && (
              <div>
                <label className="block text-xs font-semibold text-[#171A35] mb-1">Participating Companies</label>
                <div className="max-h-32 overflow-y-auto rounded-xl border border-[#d8dff8] bg-[#F8FAFF] p-2.5 space-y-1">
                  {companies.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.company_ids.includes(String(c.id))}
                        onChange={() => toggleArr('company_ids', String(c.id))}
                      />
                      <span>{c.company_name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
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
                <label key={s.id} className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.student_ids.includes(String(s.id))}
                    onChange={() => toggleArr('student_ids', String(s.id))}
                  />
                  <span className="truncate font-medium text-[#11156B]">{s.name}</span>
                  <span className="text-[10px] text-slate-400 truncate">({s.user_code} · {s.company?.company_name})</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>
              <UserPlus className="h-4 w-4" /> Create Batch & Notify
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
