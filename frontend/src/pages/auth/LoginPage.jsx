import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react';
import toast from 'react-hot-toast';
import { AuthSplitLayout } from '../../components/auth/AuthSplitLayout';
import { Input } from '../../components/ui/Input';
import { useAuth } from '../../hooks/useAuth';
import { getApiErrorMessage } from '../../utils/formatters';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    if (!email.trim()) nextErrors.email = 'Email address is required.';
    if (!password) nextErrors.password = 'Password is required.';
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const res = await login({ email: email.trim(), password, remember });
      toast.success(`Welcome back, ${res.user.name}`);
      navigate(res.redirect_to || '/', { replace: true });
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
        <div className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#1E3A8A]">
            Welcome Back
          </p>
          <h2 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-[#0F172A]">
            Sign in to PCS LearnSphere
          </h2>
          <p className="mt-1.5 text-sm text-slate-500">
            Enter your credentials to access your learning dashboard.
          </p>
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
            label="Email Address"
            type="email"
            icon={Mail}
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={errors.email}
            autoComplete="email"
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
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        {/* Registration Section */}
        <div className="mt-7 border-t border-[#E2E8F0] pt-6">
          <p className="text-center text-xs font-medium text-slate-500">
            New to PCS LearnSphere?
          </p>
          <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Link
              to="/register/vendor"
              className="inline-flex h-10 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white px-4 text-xs font-semibold text-[#0B1F4D] transition hover:border-[#1E3A8A] hover:bg-[#F5F7FC]"
            >
              Register as Vendor
            </Link>
            <Link
              to="/register/student"
              className="inline-flex h-10 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white px-4 text-xs font-semibold text-[#0B1F4D] transition hover:border-[#1E3A8A] hover:bg-[#F5F7FC]"
            >
              Register as Student
            </Link>
          </div>
        </div>
      </motion.div>
    </AuthSplitLayout>
  );
}
