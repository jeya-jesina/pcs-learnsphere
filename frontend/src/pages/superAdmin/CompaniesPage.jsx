import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, CheckCircle2, Plus, Search, ShieldAlert, XCircle } from 'lucide-react';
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
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function CompaniesPage() {
  const [companies, setCompanies] = useState([]);
  const [plans, setPlans] = useState([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    company_name: '',
    company_email: '',
    contact_person: '',
    phone: '',
    address: '',
    registration_number: '',
    gst_number: '',
    subscription_plan_id: '',
    subscription_expiry: '',
    status: 'active',
    company_logo: null,
  });

  const loadCompanies = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [compRes, planRes] = await Promise.all([
        api.get('/super-admin/companies'),
        api.get('/super-admin/plans'),
      ]);
      setCompanies(compRes.data.companies || []);
      const planList = planRes.data.plans || [];
      setPlans(planList);
      setForm((p) => (!p.subscription_plan_id && planList.length ? { ...p, subscription_plan_id: String(planList[0].id) } : p));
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (status && c.status !== status) return false;
      if (q && !`${c.company_name} ${c.company_email} ${c.vendor_code || ''} ${c.contact_person || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [companies, search, status]);

  const pageSize = 8;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleCreateVendor = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => {
        if (k === 'company_logo') {
          if (v) fd.append(k, v);
        } else if (v !== '' && v !== null) {
          fd.append(k, v);
        }
      });
      const { data } = await api.post('/super-admin/companies', fd);
      toast.success(data.message);
      setCreateOpen(false);
      setForm((p) => ({ ...p, company_name: '', company_email: '', contact_person: '', phone: '', address: '', registration_number: '', gst_number: '', company_logo: null }));
      loadCompanies();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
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
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Vendor Companies' }]}
        title="Companies & Vendor Provisioning"
        subtitle="Create vendor organizations, approve onboarding requests, and manage tenant lifecycle."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Create Vendor Company
          </Button>
        }
      />

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <Input
              icon={Search}
              placeholder="Search company name, vendor ID, email, or contact..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All Statuses</option>
            <option value="pending">Pending Approval</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="rejected">Rejected</option>
          </Select>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState icon={Building2} title="No companies found" description="Try adjusting your search query or status filter." />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F6F8FC] text-xs font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Organization</th>
                  <th className="px-5 py-3.5">Contact</th>
                  <th className="px-5 py-3.5">Metrics</th>
                  <th className="px-5 py-3.5">Subscription</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {paged.map((c) => (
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
                          <p className="font-bold text-[#11156B]">{c.company_name}</p>
                          <p className="text-xs text-slate-500">{c.vendor_code || ''} · {c.company_email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-500">
                      <p className="font-semibold text-[#171A35]">{c.contact_person || '—'}</p>
                      <p>{c.phone || '—'}</p>
                    </td>
                    <td className="px-5 py-4 text-xs text-[#171A35]">
                      <span className="font-semibold">{c.trainers_count}</span> Trainers ·{' '}
                      <span className="font-semibold">{c.students_count}</span> Students ·{' '}
                      <span className="font-semibold">{c.courses_count}</span> Courses
                    </td>
                    <td className="px-5 py-4">
                      <Badge status={c.subscription_status}>{c.subscription_status}</Badge>
                      {c.subscription_expiry && <p className="mt-1 text-[11px] text-slate-500">Exp: {formatDate(c.subscription_expiry)}</p>}
                    </td>
                    <td className="px-5 py-4"><Badge status={c.status}>{c.status}</Badge></td>
                    <td className="px-5 py-4 text-right">
                      {c.company_type === 'owner' ? (
                        <Badge tone="navy">Platform Owner</Badge>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          {c.status !== 'active' && (
                            <Button size="sm" onClick={() => handleStatusChange(c.id, 'active')}>
                              <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                            </Button>
                          )}
                          {c.status === 'pending' && (
                            <Button size="sm" variant="danger" onClick={() => setConfirmAction({ company: c, nextStatus: 'rejected', label: 'Reject' })}>
                              <XCircle className="h-3.5 w-3.5" /> Reject
                            </Button>
                          )}
                          {c.status === 'active' && (
                            <Button size="sm" variant="outline" onClick={() => setConfirmAction({ company: c, nextStatus: 'suspended', label: 'Suspend' })}>
                              <ShieldAlert className="h-3.5 w-3.5" /> Suspend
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
          <Pagination currentPage={page} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </Card>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Vendor Company" subtitle="Auto-generates Vendor ID & emails temporary portal credentials." maxWidth="max-w-xl">
        <form onSubmit={handleCreateVendor} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Company Name" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} required />
            <Input label="Admin Email" type="email" value={form.company_email} onChange={(e) => setForm({ ...form, company_email: e.target.value })} required />
            <Input label="Contact Person" value={form.contact_person} onChange={(e) => setForm({ ...form, contact_person: e.target.value })} required />
            <Input label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required />
            <Input label="Registration No. (Optional)" value={form.registration_number} onChange={(e) => setForm({ ...form, registration_number: e.target.value })} />
            <Input label="GST / Tax ID (Optional)" value={form.gst_number} onChange={(e) => setForm({ ...form, gst_number: e.target.value })} />
            <Select label="Subscription Plan" value={form.subscription_plan_id} onChange={(e) => setForm({ ...form, subscription_plan_id: e.target.value })}>
              <option value="">No plan yet</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name} (INR {p.price})</option>)}
            </Select>
            <Input label="Account Validity Date" type="date" value={form.subscription_expiry} onChange={(e) => setForm({ ...form, subscription_expiry: e.target.value })} />
          </div>
          <Textarea label="Address" rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} required />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div>
              <label className="block text-xs font-medium text-[#171A35] mb-1">Company Logo</label>
              <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => setForm({ ...form, company_logo: e.target.files?.[0] || null })} className="text-xs" />
            </div>
            <Select label="Initial Status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">Active</option>
              <option value="pending">Pending</option>
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Create & Email Credentials</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => handleStatusChange(confirmAction.company.id, confirmAction.nextStatus)}
        title={`${confirmAction?.label} Vendor Company`}
        message={`Are you sure you want to mark "${confirmAction?.company?.company_name}" as ${confirmAction?.nextStatus}?`}
        confirmLabel={confirmAction?.label}
        loading={saving}
      />
    </div>
  );
}
