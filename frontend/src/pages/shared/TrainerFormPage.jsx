import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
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
  const navigate = useNavigate();
  const { userId } = useParams();
  const isEdit = Boolean(userId);
  const isSuperAdmin = user?.role === 'super_admin';
  const baseApi = isSuperAdmin ? '/super-admin' : '/vendor';
  const basePath = isSuperAdmin ? '/super-admin' : '/vendor';

  const [existingTrainer, setExistingTrainer] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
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
          phone: target.phone || '',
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
          phone: target.phone || '',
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
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('role', 'trainer');
      fd.append('name', form.name);
      fd.append('email', form.email);
      if (form.phone) fd.append('phone', form.phone);
      fd.append('employment_type', form.employment_type);
      if (form.expertise) fd.append('expertise', form.expertise);
      for (const doc of TRAINER_DOCUMENT_FIELDS) {
        if (form[doc.key]) fd.append(doc.key, form[doc.key]);
      }

      if (isEdit) {
        const { data } = await api.post(`${baseApi}/users/${userId}`, fd);
        toast.success(data.message);
        navigate(`${basePath}/trainers`);
        return;
      }

      const { data } = await api.post(`${baseApi}/users`, fd);
      if (data.email_delivery?.sent) {
        toast.success(data.message);
        navigate(`${basePath}/trainers`);
      } else {
        toast.error(data.message);
        navigate(`${basePath}/trainers`, {
          state: {
            emailAlert: {
              name: data.user?.name,
              userCode: data.user?.user_code,
              email: data.user?.email,
              error: data.email_delivery?.message,
              emailLogId: data.email_delivery?.email_log?.id,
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
            : 'Auto-generates Trainer User ID & proper Password and emails them directly.'
        }
        actions={
          <Link to={`${basePath}/trainers`}>
            <Button variant="outline">
              <ArrowLeft className="h-4 w-4" /> Back to Trainers
            </Button>
          </Link>
        }
      />

      <form onSubmit={handleSubmit} className="space-y-6">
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
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              required
            />
            <Input
              label="Email Address"
              type="email"
              value={form.email}
              onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
              required
            />
            <Input
              label="Phone"
              value={form.phone}
              onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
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
          <Link to={`${basePath}/trainers`}>
            <Button type="button" variant="outline">Cancel</Button>
          </Link>
          <Button type="submit" loading={saving}>
            {isEdit ? <Save className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            {isEdit ? 'Save Trainer Changes' : 'Create Trainer & Email ID'}
          </Button>
        </div>
      </form>
    </div>
  );
}
