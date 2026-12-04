import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Edit3, Eye, FileText, MailWarning, Plus, RefreshCw, Search, UserCheck } from 'lucide-react';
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
import { getApiErrorMessage } from '../../utils/formatters';

const EMPTY_FORM = {
  name: '',
  email: '',
  phone: '',
  employment_type: 'full_time',
  expertise: '',
  resume: null,
};

function formatEmploymentType(type) {
  if (type === 'part_time') return 'Part-Time';
  if (type === 'full_time') return 'Full-Time';
  return '—';
}

export function TrainersManagementPage({ initialMode = 'list' }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { userId: editRouteUserId } = useParams();
  const isSuperAdmin = user?.role === 'super_admin';
  const baseApi = isSuperAdmin ? '/super-admin' : '/vendor';
  const basePath = isSuperAdmin ? '/super-admin' : '/vendor';

  const [trainers, setTrainers] = useState([]);
  const [employmentFilter, setEmploymentFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modalOpen, setModalOpen] = useState(initialMode === 'create' || initialMode === 'edit');
  const [editingTrainer, setEditingTrainer] = useState(null);
  const [resumeViewer, setResumeViewer] = useState(null);
  const [emailAlert, setEmailAlert] = useState(null);
  const [resending, setResending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`${baseApi}/users`, { params: { role: 'trainer' } });
      const list = (res.data.users || []).filter((u) => u.role?.name === 'trainer');
      setTrainers(list);

      if (initialMode === 'edit' && editRouteUserId) {
        const target = list.find((t) => String(t.id) === String(editRouteUserId));
        if (target) {
          setEditingTrainer(target);
          setForm({
            name: target.name || '',
            email: target.email || '',
            phone: target.phone || '',
            employment_type: target.employment_type || 'full_time',
            expertise: target.expertise || '',
            resume: null,
          });
          setModalOpen(true);
        }
      }
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [baseApi, initialMode, editRouteUserId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trainers.filter((t) => {
      if (employmentFilter && t.employment_type !== employmentFilter) return false;
      if (q && !`${t.name} ${t.email} ${t.user_code || ''} ${t.expertise || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [trainers, employmentFilter, search]);

  const pageSize = 10;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const openCreate = () => {
    setEditingTrainer(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (t) => {
    setEditingTrainer(t);
    setForm({
      name: t.name || '',
      email: t.email || '',
      phone: t.phone || '',
      employment_type: t.employment_type || 'full_time',
      expertise: t.expertise || '',
      resume: null,
    });
    setModalOpen(true);
  };

  const handleSaveTrainer = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('role', 'trainer');
      fd.append('name', form.name);
      fd.append('email', form.email);
      if (form.phone) fd.append('phone', form.phone);
      fd.append('employment_type', form.employment_type);
      if (form.expertise) fd.append('expertise', form.expertise);
      if (form.resume) fd.append('resume', form.resume);

      if (editingTrainer) {
        const { data } = await api.post(`${baseApi}/users/${editingTrainer.id}`, fd);
        toast.success(data.message);
      } else {
        const { data } = await api.post(`${baseApi}/users`, fd);
        if (data.email_delivery?.sent) {
          toast.success(data.message);
          setEmailAlert(null);
        } else {
          toast.error(data.message);
          setEmailAlert({
            name: data.user?.name,
            userCode: data.user?.user_code,
            email: data.user?.email,
            error: data.email_delivery?.message,
            emailLogId: data.email_delivery?.email_log?.id,
          });
        }
      }

      setModalOpen(false);
      if (initialMode !== 'list') navigate(`${basePath}/trainers`);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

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

  const openResume = async (trainer) => {
    try {
      const res = await api.get(`/super-admin/users/${trainer.id}/resume`, { responseType: 'blob' });
      const mime = res.headers?.['content-type'] || res.data?.type || 'application/pdf';
      const url = URL.createObjectURL(res.data);
      if (mime.startsWith('image/') || mime === 'application/pdf') {
        setResumeViewer({
          url,
          mime,
          title: `${trainer.name} — ${trainer.resume_name || 'Resume'}`,
        });
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = trainer.resume_name || `${trainer.user_code || 'trainer'}-resume`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to open trainer resume.'));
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
        subtitle="Manage trainers, employment type, resumes, and auto-emailed portal credentials."
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" /> Add Trainer
          </Button>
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
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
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
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState icon={UserCheck} title="No trainers found" description="Add your first trainer to send their User ID and Password automatically." />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Trainer & ID</th>
                  <th className="px-4 py-3 font-semibold">Employment Type</th>
                  <th className="px-4 py-3 font-semibold">Skills & Expertise</th>
                  <th className="px-4 py-3 font-semibold">Resume</th>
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
                      {t.has_resume ? (
                        <Button size="sm" variant="outline" onClick={() => openResume(t)}>
                          <FileText className="h-3.5 w-3.5" /> View Resume
                        </Button>
                      ) : (
                        <span className="text-slate-400">Not uploaded</span>
                      )}
                    </td>
                    <td className="px-4 py-3"><Badge status={t.status}>{t.status}</Badge></td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link to={`${basePath}/trainers/${t.id}`}>
                          <Button size="sm" variant="outline"><Eye className="h-3.5 w-3.5" /> Details</Button>
                        </Link>
                        <Button size="sm" variant="outline" onClick={() => openEdit(t)}>
                          <Edit3 className="h-3.5 w-3.5" /> Edit
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => toggleStatus(t)}>
                          {t.status === 'active' ? 'Deactivate' : 'Activate'}
                        </Button>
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

      <Modal
        open={modalOpen}
        onClose={() => { setModalOpen(false); if (initialMode !== 'list') navigate(`${basePath}/trainers`); }}
        title={editingTrainer ? `Edit Trainer — ${editingTrainer.name}` : 'Add New Trainer'}
        subtitle={editingTrainer ? `Trainer ID: ${editingTrainer.user_code}` : 'Auto-generates Trainer User ID & proper Password and emails them directly.'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveTrainer} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Full Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <Input label="Email Address" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
            <Input label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <Select
              label="Employment Type"
              value={form.employment_type}
              onChange={(e) => setForm({ ...form, employment_type: e.target.value })}
              required
            >
              <option value="full_time">Full-Time</option>
              <option value="part_time">Part-Time</option>
            </Select>
          </div>
          <Input
            label="Skills & Expertise"
            placeholder="Python, React, Cloud"
            value={form.expertise}
            onChange={(e) => setForm({ ...form, expertise: e.target.value })}
          />
          <div>
            <label className="block text-xs font-medium text-[#171A35] mb-1">
              Upload Resume (PDF, DOC, DOCX, JPG, PNG)
            </label>
            <input
              type="file"
              accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
              onChange={(e) => setForm({ ...form, resume: e.target.files?.[0] || null })}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2638A8] hover:file:bg-[#E2E7FB]"
            />
            {editingTrainer?.resume_name && !form.resume && (
              <p className="mt-1 text-[11px] text-slate-500">Current file: {editingTrainer.resume_name}</p>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>
              {editingTrainer ? 'Save Trainer Changes' : 'Create Trainer & Email ID'}
            </Button>
          </div>
        </form>
      </Modal>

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
