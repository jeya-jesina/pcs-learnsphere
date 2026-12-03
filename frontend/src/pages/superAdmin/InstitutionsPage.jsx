import { useCallback, useEffect, useState } from 'react';
import { Building, GraduationCap, Plus, School, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

const WEEK_DAYS = ['Sat', 'Sun'];

export function InstitutionsPage() {
  const [institutions, setInstitutions] = useState([]);
  const [courses, setCourses] = useState([]);
  const [eligibleTrainers, setEligibleTrainers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);

  const [form, setForm] = useState({
    name: '',
    institution_type: 'college',
    contact_person: '',
    contact_email: '',
    phone: '',
    city: '',
    notes: '',
  });

  const [bulkForm, setBulkForm] = useState({
    institution_id: '',
    institution_name: '',
    institution_type: 'internship',
    students_csv: 'Priya Nair,priya.intern@college.edu,+91 98400 10001\nArjun Rao,arjun.intern@college.edu,+91 98400 10002',
    course_id: '',
    batch_name: '',
    trainer_id: '',
    start_date: new Date().toISOString().slice(0, 10),
    end_date: '',
    class_days: ['Sat', 'Sun'],
    start_time: '10:00',
    end_time: '12:00',
    timezone: 'Asia/Kolkata',
    platform: 'google_meet',
    meeting_url: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [instRes, crsRes] = await Promise.all([
        api.get('/super-admin/institutions'),
        api.get('/courses'),
      ]);
      const instList = instRes.data.institutions || [];
      const crsList = crsRes.data.courses || [];
      setInstitutions(instList);
      setCourses(crsList);
      setBulkForm((p) => ({
        ...p,
        institution_id: p.institution_id || (instList[0]?.id ? String(instList[0].id) : ''),
        course_id: p.course_id || (crsList[0]?.id ? String(crsList[0].id) : ''),
      }));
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

  useEffect(() => {
    if (!bulkForm.course_id) {
      setEligibleTrainers([]);
      return;
    }
    api
      .get('/instructors', { params: { course_id: bulkForm.course_id } })
      .then(({ data }) => {
        const list = data.instructors || [];
        setEligibleTrainers(list);
        setBulkForm((p) => ({
          ...p,
          trainer_id: list.some((t) => String(t.id) === String(p.trainer_id))
            ? p.trainer_id
            : (list[0]?.id ? String(list[0].id) : ''),
        }));
      })
      .catch(() => setEligibleTrainers([]));
  }, [bulkForm.course_id]);

  const handleCreateInstitution = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.post('/super-admin/institutions', form);
      toast.success(data.message);
      setCreateOpen(false);
      setForm({ name: '', institution_type: 'college', contact_person: '', contact_email: '', phone: '', city: '', notes: '' });
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleBulkProvision = async (e) => {
    e.preventDefault();
    const lines = bulkForm.students_csv.split('\n').map((l) => l.trim()).filter(Boolean);
    const students = lines
      .map((line) => {
        const [name, email, phone] = line.split(',').map((s) => (s || '').trim());
        return { name, email, phone };
      })
      .filter((s) => s.name && s.email);

    if (students.length === 0) {
      toast.error('Enter at least one student line: Name,Email,Phone');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        institution_id: bulkForm.institution_id ? Number(bulkForm.institution_id) : null,
        institution_name: !bulkForm.institution_id ? bulkForm.institution_name : null,
        institution_type: bulkForm.institution_type,
        students,
        course_id: bulkForm.course_id ? Number(bulkForm.course_id) : null,
        batch_name: bulkForm.batch_name || null,
        trainer_id: bulkForm.trainer_id ? Number(bulkForm.trainer_id) : null,
        start_date: bulkForm.start_date || null,
        end_date: bulkForm.end_date || null,
        class_days: bulkForm.class_days,
        start_time: bulkForm.start_time,
        end_time: bulkForm.end_time,
        timezone: bulkForm.timezone,
        platform: bulkForm.platform,
        meeting_url: bulkForm.meeting_url || null,
      };
      const { data } = await api.post('/super-admin/students/bulk', payload);
      toast.success(data.message);
      setBulkOpen(false);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleDay = (day) => {
    setBulkForm((p) => ({
      ...p,
      class_days: p.class_days.includes(day) ? p.class_days.filter((d) => d !== day) : [...p.class_days, day],
    }));
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Institutions & Internships' }]}
        title="Colleges, Internships & Direct Student Groups"
        subtitle="Manage college partnerships, internship cohorts, bulk Student IDs, and direct Super Admin-managed batches without requiring a Vendor company."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              New Institution / Program
            </Button>
            <Button onClick={() => setBulkOpen(true)}>
              <Users className="h-4 w-4" />
              Create Internship Batch & Students
            </Button>
          </div>
        }
      />

      {institutions.length === 0 ? (
        <EmptyState
          icon={School}
          title="No college or internship groups yet"
          description="Create a college or internship group, or launch bulk Student & Batch onboarding directly for external learners."
          action={
            <Button onClick={() => setBulkOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Internship Batch & Students
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {institutions.map((inst) => (
            <Card key={inst.id} hover className="p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#11156B]">
                      <Building className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="font-bold text-[#11156B]">{inst.name}</p>
                      <p className="text-xs font-mono text-[#4F6BED]">{inst.institution_code}</p>
                    </div>
                  </div>
                  <Badge tone="blue" className="capitalize">{inst.institution_type}</Badge>
                </div>

                <div className="text-xs text-slate-600 space-y-1">
                  {inst.contact_person && <p>Coordinator: <strong className="text-[#11156B]">{inst.contact_person}</strong> ({inst.contact_email || inst.phone || '—'})</p>}
                  {inst.city && <p>Location: {inst.city}</p>}
                </div>

                <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F8FAFF] border border-[#EDF1FE] p-3 text-xs">
                  <div>
                    <p className="text-slate-500">Students</p>
                    <p className="font-display text-lg font-extrabold text-[#11156B]">{inst.students_count || 0}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Batches</p>
                    <p className="font-display text-lg font-extrabold text-[#2638A8]">{inst.batches_count || 0}</p>
                  </div>
                </div>
              </div>

              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setBulkForm((p) => ({
                    ...p,
                    institution_id: String(inst.id),
                    institution_name: inst.name,
                    batch_name: `${inst.name} Cohort`,
                  }));
                  setBulkOpen(true);
                }}
              >
                <GraduationCap className="h-4 w-4" /> Add Students & Batch
              </Button>
            </Card>
          ))}
        </div>
      )}

      {/* Create Institution Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create College / Internship Group" maxWidth="max-w-lg">
        <form onSubmit={handleCreateInstitution} className="space-y-3.5">
          <Input label="Institution / Program Name" placeholder="e.g. Anna University Python Internship" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Select label="Program Type" value={form.institution_type} onChange={(e) => setForm({ ...form, institution_type: e.target.value })}>
              <option value="college">College</option>
              <option value="internship">Internship Program</option>
              <option value="campus">Campus Drive</option>
              <option value="program">Direct Cohort</option>
            </Select>
            <Input label="City / Region" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Coordinator Name" value={form.contact_person} onChange={(e) => setForm({ ...form, contact_person: e.target.value })} />
            <Input label="Coordinator Email" type="email" value={form.contact_email} onChange={(e) => setForm({ ...form, contact_email: e.target.value })} />
          </div>
          <Input label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <Textarea label="Notes" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Create Group</Button>
          </div>
        </form>
      </Modal>

      {/* Bulk College / Internship Students + Batch Provisioning Modal */}
      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title="Bulk Create Students & Internship Batch"
        subtitle="Creates Student IDs, emails setup credentials, creates the Batch, assigns a qualified Trainer, and schedules classes."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleBulkProvision} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Institution / Internship Group (Optional)"
              value={bulkForm.institution_id}
              onChange={(e) => setBulkForm({ ...bulkForm, institution_id: e.target.value })}
            >
              <option value="">Direct PCS Program / Create Inline</option>
              {institutions.map((i) => (
                <option key={i.id} value={i.id}>{i.name} ({i.institution_code})</option>
              ))}
            </Select>
            {!bulkForm.institution_id && (
              <Input
                label="New Program / College Name (Optional)"
                placeholder="e.g. Winter Python Internship 2026"
                value={bulkForm.institution_name}
                onChange={(e) => setBulkForm({ ...bulkForm, institution_name: e.target.value })}
              />
            )}
          </div>

          <Textarea
            label="Students List (One per line: Full Name, Email, Phone)"
            rows={5}
            value={bulkForm.students_csv}
            onChange={(e) => setBulkForm({ ...bulkForm, students_csv: e.target.value })}
            required
          />

          <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 space-y-3">
            <p className="text-xs font-bold text-[#11156B]">Batch, Course & Qualified Trainer Allocation</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select label="Course" value={bulkForm.course_id} onChange={(e) => setBulkForm({ ...bulkForm, course_id: e.target.value })} required>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>{c.title} ({c.course_code || ''})</option>
                ))}
              </Select>
              <Input
                label="New Batch Name"
                placeholder="e.g. College Python Internship Batch 1"
                value={bulkForm.batch_name}
                onChange={(e) => setBulkForm({ ...bulkForm, batch_name: e.target.value })}
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Select label="Course-Eligible Trainer" value={bulkForm.trainer_id} onChange={(e) => setBulkForm({ ...bulkForm, trainer_id: e.target.value })} required>
                <option value="">Select qualified trainer...</option>
                {eligibleTrainers.map((t) => (
                  <option key={t.id} value={t.id}>{t.name} ({t.user_code})</option>
                ))}
              </Select>
              <Input label="Start Date" type="date" value={bulkForm.start_date} onChange={(e) => setBulkForm({ ...bulkForm, start_date: e.target.value })} required />
              <Input label="End Date" type="date" value={bulkForm.end_date} onChange={(e) => setBulkForm({ ...bulkForm, end_date: e.target.value })} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input label="Start Time" type="time" value={bulkForm.start_time} onChange={(e) => setBulkForm({ ...bulkForm, start_time: e.target.value })} />
              <Input label="End Time" type="time" value={bulkForm.end_time} onChange={(e) => setBulkForm({ ...bulkForm, end_time: e.target.value })} />
              <Select label="Platform" value={bulkForm.platform} onChange={(e) => setBulkForm({ ...bulkForm, platform: e.target.value })}>
                <option value="zoom">Zoom</option>
                <option value="google_meet">Google Meet</option>
              </Select>
            </div>

            <Input label="Class Meeting Link (Optional)" placeholder="https://zoom.us/j/... or https://meet.google.com/..." value={bulkForm.meeting_url} onChange={(e) => setBulkForm({ ...bulkForm, meeting_url: e.target.value })} />

            <div>
              <label className="block text-xs font-semibold text-[#171A35] mb-1">Class Days</label>
              <div className="flex flex-wrap gap-1.5">
                {WEEK_DAYS.map((day) => (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleDay(day)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold border cursor-pointer ${
                      bulkForm.class_days.includes(day) ? 'bg-[#2638A8] text-white border-[#2638A8]' : 'bg-white text-slate-600 border-[#d8dff8]'
                    }`}
                  >
                    {day}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setBulkOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Create Students & Batch</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
