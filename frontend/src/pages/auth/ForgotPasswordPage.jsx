import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, KeyRound, Lock, Mail } from 'lucide-react';
import toast from 'react-hot-toast';
import { AuthSplitLayout } from '../../components/auth/AuthSplitLayout';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [loading, setLoading] = useState(false);

  const requestReset = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { data } = await api.post('/auth/forgot-password', { email });
      toast.success(data.message);
      if (data.reset_token_preview) {
        setToken(data.reset_token_preview);
      }
      setStep(2);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { data } = await api.post('/auth/reset-password', {
        email,
        token,
        password,
        password_confirmation: passwordConfirmation,
      });
      toast.success(data.message);
      navigate('/login');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthSplitLayout>
      <div className="rounded-3xl border border-[#E2E7FB] bg-white p-7 shadow-[0_12px_40px_-10px_rgba(17,21,107,0.12)]">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2638A8] hover:text-[#11156B]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Sign In
        </Link>
        <h2 className="mt-3 font-display text-2xl font-extrabold text-[#11156B]">
          {step === 1 ? 'Reset Your Password' : 'Create New Password'}
        </h2>
        <p className="mt-1 text-sm text-[#5c638a]">
          {step === 1
            ? 'Enter your account email to generate a secure reset token.'
            : 'Enter the verification token and choose a new password.'}
        </p>

        {step === 1 ? (
          <form onSubmit={requestReset} className="mt-5 space-y-4">
            <Input
              label="Account Email"
              type="email"
              icon={Mail}
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Button type="submit" loading={loading} className="w-full py-3">
              Send Reset Instructions
            </Button>
          </form>
        ) : (
          <form onSubmit={handleReset} className="mt-5 space-y-4">
            <Input
              label="Verification Token"
              icon={KeyRound}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              required
            />
            <Input
              label="New Password"
              type="password"
              icon={Lock}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <Input
              label="Confirm Password"
              type="password"
              icon={Lock}
              value={passwordConfirmation}
              onChange={(e) => setPasswordConfirmation(e.target.value)}
              required
            />
            <Button type="submit" loading={loading} className="w-full py-3">
              Reset Password
            </Button>
          </form>
        )}
      </div>
    </AuthSplitLayout>
  );
}
