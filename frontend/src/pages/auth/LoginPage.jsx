import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { Building2, Eye, EyeOff, GraduationCap, IdCard, Loader2, Lock, UserCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { AuthSplitLayout } from '../../components/auth/AuthSplitLayout';
import { Input } from '../../components/ui/Input';
import { useAuth } from '../../hooks/useAuth';
import { getApiErrorMessage, getHomePathForUser, requiresPasswordSetup } from '../../utils/formatters';

const LOGIN_ROLES = [
  {
    key: 'student',
    label: 'Student',
    icon: GraduationCap,
    fieldLabel: 'Student ID',
    placeholder: 'e.g. STD-2026-XXXXX',
    helper: 'Sign in using the Student ID emailed to you.',
  },
  {
    key: 'trainer',
    label: 'Trainer',
    icon: UserCheck,
    fieldLabel: 'Trainer ID',
    placeholder: 'e.g. TRN-2026-XXXXX',
    helper: 'Sign in using the Trainer ID emailed to you.',
  },
  {
    key: 'vendor',
    label: 'Vendor',
    icon: Building2,
    fieldLabel: 'Vendor ID',
    placeholder: 'e.g. VND-2026-XXXXX',
    helper: 'Sign in using your approved Organization Vendor ID.',
  },
];

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const [selectedRole, setSelectedRole] = useState('student');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const activeRole = LOGIN_ROLES.find((r) => r.key === selectedRole) || LOGIN_ROLES[0];

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    if (!identifier.trim()) {
      nextErrors.identifier = `${activeRole.fieldLabel} is required.`;
    }
    if (!password) nextErrors.password = 'Password is required.';
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const res = await login({
        login_id: identifier.trim(),
        role: selectedRole,
        password,
        remember,
      });
      toast.success(`Welcome back, ${res.user.name}`);
      const target = requiresPasswordSetup(res.user)
        ? '/setup-password'
        : (res.redirect_to || getHomePathForUser(res.user));
      navigate(target, { replace: true });
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Unable to sign in. Please check your credentials.');
      setErrors({ form: msg });
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout>
      <motion.div
        initial={reduced ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
        className="rounded-2xl border border-[#E2E8F0] bg-white p-7 sm:p-9 shadow-[0_10px_30px_-12px_rgba(11,31,77,0.12)]"
      >
        <div className="mb-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#1E3A8A]">
            Portal Authentication
          </p>
          <h2 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-[#0F172A]">
            Sign in to PCS LearnSphere
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Select your role and enter your assigned Login ID and password.
          </p>
        </div>

        {/* Ordinary User Role Selector (No Super Admin button exposed here) */}
        <div className="mb-5 grid grid-cols-3 gap-2" role="tablist" aria-label="Select login role">
          {LOGIN_ROLES.map((role) => {
            const Icon = role.icon;
            const active = selectedRole === role.key;
            return (
              <button
                key={role.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setSelectedRole(role.key);
                  setIdentifier('');
                  setErrors({});
                }}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-semibold transition cursor-pointer ${
                  active
                    ? 'border-[#0B1F4D] bg-[#0B1F4D] text-white shadow-sm'
                    : 'border-[#E2E8F0] bg-[#F8FAFF] text-slate-600 hover:border-[#2638A8] hover:text-[#11156B]'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{role.label}</span>
              </button>
            );
          })}
        </div>

        {errors.form && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
          >
            {errors.form}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <Input
            label={activeRole.fieldLabel}
            type="text"
            icon={IdCard}
            placeholder={activeRole.placeholder}
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            error={errors.identifier}
            helperText={activeRole.helper}
            autoComplete="username"
            required
          />

          <Input
            label="Password"
            type={showPassword ? 'text' : 'password'}
            icon={Lock}
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={errors.password}
            autoComplete="current-password"
            required
            rightElement={
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="rounded-md p-1 text-slate-400 transition hover:text-[#0B1F4D] cursor-pointer"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            }
          />

          <div className="flex items-center justify-between pt-0.5 text-sm">
            <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="h-4 w-4 rounded border-[#CBD5E1] text-[#0B1F4D] focus:ring-[#1E3A8A]"
              />
              <span className="text-xs sm:text-sm font-medium">Remember me</span>
            </label>
            <Link
              to="/forgot-password"
              className="text-xs sm:text-sm font-semibold text-[#1E3A8A] transition hover:text-[#0B1F4D] hover:underline"
            >
              Forgot password?
            </Link>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0B1F4D] px-5 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:bg-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] focus:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed active:scale-[0.99] cursor-pointer"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting ? 'Signing in...' : `Sign In as ${activeRole.label}`}
          </button>
        </form>

        <div className="mt-6 border-t border-[#E2E8F0] pt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>External institution, college, or company?</span>
          <Link
            to="/register/vendor"
            className="font-semibold text-[#1E3A8A] hover:underline"
          >
            Register as Vendor
          </Link>
        </div>
      </motion.div>
    </AuthSplitLayout>
  );
}
