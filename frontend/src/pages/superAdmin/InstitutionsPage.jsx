import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, Eye, MailWarning, Plus, RefreshCw, School, Search } from 'lucide-react';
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
import { Tabs } from '../../components/ui/Tabs';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

const INITIAL_FORM = {
  institution_type: 'institution',
  company_name: '',
  name: '',
  contact_email: '',
  phone: '',
  gst_number: '',
  logo_image: null,
  contact_person: '',
  college_name: '',
  id_proof: null,
};

export function InstitutionsPage() {
  const [institutions, setInstitutions] = useState([]);
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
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
        const haystack = `${item.name || ''} ${item.company_name || ''} ${item.college_name || ''} ${item.contact_person || ''} ${item.contact_email || ''} ${item.phone || ''} ${item.gst_number || ''} ${item.institution_code || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [institutions, tab, search]);

  const handleTypeChange = (nextType) => {
    setForm({
      ...INITIAL_FORM,
      institution_type: nextType,
    });
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('institution_type', form.institution_type);
      fd.append('contact_email', form.contact_email);
      fd.append('phone', form.phone);

      if (form.institution_type === 'institution') {
        fd.append('company_name', form.company_name);
        fd.append('name', form.name);
        fd.append('gst_number', form.gst_number);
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
          <Button
            onClick={() => {
              setForm({
                ...INITIAL_FORM,
                institution_type: tab === 'college_management' ? 'college_management' : 'institution',
              });
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Add Institution / College
          </Button>
        }
      />

      <Tabs
        activeKey={tab}
        onChange={setTab}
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
          placeholder="Search by company name, college name, contact person, email, phone, or GST..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </Card>

      {filteredList.length === 0 ? (
        <EmptyState
          icon={School}
          title="No records found"
          description="Add a new Institution or College Management entry to get started."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Institution / College
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredList.map((item) => {
            const isCollege = item.institution_type === 'college_management';
            return (
              <Card key={item.id} hover className="p-5 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      {!isCollege && item.logo_url ? (
                        <img
                          src={item.logo_url}
                          alt={item.company_name || item.name}
                          className="h-11 w-11 shrink-0 rounded-xl object-cover border border-[#d8dff8] bg-white"
                        />
                      ) : (
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#11156B]">
                          {isCollege ? <School className="h-5 w-5" /> : <Building2 className="h-5 w-5" />}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-bold text-[#11156B]">
                          {isCollege ? (item.college_name || item.name) : (item.company_name || item.name)}
                        </p>
                        <p className="text-xs font-mono text-[#4F6BED]">
                          {item.user_code ? `User ID: ${item.user_code}` : item.institution_code}
                        </p>
                      </div>
                    </div>
                    <Badge tone={isCollege ? 'navy' : 'blue'}>
                      {isCollege ? 'College Management' : 'Institution'}
                    </Badge>
                  </div>

                  <div className="rounded-xl bg-[#F8FAFF] border border-[#EDF1FE] p-3 text-xs text-slate-600 space-y-1.5">
                    {isCollege ? (
                      <>
                        <p><strong className="text-[#11156B]">College Name:</strong> {item.college_name || item.name}</p>
                        <p><strong className="text-[#11156B]">Contact Person:</strong> {item.contact_person || '—'}</p>
                        <p><strong className="text-[#11156B]">Email:</strong> {item.contact_email || '—'}</p>
                        <p><strong className="text-[#11156B]">Phone:</strong> {item.phone || '—'}</p>
                      </>
                    ) : (
                      <>
                        <p><strong className="text-[#11156B]">Company Name:</strong> {item.company_name || '—'}</p>
                        <p><strong className="text-[#11156B]">Name:</strong> {item.name || '—'}</p>
                        <p><strong className="text-[#11156B]">Email:</strong> {item.contact_email || '—'}</p>
                        <p><strong className="text-[#11156B]">Phone:</strong> {item.phone || '—'}</p>
                        <p><strong className="text-[#11156B]">GST Number:</strong> {item.gst_number || '—'}</p>
                      </>
                    )}
                  </div>
                </div>

                {isCollege && item.has_id_proof && (
                  <Button size="sm" variant="outline" onClick={() => openIdProof(item)}>
                    <Eye className="h-4 w-4" />
                    View Work ID Proof
                  </Button>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Institution / College Management Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Institution / College Management"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleCreate} className="space-y-3.5">
          <Select
            label="Select Type"
            value={form.institution_type}
            onChange={(e) => handleTypeChange(e.target.value)}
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
              <Input
                label="GST Number"
                placeholder="e.g. 33AABCU9603R1ZM"
                value={form.gst_number}
                onChange={(e) => setForm({ ...form, gst_number: e.target.value })}
                required
              />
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
                  College Work ID Proof <span className="text-rose-600">*</span>
                </label>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                  onChange={(e) => setForm({ ...form, id_proof: e.target.files?.[0] || null })}
                  required
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2638A8] hover:file:bg-[#E2E7FB]"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Upload staff/faculty ID card or authorization letter (PDF, JPG, PNG, DOC, DOCX up to 10 MB).
                </p>
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </div>
        </form>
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
