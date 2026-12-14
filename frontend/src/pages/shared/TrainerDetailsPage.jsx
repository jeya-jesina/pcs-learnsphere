import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Calendar, FileText, Layers, UserCheck, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { AllocateTrainerModal } from '../../components/trainers/AllocateTrainerModal';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { PageLoader } from '../../components/ui/Skeleton';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';
import { TRAINER_DOCUMENT_FIELDS } from '../../utils/trainerDocuments';

export function TrainerDetailsPage() {
  const { userId } = useParams();
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';
  const baseApi = isSuperAdmin ? '/super-admin' : '/organization';
  const basePath = isSuperAdmin ? '/super-admin' : '/organization';

  const [data, setData] = useState(null);
  const [tab, setTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [docViewer, setDocViewer] = useState(null);
  const [allocateTarget, setAllocateTarget] = useState(null);

  const loadDetails = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`${baseApi}/users/${userId}`);
      setData(res.data);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [baseApi, userId]);

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  const openDocument = async (trainer, doc) => {
    try {
      const res = await api.get(`/super-admin/users/${trainer.id}/documents/${doc.key}`, { responseType: 'blob' });
      const mime = res.headers?.['content-type'] || res.data?.type || 'application/pdf';
      const fileName = trainer[doc.nameKey] || doc.label;
      const url = URL.createObjectURL(res.data);
      if (mime.startsWith('image/') || mime === 'application/pdf') {
        setDocViewer({ url, mime, title: `${trainer.name} — ${doc.label} (${fileName})` });
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName || `${trainer.user_code || 'trainer'}-${doc.key}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, `Unable to open trainer ${doc.label.toLowerCase()}.`));
    }
  };

  const closeDocViewer = () => {
    if (docViewer?.url) URL.revokeObjectURL(docViewer.url);
    setDocViewer(null);
  };

  if (loading) return <PageLoader />;
  if (error || !data) return <ErrorState message={error || 'Trainer not found'} onRetry={loadDetails} />;

  const trainer = data.user;
  const isPendingAllocation = !trainer.is_trainer_allocated || trainer.status === 'pending';
  const tabs = [
    { key: 'overview', label: 'Overview' },
    { key: 'courses', label: `Courses (${data.courses?.length || 0})` },
    { key: 'batches', label: `Batches (${data.batches?.length || 0})` },
    { key: 'schedule', label: `Schedule (${data.schedule?.length || 0})` },
    { key: 'leaves', label: `Attendance & Leave (${data.leaves?.length || 0})` },
    { key: 'progress', label: `Student Progress (${data.student_progress?.length || 0})` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Trainers', to: `${basePath}/trainers` },
          { label: trainer.name },
        ]}
        title={trainer.name}
        subtitle={`Trainer ID: ${trainer.user_code} · ${trainer.email} · ${trainer.company?.company_name || ''}`}
        actions={
          <div className="flex gap-2">
            <Link to={`${basePath}/trainers`}><Button variant="outline"><ArrowLeft className="h-4 w-4" /> Back to List</Button></Link>
            <Link to={`${basePath}/trainers/${trainer.id}/edit`}><Button variant="secondary">Edit Trainer</Button></Link>
            {isSuperAdmin && isPendingAllocation && (
              <Button onClick={() => setAllocateTarget(trainer)}>
                <UserCheck className="h-4 w-4" /> Allocate as Trainer
              </Button>
            )}
          </div>
        }
      />

      <Tabs items={tabs} activeKey={tab} onChange={setTab} />

      {tab === 'overview' && (
        <div className="space-y-4">
          {isSuperAdmin && isPendingAllocation && (
            <Card className="p-4 border-amber-300 bg-amber-50 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-amber-950">
                <p className="font-bold">Saved — Pending Trainer Allocation</p>
                <p className="mt-0.5 text-amber-800">
                  Details and documents are stored, and no credential email or notification has been sent yet. Allocate as Trainer when ready to activate portal access.
                </p>
              </div>
              <Button size="sm" onClick={() => setAllocateTarget(trainer)}>
                <UserCheck className="h-3.5 w-3.5" /> Allocate as Trainer
              </Button>
            </Card>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <Card className="p-5 md:col-span-2 space-y-3 text-sm">
            <div className="flex items-center gap-2 text-[#11156B] font-bold">
              <UserCheck className="h-5 w-5 text-[#2638A8]" /> Trainer Profile
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div><span className="text-slate-500">Trainer ID:</span> <span className="font-mono font-bold text-[#11156B]">{trainer.user_code}</span></div>
              <div>
                <span className="text-slate-500">Status:</span>{' '}
                {isPendingAllocation ? (
                  <Badge tone="warning">Pending Allocation</Badge>
                ) : (
                  <Badge status={trainer.status}>{trainer.status === 'active' ? 'Allocated' : trainer.status}</Badge>
                )}
              </div>
              <div><span className="text-slate-500">Email:</span> <span className="font-semibold">{trainer.email}</span></div>
              <div><span className="text-slate-500">Phone:</span> <span className="font-semibold">{trainer.phone || '—'}</span></div>
              <div>
                <span className="text-slate-500">Employment Type:</span>{' '}
                <span className="font-semibold">
                  {trainer.employment_type === 'part_time' ? 'Part-Time' : trainer.employment_type === 'full_time' ? 'Full-Time' : '—'}
                </span>
              </div>
              <div><span className="text-slate-500">Expertise:</span> <span className="font-semibold">{trainer.expertise || '—'}</span></div>
              {TRAINER_DOCUMENT_FIELDS.map((doc) => (
                <div key={doc.key} className="flex items-center gap-2">
                  <span className="text-slate-500">{doc.label}:</span>
                  {trainer[doc.hasKey] ? (
                    isSuperAdmin ? (
                      <button
                        type="button"
                        onClick={() => openDocument(trainer, doc)}
                        className="inline-flex items-center gap-1 font-semibold text-[#2638A8] hover:underline cursor-pointer"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        {trainer[doc.nameKey] || 'View'}
                      </button>
                    ) : (
                      <span className="font-semibold">{trainer[doc.nameKey] || 'Uploaded'}</span>
                    )
                  ) : (
                    <span className="font-semibold">—</span>
                  )}
                </div>
              ))}
            </div>
          </Card>
          <Card className="p-5 space-y-2 text-xs">
            <p className="font-bold text-[#11156B]">Quick Totals</p>
            <p>Eligible Courses: <strong>{data.courses?.length || 0}</strong></p>
            <p>Assigned Batches: <strong>{data.batches?.length || 0}</strong></p>
            <p>Scheduled Classes: <strong>{data.schedule?.length || 0}</strong></p>
            <p>Allocated Students: <strong>{data.student_progress?.length || 0}</strong></p>
          </Card>
        </div>
        </div>
      )}

      {tab === 'courses' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(data.courses || []).map((c) => (
            <Card key={c.id} className="p-4 flex items-center justify-between">
              <div>
                <p className="font-bold text-[#11156B] flex items-center gap-2"><BookOpen className="h-4 w-4 text-[#2638A8]" /> {c.title}</p>
                <p className="text-xs text-slate-500 mt-1">{c.course_code || ''} · {c.duration} · {c.lessons_count} lessons</p>
              </div>
              <Badge status={c.status}>{c.status}</Badge>
            </Card>
          ))}
        </div>
      )}

      {tab === 'batches' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(data.batches || []).map((b) => (
            <Card key={b.id} className="p-4 flex items-center justify-between">
              <div>
                <Link to={`${basePath}/batches/${b.id}`} className="font-bold text-[#11156B] hover:underline flex items-center gap-2">
                  <Layers className="h-4 w-4 text-[#2638A8]" /> {b.name}
                </Link>
                <p className="text-xs text-slate-500 mt-1">{b.batch_code} · {b.course?.title} · {b.enrollments_count} students</p>
              </div>
              <Badge status={b.status}>{b.status}</Badge>
            </Card>
          ))}
        </div>
      )}

      {tab === 'schedule' && (
        <Card className="overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
              <tr>
                <th className="px-4 py-3">Class</th>
                <th className="px-4 py-3">Batch & Course</th>
                <th className="px-4 py-3">Scheduled Time</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {(data.schedule || []).map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-semibold text-[#11156B]">{s.title}</td>
                  <td className="px-4 py-3">{s.batch?.name || '—'} · {s.course?.title}</td>
                  <td className="px-4 py-3 flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5 text-[#2638A8]" /> {formatDate(s.scheduled_at, true)}</td>
                  <td className="px-4 py-3"><Badge status={s.status}>{s.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'leaves' && (
        <Card className="overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
              <tr>
                <th className="px-4 py-3">Dates</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {(data.leaves || []).map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-3 font-semibold">{formatDate(l.from_date)} - {formatDate(l.to_date)}</td>
                  <td className="px-4 py-3">{l.reason}</td>
                  <td className="px-4 py-3"><Badge status={l.status}>{l.status}</Badge></td>
                  <td className="px-4 py-3 text-slate-500">{l.response_reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'progress' && (
        <Card className="overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
              <tr>
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">Course / Batch</th>
                <th className="px-4 py-3">Progress</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {(data.student_progress || []).map((en) => (
                <tr key={en.id}>
                  <td className="px-4 py-3 font-semibold text-[#11156B] flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-[#2638A8]" /> {en.user?.name} ({en.user?.user_code})
                  </td>
                  <td className="px-4 py-3">{en.course?.title} · {en.batch?.name}</td>
                  <td className="px-4 py-3 w-48"><ProgressBar value={en.progress_percent} /></td>
                  <td className="px-4 py-3"><Badge status={en.status}>{en.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <AllocateTrainerModal
        trainer={allocateTarget}
        onClose={() => setAllocateTarget(null)}
        onAllocated={() => loadDetails()}
      />

      <Modal
        open={Boolean(docViewer)}
        onClose={closeDocViewer}
        title={docViewer?.title || 'Trainer Document'}
        maxWidth="max-w-4xl"
      >
        {docViewer && (
          <div className="space-y-3">
            {docViewer.mime?.startsWith('image/') ? (
              <img src={docViewer.url} alt={docViewer.title} className="max-h-[70vh] mx-auto rounded-xl border border-[#E2E7FB]" />
            ) : (
              <iframe title={docViewer.title} src={docViewer.url} className="h-[70vh] w-full rounded-xl border border-[#E2E7FB]" />
            )}
            <div className="flex justify-end">
              <Button variant="outline" onClick={closeDocViewer}>Close Preview</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
