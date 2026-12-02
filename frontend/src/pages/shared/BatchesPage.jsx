import { useCallback, useEffect, useState } from 'react';
import { Building2, Calendar, Layers, Plus, UserPlus, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function BatchesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'super_admin' || user?.role === 'vendor';

  const [batches, setBatches] = useState([]);
  const [courses, setCourses] = useState([]);
  const [trainers, setTrainers] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [detailBatch, setDetailBatch] = useState(null);
  const [detailEnrollments, setDetailEnrollments] = useState([]);
  const [trainerModalBatch, setTrainerModalBatch] = useState(null);
  const [selectedTrainers, setSelectedTrainers] = useState([]);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    course_id: '',
    name: '',
    batch_type: 'single_company',
    schedule_summary: 'Mon / Wed / Fri · 7:00 PM IST',
    start_date: '',
    end_date: '',
    max_capacity: '50',
    trainer_ids: [],
    company_ids: [],
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const reqs = [api.get('/batches'), api.get('/courses')];
      if (isAdmin) {
        reqs.push(api.get('/instructors'));
      }
      if (user?.role === 'super_admin') {
        reqs.push(api.get('/super-admin/companies'));
      }
      const res = await Promise.all(reqs);
      setBatches(res[0].data.batches || []);
      const courseList = res[1].data.courses || [];
      setCourses(courseList);
      setForm((p) => (!p.course_id && courseList.length ? { ...p, course_id: String(courseList[0].id) } : p));
      if (isAdmin && res[2]) setTrainers(res[2].data.instructors || []);
      if (user?.role === 'super_admin' && res[3]) setCompanies(res[3].data.companies || []);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, user?.role]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateBatch = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/batches', {
        ...form,
        course_id: Number(form.course_id),
        max_capacity: Number(form.max_capacity),
        trainer_ids: form.trainer_ids.map(Number),
        company_ids: form.company_ids.map(Number),
      });
      toast.success('Batch & group discussion room created.');
      setCreateOpen(false);
      setForm((p) => ({ ...p, name: '', trainer_ids: [], company_ids: [] }));
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const openBatchDetails = async (batch) => {
    try {
      const { data } = await api.get(`/batches/${batch.id}`);
      setDetailBatch(data.batch);
      setDetailEnrollments(data.enrollments || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const saveTrainers = async (e) => {
    e.preventDefault();
    if (!trainerModalBatch) return;
    setSaving(true);
    try {
      await api.post(`/batches/${trainerModalBatch.id}/trainers`, {
        trainer_ids: selectedTrainers.map(Number),
      });
      toast.success('Batch trainers updated.');
      setTrainerModalBatch(null);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Batches & Cohorts' }]}
        title="Batch Management"
        subtitle="Manage single-company and cross-company learning cohorts with multi-trainer allocations."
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
          description="Create a cohort batch to group learners and assign one or more trainers."
          action={
            isAdmin && (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" />
                Create Batch
              </Button>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {batches.map((b) => (
            <Card key={b.id} hover className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#4F6BED]">{b.batch_code}</span>
                    <Badge tone={b.batch_type === 'cross_company' ? 'purple' : 'blue'}>
                      {b.batch_type === 'cross_company' ? 'Mixed Cross-Company' : 'Single Company'}
                    </Badge>
                  </div>
                  <h3 className="mt-1.5 font-display text-base font-extrabold text-[#11156B]">{b.name}</h3>
                  <p className="text-xs font-semibold text-[#2638A8]">{b.course?.title}</p>
                </div>
                <Badge status={b.status}>{b.status}</Badge>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F6F8FC] p-3 text-xs text-slate-600">
                <div className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#4F6BED]" />
                  <span>{formatDate(b.start_date)}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-[#4F6BED]" />
                  <span>
                    {b.enrollments_count || 0} / {b.max_capacity} Learners
                  </span>
                </div>
              </div>

              <div className="space-y-1.5 text-xs">
                <p className="font-semibold text-[#11156B]">
                  Trainers ({b.trainers?.length || 0}):{' '}
                  <span className="font-normal text-slate-600">
                    {b.trainers?.map((t) => t.name).join(', ') || 'Unassigned'}
                  </span>
                </p>
                <p className="font-semibold text-[#11156B]">
                  Participating Companies:{' '}
                  <span className="font-normal text-slate-600">
                    {b.participating_companies?.map((c) => c.company_name).join(', ') || b.owner_company?.company_name}
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap gap-2 border-t border-[#EDF1FE] pt-3">
                <Button size="sm" variant="outline" onClick={() => openBatchDetails(b)}>
                  <Building2 className="h-3.5 w-3.5" />
                  Inspect Cohort
                </Button>
                {isAdmin && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setTrainerModalBatch(b);
                      setSelectedTrainers((b.trainers || []).map((t) => String(t.id)));
                    }}
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Assign Trainers
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create Batch Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Learning Batch" maxWidth="max-w-xl">
        <form onSubmit={handleCreateBatch} className="space-y-4">
          <Select label="Course" value={form.course_id} onChange={(e) => setForm({ ...form, course_id: e.target.value })} required>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.title}</option>
            ))}
          </Select>

          <Input label="Batch Name" placeholder="e.g. Q1 Enterprise Cloud Cohort" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select label="Batch Type" value={form.batch_type} onChange={(e) => setForm({ ...form, batch_type: e.target.value })}>
              <option value="single_company">Single Company Batch</option>
              {user?.role === 'super_admin' && <option value="cross_company">Cross-Company Mixed Batch</option>}
            </Select>
            <Input label="Max Capacity" type="number" min="1" value={form.max_capacity} onChange={(e) => setForm({ ...form, max_capacity: e.target.value })} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Start Date" type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} required />
            <Input label="End Date" type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
          </div>

          <Input label="Schedule Summary" value={form.schedule_summary} onChange={(e) => setForm({ ...form, schedule_summary: e.target.value })} />

          {trainers.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-[#171A35] mb-1.5">Assign Trainers (Multi-select)</label>
              <div className="max-h-32 overflow-y-auto rounded-xl border border-[#d8dff8] p-2.5 space-y-1.5 bg-[#F8FAFF]">
                {trainers.map((t) => (
                  <label key={t.id} className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.trainer_ids.includes(String(t.id))}
                      onChange={(e) => {
                        const id = String(t.id);
                        setForm((p) => ({
                          ...p,
                          trainer_ids: e.target.checked
                            ? [...p.trainer_ids, id]
                            : p.trainer_ids.filter((x) => x !== id),
                        }));
                      }}
                    />
                    <span className="font-medium text-[#11156B]">{t.name}</span>
                    <span className="text-slate-400">({t.expertise || t.email})</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {form.batch_type === 'cross_company' && companies.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-[#171A35] mb-1.5">Participating Companies</label>
              <div className="max-h-32 overflow-y-auto rounded-xl border border-[#d8dff8] p-2.5 space-y-1.5 bg-[#F8FAFF]">
                {companies.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.company_ids.includes(String(c.id))}
                      onChange={(e) => {
                        const id = String(c.id);
                        setForm((p) => ({
                          ...p,
                          company_ids: e.target.checked
                            ? [...p.company_ids, id]
                            : p.company_ids.filter((x) => x !== id),
                        }));
                      }}
                    />
                    <span className="font-medium text-[#11156B]">{c.company_name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Create Batch</Button>
          </div>
        </form>
      </Modal>

      {/* Assign Trainers Modal */}
      <Modal
        open={Boolean(trainerModalBatch)}
        onClose={() => setTrainerModalBatch(null)}
        title="Assign Batch Trainers"
        subtitle={trainerModalBatch?.name}
      >
        <form onSubmit={saveTrainers} className="space-y-4">
          <div className="max-h-56 overflow-y-auto rounded-xl border border-[#d8dff8] p-3 space-y-2 bg-[#F8FAFF]">
            {trainers.map((t) => (
              <label key={t.id} className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedTrainers.includes(String(t.id))}
                  onChange={(e) => {
                    const id = String(t.id);
                    setSelectedTrainers((prev) =>
                      e.target.checked ? [...prev, id] : prev.filter((x) => x !== id)
                    );
                  }}
                />
                <span className="font-semibold text-[#11156B]">{t.name}</span>
                <span className="text-slate-500">· {t.expertise || t.email}</span>
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setTrainerModalBatch(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Trainers</Button>
          </div>
        </form>
      </Modal>

      {/* Batch Detail Modal */}
      <Modal
        open={Boolean(detailBatch)}
        onClose={() => setDetailBatch(null)}
        title={detailBatch?.name || 'Batch Details'}
        subtitle={`${detailBatch?.batch_code || ''} · ${detailBatch?.course?.title || ''}`}
        maxWidth="max-w-2xl"
      >
        {detailBatch && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl bg-[#F6F8FC] p-3.5">
              <div>
                <p className="text-slate-500">Schedule</p>
                <p className="font-semibold text-[#11156B]">{detailBatch.schedule_summary || 'Flexible'}</p>
              </div>
              <div>
                <p className="text-slate-500">Dates</p>
                <p className="font-semibold text-[#11156B]">{formatDate(detailBatch.start_date)} → {formatDate(detailBatch.end_date)}</p>
              </div>
              <div>
                <p className="text-slate-500">Type</p>
                <p className="font-semibold capitalize text-[#11156B]">{detailBatch.batch_type?.replace('_', ' ')}</p>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-[#11156B] mb-2">Enrolled Cohort Learners ({detailEnrollments.length})</h4>
              {detailEnrollments.length === 0 ? (
                <p className="text-slate-500">No students placed in this batch yet.</p>
              ) : (
                <div className="max-h-56 overflow-y-auto divide-y divide-[#EDF1FE] rounded-xl border border-[#E2E7FB]">
                  {detailEnrollments.map((en) => (
                    <div key={en.id} className="flex items-center justify-between px-3 py-2.5">
                      <div>
                        <p className="font-semibold text-[#11156B]">{en.user?.name}</p>
                        <p className="text-[11px] text-slate-500">{en.company?.company_name} · {en.user?.user_code}</p>
                      </div>
                      <Badge status={en.status}>{en.progress_percent}%</Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
