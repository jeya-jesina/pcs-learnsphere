import { useCallback, useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Search, Send, Share2, UserPlus, XCircle } from 'lucide-react';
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
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function TrainerSharingAdminPage() {
  const [requests, setRequests] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [marketplace, setMarketplace] = useState([]);
  const [courses, setCourses] = useState([]);
  const [batches, setBatches] = useState([]);
  const [skillFilter, setSkillFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [assignModal, setAssignModal] = useState(null);
  const [requestExternalModal, setRequestExternalModal] = useState(null);
  const [assignForm, setAssignForm] = useState({
    trainer_id: '',
    course_id: '',
    batch_id: '',
    start_date: '',
    end_date: '',
    schedule_notes: '',
  });
  const [extForm, setExtForm] = useState({
    course_id: '',
    batch_id: '',
    skill_area: '',
    student_count: '20',
    preferred_start_date: '',
    preferred_end_date: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reqRes, assignRes, mktRes, crsRes, bRes] = await Promise.all([
        api.get('/trainer-requests'),
        api.get('/trainer-assignments'),
        api.get('/trainer-marketplace', { params: { include_own: 1, ...(skillFilter ? { skill: skillFilter } : {}) } }),
        api.get('/courses'),
        api.get('/batches'),
      ]);
      setRequests(reqRes.data.requests || []);
      setAssignments(assignRes.data.assignments || []);
      setMarketplace(mktRes.data.trainers || []);
      setCourses(crsRes.data.courses || []);
      setBatches(bRes.data.batches || []);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [skillFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleReview = async (reqId, status) => {
    try {
      await api.patch(`/trainer-requests/${reqId}/review`, { status });
      toast.success(`Request ${status}.`);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const openAssignModal = (req) => {
    setAssignModal(req);
    setAssignForm({
      trainer_id: req.requested_trainer_id ? String(req.requested_trainer_id) : (marketplace[0]?.id ? String(marketplace[0].id) : ''),
      course_id: req.course_id ? String(req.course_id) : '',
      batch_id: req.batch_id ? String(req.batch_id) : '',
      start_date: req.preferred_start_date?.slice(0, 10) || '',
      end_date: req.preferred_end_date?.slice(0, 10) || '',
      schedule_notes: `Assigned for ${req.skill_area} (${req.student_count} students)`,
    });
  };

  const submitAssignment = async (e) => {
    e.preventDefault();
    if (!assignModal) return;
    setSaving(true);
    try {
      await api.post('/trainer-assignments', {
        trainer_id: Number(assignForm.trainer_id),
        company_id: assignModal.company_id,
        course_id: assignForm.course_id ? Number(assignForm.course_id) : null,
        batch_id: assignForm.batch_id ? Number(assignForm.batch_id) : null,
        trainer_request_id: assignModal.id,
        start_date: assignForm.start_date,
        end_date: assignForm.end_date,
        schedule_notes: assignForm.schedule_notes,
      });
      toast.success('Trainer assigned successfully!');
      setAssignModal(null);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const submitExternalRequest = async (e) => {
    e.preventDefault();
    if (!requestExternalModal) return;
    setSaving(true);
    try {
      await api.post('/trainer-requests', {
        provider_company_id: requestExternalModal.company_id,
        requested_trainer_id: requestExternalModal.id,
        course_id: extForm.course_id ? Number(extForm.course_id) : null,
        batch_id: extForm.batch_id ? Number(extForm.batch_id) : null,
        skill_area: extForm.skill_area || requestExternalModal.expertise || 'Specialized Training',
        student_count: Number(extForm.student_count),
        preferred_start_date: extForm.preferred_start_date,
        preferred_end_date: extForm.preferred_end_date,
        notes: extForm.notes,
      });
      toast.success(`Allocation request sent to ${requestExternalModal.company?.company_name}!`);
      setRequestExternalModal(null);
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
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Trainer Marketplace & Sharing' }]}
        title="Cross-Company Trainer Marketplace & Sharing"
        subtitle="Browse PCS and Vendor trainers, request external faculty for PCS cohorts, and manage cross-company allocations."
      />

      <Card className="p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-[#11156B]">All Platform & Vendor Trainers</h2>
          <div className="w-full sm:w-72">
            <Input icon={Search} placeholder="Filter by skill or name..." value={skillFilter} onChange={(e) => setSkillFilter(e.target.value)} />
          </div>
        </div>
        {marketplace.length === 0 ? (
          <EmptyState icon={UserPlus} title="No trainers found" description="Add trainers or adjust your skill filter." />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {marketplace.map((t) => (
              <div key={t.id} className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-[#11156B]">{t.name}</p>
                    <p className="text-xs text-slate-500">{t.company?.company_name} · {t.email}</p>
                  </div>
                  <Badge tone="blue">{t.active_assignments_count} active</Badge>
                </div>
                <p className="text-xs font-medium text-[#2638A8]">{t.expertise || t.job_title}</p>
                {t.trainer_availabilities?.length > 0 && (
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <Calendar className="h-3.5 w-3.5 text-[#4F6BED]" />
                    <span>
                      Available {formatDate(t.trainer_availabilities[0].available_from)} – {formatDate(t.trainer_availabilities[0].available_to)}
                    </span>
                  </div>
                )}
                {t.company?.company_type !== 'owner' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setRequestExternalModal(t);
                      setExtForm({ course_id: '', batch_id: '', skill_area: t.expertise || '', student_count: '20', preferred_start_date: '', preferred_end_date: '', notes: '' });
                    }}
                  >
                    <Send className="h-3.5 w-3.5" /> Request from {t.company?.company_name}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="p-6">
        <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Trainer Allocation Requests</h2>
        {requests.length === 0 ? (
          <EmptyState icon={Share2} title="No trainer sharing requests" description="Requests between PCS and vendor companies will appear here." />
        ) : (
          <div className="space-y-3">
            {requests.map((req) => (
              <div key={req.id} className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-xl border border-[#EDF1FE] p-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#11156B]">{req.company?.company_name}</span>
                    <span className="text-xs text-slate-400">→ {req.provider_company?.company_name || 'PCS'}</span>
                    <Badge status={req.status}>{req.status}</Badge>
                    <span className="text-xs font-semibold text-[#4F6BED]">{req.student_count} students</span>
                  </div>
                  <p className="text-sm font-semibold text-[#171A35]">{req.skill_area}</p>
                  <p className="text-xs text-slate-500">
                    Preferred: {formatDate(req.preferred_start_date)} → {formatDate(req.preferred_end_date)}
                    {req.notes ? ` · ${req.notes}` : ''}
                  </p>
                  {req.assignment?.trainer && (
                    <p className="text-xs font-semibold text-emerald-700">
                      Assigned Trainer: {req.assignment.trainer.name} ({req.assignment.trainer.email})
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {req.status === 'pending' && (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => handleReview(req.id, 'approved')}>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => handleReview(req.id, 'rejected')}>
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </Button>
                    </>
                  )}
                  {(req.status === 'pending' || req.status === 'approved') && (
                    <Button size="sm" onClick={() => openAssignModal(req)}>
                      <UserPlus className="h-3.5 w-3.5" /> Assign Trainer
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="p-6">
        <div className="flex items-center gap-2 mb-4">
          <Share2 className="h-5 w-5 text-[#2638A8]" />
          <h2 className="font-display text-base font-bold text-[#11156B]">Active Trainer Sharing Assignments</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F6F8FC] text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Trainer</th>
                <th className="px-4 py-3">Host Company</th>
                <th className="px-4 py-3">Course / Batch</th>
                <th className="px-4 py-3">Schedule</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {assignments.length === 0 ? (
                <tr><td colSpan="5" className="px-4 py-6 text-center text-xs text-slate-500">No assignments created yet.</td></tr>
              ) : (
                assignments.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#11156B]">{a.trainer?.name}</p>
                      <p className="text-xs text-slate-500">Home: {a.trainer_company?.company_name}</p>
                    </td>
                    <td className="px-4 py-3 font-medium text-[#171A35]">{a.company?.company_name}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {a.course?.title || a.trainer_request?.skill_area || 'Custom Cohort'}
                      {a.batch ? ` · ${a.batch.name}` : ''}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatDate(a.start_date)} – {formatDate(a.end_date)}</td>
                    <td className="px-4 py-3"><Badge status={a.status}>{a.status}</Badge></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Assign Modal */}
      <Modal open={Boolean(assignModal)} onClose={() => setAssignModal(null)} title="Assign Trainer" subtitle={assignModal ? `Assigning faculty to ${assignModal.company?.company_name}` : ''}>
        <form onSubmit={submitAssignment} className="space-y-4">
          <Select label="Select Trainer" value={assignForm.trainer_id} onChange={(e) => setAssignForm({ ...assignForm, trainer_id: e.target.value })} required>
            <option value="">Choose trainer...</option>
            {marketplace.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.company?.company_name} · {t.expertise})</option>)}
          </Select>
          <Select label="Linked Course (Optional)" value={assignForm.course_id} onChange={(e) => setAssignForm({ ...assignForm, course_id: e.target.value })}>
            <option value="">No specific course</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </Select>
          <Select label="Linked Batch (Optional)" value={assignForm.batch_id} onChange={(e) => setAssignForm({ ...assignForm, batch_id: e.target.value })}>
            <option value="">No batch selected</option>
            {batches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.batch_code})</option>)}
          </Select>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Start Date" type="date" value={assignForm.start_date} onChange={(e) => setAssignForm({ ...assignForm, start_date: e.target.value })} />
            <Input label="End Date" type="date" value={assignForm.end_date} onChange={(e) => setAssignForm({ ...assignForm, end_date: e.target.value })} />
          </div>
          <Textarea label="Schedule & Delivery Notes" rows={2} value={assignForm.schedule_notes} onChange={(e) => setAssignForm({ ...assignForm, schedule_notes: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setAssignModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Confirm Assignment</Button>
          </div>
        </form>
      </Modal>

      {/* Request External Vendor Trainer Modal */}
      <Modal
        open={Boolean(requestExternalModal)}
        onClose={() => setRequestExternalModal(null)}
        title="Request Vendor Trainer"
        subtitle={requestExternalModal ? `${requestExternalModal.name} (${requestExternalModal.company?.company_name})` : ''}
      >
        <form onSubmit={submitExternalRequest} className="space-y-3.5">
          <Input label="Skill Area" value={extForm.skill_area} onChange={(e) => setExtForm({ ...extForm, skill_area: e.target.value })} required />
          <Select label="Course (Optional)" value={extForm.course_id} onChange={(e) => setExtForm({ ...extForm, course_id: e.target.value })}>
            <option value="">Select course...</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </Select>
          <Select label="Target PCS Batch (Optional)" value={extForm.batch_id} onChange={(e) => setExtForm({ ...extForm, batch_id: e.target.value })}>
            <option value="">Select batch...</option>
            {batches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.batch_code})</option>)}
          </Select>
          <Input label="Student Count" type="number" min="1" value={extForm.student_count} onChange={(e) => setExtForm({ ...extForm, student_count: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Start Date" type="date" value={extForm.preferred_start_date} onChange={(e) => setExtForm({ ...extForm, preferred_start_date: e.target.value })} required />
            <Input label="End Date" type="date" value={extForm.preferred_end_date} onChange={(e) => setExtForm({ ...extForm, preferred_end_date: e.target.value })} required />
          </div>
          <Textarea label="Notes" rows={2} value={extForm.notes} onChange={(e) => setExtForm({ ...extForm, notes: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRequestExternalModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Send Request</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
