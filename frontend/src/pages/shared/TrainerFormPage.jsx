import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, FileText, Save, UserPlus } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';
import { TRAINER_DOCUMENT_FIELDS } from '../../utils/trainerDocuments';
import {
  PHONE_INPUT_ATTRS,
  extractApiFieldErrors,
  normalizeStoredIndianPhone,
  sanitizePhoneInput,
  validateEmail,
  validateIndianPhone,
} from '../../utils/validation';

const EMPTY_FORM = {
  name: '',
  email: '',
  phone: '',
  employment_type: 'full_time',
  expertise: '',
  resume: null,
  aadhaar_card: null,
  pan_card: null,
  course_certificate: null,
};

export function TrainerFormPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { userId } = useParams();
  const isEdit = Boolean(userId);
  const isSuperAdmin = user?.role === 'super_admin';
  const baseApi = isSuperAdmin ? '/super-admin' : '/organization';
  const basePath = isSuperAdmin ? '/super-admin' : '/organization';
  const editReturnPath = location.state?.returnTo || `${basePath}/trainers/${userId}`;

  const [existingTrainer, setExistingTrainer] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [loading, setLoading] = useState(isEdit);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadTrainer = () => {
    if (!isEdit) return;
    setLoading(true);
    setError(null);
    api
      .get(`${baseApi}/users/${userId}`)
      .then((res) => {
        const target = res.data?.user;
        if (!target) {
          setError('Trainer not found.');
          return;
        }
        setExistingTrainer(target);
        setForm({
          name: target.name || '',
          email: target.email || '',
          phone: normalizeStoredIndianPhone(target.phone || ''),
          employment_type: target.employment_type || 'full_time',
          expertise: target.expertise || '',
          resume: null,
          aadhaar_card: null,
          pan_card: null,
          course_certificate: null,
        });
      })
      .catch((err) => {
        const msg = getApiErrorMessage(err, 'Failed to load trainer details.');
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!isEdit) return undefined;
    let active = true;
    api
      .get(`${baseApi}/users/${userId}`)
      .then((res) => {
        if (!active) return;
        const target = res.data?.user;
        if (!target) {
          setError('Trainer not found.');
          return;
        }
        setExistingTrainer(target);
        setForm({
          name: target.name || '',
          email: target.email || '',
          phone: normalizeStoredIndianPhone(target.phone || ''),
          employment_type: target.employment_type || 'full_time',
          expertise: target.expertise || '',
          resume: null,
          aadhaar_card: null,
          pan_card: null,
          course_certificate: null,
        });
      })
      .catch((err) => {
        if (!active) return;
        const msg = getApiErrorMessage(err, 'Failed to load trainer details.');
        setError(msg);
        toast.error(msg);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [baseApi, isEdit, userId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    if (!form.name.trim()) nextErrors.name = 'Full name is required.';
    const emailErr = validateEmail(form.email, { required: true });
    if (emailErr) nextErrors.email = emailErr;
    const phoneErr = validateIndianPhone(form.phone, { required: false });
    if (phoneErr) nextErrors.phone = phoneErr;
    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      return;
    }
    setFormErrors({});
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('role', 'trainer');
      fd.append('name', form.name.trim());
      fd.append('email', form.email.trim());
      if (form.phone.trim()) fd.append('phone', form.phone.trim());
      fd.append('employment_type', form.employment_type);
      if (form.expertise) fd.append('expertise', form.expertise.trim());
      for (const doc of TRAINER_DOCUMENT_FIELDS) {
        if (form[doc.key]) fd.append(doc.key, form[doc.key]);
      }

      if (isEdit) {
        const { data } = await api.post(`${baseApi}/users/${userId}`, fd);
        toast.success(data.message);
        navigate(editReturnPath);
        return;
      }

      const { data } = await api.post(`${baseApi}/users`, fd);
      toast.success(data.message);
      navigate(`${basePath}/trainers`);
    } catch (err) {
      const mapped = extractApiFieldErrors(err);
      if (Object.keys(mapped).length > 0) setFormErrors((prev) => ({ ...prev, ...mapped }));
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadTrainer} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', to: `${basePath}/dashboard` },
          { label: 'Trainer Management', to: `${basePath}/trainers` },
          { label: isEdit ? `Edit ${existingTrainer?.name || 'Trainer'}` : 'Add New Trainer' },
        ]}
        title={isEdit ? `Edit Trainer — ${existingTrainer?.name || ''}` : 'Add New Trainer'}
        subtitle={
          isEdit
            ? `Trainer ID: ${existingTrainer?.user_code || ''}`
            : 'Save trainer details and documents first. Allocate them as a Trainer later to send login credentials.'
        }
        actions={
          <Link to={isEdit ? editReturnPath : `${basePath}/trainers`}>
            <Button variant="outline">
              <ArrowLeft className="h-4 w-4" /> {isEdit ? 'Back to Details' : 'Back to Trainers'}
            </Button>
          </Link>
        }
      />

      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        <Card className="p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-bold text-[#11156B]">Trainer Details</h2>
            <p className="text-xs text-slate-500">
              Basic contact information, employment type, and technical expertise.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Full Name"
              placeholder="Enter full name"
              value={form.name}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, name: e.target.value }));
                if (formErrors.name) setFormErrors((p) => ({ ...p, name: '' }));
              }}
              error={formErrors.name}
              required
            />
            <Input
              label="Email Address"
              type="email"
              placeholder="Enter email address"
              value={form.email}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, email: e.target.value }));
                if (formErrors.email) setFormErrors((p) => ({ ...p, email: '' }));
              }}
              error={formErrors.email}
              required
            />
            <Input
              label="Phone"
              {...PHONE_INPUT_ATTRS}
              value={form.phone}
              onChange={(e) => {
                const { value, error } = sanitizePhoneInput(e.target.value);
                setForm((prev) => ({ ...prev, phone: value }));
                setFormErrors((p) => ({ ...p, phone: error }));
              }}
              onBlur={() => setFormErrors((p) => ({ ...p, phone: validateIndianPhone(form.phone, { required: false }) }))}
              error={formErrors.phone}
            />
            <Select
              label="Employment Type"
              value={form.employment_type}
              onChange={(e) => setForm((prev) => ({ ...prev, employment_type: e.target.value }))}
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
            onChange={(e) => setForm((prev) => ({ ...prev, expertise: e.target.value }))}
          />
        </Card>

        <Card className="p-6 space-y-5">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-[#2638A8]" />
            <div>
              <h2 className="font-display text-base font-bold text-[#11156B]">Trainer Documents</h2>
              <p className="text-xs text-slate-500">
                Upload Resume, Aadhaar Card, PAN Card, and Course Certificate (PDF, DOC, DOCX, JPG, PNG · max 10MB each).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {TRAINER_DOCUMENT_FIELDS.map((doc) => (
              <div key={doc.key} className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF]/60 p-4">
                <label className="block text-xs font-semibold text-[#11156B] mb-2">
                  {doc.uploadLabel}
                </label>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                  onChange={(e) => setForm((prev) => ({ ...prev, [doc.key]: e.target.files?.[0] || null }))}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2638A8] hover:file:bg-[#E2E7FB]"
                />
                {form[doc.key] ? (
                  <p className="mt-1.5 text-[11px] font-medium text-emerald-700 truncate">
                    Selected: {form[doc.key].name}
                  </p>
                ) : existingTrainer?.[doc.nameKey] ? (
                  <p className="mt-1.5 text-[11px] text-slate-500 truncate">
                    Current file: {existingTrainer[doc.nameKey]}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </Card>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Link to={isEdit ? editReturnPath : `${basePath}/trainers`}>
            <Button type="button" variant="outline">Cancel</Button>
          </Link>
          <Button type="submit" loading={saving}>
            {isEdit ? <Save className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            {isEdit ? 'Save Trainer Changes' : 'Save Trainer Details'}
          </Button>
        </div>
      </form>
    </div>
  );
}
