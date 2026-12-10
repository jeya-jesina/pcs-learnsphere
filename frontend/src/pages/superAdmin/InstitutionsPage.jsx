import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, Edit3, Eye, MailWarning, Plus, RefreshCw, School, Search } from 'lucide-react';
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
import { Tabs } from '../../components/ui/Tabs';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

const REGISTRATION_TYPES = {
  gst: {
    label: 'GST Number',
    field: 'gst_number',
    placeholder: 'e.g. 33AABCU9603R1ZM',
    short: 'GST',
  },
  pan: {
    label: 'PAN Number',
    field: 'pan_number',
    placeholder: 'e.g. AABCU9603R',
    short: 'PAN',
  },
  license: {
    label: 'License Number',
    field: 'license_number',
    placeholder: 'e.g. TN/EDU/2026/10452',
    short: 'License',
  },
};

function getInstitutionRegistration(item) {
  const type = item?.registration_type
    || (item?.pan_number ? 'pan' : item?.license_number ? 'license' : 'gst');
  const meta = REGISTRATION_TYPES[type] || REGISTRATION_TYPES.gst;
  const value = item?.[meta.field] || item?.gst_number || item?.pan_number || item?.license_number || '';
  return { type, ...meta, value };
}

const INITIAL_FORM = {
  institution_type: 'institution',
  company_name: '',
  name: '',
  contact_email: '',
  phone: '',
  registration_type: 'gst',
  gst_number: '',
  pan_number: '',
  license_number: '',
  logo_image: null,
  contact_person: '',
  college_name: '',
  id_proof: null,
};

export function InstitutionsPage() {
  const [institutions, setInstitutions] = useState([]);
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [detailItem, setDetailItem] = useState(null);
  const [proofViewer, setProofViewer] = useState(null);
  const [emailBanner, setEmailBanner] = useState(null);
  const [resending, setResending] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/super-admin/institutions');
      setInstitutions(data.institutions || []);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .get('/super-admin/institutions')
      .then(({ data }) => {
        if (active) setInstitutions(data.institutions || []);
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

  const institutionCount = institutions.filter((i) => i.institution_type === 'institution').length;
  const collegeCount = institutions.filter((i) => i.institution_type === 'college_management').length;

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return institutions.filter((item) => {
      if (tab === 'institution' && item.institution_type !== 'institution') return false;
      if (tab === 'college_management' && item.institution_type !== 'college_management') return false;
      if (q) {
        const haystack = `${item.name || ''} ${item.company_name || ''} ${item.college_name || ''} ${item.contact_person || ''} ${item.contact_email || ''} ${item.phone || ''} ${item.gst_number || ''} ${item.pan_number || ''} ${item.license_number || ''} ${item.institution_code || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [institutions, tab, search]);

  const pageSize = 10;
  const paged = filteredList.slice((page - 1) * pageSize, page * pageSize);

  const handleTypeChange = (nextType) => {
    setForm({
      ...INITIAL_FORM,
      institution_type: nextType,
    });
  };

  const openCreate = () => {
    setEditingItem(null);
    setForm({
      ...INITIAL_FORM,
      institution_type: tab === 'college_management' ? 'college_management' : 'institution',
    });
    setCreateOpen(true);
  };

  const openEdit = (item) => {
    const isCollege = item.institution_type === 'college_management';
    const reg = getInstitutionRegistration(item);
    setEditingItem(item);
    setForm({
      institution_type: isCollege ? 'college_management' : 'institution',
      company_name: item.company_name || '',
      name: item.name || '',
      contact_email: item.contact_email || '',
      phone: item.phone || '',
      registration_type: reg.type,
      gst_number: item.gst_number || '',
      pan_number: item.pan_number || '',
      license_number: item.license_number || '',
      logo_image: null,
      contact_person: item.contact_person || '',
      college_name: item.college_name || item.name || '',
      id_proof: null,
    });
    setCreateOpen(true);
  };

  const toggleStatus = async (item) => {
    const currentStatus = item.status || 'active';
    const nextStatus = currentStatus === 'active' ? 'inactive' : 'active';
    try {
      await api.put(`/super-admin/institutions/${item.id}`, { status: nextStatus });
      toast.success(`${item.institution_type === 'college_management' ? 'College Management' : 'Institution'} marked ${nextStatus}.`);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('institution_type', form.institution_type);
      fd.append('contact_email', form.contact_email);
      fd.append('phone', form.phone);

      if (form.institution_type === 'institution') {
        const activeRegMeta = REGISTRATION_TYPES[form.registration_type] || REGISTRATION_TYPES.gst;
        fd.append('company_name', form.company_name);
        fd.append('name', form.name);
        fd.append('registration_type', form.registration_type);
        fd.append(activeRegMeta.field, form[activeRegMeta.field]);
        if (form.logo_image) {
          fd.append('logo_image', form.logo_image);
        }
      } else {
        fd.append('contact_person', form.contact_person);
        fd.append('college_name', form.college_name);
        if (form.id_proof) {
          fd.append('id_proof', form.id_proof);
        }
      }

      if (editingItem) {
        const { data } = await api.post(`/super-admin/institutions/${editingItem.id}`, fd);
        toast.success(data.message);
        setCreateOpen(false);
        setEditingItem(null);
        setForm(INITIAL_FORM);
        loadData();
        return;
      }

      const { data } = await api.post('/super-admin/institutions', fd);
      const delivery = data.email_delivery;
      if (delivery?.sent) {
        toast.success(data.message);
        setEmailBanner(null);
      } else {
        toast.error(data.message);
        setEmailBanner({
          name: data.institution?.company_name || data.institution?.college_name || data.institution?.name,
          userCode: data.institution?.user_code,
          email: data.institution?.contact_email,
          status: delivery?.status,
          error: delivery?.message,
          emailLogId: delivery?.email_log?.id,
        });
      }
      setCreateOpen(false);
      setForm(INITIAL_FORM);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const openIdProof = async (item) => {
    try {
      const res = await api.get(`/super-admin/institutions/${item.id}/id-proof`, { responseType: 'blob' });
      const mime = res.headers?.['content-type'] || res.data?.type || 'application/pdf';
      const url = URL.createObjectURL(res.data);
      setProofViewer({
        url,
        mime,
        title: `${item.college_name || item.name} — ${item.id_proof_name || 'College Work ID Proof'}`,
      });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to open ID proof document.'));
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

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/super-admin/dashboard' }, { label: 'Institutions & College Management' }]}
        title="Institutions & College Management"
        subtitle="Manage Institutions and College Management organizations in one place."
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Add Institution / College
          </Button>
        }
      />

      <Tabs
        activeKey={tab}
        onChange={(nextTab) => {
          setTab(nextTab);
          setPage(1);
        }}
        items={[
          { key: 'all', label: `All (${institutions.length})` },
          { key: 'institution', label: `Institution (${institutionCount})` },
          { key: 'college_management', label: `College Management (${collegeCount})` },
        ]}
      />

      {emailBanner && (
        <Card className="p-4 border-amber-300 bg-amber-50">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <MailWarning className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-950">
                <p className="font-bold">
                  "{emailBanner.name}" ({emailBanner.userCode}) was created, but login email to {emailBanner.email} did not send ({emailBanner.status}).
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

      <Card className="p-4">
        <Input
          icon={Search}
          placeholder="Search by company name, college name, contact person, email, phone, or GST / PAN / License..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </Card>

      {filteredList.length === 0 ? (
        <EmptyState
          icon={School}
          title="No records found"
          description="Add a new Institution or College Management entry to get started."
          action={
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Add Institution / College
            </Button>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] text-[#5c638a] border-b border-[#E2E7FB]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Organization & ID</th>
                  <th className="px-4 py-3 font-semibold">Type</th>
                  <th className="px-4 py-3 font-semibold">Contact Person</th>
                  <th className="px-4 py-3 font-semibold">Contact</th>
                  <th className="px-4 py-3 font-semibold">GST / PAN / License No.</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {paged.map((item) => {
                  const isCollege = item.institution_type === 'college_management';
                  const title = isCollege ? (item.college_name || item.name) : (item.company_name || item.name);
                  const contactPerson = isCollege ? (item.contact_person || '—') : (item.name || '—');
                  const reg = getInstitutionRegistration(item);
                  return (
                    <tr key={item.id} className="hover:bg-[#F8FAFF]">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {!isCollege && item.logo_url ? (
                            <img
                              src={item.logo_url}
                              alt={title}
                              className="h-9 w-9 shrink-0 rounded-lg object-cover border border-[#d8dff8] bg-white"
                            />
                          ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EEF2FF] text-[#11156B]">
                              {isCollege ? <School className="h-4 w-4" /> : <Building2 className="h-4 w-4" />}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-bold text-[#11156B]">{title}</p>
                            <p className="font-mono text-[11px] text-[#2638A8]">
                              {item.user_code ? `User ID: ${item.user_code}` : item.institution_code}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={isCollege ? 'navy' : 'blue'}>
                          {isCollege ? 'College Management' : 'Institution'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 font-medium text-[#171A35]">{contactPerson}</td>
                      <td className="px-4 py-3 text-slate-600">
                        <p className="text-[#171A35]">{item.contact_email || '—'}</p>
                        <p className="text-[11px] text-slate-500">{item.phone || '—'}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-700">
                        {!isCollege && reg.value ? `${reg.short}: ${reg.value}` : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <Badge status={item.status || 'active'}>{item.status || 'active'}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button size="sm" variant="outline" onClick={() => setDetailItem(item)}>
                            <Eye className="h-3.5 w-3.5" /> Details
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => openEdit(item)}>
                            <Edit3 className="h-3.5 w-3.5" /> Edit
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => toggleStatus(item)}>
                            {(item.status || 'active') === 'active' ? 'Deactivate' : 'Activate'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination currentPage={page} totalItems={filteredList.length} pageSize={pageSize} onPageChange={setPage} />
        </Card>
      )}

      {/* Create / Edit Institution / College Management Modal */}
      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setEditingItem(null);
        }}
        title={editingItem ? `Edit ${editingItem.institution_type === 'college_management' ? 'College Management' : 'Institution'}` : 'Add Institution / College Management'}
        subtitle={editingItem?.user_code ? `User ID: ${editingItem.user_code}` : undefined}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSave} className="space-y-3.5">
          <Select
            label="Select Type"
            value={form.institution_type}
            onChange={(e) => handleTypeChange(e.target.value)}
            disabled={Boolean(editingItem)}
            required
          >
            <option value="institution">Institution</option>
            <option value="college_management">College Management</option>
          </Select>

          {form.institution_type === 'institution' ? (
            <>
              <Input
                label="Company Name"
                placeholder="e.g. Acme Learning Pvt Ltd"
                value={form.company_name}
                onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                required
              />
              <Input
                label="Name"
                placeholder="e.g. Karthik Rajan"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Email"
                  type="email"
                  placeholder="contact@company.com"
                  value={form.contact_email}
                  onChange={(e) => setForm({ ...form, contact_email: e.target.value })}
                  required
                />
                <Input
                  label="Phone Number"
                  placeholder="+91 98400 12345"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  required
                />
              </div>
              {(() => {
                const activeRegMeta = REGISTRATION_TYPES[form.registration_type] || REGISTRATION_TYPES.gst;
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Select
                      label="Business ID Type"
                      value={form.registration_type}
                      onChange={(e) => setForm({ ...form, registration_type: e.target.value })}
                      required
                    >
                      <option value="gst">GST Number</option>
                      <option value="pan">PAN Number (If no GST)</option>
                      <option value="license">License Number (If no GST)</option>
                    </Select>
                    <Input
                      label={activeRegMeta.label}
                      placeholder={activeRegMeta.placeholder}
                      value={form[activeRegMeta.field]}
                      onChange={(e) => setForm({ ...form, [activeRegMeta.field]: e.target.value })}
                      required
                    />
                  </div>
                );
              })()}
              <div>
                <label className="block text-xs font-medium text-[#171A35] mb-1">Logo Image (Optional)</label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={(e) => setForm({ ...form, logo_image: e.target.files?.[0] || null })}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2638A8] hover:file:bg-[#E2E7FB]"
                />
              </div>
            </>
          ) : (
            <>
              <Input
                label="College Name"
                placeholder="e.g. Anna University, Chennai"
                value={form.college_name}
                onChange={(e) => setForm({ ...form, college_name: e.target.value })}
                required
              />
              <Input
                label="Contact Person Name"
                placeholder="e.g. Dr. Meenakshi Sundaram"
                value={form.contact_person}
                onChange={(e) => setForm({ ...form, contact_person: e.target.value })}
                required
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Email"
                  type="email"
                  placeholder="hod@college.edu.in"
                  value={form.contact_email}
                  onChange={(e) => setForm({ ...form, contact_email: e.target.value })}
                  required
                />
                <Input
                  label="Phone Number"
                  placeholder="+91 94430 55667"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#171A35] mb-1">
                  College Work ID Proof {!editingItem && <span className="text-rose-600">*</span>}
                </label>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                  onChange={(e) => setForm({ ...form, id_proof: e.target.files?.[0] || null })}
                  required={!editingItem}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2638A8] hover:file:bg-[#E2E7FB]"
                />
                {editingItem?.id_proof_name && !form.id_proof && (
                  <p className="mt-1 text-[11px] text-slate-500">Current file: {editingItem.id_proof_name}</p>
                )}
                <p className="mt-1 text-[11px] text-slate-500">
                  Upload staff/faculty ID card or authorization letter (PDF, JPG, PNG, DOC, DOCX up to 10 MB).
                </p>
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => {
                setCreateOpen(false);
                setEditingItem(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" loading={saving}>{editingItem ? 'Save Changes' : 'Save'}</Button>
          </div>
        </form>
      </Modal>

      {/* Institution / College Management Details Modal */}
      <Modal
        open={Boolean(detailItem)}
        onClose={() => setDetailItem(null)}
        title={
          detailItem
            ? (detailItem.institution_type === 'college_management'
              ? (detailItem.college_name || detailItem.name)
              : (detailItem.company_name || detailItem.name))
            : 'Details'
        }
        subtitle={detailItem?.user_code ? `User ID: ${detailItem.user_code}` : detailItem?.institution_code}
        maxWidth="max-w-lg"
      >
        {detailItem && (() => {
          const isCollege = detailItem.institution_type === 'college_management';
          const detailReg = getInstitutionRegistration(detailItem);
          return (
            <div className="space-y-4 text-xs">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {!isCollege && detailItem.logo_url ? (
                    <img
                      src={detailItem.logo_url}
                      alt={detailItem.company_name || detailItem.name}
                      className="h-12 w-12 rounded-xl object-cover border border-[#d8dff8] bg-white"
                    />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#11156B]">
                      {isCollege ? <School className="h-6 w-6" /> : <Building2 className="h-6 w-6" />}
                    </div>
                  )}
                  <div>
                    <Badge tone={isCollege ? 'navy' : 'blue'}>
                      {isCollege ? 'College Management' : 'Institution'}
                    </Badge>
                    <p className="mt-1 font-mono text-[11px] text-[#2638A8]">
                      {detailItem.vendor_code ? `Organization ID: ${detailItem.vendor_code}` : detailItem.institution_code}
                    </p>
                  </div>
                </div>
                <Badge status={detailItem.status || 'active'}>{detailItem.status || 'active'}</Badge>
              </div>

              <div className="rounded-xl bg-[#F8FAFF] border border-[#EDF1FE] p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-slate-600">
                <div>
                  <span className="text-slate-400 block">{isCollege ? 'College Name' : 'Company Name'}</span>
                  <span className="font-semibold text-[#11156B]">
                    {isCollege ? (detailItem.college_name || detailItem.name) : (detailItem.company_name || '—')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">{isCollege ? 'Contact Person' : 'Name'}</span>
                  <span className="font-semibold text-[#11156B]">
                    {isCollege ? (detailItem.contact_person || '—') : (detailItem.name || '—')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Email</span>
                  <span className="font-semibold text-[#171A35]">{detailItem.contact_email || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Phone</span>
                  <span className="font-semibold text-[#171A35]">{detailItem.phone || '—'}</span>
                </div>
                {!isCollege && (
                  <div>
                    <span className="text-slate-400 block">{detailReg.label}</span>
                    <span className="font-mono font-semibold text-[#171A35]">{detailReg.value || '—'}</span>
                  </div>
                )}
                <div>
                  <span className="text-slate-400 block">Institution Code</span>
                  <span className="font-mono font-semibold text-[#171A35]">{detailItem.institution_code || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Students / Batches</span>
                  <span className="font-semibold text-[#11156B]">
                    {detailItem.students_count ?? 0} students · {detailItem.batches_count ?? 0} batches
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Created</span>
                  <span className="font-semibold text-[#171A35]">{formatDate(detailItem.created_at)}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div>
                  {isCollege && detailItem.has_id_proof && (
                    <Button size="sm" variant="outline" onClick={() => openIdProof(detailItem)}>
                      <Eye className="h-3.5 w-3.5" /> View Work ID Proof
                    </Button>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const target = detailItem;
                      setDetailItem(null);
                      openEdit(target);
                    }}
                  >
                    <Edit3 className="h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setDetailItem(null)}>Close</Button>
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* College Work ID Proof Viewer Modal */}
      <Modal
        open={Boolean(proofViewer)}
        onClose={closeProofViewer}
        title={proofViewer?.title || 'College Work ID Proof'}
        maxWidth="max-w-4xl"
      >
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
    </div>
  );
}
