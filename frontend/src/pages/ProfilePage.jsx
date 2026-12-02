import { useState } from 'react';
import { Lock, Save, ShieldAlert, Upload, UserCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input, Textarea } from '../components/ui/Input';
import { PageHeader } from '../components/ui/PageHeader';
import { useAuth } from '../hooks/useAuth';
import api from '../services/api';
import { getApiErrorMessage } from '../utils/formatters';

export function ProfilePage() {
  const { user, refreshMe } = useAuth();

  const [profile, setProfile] = useState({
    name: user?.name || '',
    phone: user?.phone || '',
    job_title: user?.job_title || '',
    expertise: user?.expertise || '',
    bio: user?.bio || '',
    email_notifications: user?.notification_preferences?.email ?? true,
  });
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState(user?.avatar_url || null);
  const [passwords, setPasswords] = useState({
    current_password: '',
    password: '',
    password_confirmation: '',
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const handleProfileSave = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const fd = new FormData();
      fd.append('name', profile.name);
      fd.append('phone', profile.phone);
      fd.append('job_title', profile.job_title);
      fd.append('expertise', profile.expertise);
      fd.append('bio', profile.bio);
      fd.append('notification_preferences[email]', profile.email_notifications ? '1' : '0');
      if (avatarFile) fd.append('avatar', avatarFile);

      const { data } = await api.post('/auth/profile', fd);
      toast.success(data.message);
      await refreshMe();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordSave = async (e) => {
    e.preventDefault();
    setSavingPassword(true);
    try {
      const { data } = await api.put('/auth/password', passwords);
      toast.success(data.message);
      setPasswords({ current_password: '', password: '', password_confirmation: '' });
      await refreshMe();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Profile & Security' }]}
        title="Account Profile"
        subtitle="Manage your personal details, notification preferences, and security credentials."
      />

      {user?.must_change_password && (
        <div className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600" />
          <span>
            <strong>Security Action Required:</strong> You signed in with a temporary password. Please update your password using the security card below.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-6 lg:col-span-2">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {avatarPreview ? (
                <img src={avatarPreview} alt={user?.name} className="h-12 w-12 rounded-2xl object-cover border border-[#d8dff8]" />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF2FF] font-display text-lg font-extrabold text-[#11156B]">
                  {user?.name?.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <h2 className="font-bold text-[#11156B]">{user?.name}</h2>
                <p className="text-xs text-slate-500">
                  {user?.email} {user?.user_code ? `· ${user.user_code}` : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone="blue">{user?.role_display_name}</Badge>
              <Badge status={user?.company?.status}>{user?.company?.company_name}</Badge>
            </div>
          </div>

          <form onSubmit={handleProfileSave} className="space-y-4">
            <label className="inline-flex items-center gap-2 rounded-xl border border-[#d8dff8] bg-[#F6F8FC] px-3.5 py-2 text-xs font-semibold text-[#11156B] cursor-pointer hover:bg-[#EEF2FF]">
              <Upload className="h-3.5 w-3.5" />
              Change Avatar
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setAvatarFile(file);
                    setAvatarPreview(URL.createObjectURL(file));
                  }
                }}
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Full Name" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} required />
              <Input label="Phone" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} />
              <Input label="Job Title" value={profile.job_title} onChange={(e) => setProfile({ ...profile, job_title: e.target.value })} />
              <Input label="Expertise / Skills" value={profile.expertise} onChange={(e) => setProfile({ ...profile, expertise: e.target.value })} />
            </div>
            <Textarea label="Bio" rows={3} value={profile.bio} onChange={(e) => setProfile({ ...profile, bio: e.target.value })} />
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={profile.email_notifications}
                onChange={(e) => setProfile({ ...profile, email_notifications: e.target.checked })}
              />
              <span>Receive email notifications for enrollments, evaluations, and certificates</span>
            </label>
            <Button type="submit" loading={savingProfile}><Save className="h-4 w-4" />Save Profile Changes</Button>
          </form>
        </Card>

        <Card className="p-6">
          <div className="mb-4 flex items-center gap-2 text-[#11156B]">
            <Lock className="h-5 w-5 text-[#2638A8]" />
            <h3 className="font-display text-base font-bold">Update Password</h3>
          </div>
          <form onSubmit={handlePasswordSave} className="space-y-3.5">
            <Input label="Current Password" type="password" value={passwords.current_password} onChange={(e) => setPasswords({ ...passwords, current_password: e.target.value })} required />
            <Input label="New Password" type="password" value={passwords.password} onChange={(e) => setPasswords({ ...passwords, password: e.target.value })} required />
            <Input label="Confirm Password" type="password" value={passwords.password_confirmation} onChange={(e) => setPasswords({ ...passwords, password_confirmation: e.target.value })} required />
            <Button type="submit" variant="secondary" loading={savingPassword} className="w-full">
              <UserCheck className="h-4 w-4" /> Change Password
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
