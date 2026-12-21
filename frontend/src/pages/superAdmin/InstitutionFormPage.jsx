import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Building2, FileText, Image as ImageIcon, Save, School } from 'lucide-react';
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

const EMAIL_REGEX = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

function validateEmail(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) {
    return 'Email is required.';
  }
  if (/\s/.test(trimmed)) {
    return 'Email address cannot contain spaces.';
  }

  const [localPart, domainPart] = trimmed.split('@');
  if (
    !localPart ||
    !domainPart ||
    localPart.startsWith('.') ||
    localPart.endsWith('.') ||
    localPart.includes('..') ||
    domainPart.startsWith('-') ||
    domainPart.endsWith('-') ||
    domainPart.includes('..') ||
    !EMAIL_REGEX.test(trimmed)
  ) {
    return 'Enter a valid email address (e.g. name@example.com).';
  }

  return '';
}

function normalizeIndianPhone(value) {
  const trimmed = String(value ?? '').trim();
  const withoutCountryCode = trimmed.startsWith('+91') ? trimmed.slice(3) : trimmed;
  return withoutCountryCode.replace(/[\s-]/g, '');
}

function limitIndianPhoneDigits(value) {
  const raw = String(value ?? '');
  const leadingSpacesMatch = raw.match(/^\s*/);
  const leadingSpaces = leadingSpacesMatch ? leadingSpacesMatch[0] : '';
  const rest = raw.slice(leadingSpaces.length);

  const hasCountryCode = rest.startsWith('+91');
  const prefix = hasCountryCode ? '+91' : '';
  const mobilePart = hasCountryCode ? rest.slice(3) : rest;

  let digitCount = 0;
  let limitedMobile = '';
  for (const ch of mobilePart) {
    if (/\d/.test(ch)) {
      if (digitCount >= 10) continue;
      digitCount += 1;
    }
    limitedMobile += ch;
  }

  return `${leadingSpaces}${prefix}${limitedMobile}`;
}

function validatePhone(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) {
    return 'Phone number is required.';
  }

  if (/[^0-9+\s-]/.test(trimmed)) {
    return 'Phone number can only contain digits, spaces, hyphens, and an optional +91 prefix.';
  }

  if (trimmed.includes('+')) {
    if (!trimmed.startsWith('+91') || trimmed.slice(3).includes('+')) {
      return 'Only Indian mobile numbers with an optional +91 prefix are supported.';
    }
  }

  const normalized = normalizeIndianPhone(trimmed);
  if (normalized.length !== 10) {
    return 'Phone number must contain exactly 10 mobile digits.';
  }

  if (!/^[6-9]\d{9}$/.test(normalized)) {
    return 'Indian mobile number must start with 6, 7, 8, or 9.';
  }

  return '';
}

function findInstitutionById(data, institutionId) {
  return (data.institutions || []).find((i) => String(i.id) === String(institutionId)) || null;
}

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
  const [emailError, setEmailError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [loading, setLoading] = useState(isEdit);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const applyLoadedInstitution = (target) => {
    if (!target) {
      setError('Institution or College Management record not found.');
      return;
    }
    setEditingItem(target);
    setForm(buildEditForm(target));
    setEmailError('');
    setPhoneError('');
  };

  const loadInstitution = () => {
    if (!isEdit) return;
    setLoading(true);
    setError(null);
    api
      .get('/super-admin/institutions')
      .then(({ data }) => applyLoadedInstitution(findInstitutionById(data, institutionId)))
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
        applyLoadedInstitution(findInstitutionById(data, institutionId));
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
    setEmailError('');
    setPhoneError('');
  };

  const handleEmailChange = (e) => {
    const nextEmail = e.target.value;
    setForm((prev) => ({ ...prev, contact_email: nextEmail }));
    setEmailError(validateEmail(nextEmail));
  };

  const handleEmailBlur = () => {
    const trimmedEmail = form.contact_email.trim();
    setForm((prev) => ({ ...prev, contact_email: trimmedEmail }));
    setEmailError(validateEmail(trimmedEmail));
  };

  const handlePhoneChange = (e) => {
    const nextPhone = limitIndianPhoneDigits(e.target.value);
    setForm((prev) => ({ ...prev, phone: nextPhone }));
    setPhoneError(validatePhone(nextPhone));
  };

  const handlePhoneBlur = () => {
    const trimmedPhone = form.phone.trim();
    setForm((prev) => ({ ...prev, phone: trimmedPhone }));
    setPhoneError(validatePhone(trimmedPhone));
  };

  const handleSave = async (e) => {
    e.preventDefault();

    const trimmedEmail = form.contact_email.trim();
    const trimmedPhone = form.phone.trim();
    const nextEmailError = validateEmail(trimmedEmail);
    const nextPhoneError = validatePhone(trimmedPhone);

    setForm((prev) => ({
      ...prev,
      contact_email: trimmedEmail,
      phone: trimmedPhone,
    }));
    setEmailError(nextEmailError);
    setPhoneError(nextPhoneError);

    if (nextEmailError || nextPhoneError) {
      return;
    }

    if (!e.currentTarget.reportValidity()) {
      return;
    }

    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('institution_type', form.institution_type);
      fd.append('contact_email', trimmedEmail);
      fd.append('phone', trimmedPhone);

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

  const emailFieldProps = {
    label: 'Email',
    type: 'email',
    autoComplete: 'email',
    placeholder: isCollege ? 'hod@college.edu.in' : 'contact@company.com',
    value: form.contact_email,
    onChange: handleEmailChange,
    onBlur: handleEmailBlur,
    error: emailError,
    'aria-invalid': Boolean(emailError),
    className: 'h-11',
    required: true,
  };

  const phoneFieldProps = {
    label: 'Phone Number',
    type: 'tel',
    inputMode: 'tel',
    autoComplete: 'tel',
    placeholder: isCollege ? '+91 94430 55667' : '+91 98400 12345',
    value: form.phone,
    onChange: handlePhoneChange,
    onBlur: handlePhoneBlur,
    error: phoneError,
    'aria-invalid': Boolean(phoneError),
    className: 'h-11',
    required: true,
  };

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

      <form onSubmit={handleSave} noValidate className="space-y-6">
        <Card className="p-6 space-y-5">
          <div className="flex items-center gap-2.5 border-b border-[#E2E7FB] pb-4">
            {isCollege ? (
              <School className="h-5 w-5 shrink-0 text-[#2638A8]" />
            ) : (
              <Building2 className="h-5 w-5 shrink-0 text-[#2638A8]" />
            )}
            <div>
              <h2 className="font-display text-base font-bold text-[#11156B]">Organization Type & Details</h2>
              <p className="text-xs text-slate-500">
                Select whether you are onboarding an Institution or a College Management organization.
              </p>
            </div>
          </div>

          {/* <div className="grid grid-cols-1 md:grid-cols-2 items-start gap-5">
            <Select
              label="Select Type"
              value={form.institution_type}
              onChange={(e) => handleTypeChange(e.target.value)}
              disabled={isEdit}
              className="h-11"
              required
            >
              <option value="institution">Institution</option>
              <option value="college_management">College Management</option>
            </Select>
          </div> */}

<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
  {/* Institution Card */}
  <button
    type="button"
    disabled={isEdit}
    onClick={() => handleTypeChange('institution')}
    className={`relative flex items-start gap-4 rounded-xl border-2 p-5 text-left transition-all duration-200 ${
      form.institution_type === 'institution'
        ? 'border-[#2638A8] bg-[#EEF2FF] shadow-sm'
        : 'border-slate-200 bg-white hover:border-[#A5B4FC] hover:bg-[#F8FAFF]'
    } ${isEdit ? 'cursor-not-allowed' : 'cursor-pointer'}`}
  >
    <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
      form.institution_type === 'institution'
        ? 'bg-[#2638A8] text-white'
        : 'bg-slate-100 text-slate-500'
    }`}>
      <Building2 className="h-6 w-6" />
    </div>

    <div className="flex-1">
      <h3 className={`text-sm font-bold ${
        form.institution_type === 'institution'
          ? 'text-[#11156B]'
          : 'text-slate-700'
      }`}>
        Institution
      </h3>
      <p className="mt-1 text-xs leading-5 text-slate-500">
        Register an institution or company as an organization.
      </p>
      <span className={`mt-3 inline-block rounded-full px-2.5 py-1 text-[10px] font-semibold ${
        form.institution_type === 'institution'
          ? 'bg-[#DDE5FF] text-[#2638A8]'
          : 'bg-slate-100 text-slate-500'
      }`}>
        {form.institution_type === 'institution' ? 'Selected' : 'Select Type'}
      </span>
    </div>

    {form.institution_type === 'institution' && (
      <div className="absolute right-3 top-3 h-5 w-5 rounded-full bg-[#2638A8] text-center text-xs leading-5 text-white">
        ✓
      </div>
    )}
  </button>

  {/* College Management Card */}
  <button
    type="button"
    disabled={isEdit}
    onClick={() => handleTypeChange('college_management')}
    className={`relative flex items-start gap-4 rounded-xl border-2 p-5 text-left transition-all duration-200 ${
      form.institution_type === 'college_management'
        ? 'border-[#2638A8] bg-[#EEF2FF] shadow-sm'
        : 'border-slate-200 bg-white hover:border-[#A5B4FC] hover:bg-[#F8FAFF]'
    } ${isEdit ? 'cursor-not-allowed' : 'cursor-pointer'}`}
  >
    <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
      form.institution_type === 'college_management'
        ? 'bg-[#2638A8] text-white'
        : 'bg-slate-100 text-slate-500'
    }`}>
      <School className="h-6 w-6" />
    </div>

    <div className="flex-1">
      <h3 className={`text-sm font-bold ${
        form.institution_type === 'college_management'
          ? 'text-[#11156B]'
          : 'text-slate-700'
      }`}>
        College Management
      </h3>
      <p className="mt-1 text-xs leading-5 text-slate-500">
        Register a college management organization.
      </p>
      <span className={`mt-3 inline-block rounded-full px-2.5 py-1 text-[10px] font-semibold ${
        form.institution_type === 'college_management'
          ? 'bg-[#DDE5FF] text-[#2638A8]'
          : 'bg-slate-100 text-slate-500'
      }`}>
        {form.institution_type === 'college_management' ? 'Selected' : 'Select Type'}
      </span>
    </div>

    {form.institution_type === 'college_management' && (
      <div className="absolute right-3 top-3 h-5 w-5 rounded-full bg-[#2638A8] text-center text-xs leading-5 text-white">
        ✓
      </div>
    )}
  </button>
</div>

          {!isCollege ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 items-start gap-5">
                <Input
                  label="Company Name"
                  placeholder="e.g. Acme Learning Pvt Ltd"
                  value={form.company_name}
                  onChange={(e) => setForm((prev) => ({ ...prev, company_name: e.target.value }))}
                  className="h-11"
                  required
                />
                <Input
                  label="Contact Name"
                  placeholder="e.g. Karthik Rajan"
                  value={form.name}
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                  className="h-11"
                  required
                />
                <Input {...emailFieldProps} />
                <Input {...phoneFieldProps} />
                <Select
                  label="Business ID Type"
                  value={form.registration_type}
                  onChange={(e) => setForm((prev) => ({ ...prev, registration_type: e.target.value }))}
                  className="h-11"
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
                  className="h-11"
                  required
                />
              </div>

              <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF]/60 p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <ImageIcon className="h-4 w-4 shrink-0 text-[#2638A8]" />
                  <label className="text-sm font-medium text-[#171A35]">
                    Logo Image <span className="text-xs font-normal text-slate-500">(Optional)</span>
                  </label>
                </div>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={(e) => setForm((prev) => ({ ...prev, logo_image: e.target.files?.[0] || null }))}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#2638A8] hover:file:bg-[#E2E7FB] cursor-pointer"
                />
                {form.logo_image && (
                  <p className="text-xs font-medium text-emerald-700 truncate">
                    Selected: {form.logo_image.name}
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 items-start gap-5">
                <Input
                  label="College Name"
                  placeholder="e.g. Anna University, Chennai"
                  value={form.college_name}
                  onChange={(e) => setForm((prev) => ({ ...prev, college_name: e.target.value }))}
                  className="h-11"
                  required
                />
                <Input
                  label="Contact Person Name"
                  placeholder="e.g. Dr. Meenakshi Sundaram"
                  value={form.contact_person}
                  onChange={(e) => setForm((prev) => ({ ...prev, contact_person: e.target.value }))}
                  className="h-11"
                  required
                />
                <Input {...emailFieldProps} />
                <Input {...phoneFieldProps} />
              </div>

              <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF]/60 p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 shrink-0 text-[#2638A8]" />
                  <label className="text-sm font-medium text-[#171A35]">
                    College Work ID Proof{' '}
                    {!isEdit && (
                      <span className="text-rose-600" aria-hidden="true">
                        *
                      </span>
                    )}
                  </label>
                </div>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                  onChange={(e) => setForm((prev) => ({ ...prev, id_proof: e.target.files?.[0] || null }))}
                  required={!isEdit}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#2638A8] hover:file:bg-[#E2E7FB] cursor-pointer"
                />
                {form.id_proof ? (
                  <p className="text-xs font-medium text-emerald-700 truncate">
                    Selected: {form.id_proof.name}
                  </p>
                ) : editingItem?.id_proof_name ? (
                  <p className="text-xs text-slate-500 truncate">
                    Current file: {editingItem.id_proof_name}
                  </p>
                ) : null}
                <p className="text-xs text-slate-500">
                  Upload staff/faculty ID card or authorization letter (PDF, JPG, PNG, DOC, DOCX up to 10 MB).
                </p>
              </div>
            </>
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
