import { useState } from 'react';
import { Lock, Save, UserCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input, Textarea } from '../components/ui/Input';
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
  });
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
      const { data } = await api.put('/auth/profile', profile);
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
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-[#11156B]">Account Profile</h1>
        <p className="text-sm text-[#5c638a]">Manage your personal details and security credentials.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-6 lg:col-span-2">
          <div className="mb-5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E9EDFF] font-display text-lg font-extrabold text-[#11156B]">
                {user?.name?.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <h2 className="font-bold text-[#11156B]">{user?.name}</h2>
                <p className="text-xs text-[#5c638a]">{user?.email}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone="blue">{user?.role_display_name}</Badge>
              <Badge status={user?.company?.status}>{user?.company?.company_name}</Badge>
            </div>
          </div>

          <form onSubmit={handleProfileSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Full Name"
                value={profile.name}
                onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                required
              />
              <Input
                label="Phone"
                value={profile.phone}
                onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
              />
              <Input
                label="Job Title"
                value={profile.job_title}
                onChange={(e) => setProfile({ ...profile, job_title: e.target.value })}
              />
              <Input
                label="Expertise / Skills"
                value={profile.expertise}
                onChange={(e) => setProfile({ ...profile, expertise: e.target.value })}
              />
            </div>
            <Textarea
              label="Bio"
              rows={3}
              value={profile.bio}
              onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
            />
            <Button type="submit" loading={savingProfile}>
              <Save className="h-4 w-4" />
              Save Profile Changes
            </Button>
          </form>
        </Card>

        <Card className="p-6">
          <div className="mb-4 flex items-center gap-2 text-[#11156B]">
            <Lock className="h-5 w-5 text-[#2638A8]" />
            <h3 className="font-bold">Update Password</h3>
          </div>
          <form onSubmit={handlePasswordSave} className="space-y-3.5">
            <Input
              label="Current Password"
              type="password"
              value={passwords.current_password}
              onChange={(e) => setPasswords({ ...passwords, current_password: e.target.value })}
              required
            />
            <Input
              label="New Password"
              type="password"
              value={passwords.password}
              onChange={(e) => setPasswords({ ...passwords, password: e.target.value })}
              required
            />
            <Input
              label="Confirm Password"
              type="password"
              value={passwords.password_confirmation}
              onChange={(e) => setPasswords({ ...passwords, password_confirmation: e.target.value })}
              required
            />
            <Button type="submit" variant="secondary" loading={savingPassword} className="w-full">
              <UserCheck className="h-4 w-4" />
              Change Password
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
