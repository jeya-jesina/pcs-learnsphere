import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { KeyRound, Lock, LogOut, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { AuthSplitLayout } from '../../components/auth/AuthSplitLayout';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { useAuth } from '../../hooks/useAuth';
import { getApiErrorMessage, getHomePathForUser, requiresPasswordSetup } from '../../utils/formatters';

export function SetupPasswordPage() {
  const { user, setupFirstPassword, logout } = useAuth();
  const navigate = useNavigate();

  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (user && !requiresPasswordSetup(user)) {
    return <Navigate to={getHomePathForUser(user)} replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (password.length < 8) {
      toast.error('Password must be at least 8 characters.');
      return;
    }
    if (password !== passwordConfirmation) {
      toast.error('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const data = await setupFirstPassword({
        password,
        password_confirmation: passwordConfirmation,
      });
      toast.success(data.message);
      navigate(data.redirect_to || getHomePathForUser(data.user || user), { replace: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      headline="Complete Your Account Security Setup"
      subheadline="You signed in using temporary credentials. Create a personal permanent password to unlock your PCS LearnSphere portal."
    >
      <div className="rounded-3xl border border-[#E2E7FB] bg-white p-7 shadow-[0_12px_40px_-10px_rgba(17,21,107,0.12)]">
        <div className="flex items-center gap-3 mb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#11156B]">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-extrabold text-[#11156B]">Set Permanent Password</h2>
            <p className="text-xs text-slate-500">
              Account: <span className="font-mono font-semibold text-[#2638A8]">{user?.user_code}</span> · {user?.name}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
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
            label="Confirm New Password"
            type="password"
            icon={Lock}
            placeholder="Repeat new password"
            value={passwordConfirmation}
            onChange={(e) => setPasswordConfirmation(e.target.value)}
            required
          />
          <Button type="submit" loading={submitting} className="w-full py-3">
            <ShieldCheck className="h-4 w-4" /> Save Password & Continue
          </Button>
        </form>

        <div className="mt-4 pt-4 border-t border-[#EDF1FE] text-right">
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/login', { replace: true });
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </div>
    </AuthSplitLayout>
  );
}
