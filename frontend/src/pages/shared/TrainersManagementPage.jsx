import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Download, Eye, FileText, Loader2, MailWarning, Plus, RefreshCw, Search, UserCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Skeleton';
import { Tabs } from '../../components/ui/Tabs';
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
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [docViewer, setDocViewer] = useState(null);
  const docUrlRef = useRef(null);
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

  const fullTimeCount = trainers.filter((t) => t.employment_type === 'full_time').length;
  const partTimeCount = trainers.filter((t) => t.employment_type === 'part_time').length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trainers.filter((t) => {
      if (tab === 'full_time' && t.employment_type !== 'full_time') return false;
      if (tab === 'part_time' && t.employment_type !== 'part_time') return false;
      if (q && !`${t.name} ${t.email} ${t.phone || ''} ${t.user_code || ''} ${t.expertise || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [trainers, tab, search]);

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

  const revokeDocUrl = useCallback(() => {
    if (docUrlRef.current) {
      URL.revokeObjectURL(docUrlRef.current);
      docUrlRef.current = null;
    }
  }, []);

  useEffect(() => () => revokeDocUrl(), [revokeDocUrl]);

  const openDocument = async (trainer, docField) => {
    const fileName = trainer[docField.nameKey] || docField.label;
    setDocViewer({
      trainer,
      activeDoc: docField,
      fileName,
      url: null,
      mime: '',
      isPreviewable: false,
      loading: true,
    });

    try {
      const res = await api.get(`/super-admin/users/${trainer.id}/documents/${docField.key}`, { responseType: 'blob' });
      const mime = res.headers?.['content-type'] || res.data?.type || 'application/pdf';
      const url = URL.createObjectURL(res.data);
      revokeDocUrl();
      docUrlRef.current = url;
      const isPreviewable = mime.startsWith('image/') || mime === 'application/pdf';

      setDocViewer((prev) => {
        if (!prev || prev.trainer.id !== trainer.id || prev.activeDoc.key !== docField.key) {
          return prev;
        }
        return {
          ...prev,
          url,
          mime,
          isPreviewable,
          loading: false,
        };
      });
    } catch (err) {
      toast.error(getApiErrorMessage(err, `Unable to open trainer ${docField.label.toLowerCase()}.`));
      setDocViewer((prev) => (prev ? { ...prev, loading: false } : null));
    }
  };

  const downloadActiveDocument = () => {
    if (!docViewer?.url) return;
    const a = document.createElement('a');
    a.href = docViewer.url;
    a.download = docViewer.fileName || `${docViewer.trainer.user_code || 'trainer'}-${docViewer.activeDoc.key}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const closeDocViewer = () => {
    revokeDocUrl();
    setDocViewer(null);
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

      <Card className="p-3 sm:p-4">
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <Tabs
            activeKey={tab}
            onChange={(nextTab) => {
              setTab(nextTab);
              setPage(1);
            }}
            className="shrink-0"
            items={[
              { key: 'all', label: `All (${trainers.length})` },
              { key: 'full_time', label: `Full Time (${fullTimeCount})` },
              { key: 'part_time', label: `Part Time (${partTimeCount})` },
            ]}
          />
          <div className="w-full md:flex-1 min-w-0">
            <Input
              icon={Search}
              placeholder="Search trainer name, Trainer ID (TRN-...), email, or phone..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              aria-label="Search trainers"
            />
          </div>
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
                  <th className="px-4 py-3 font-semibold">Email</th>
                  <th className="px-4 py-3 font-semibold">Phone Number</th>
                  <th className="px-4 py-3 font-semibold">Employment Type</th>
                  <th className="px-4 py-3 font-semibold">Documents</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {paged.map((t, idx) => {
                  const tooltipPosClass =
                    idx >= paged.length - 1 && paged.length > 1
                      ? 'bottom-full mb-1.5'
                      : 'top-full mt-1.5';
                  return (
                  <tr key={t.id} className="hover:bg-[#F8FAFF]">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <p className="font-bold text-[#11156B]">{t.name}</p>
                      <p className="font-mono text-[11px] text-[#2638A8]">{t.user_code}</p>
                    </td>
                    <td className="px-4 py-3 text-[#171A35] whitespace-nowrap">
                      {t.email || '—'}
                    </td>
                    <td className="px-4 py-3 text-[#171A35] whitespace-nowrap">
                      {t.phone || '—'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Badge tone={t.employment_type === 'part_time' ? 'warning' : 'blue'}>
                        {formatEmploymentType(t.employment_type)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {(() => {
                        const uploadedDocs = TRAINER_DOCUMENT_FIELDS.filter((doc) => t[doc.hasKey]);
                        if (uploadedDocs.length === 0) {
                          return <span className="text-slate-400">Not uploaded</span>;
                        }
                        const countLabel = `${uploadedDocs.length} / ${TRAINER_DOCUMENT_FIELDS.length} Docs`;
                        if (isSuperAdmin) {
                          return (
                            <button
                              type="button"
                              onClick={() => openDocument(t, uploadedDocs[0])}
                              className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF2FF] px-3 py-1 text-[11px] font-semibold text-[#2638A8] whitespace-nowrap transition-colors hover:bg-[#DFE6FF] cursor-pointer"
                            >
                              <FileText className="h-3.5 w-3.5 shrink-0" />
                              <span>{countLabel}</span>
                            </button>
                          );
                        }
                        return (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF2FF] px-3 py-1 text-[11px] font-semibold text-[#2638A8] whitespace-nowrap">
                            <FileText className="h-3.5 w-3.5 shrink-0" />
                            <span>{countLabel}</span>
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {isPendingAllocation(t) ? (
                        <Badge tone="warning">Pending</Badge>
                      ) : (
                        <Badge status={t.status}>{t.status === 'active' ? 'Allocated' : t.status}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="relative inline-flex justify-end">
                        <Link
                          to={`${basePath}/trainers/${t.id}`}
                          title="View Details"
                          aria-label={`View details for ${t.name}`}
                          className="peer inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#d7defa] bg-white text-[#2638A8] transition-all duration-150 hover:border-[#4F6BED] hover:bg-[#F5F7FF] hover:text-[#11156B] focus:outline-none focus:ring-2 focus:ring-[#4F6BED]/40"
                        >
                          <Eye className="h-4 w-4" />
                        </Link>
                        <span
                          role="tooltip"
                          className={`pointer-events-none absolute right-0 ${tooltipPosClass} z-30 whitespace-nowrap rounded-lg bg-[#11156B] px-2.5 py-1 text-[11px] font-semibold text-white opacity-0 shadow-md transition-opacity duration-150 peer-hover:opacity-100 peer-focus-visible:opacity-100`}
                        >
                          View Details
                        </span>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination currentPage={page} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </Card>
      )}

      <Modal
        open={Boolean(docViewer)}
        onClose={closeDocViewer}
        title={docViewer ? `${docViewer.trainer.name} — Documents` : 'Trainer Documents'}
        subtitle={docViewer ? `${docViewer.activeDoc.label} · ${docViewer.fileName}` : undefined}
        maxWidth="max-w-4xl"
      >
        {docViewer && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5 border-b border-[#EDF1FE] pb-3">
              {TRAINER_DOCUMENT_FIELDS.filter((doc) => docViewer.trainer[doc.hasKey]).map((doc) => {
                const isActiveDoc = docViewer.activeDoc.key === doc.key;
                return (
                  <button
                    key={doc.key}
                    type="button"
                    onClick={() => openDocument(docViewer.trainer, doc)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                      isActiveDoc
                        ? 'bg-[#2638A8] text-white shadow-sm'
                        : 'bg-[#F5F7FF] text-[#171A35] hover:bg-[#E9EDFF]'
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    {doc.label}
                  </button>
                );
              })}
            </div>

            {docViewer.loading ? (
              <div className="flex h-[55vh] flex-col items-center justify-center gap-2 rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] text-xs text-slate-500">
                <Loader2 className="h-6 w-6 animate-spin text-[#2638A8]" />
                <span>Loading {docViewer.activeDoc.label}...</span>
              </div>
            ) : docViewer.url && docViewer.isPreviewable ? (
              docViewer.mime?.startsWith('image/') ? (
                <div className="flex justify-center rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-3">
                  <img
                    src={docViewer.url}
                    alt={`${docViewer.trainer.name} — ${docViewer.activeDoc.label}`}
                    className="max-h-[62vh] rounded-lg object-contain"
                  />
                </div>
              ) : (
                <iframe
                  title={`${docViewer.trainer.name} — ${docViewer.activeDoc.label}`}
                  src={docViewer.url}
                  className="h-[64vh] w-full rounded-xl border border-[#E2E7FB]"
                />
              )
            ) : docViewer.url ? (
              <div className="flex h-[40vh] flex-col items-center justify-center gap-3 rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-6 text-center">
                <FileText className="h-10 w-10 text-[#2638A8]" />
                <div>
                  <p className="text-sm font-bold text-[#11156B]">{docViewer.fileName}</p>
                  <p className="mt-1 text-xs text-slate-500">Preview is not supported for this file format. Download it to view.</p>
                </div>
                <Button size="sm" onClick={downloadActiveDocument}>
                  <Download className="h-3.5 w-3.5" /> Download File
                </Button>
              </div>
            ) : (
              <div className="flex h-[32vh] items-center justify-center rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] text-xs text-slate-500">
                Unable to load document preview.
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              {docViewer.url && (
                <Button variant="secondary" size="sm" onClick={downloadActiveDocument}>
                  <Download className="h-3.5 w-3.5" /> Download
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={closeDocViewer}>
                Close Preview
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
