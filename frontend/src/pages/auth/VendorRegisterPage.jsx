import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Building2, Lock, Mail, Phone, User } from 'lucide-react';
import toast from 'react-hot-toast';
import { AuthSplitLayout } from '../../components/auth/AuthSplitLayout';
import { Button } from '../../components/ui/Button';
import { Input, Textarea } from '../../components/ui/Input';
import { useAuth } from '../../hooks/useAuth';
import { getApiErrorMessage } from '../../utils/formatters';

export function VendorRegisterPage() {
  const { registerVendor } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    company_name: '',
    company_email: '',
    contact_person: '',
    phone: '',
    address: '',
    password: '',
    password_confirmation: '',
  });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const updateField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    if (!form.company_name.trim()) nextErrors.company_name = 'Company name is required.';
    if (!form.company_email.trim()) nextErrors.company_email = 'Company email is required.';
    if (!form.contact_person.trim()) nextErrors.contact_person = 'Contact person is required.';
    if (!form.phone.trim()) nextErrors.phone = 'Phone number is required.';
    if (!form.address.trim()) nextErrors.address = 'Company address is required.';
    if (form.password.length < 8) nextErrors.password = 'Password must be at least 8 characters.';
    if (form.password !== form.password_confirmation) {
      nextErrors.password_confirmation = 'Passwords do not match.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const res = await registerVendor(form);
      toast.success(res.message);
      navigate('/vendor/pending-approval', { replace: true });
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Vendor registration failed.');
      setErrors({ form: msg });
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      headline="Launch Your Company Academy on PCS LearnSphere"
      subheadline="Register your IT organization to manage internal trainers, enroll teams, request PCS faculty, and track learning outcomes."
    >
      <div className="rounded-3xl border border-[#E2E7FB] bg-white p-7 shadow-[0_12px_40px_-10px_rgba(17,21,107,0.12)]">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2638A8] hover:text-[#11156B]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Sign In
        </Link>
        <h2 className="mt-3 font-display text-2xl font-extrabold text-[#11156B]">
          Vendor Company Registration
        </h2>
        <p className="mt-1 text-sm text-[#5c638a]">
          Use your organization email identity (no PCS prefix required).
        </p>

        {errors.form && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            {errors.form}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <Input
            label="Company Name"
            icon={Building2}
            placeholder="e.g. Acme Cloud Solutions"
            value={form.company_name}
            onChange={(e) => updateField('company_name', e.target.value)}
            error={errors.company_name}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label="Company Admin Email"
              type="email"
              icon={Mail}
              placeholder="admin@acme.com"
              value={form.company_email}
              onChange={(e) => updateField('company_email', e.target.value)}
              error={errors.company_email}
            />
            <Input
              label="Contact Person"
              icon={User}
              placeholder="Full name"
              value={form.contact_person}
              onChange={(e) => updateField('contact_person', e.target.value)}
              error={errors.contact_person}
            />
          </div>
          <Input
            label="Phone Number"
            icon={Phone}
            placeholder="+91 98400 00000"
            value={form.phone}
            onChange={(e) => updateField('phone', e.target.value)}
            error={errors.phone}
          />
          <Textarea
            label="Company Address"
            rows={2}
            placeholder="Office address, city & state"
            value={form.address}
            onChange={(e) => updateField('address', e.target.value)}
            error={errors.address}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label="Password"
              type="password"
              icon={Lock}
              placeholder="Min 8 chars"
              value={form.password}
              onChange={(e) => updateField('password', e.target.value)}
              error={errors.password}
            />
            <Input
              label="Confirm Password"
              type="password"
              icon={Lock}
              placeholder="Repeat password"
              value={form.password_confirmation}
              onChange={(e) => updateField('password_confirmation', e.target.value)}
              error={errors.password_confirmation}
            />
          </div>

          <Button type="submit" loading={submitting} className="w-full py-3">
            Submit Vendor Registration
          </Button>
        </form>
      </div>
    </AuthSplitLayout>
  );
}
