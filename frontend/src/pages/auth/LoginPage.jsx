import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { Eye, EyeOff, IdCard, Loader2, Lock } from 'lucide-react';
import toast from 'react-hot-toast';
import { AuthSplitLayout } from '../../components/auth/AuthSplitLayout';
import { Input } from '../../components/ui/Input';
import { useAuth } from '../../hooks/useAuth';
import { getApiErrorMessage, getHomePathForUser, requiresPasswordSetup } from '../../utils/formatters';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    if (!identifier.trim()) {
      nextErrors.identifier = 'Login ID is required.';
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
        <div className="mb-6">
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
            Sign in to PCS LearnSphere
          </h2>
          <p className="mt-1.5 text-xs text-slate-500">
            Enter your Login ID and password to continue.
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
            label="Login ID"
            type="text"
            icon={IdCard}
            placeholder="Enter your Login ID"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            error={errors.identifier}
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
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </motion.div>
    </AuthSplitLayout>
  );
}
