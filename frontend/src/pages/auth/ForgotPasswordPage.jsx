import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, KeyRound, Lock, Mail } from 'lucide-react';
import toast from 'react-hot-toast';
import { AuthSplitLayout } from '../../components/auth/AuthSplitLayout';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/formatters';

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialEmail = searchParams.get('email') || '';
  const initialToken = searchParams.get('token') || '';

  const [step, setStep] = useState(initialEmail && initialToken ? 2 : 1);
  const [email, setEmail] = useState(initialEmail);
  const [token, setToken] = useState(initialToken);
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [loading, setLoading] = useState(false);

  const requestReset = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { data } = await api.post('/auth/forgot-password', { email });
      toast.success(data.message);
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
            ? 'Enter your registered email address to receive a secure single-use verification token.'
            : 'Enter the verification token sent to your email and choose a new password.'}
        </p>

        {step === 1 ? (
          <form onSubmit={requestReset} className="mt-5 space-y-4">
            <Input
              label="Registered Email"
              type="email"
              icon={Mail}
              placeholder="you@organization.com"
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
              label="Registered Email"
              type="email"
              icon={Mail}
              placeholder="Enter registered email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Input
              label="Verification Token"
              icon={KeyRound}
              placeholder="Paste token from email"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              required
            />
            <Input
              label="New Password"
              type="password"
              icon={Lock}
              placeholder="Minimum 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <Input
              label="Confirm Password"
              type="password"
              icon={Lock}
              placeholder="Repeat new password"
              value={passwordConfirmation}
              onChange={(e) => setPasswordConfirmation(e.target.value)}
              required
            />
            <div className="flex items-center justify-between gap-2">
              <Button type="button" variant="outline" onClick={() => setStep(1)}>
                Resend Token
              </Button>
              <Button type="submit" loading={loading} className="flex-1 py-3">
                Reset Password
              </Button>
            </div>
          </form>
        )}
      </div>
    </AuthSplitLayout>
  );
}
