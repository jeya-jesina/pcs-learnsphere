import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Building2, FileText, Save, School } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';
import { getInstitutionRegistration, REGISTRATION_TYPES } from '../../utils/institutionHelpers';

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

function buildEditForm(item) {
  const isCollege = item.institution_type === 'college_management';
  const reg = getInstitutionRegistration(item);
  return {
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
  };
}

export function InstitutionFormPage() {
  const navigate = useNavigate();
  const { institutionId } = useParams();
  const [searchParams] = useSearchParams();
  const isEdit = Boolean(institutionId);
  const initialType = searchParams.get('type') === 'college_management' ? 'college_management' : 'institution';

  const [editingItem, setEditingItem] = useState(null);
  const [form, setForm] = useState(() => ({
    ...INITIAL_FORM,
    institution_type: initialType,
  }));
  const [loading, setLoading] = useState(isEdit);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadInstitution = () => {
    if (!isEdit) return;
    setLoading(true);
    setError(null);
    api
      .get('/super-admin/institutions')
      .then(({ data }) => {
        const target = (data.institutions || []).find((i) => String(i.id) === String(institutionId));
        if (!target) {
          setError('Institution or College Management record not found.');
          return;
        }
        setEditingItem(target);
        setForm(buildEditForm(target));
      })
      .catch((err) => {
        const msg = getApiErrorMessage(err, 'Failed to load record.');
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!isEdit) return undefined;
    let active = true;
    api
      .get('/super-admin/institutions')
      .then(({ data }) => {
        if (!active) return;
        const target = (data.institutions || []).find((i) => String(i.id) === String(institutionId));
        if (!target) {
          setError('Institution or College Management record not found.');
          return;
        }
        setEditingItem(target);
        setForm(buildEditForm(target));
      })
      .catch((err) => {
        if (!active) return;
        const msg = getApiErrorMessage(err, 'Failed to load record.');
        setError(msg);
        toast.error(msg);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [institutionId, isEdit]);

  const handleTypeChange = (nextType) => {
    setForm({
      ...INITIAL_FORM,
      institution_type: nextType,
    });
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

      if (isEdit) {
        const { data } = await api.post(`/super-admin/institutions/${institutionId}`, fd);
        toast.success(data.message);
        navigate('/super-admin/institutions');
        return;
      }

      const { data } = await api.post('/super-admin/institutions', fd);
      const delivery = data.email_delivery;
      if (delivery?.sent) {
        toast.success(data.message);
        navigate('/super-admin/institutions');
      } else {
        toast.error(data.message);
        navigate('/super-admin/institutions', {
          state: {
            emailBanner: {
              name: data.institution?.company_name || data.institution?.college_name || data.institution?.name,
              userCode: data.institution?.user_code,
              email: data.institution?.contact_email,
              status: delivery?.status,
              error: delivery?.message,
              emailLogId: delivery?.email_log?.id,
            },
          },
        });
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadInstitution} />;

  const isCollege = form.institution_type === 'college_management';
  const activeRegMeta = REGISTRATION_TYPES[form.registration_type] || REGISTRATION_TYPES.gst;
  const pageTitle = isEdit
    ? `Edit ${isCollege ? 'College Management' : 'Institution'}`
    : 'Add Institution / College Management';

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', to: '/super-admin/dashboard' },
          { label: 'Institutions & College Management', to: '/super-admin/institutions' },
          { label: pageTitle },
        ]}
        title={pageTitle}
        subtitle={
          editingItem?.user_code
            ? `User ID: ${editingItem.user_code}`
            : 'Create an Institution or College Management organization and auto-generate portal credentials.'
        }
        actions={
          <Link to="/super-admin/institutions">
            <Button variant="outline">
              <ArrowLeft className="h-4 w-4" /> Back to List
            </Button>
          </Link>
        }
      />

      <form onSubmit={handleSave} className="space-y-6">
        <Card className="p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            {isCollege ? (
              <School className="h-5 w-5 text-[#2638A8]" />
            ) : (
              <Building2 className="h-5 w-5 text-[#2638A8]" />
            )}
            <div>
              <h2 className="font-display text-base font-bold text-[#11156B]">Organization Type & Details</h2>
              <p className="text-xs text-slate-500">
                Select whether you are onboarding an Institution or a College Management organization.
              </p>
            </div>
          </div>

          <div className="max-w-md">
            <Select
              label="Select Type"
              value={form.institution_type}
              onChange={(e) => handleTypeChange(e.target.value)}
              disabled={isEdit}
              required
            >
              <option value="institution">Institution</option>
              <option value="college_management">College Management</option>
            </Select>
          </div>

          {!isCollege ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Input
                  label="Company Name"
                  placeholder="e.g. Acme Learning Pvt Ltd"
                  value={form.company_name}
                  onChange={(e) => setForm((prev) => ({ ...prev, company_name: e.target.value }))}
                  required
                />
                <Input
                  label="Name"
                  placeholder="e.g. Karthik Rajan"
                  value={form.name}
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                  required
                />
                <Input
                  label="Email"
                  type="email"
                  placeholder="contact@company.com"
                  value={form.contact_email}
                  onChange={(e) => setForm((prev) => ({ ...prev, contact_email: e.target.value }))}
                  required
                />
                <Input
                  label="Phone Number"
                  placeholder="+91 98400 12345"
                  value={form.phone}
                  onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
                  required
                />
                <Select
                  label="Business ID Type"
                  value={form.registration_type}
                  onChange={(e) => setForm((prev) => ({ ...prev, registration_type: e.target.value }))}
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
                  onChange={(e) => setForm((prev) => ({ ...prev, [activeRegMeta.field]: e.target.value }))}
                  required
                />
              </div>

              <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF]/60 p-4">
                <label className="block text-xs font-semibold text-[#11156B] mb-2">
                  Logo Image (Optional)
                </label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={(e) => setForm((prev) => ({ ...prev, logo_image: e.target.files?.[0] || null }))}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2638A8] hover:file:bg-[#E2E7FB]"
                />
                {form.logo_image && (
                  <p className="mt-1.5 text-[11px] font-medium text-emerald-700 truncate">
                    Selected: {form.logo_image.name}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Input
                  label="College Name"
                  placeholder="e.g. Anna University, Chennai"
                  value={form.college_name}
                  onChange={(e) => setForm((prev) => ({ ...prev, college_name: e.target.value }))}
                  required
                />
                <Input
                  label="Contact Person Name"
                  placeholder="e.g. Dr. Meenakshi Sundaram"
                  value={form.contact_person}
                  onChange={(e) => setForm((prev) => ({ ...prev, contact_person: e.target.value }))}
                  required
                />
                <Input
                  label="Email"
                  type="email"
                  placeholder="hod@college.edu.in"
                  value={form.contact_email}
                  onChange={(e) => setForm((prev) => ({ ...prev, contact_email: e.target.value }))}
                  required
                />
                <Input
                  label="Phone Number"
                  placeholder="+91 94430 55667"
                  value={form.phone}
                  onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
                  required
                />
              </div>

              <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF]/60 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <FileText className="h-4 w-4 text-[#2638A8]" />
                  <label className="text-xs font-semibold text-[#11156B]">
                    College Work ID Proof {!isEdit && <span className="text-rose-600">*</span>}
                  </label>
                </div>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                  onChange={(e) => setForm((prev) => ({ ...prev, id_proof: e.target.files?.[0] || null }))}
                  required={!isEdit}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2638A8] hover:file:bg-[#E2E7FB]"
                />
                {form.id_proof ? (
                  <p className="mt-1.5 text-[11px] font-medium text-emerald-700 truncate">
                    Selected: {form.id_proof.name}
                  </p>
                ) : editingItem?.id_proof_name ? (
                  <p className="mt-1.5 text-[11px] text-slate-500 truncate">
                    Current file: {editingItem.id_proof_name}
                  </p>
                ) : null}
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Upload staff/faculty ID card or authorization letter (PDF, JPG, PNG, DOC, DOCX up to 10 MB).
                </p>
              </div>
            </div>
          )}
        </Card>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Link to="/super-admin/institutions">
            <Button type="button" variant="outline">Cancel</Button>
          </Link>
          <Button type="submit" loading={saving}>
            <Save className="h-4 w-4" />
            {isEdit ? 'Save Changes' : 'Save'}
          </Button>
        </div>
      </form>
    </div>
  );
}
