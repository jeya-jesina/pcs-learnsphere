import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { Eye, EyeOff, Lock, Mail, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { AuthSplitLayout } from '../../components/auth/AuthSplitLayout';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { PcsLogo } from '../../components/ui/PcsLogo';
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
        initial={reduced ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="rounded-3xl border border-[#E2E7FB] bg-white p-7 sm:p-8 shadow-[0_12px_40px_-10px_rgba(17,21,107,0.12)]"
      >
        <div className="mb-6 flex items-center justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E9EDFF] px-3 py-1 text-xs font-semibold text-[#2638A8]">
              <Sparkles className="h-3.5 w-3.5" />
              Unified Portal Access
            </span>
            <h2 className="mt-3 font-display text-2xl font-extrabold text-[#11156B]">
              Sign in to PCS LearnSphere
            </h2>
            <p className="mt-1 text-sm text-[#5c638a]">
              One secure login for Super Admin, Vendors, Trainers & Students
            </p>
          </div>
          <div className="hidden sm:block lg:hidden">
            <PcsLogo className="h-8 w-auto" />
          </div>
        </div>

        {errors.form && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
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
                className="text-[#5c638a] hover:text-[#11156B] cursor-pointer"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            }
          />

          <div className="flex items-center justify-between pt-1 text-sm">
            <label className="inline-flex items-center gap-2 text-[#171A35] cursor-pointer">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="h-4 w-4 rounded border-[#cbd5f8] text-[#2638A8] focus:ring-[#4F6BED]"
              />
              <span>Remember me</span>
            </label>
            <Link
              to="/forgot-password"
              className="font-semibold text-[#2638A8] hover:text-[#11156B] pcs-link-underline"
            >
              Forgot password?
            </Link>
          </div>

          <Button type="submit" loading={submitting} className="w-full py-3 text-sm">
            Sign In to Dashboard
          </Button>
        </form>

        {/* Registration Links */}
        <div className="mt-6 border-t border-[#EDF1FE] pt-5">
          <p className="text-center text-xs font-semibold uppercase tracking-wider text-[#5c638a]">
            New to PCS LearnSphere?
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Link
              to="/register/vendor"
              className="flex items-center justify-center rounded-xl border border-[#d8dff8] bg-[#F5F7FF] px-3 py-2.5 text-xs font-semibold text-[#11156B] transition hover:border-[#4F6BED] hover:bg-[#E9EDFF]"
            >
              Register as Vendor
            </Link>
            <Link
              to="/register/student"
              className="flex items-center justify-center rounded-xl border border-[#d8dff8] bg-white px-3 py-2.5 text-xs font-semibold text-[#2638A8] transition hover:border-[#4F6BED] hover:bg-[#F5F7FF]"
            >
              Register as Student
            </Link>
          </div>
        </div>
      </motion.div>
    </AuthSplitLayout>
  );
}
