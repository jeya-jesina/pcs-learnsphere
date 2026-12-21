import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Building2, CheckCircle2, FileCheck2, MailWarning, Plus, RefreshCw, Search, ShieldAlert, XCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Skeleton';
import { Tabs } from '../../components/ui/Tabs';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';
import {
  PHONE_INPUT_ATTRS,
  extractApiFieldErrors,
  sanitizePhoneInput,
  validateEmail,
  validateIndianPhone,
} from '../../utils/validation';

export function CompaniesPage() {
  const [tab, setTab] = useState('applications');
  const [companies, setCompanies] = useState([]);
  const [applications, setApplications] = useState([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [proofViewer, setProofViewer] = useState(null);
  const [emailBanner, setEmailBanner] = useState(null);
  const [resending, setResending] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    company_name: '',
    organization_type: 'Institution',
    company_email: '',
    contact_person: '',
    phone: '',
    address: '',
  });
  const [formErrors, setFormErrors] = useState({});

  const loadCompanies = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [compRes, appRes] = await Promise.all([
        api.get('/super-admin/organizations'),
        api.get('/super-admin/organization-applications'),
      ]);
      setCompanies(compRes.data.companies || []);
      setApplications(appRes.data.applications || []);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCompanies();
  }, [loadCompanies]);

  const pendingCount = applications.filter((a) => a.status === 'pending').length;

  const filteredCompanies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (status && c.status !== status) return false;
      if (
        q &&
        !`${c.company_name} ${c.company_email} ${c.organization_label || ''} ${c.organization_code || ''} ${c.vendor_code || ''} ${c.organization_type || ''} ${c.contact_person || ''}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [companies, search, status]);

  const filteredApplications = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications.filter((a) => {
      if (status && a.status !== status) return false;
      if (q && !`${a.company_name} ${a.company_email} ${a.contact_person || ''} ${a.registration_number || ''} ${a.district || ''} ${a.state || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [applications, search, status]);

  const pageSize = 8;
  const pagedCompanies = filteredCompanies.slice((page - 1) * pageSize, page * pageSize);

  const handleCreateOrganization = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    if (!form.company_name.trim()) nextErrors.company_name = 'Organization name is required.';
    const emailErr = validateEmail(form.company_email, { required: true });
    if (emailErr) nextErrors.company_email = emailErr;
    if (!form.contact_person.trim()) nextErrors.contact_person = 'Contact person name is required.';
    const phoneErr = validateIndianPhone(form.phone, { required: true });
    if (phoneErr) nextErrors.phone = phoneErr;
    if (!form.address.trim()) nextErrors.address = 'Address is required.';
    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      return;
    }
    setFormErrors({});
    setSaving(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => {
        if (v !== '' && v !== null) {
          fd.append(k, typeof v === 'string' ? v.trim() : v);
        }
      });
      const { data } = await api.post('/super-admin/organizations', fd);
      const delivery = data.email_delivery;
      if (delivery?.sent) {
        toast.success(data.message);
        setEmailBanner(null);
      } else {
        toast.error(data.message);
        setEmailBanner({
          organizationName: data.company?.company_name,
          organizationLabel: data.company?.organization_label,
          organizationCode: data.company?.organization_code || data.company?.vendor_code,
          email: data.organization_admin?.email,
          status: delivery?.status,
          error: delivery?.message,
          emailLogId: delivery?.email_log?.id,
        });
      }
      setCreateOpen(false);
      setForm({ company_name: '', organization_type: 'Institution', company_email: '', contact_person: '', phone: '', address: '' });
      setFormErrors({});
      loadCompanies();
    } catch (err) {
      const mapped = extractApiFieldErrors(err);
      if (Object.keys(mapped).length > 0) setFormErrors((prev) => ({ ...prev, ...mapped }));
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleApproveApplication = async (app) => {
    setSaving(true);
    try {
      const { data } = await api.post(`/super-admin/organization-applications/${app.id}/approve`);
      const delivery = data.email_delivery;
      if (delivery?.sent) {
        toast.success(data.message);
        setEmailBanner(null);
      } else {
        toast.error(data.message);
        setEmailBanner({
          organizationName: data.company?.company_name,
          organizationLabel: data.company?.organization_label,
          organizationCode: data.company?.organization_code || data.company?.vendor_code,
          email: data.organization_admin?.email,
          status: delivery?.status,
          error: delivery?.message,
          emailLogId: delivery?.email_log?.id,
        });
      }
      loadCompanies();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleRejectApplication = async (e) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setSaving(true);
    try {
      const { data } = await api.post(`/super-admin/organization-applications/${rejectTarget.id}/reject`, {
        rejection_reason: rejectionReason,
      });
      toast.success(data.message);
      setRejectTarget(null);
      setRejectionReason('');
      loadCompanies();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const openProofDocument = async (app) => {
    try {
      const res = await api.get(`/super-admin/organization-applications/${app.id}/proof`, { responseType: 'blob' });
      const mime = res.headers?.['content-type'] || res.data?.type || 'application/pdf';
      const url = URL.createObjectURL(res.data);
      setProofViewer({ url, mime, title: `${app.company_name} — ${app.proof_document_name || 'Organization Proof'}` });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to open proof document.'));
    }
  };

  const closeProofViewer = () => {
    if (proofViewer?.url) URL.revokeObjectURL(proofViewer.url);
    setProofViewer(null);
  };

  const handleResendBannerEmail = async () => {
    if (!emailBanner?.emailLogId) return;
    setResending(true);
    try {
      const { data } = await api.post(`/super-admin/email-logs/${emailBanner.emailLogId}/resend`);
      toast.success(data.message);
      setEmailBanner(null);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setResending(false);
    }
  };

  const handleStatusChange = async (id, nextStatus) => {
    setSaving(true);
    try {
      const { data } = await api.patch(`/super-admin/companies/${id}/status`, { status: nextStatus });
      toast.success(data.message);
      setConfirmAction(null);
      loadCompanies();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadCompanies} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Organizations & Applications' }]}
        title="Organization Applications & Organizations"
        subtitle="Verify external institution/company applications, inspect proof documents, issue Organization IDs, and manage active organizations."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Create Organization
          </Button>
        }
      />

      {emailBanner && (
        <Card className="p-4 border-amber-300 bg-amber-50">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <MailWarning className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-950">
                <p className="font-bold">
                  Organization "{emailBanner.organizationName}"{emailBanner.organizationLabel ? ` (${emailBanner.organizationLabel})` : ''} ({emailBanner.organizationCode}) was activated, but credential email to {emailBanner.email} did not send via SMTP ({emailBanner.status}).
                </p>
                <p className="mt-1 text-amber-800">{emailBanner.error}</p>
              </div>
            </div>
            {emailBanner.emailLogId && (
              <Button size="sm" variant="secondary" loading={resending} onClick={handleResendBannerEmail}>
                <RefreshCw className="h-3.5 w-3.5" /> Retry Email
              </Button>
            )}
          </div>
        </Card>
      )}

      <Tabs
        activeKey={tab}
        onChange={(k) => { setTab(k); setPage(1); setStatus(''); }}
        items={[
          { key: 'applications', label: `Organization Applications (${pendingCount} Pending)` },
          { key: 'companies', label: `All Organizations (${companies.length})` },
        ]}
      />

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <Input
              icon={Search}
              placeholder="Search organization name, Organization ID, email, contact, or registration no..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All Statuses</option>
            <option value="pending">Pending Verification</option>
            <option value="active">Active / Approved</option>
            <option value="rejected">Rejected</option>
            <option value="suspended">Suspended</option>
          </Select>
        </div>
      </Card>

      {tab === 'applications' ? (
        filteredApplications.length === 0 ? (
          <EmptyState icon={FileCheck2} title="No organization applications found" description="External organizations registering via /register/organization appear here for verification." />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredApplications.map((app) => (
              <Card key={app.id} className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="blue">{app.organization_type || 'Organization'}</Badge>
                      {app.organization_label && <Badge tone="green">{app.organization_label}</Badge>}
                      {(app.organization_code || app.vendor_code) && (
                        <Badge tone="navy">{app.organization_code || app.vendor_code}</Badge>
                      )}
                    </div>
                    <h3 className="mt-2 font-display text-base font-extrabold text-[#11156B]">{app.company_name}</h3>
                    <p className="text-xs text-slate-500">
                      {app.contact_person} {app.designation ? `(${app.designation})` : ''} · {app.company_email} · {app.phone}
                    </p>
                  </div>
                  <Badge status={app.status}>{app.status === 'pending' ? 'Pending Verification' : app.status}</Badge>
                </div>

                <div className="rounded-xl bg-[#F6F8FC] border border-[#EDF1FE] p-3 text-xs text-slate-600 space-y-1">
                  <p><strong>Address:</strong> {app.address}{app.district || app.state ? `, ${app.district || ''}, ${app.state || ''}` : ''}</p>
                  <p><strong>Registration / Proof ID:</strong> {app.registration_number || '—'}</p>
                  {app.website && <p><strong>Website:</strong> {app.website}</p>}
                  {app.additional_info && <p><strong>Additional Info:</strong> {app.additional_info}</p>}
                  {app.rejection_reason && (
                    <p className="text-rose-700 font-semibold"><strong>Rejection Reason:</strong> {app.rejection_reason}</p>
                  )}
                  <p className="text-[11px] text-slate-400">Submitted: {formatDate(app.created_at, true)}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {app.has_proof_document && (
                    <Button size="sm" variant="outline" onClick={() => openProofDocument(app)}>
                      <ArrowUpRight className="h-3.5 w-3.5" /> View Proof Document
                    </Button>
                  )}
                  {app.status === 'pending' && (
                    <>
                      <Button size="sm" loading={saving} onClick={() => handleApproveApplication(app)}>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve & Issue Organization ID
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => { setRejectTarget(app); setRejectionReason(''); }}>
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )
      ) : filteredCompanies.length === 0 ? (
        <EmptyState icon={Building2} title="No organizations found" description="Try adjusting your search query or status filter." />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F6F8FC] text-xs font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Organization & ID</th>
                  <th className="px-5 py-3.5">Contact</th>
                  <th className="px-5 py-3.5">Students & Batches</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {pagedCompanies.map((c) => (
                  <tr key={c.id} className="hover:bg-[#F8FAFF]">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        {c.company_logo_url ? (
                          <img src={c.company_logo_url} alt={c.company_name} className="h-10 w-10 rounded-xl object-cover border border-[#d8dff8]" />
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#11156B] font-bold">
                            <Building2 className="h-5 w-5" />
                          </div>
                        )}
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-bold text-[#11156B]">{c.company_name}</p>
                            {c.organization_label && (
                              <Badge tone="navy">{c.organization_label}</Badge>
                            )}
                            {c.organization_type && (
                              <Badge tone="blue">{c.organization_type}</Badge>
                            )}
                          </div>
                          <p className="text-xs font-mono text-[#2638A8]">
                            {c.organization_code || c.vendor_code || (c.company_type === 'owner' ? 'PCS' : 'PENDING')}
                          </p>
                          <p className="text-[11px] text-slate-500">{c.company_email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-500">
                      <p className="font-semibold text-[#171A35]">{c.contact_person || '—'}</p>
                      <p>{c.phone || '—'}</p>
                    </td>
                    <td className="px-5 py-4 text-xs text-[#171A35]">
                      <p><span className="font-semibold">{c.students_count}</span> Students</p>
                      <p><span className="font-semibold">{c.batches_count}</span> Batches</p>
                    </td>
                    <td className="px-5 py-4"><Badge status={c.status}>{c.status}</Badge></td>
                    <td className="px-5 py-4 text-right">
                      {c.company_type === 'owner' ? (
                        <Badge tone="navy">Platform Owner</Badge>
                      ) : c.status === 'pending' ? (
                        <Button size="sm" onClick={() => setTab('applications')}>Review Application</Button>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          {c.status === 'active' ? (
                            <Button size="sm" variant="outline" onClick={() => setConfirmAction({ company: c, nextStatus: 'suspended', label: 'Suspend' })}>
                              <ShieldAlert className="h-3.5 w-3.5" /> Suspend
                            </Button>
                          ) : (
                            <Button size="sm" onClick={() => handleStatusChange(c.id, 'active')}>
                              <CheckCircle2 className="h-3.5 w-3.5" /> Activate
                            </Button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination currentPage={page} totalItems={filteredCompanies.length} pageSize={pageSize} onPageChange={setPage} />
        </Card>
      )}

      <Modal open={createOpen} onClose={() => { setCreateOpen(false); setFormErrors({}); }} title="Create Organization" subtitle="Directly provisions an active organization, assigns sequential Organization number, and emails setup credentials." maxWidth="max-w-xl">
        <form onSubmit={handleCreateOrganization} noValidate className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Organization Name" placeholder="Enter organization name" value={form.company_name} onChange={(e) => { setForm({ ...form, company_name: e.target.value }); if (formErrors.company_name) setFormErrors((p) => ({ ...p, company_name: '' })); }} error={formErrors.company_name} required />
            <Select label="Organization Type" value={form.organization_type} onChange={(e) => setForm({ ...form, organization_type: e.target.value })} required>
              <option value="Institution">Institution</option>
              <option value="College Management">College Management</option>
              <option value="College">College</option>
              <option value="University">University</option>
              <option value="Company">Company</option>
              <option value="Training Partner">Training Partner</option>
              <option value="Other">Other</option>
            </Select>
            <Input label="Admin Email" type="email" placeholder="Enter email address" value={form.company_email} onChange={(e) => { setForm({ ...form, company_email: e.target.value }); if (formErrors.company_email) setFormErrors((p) => ({ ...p, company_email: '' })); }} error={formErrors.company_email} required />
            <Input label="Contact Person" placeholder="Enter contact person name" value={form.contact_person} onChange={(e) => { setForm({ ...form, contact_person: e.target.value }); if (formErrors.contact_person) setFormErrors((p) => ({ ...p, contact_person: '' })); }} error={formErrors.contact_person} required />
            <Input
              label="Phone"
              {...PHONE_INPUT_ATTRS}
              value={form.phone}
              onChange={(e) => {
                const { value, error } = sanitizePhoneInput(e.target.value);
                setForm({ ...form, phone: value });
                setFormErrors((p) => ({ ...p, phone: error }));
              }}
              onBlur={() => setFormErrors((p) => ({ ...p, phone: validateIndianPhone(form.phone, { required: true }) }))}
              error={formErrors.phone}
              required
            />
          </div>
          <Textarea label="Address" rows={2} placeholder="Enter complete address" value={form.address} onChange={(e) => { setForm({ ...form, address: e.target.value }); if (formErrors.address) setFormErrors((p) => ({ ...p, address: '' })); }} error={formErrors.address} required />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => { setCreateOpen(false); setFormErrors({}); }}>Cancel</Button>
            <Button type="submit" loading={saving}>Create, Activate & Email</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(rejectTarget)} onClose={() => setRejectTarget(null)} title={`Reject Organization Application — ${rejectTarget?.company_name || ''}`}>
        <form onSubmit={handleRejectApplication} className="space-y-3.5">
          <Textarea
            label="Rejection Reason"
            rows={3}
            placeholder="Explain why the organization registration was rejected (e.g., incomplete or unreadable proof document)..."
            value={rejectionReason}
            onChange={(e) => setRejectionReason(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button type="submit" variant="danger" loading={saving}>Reject Application & Notify</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(proofViewer)} onClose={closeProofViewer} title={proofViewer?.title || 'Proof Document'} maxWidth="max-w-4xl">
        {proofViewer && (
          <div className="space-y-3">
            {proofViewer.mime?.startsWith('image/') ? (
              <img src={proofViewer.url} alt={proofViewer.title} className="max-h-[70vh] mx-auto rounded-xl border border-[#E2E7FB]" />
            ) : (
              <iframe title={proofViewer.title} src={proofViewer.url} className="h-[70vh] w-full rounded-xl border border-[#E2E7FB]" />
            )}
            <div className="flex justify-end">
              <Button variant="outline" onClick={closeProofViewer}>Close Preview</Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => handleStatusChange(confirmAction.company.id, confirmAction.nextStatus)}
        title={`${confirmAction?.label} Organization`}
        message={`Are you sure you want to ${confirmAction?.label?.toLowerCase()} "${confirmAction?.company?.company_name}"?`}
        confirmLabel={confirmAction?.label}
        loading={saving}
      />
    </div>
  );
}
