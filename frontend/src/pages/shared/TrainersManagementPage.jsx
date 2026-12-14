import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Edit3, Eye, FileText, MailWarning, Plus, RefreshCw, Search, UserCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { AllocateTrainerModal } from '../../components/trainers/AllocateTrainerModal';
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
import { getApiErrorMessage } from '../../utils/formatters';
import { TRAINER_DOCUMENT_FIELDS } from '../../utils/trainerDocuments';

function formatEmploymentType(type) {
  if (type === 'part_time') return 'Part-Time';
  if (type === 'full_time') return 'Full-Time';
  return '—';
}

export function TrainersManagementPage() {
  const { user } = useAuth();
  const location = useLocation();
  const isSuperAdmin = user?.role === 'super_admin';
  const baseApi = isSuperAdmin ? '/super-admin' : '/organization';
  const basePath = isSuperAdmin ? '/super-admin' : '/organization';

  const [trainers, setTrainers] = useState([]);
  const [employmentFilter, setEmploymentFilter] = useState('');
  const [allocationFilter, setAllocationFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [resumeViewer, setResumeViewer] = useState(null);
  const [allocateTarget, setAllocateTarget] = useState(null);
  const [emailAlert, setEmailAlert] = useState(() => location.state?.emailAlert || null);
  const [resending, setResending] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`${baseApi}/users`, { params: { role: 'trainer' } });
      const list = (res.data.users || []).filter((u) => u.role?.name === 'trainer');
      setTrainers(list);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [baseApi]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const isPendingAllocation = (t) => !t.is_trainer_allocated || t.status === 'pending';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trainers.filter((t) => {
      if (employmentFilter && t.employment_type !== employmentFilter) return false;
      if (allocationFilter === 'pending' && !isPendingAllocation(t)) return false;
      if (allocationFilter === 'allocated' && (isPendingAllocation(t) || t.status !== 'active')) return false;
      if (allocationFilter === 'inactive' && t.status !== 'inactive') return false;
      if (q && !`${t.name} ${t.email} ${t.user_code || ''} ${t.expertise || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [trainers, employmentFilter, allocationFilter, search]);

  const pageSize = 10;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleRetryEmail = async () => {
    if (!emailAlert?.emailLogId) return;
    setResending(true);
    try {
      const { data } = await api.post(`${baseApi}/email-logs/${emailAlert.emailLogId}/resend`);
      toast.success(data.message);
      setEmailAlert(null);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setResending(false);
    }
  };

  const openDocument = async (trainer, docField) => {
    try {
      const res = await api.get(`/super-admin/users/${trainer.id}/documents/${docField.key}`, { responseType: 'blob' });
      const mime = res.headers?.['content-type'] || res.data?.type || 'application/pdf';
      const fileName = trainer[docField.nameKey] || docField.label;
      const url = URL.createObjectURL(res.data);
      if (mime.startsWith('image/') || mime === 'application/pdf') {
        setResumeViewer({
          url,
          mime,
          title: `${trainer.name} — ${docField.label} (${fileName})`,
        });
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName || `${trainer.user_code || 'trainer'}-${docField.key}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, `Unable to open trainer ${docField.label.toLowerCase()}.`));
    }
  };

  const closeResumeViewer = () => {
    if (resumeViewer?.url) URL.revokeObjectURL(resumeViewer.url);
    setResumeViewer(null);
  };

  const toggleStatus = async (t) => {
    const nextStatus = t.status === 'active' ? 'inactive' : 'active';
    try {
      await api.patch(`${baseApi}/users/${t.id}/status`, { status: nextStatus });
      toast.success(`Trainer marked ${nextStatus}.`);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: `${basePath}/dashboard` }, { label: 'Trainer Management' }]}
        title="Trainer Management"
        subtitle="Save trainer profiles first, allocate them as Trainers when ready, and manage documents & credentials."
        actions={
          <Link to={`${basePath}/trainers/new`}>
            <Button>
              <Plus className="h-4 w-4" /> Add Trainer
            </Button>
          </Link>
        }
      />

      {emailAlert && (
        <Card className="p-4 border-amber-300 bg-amber-50">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-950">
              <MailWarning className="h-5 w-5 text-amber-700 shrink-0" />
              <div>
                <p className="font-bold">
                  Trainer {emailAlert.name} ({emailAlert.userCode}) saved, but credential email to {emailAlert.email} did not deliver via SMTP.
                </p>
                <p className="text-amber-800">{emailAlert.error}</p>
              </div>
            </div>
            {emailAlert.emailLogId && (
              <Button size="sm" variant="secondary" loading={resending} onClick={handleRetryEmail}>
                <RefreshCw className="h-3.5 w-3.5" /> Retry Email
              </Button>
            )}
          </div>
        </Card>
      )}

      <Card className="p-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="md:col-span-2">
            <Input
              icon={Search}
              placeholder="Search trainer name, Trainer ID (TRN-...), email, or skills..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <Select value={employmentFilter} onChange={(e) => { setEmploymentFilter(e.target.value); setPage(1); }}>
            <option value="">All Employment Types</option>
            <option value="full_time">Full-Time</option>
            <option value="part_time">Part-Time</option>
          </Select>
          <Select value={allocationFilter} onChange={(e) => { setAllocationFilter(e.target.value); setPage(1); }}>
            <option value="">All Allocation Statuses</option>
            <option value="pending">Pending Allocation</option>
            <option value="allocated">Allocated (Active)</option>
            <option value="inactive">Inactive</option>
          </Select>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState icon={UserCheck} title="No trainers found" description="Add trainer details first, then allocate them as a Trainer when required." />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Trainer & ID</th>
                  <th className="px-4 py-3 font-semibold">Employment Type</th>
                  <th className="px-4 py-3 font-semibold">Skills & Expertise</th>
                  <th className="px-4 py-3 font-semibold">Documents</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {paged.map((t) => (
                  <tr key={t.id} className="hover:bg-[#F8FAFF]">
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#11156B]">{t.name}</p>
                      <p className="font-mono text-[11px] text-[#2638A8]">{t.user_code}</p>
                      <p className="text-[11px] text-slate-500">{t.email} {t.phone ? `· ${t.phone}` : ''}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={t.employment_type === 'part_time' ? 'warning' : 'blue'}>
                        {formatEmploymentType(t.employment_type)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#171A35]">{t.expertise || 'General Faculty'}</p>
                    </td>
                    <td className="px-4 py-3">
                      {TRAINER_DOCUMENT_FIELDS.some((doc) => t[doc.hasKey]) ? (
                        <div className="flex flex-wrap gap-1.5">
                          {TRAINER_DOCUMENT_FIELDS.filter((doc) => t[doc.hasKey]).map((doc) => (
                            <Button
                              key={doc.key}
                              size="sm"
                              variant="outline"
                              onClick={() => openDocument(t, doc)}
                            >
                              <FileText className="h-3.5 w-3.5" /> {doc.label}
                            </Button>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400">Not uploaded</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {isPendingAllocation(t) ? (
                        <Badge tone="warning">Pending Allocation</Badge>
                      ) : (
                        <Badge status={t.status}>{t.status === 'active' ? 'Allocated' : t.status}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link to={`${basePath}/trainers/${t.id}`}>
                          <Button size="sm" variant="outline"><Eye className="h-3.5 w-3.5" /> Details</Button>
                        </Link>
                        <Link to={`${basePath}/trainers/${t.id}/edit`}>
                          <Button size="sm" variant="outline">
                            <Edit3 className="h-3.5 w-3.5" /> Edit
                          </Button>
                        </Link>
                        {isPendingAllocation(t) ? (
                          <Button size="sm" onClick={() => setAllocateTarget(t)}>
                            <UserCheck className="h-3.5 w-3.5" /> Allocate as Trainer
                          </Button>
                        ) : (
                          <Button size="sm" variant="outline" onClick={() => toggleStatus(t)}>
                            {t.status === 'active' ? 'Deactivate' : 'Activate'}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination currentPage={page} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </Card>
      )}

      <AllocateTrainerModal
        trainer={allocateTarget}
        onClose={() => setAllocateTarget(null)}
        onAllocated={() => loadData()}
        onEmailFailed={(alert) => setEmailAlert(alert)}
      />

      <Modal
        open={Boolean(resumeViewer)}
        onClose={closeResumeViewer}
        title={resumeViewer?.title || 'Trainer Resume'}
        maxWidth="max-w-4xl"
      >
        {resumeViewer && (
          <div className="space-y-3">
            {resumeViewer.mime?.startsWith('image/') ? (
              <img src={resumeViewer.url} alt={resumeViewer.title} className="max-h-[70vh] mx-auto rounded-xl border border-[#E2E7FB]" />
            ) : (
              <iframe title={resumeViewer.title} src={resumeViewer.url} className="h-[70vh] w-full rounded-xl border border-[#E2E7FB]" />
            )}
            <div className="flex justify-end">
              <Button variant="outline" onClick={closeResumeViewer}>Close Preview</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
