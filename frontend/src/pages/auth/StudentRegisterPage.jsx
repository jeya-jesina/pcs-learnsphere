import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Lock, Mail, Phone, User } from 'lucide-react';
import toast from 'react-hot-toast';
import { AuthSplitLayout } from '../../components/auth/AuthSplitLayout';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

export function StudentRegisterPage() {
  const { registerStudent } = useAuth();
  const navigate = useNavigate();

  const [companies, setCompanies] = useState([]);
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    company_id: '',
    password: '',
    password_confirmation: '',
  });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    api
      .get('/public/companies')
      .then(({ data }) => {
        setCompanies(data.companies || []);
      })
      .catch(() => {});
  }, []);

  const updateField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    if (!form.name.trim()) nextErrors.name = 'Full name is required.';
    if (!form.email.trim()) nextErrors.email = 'Email address is required.';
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
      const payload = {
        ...form,
        company_id: form.company_id ? Number(form.company_id) : null,
      };
      const res = await registerStudent(payload);
      toast.success(res.message);
      navigate('/student/dashboard', { replace: true });
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Registration failed.');
      setErrors({ form: msg });
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      headline="Accelerate Your Engineering & Cloud Career"
      subheadline="Join directly under PCS or enroll through your partner IT company to access courses, live classes, quizzes, and certificates."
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
          Student Registration
        </h2>
        <p className="mt-1 text-sm text-[#5c638a]">
          Register directly under PCS or choose your employer organization.
        </p>

        {errors.form && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            {errors.form}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <Input
            label="Full Name"
            icon={User}
            placeholder="Your full name"
            value={form.name}
            onChange={(e) => updateField('name', e.target.value)}
            error={errors.name}
          />
          <Input
            label="Email Address"
            type="email"
            icon={Mail}
            placeholder="student@company.com"
            value={form.email}
            onChange={(e) => updateField('email', e.target.value)}
            error={errors.email}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label="Phone Number"
              icon={Phone}
              placeholder="+91 98400 00000"
              value={form.phone}
              onChange={(e) => updateField('phone', e.target.value)}
            />
            <Select
              label="Organization"
              value={form.company_id}
              onChange={(e) => updateField('company_id', e.target.value)}
            >
              <option value="">PCS Direct (Default)</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.company_name}
                </option>
              ))}
            </Select>
          </div>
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
            Create Student Account
          </Button>
        </form>
      </div>
    </AuthSplitLayout>
  );
}
