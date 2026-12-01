import { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Share2, UserPlus, XCircle } from 'lucide-react';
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
  const [trainers, setTrainers] = useState([]);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [assignModal, setAssignModal] = useState(null);
  const [assignForm, setAssignForm] = useState({
    trainer_id: '',
    course_id: '',
    start_date: '',
    end_date: '',
    schedule_notes: '',
  });
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [reqRes, assignRes, trRes, crsRes] = await Promise.all([
        api.get('/trainer-requests'),
        api.get('/trainer-assignments'),
        api.get('/pcs-trainers/available'),
        api.get('/courses'),
      ]);
      setRequests(reqRes.data.requests || []);
      setAssignments(assignRes.data.assignments || []);
      setTrainers(trRes.data.trainers || []);
      setCourses(crsRes.data.courses || []);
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
    Promise.all([
      api.get('/trainer-requests'),
      api.get('/trainer-assignments'),
      api.get('/pcs-trainers/available'),
      api.get('/courses'),
    ])
      .then(([reqRes, assignRes, trRes, crsRes]) => {
        if (!active) return;
        setRequests(reqRes.data.requests || []);
        setAssignments(assignRes.data.assignments || []);
        setTrainers(trRes.data.trainers || []);
        setCourses(crsRes.data.courses || []);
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
  }, []);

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
      trainer_id: trainers[0]?.id ? String(trainers[0].id) : '',
      course_id: req.course_id ? String(req.course_id) : '',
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
        trainer_request_id: assignModal.id,
        start_date: assignForm.start_date,
        end_date: assignForm.end_date,
        schedule_notes: assignForm.schedule_notes,
      });
      toast.success('PCS trainer assigned to vendor company!');
      setAssignModal(null);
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
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Trainer Sharing' }]}
        title="PCS Trainer Sharing System"
        subtitle="Review vendor trainer requests and dispatch PCS faculty while retaining their PCS affiliation."
      />

      <Card className="p-6">
        <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Available PCS Trainers</h2>
        {trainers.length === 0 ? (
          <EmptyState icon={UserPlus} title="No PCS trainers yet" description="Add PCS trainers in Users & Faculty to make them available for sharing." />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {trainers.map((t) => (
              <div key={t.id} className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-[#11156B]">{t.name}</p>
                    <p className="text-xs text-slate-500">{t.email}</p>
                  </div>
                  <Badge tone="blue">{t.active_assignments_count} active</Badge>
                </div>
                <p className="mt-2 text-xs font-medium text-[#2638A8]">{t.expertise || t.job_title}</p>
                {t.trainer_availabilities?.length > 0 && (
                  <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                    <Calendar className="h-3.5 w-3.5 text-[#4F6BED]" />
                    <span>
                      Available {formatDate(t.trainer_availabilities[0].available_from)} –{' '}
                      {formatDate(t.trainer_availabilities[0].available_to)}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="p-6">
        <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Vendor Trainer Requests</h2>
        {requests.length === 0 ? (
          <EmptyState icon={Share2} title="No trainer sharing requests" description="Requests submitted by vendor companies will appear here." />
        ) : (
          <div className="space-y-3">
            {requests.map((req) => (
              <div
                key={req.id}
                className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-xl border border-[#EDF1FE] p-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#11156B]">{req.company?.company_name}</span>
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
                      Assigned PCS Trainer: {req.assignment.trainer.name} ({req.assignment.trainer.email})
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
                      <UserPlus className="h-3.5 w-3.5" /> Assign PCS Trainer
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
                <th className="px-4 py-3">PCS Trainer</th>
                <th className="px-4 py-3">Host Vendor Company</th>
                <th className="px-4 py-3">Course</th>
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
                    <td className="px-4 py-3 text-xs text-slate-500">{a.course?.title || a.trainer_request?.skill_area || 'Custom Cohort'}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatDate(a.start_date)} – {formatDate(a.end_date)}</td>
                    <td className="px-4 py-3"><Badge status={a.status}>{a.status}</Badge></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal
        open={Boolean(assignModal)}
        onClose={() => setAssignModal(null)}
        title="Assign PCS Trainer"
        subtitle={assignModal ? `Assigning faculty to ${assignModal.company?.company_name}` : ''}
      >
        <form onSubmit={submitAssignment} className="space-y-4">
          <Select label="Select PCS Trainer" value={assignForm.trainer_id} onChange={(e) => setAssignForm({ ...assignForm, trainer_id: e.target.value })} required>
            <option value="">Choose trainer...</option>
            {trainers.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.expertise || t.email})</option>)}
          </Select>
          <Select label="Linked Course (Optional)" value={assignForm.course_id} onChange={(e) => setAssignForm({ ...assignForm, course_id: e.target.value })}>
            <option value="">No specific course (skill workshop)</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title} ({c.company?.company_name})</option>)}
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
    </div>
  );
}
