import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Globe, KeyRound, Save, Settings, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input, Select, Textarea } from '../components/ui/Input';
import { PageHeader } from '../components/ui/PageHeader';
import { useAuth } from '../hooks/useAuth';
import api from '../services/api';
import { formatTime, getApiErrorMessage } from '../utils/formatters';
import { getBrowserTimezone, getTimezoneOptions, resolveUserTimezone } from '../utils/timezone';

export function ProfilePage() {
  const { user, refreshMe } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';
  const isVendor = user?.role === 'vendor';

  const [profile, setProfile] = useState({
    name: user?.name || '',
    phone: user?.phone || '',
    job_title: user?.job_title || '',
    expertise: user?.expertise || '',
    timezone: user?.timezone || '',
    company_timezone: user?.company?.timezone || '',
    bio: user?.bio || '',
    email_notifications: user?.notification_preferences?.email ?? true,
  });
  const detectedBrowserTz = getBrowserTimezone();
  const effectiveTimezone = profile.timezone || resolveUserTimezone(user);
  const timezoneOptions = getTimezoneOptions([user?.timezone, user?.company?.timezone]);
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState(user?.avatar_url || null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [settings, setSettings] = useState([]);
  const [loadingSettings, setLoadingSettings] = useState(isSuperAdmin);
  const [savingSettings, setSavingSettings] = useState(false);
  const [nowIso, setNowIso] = useState(() => new Date().toISOString());

  useEffect(() => {
    const id = setInterval(() => {
      setNowIso(new Date().toISOString());
    }, 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!isSuperAdmin) return undefined;
    let active = true;
    api
      .get('/super-admin/settings')
      .then((res) => {
        if (active) setSettings(res.data.settings || []);
      })
      .catch((err) => {
        if (active) toast.error(getApiErrorMessage(err, 'Failed to load platform settings.'));
      })
      .finally(() => {
        if (active) setLoadingSettings(false);
      });
    return () => {
      active = false;
    };
  }, [isSuperAdmin]);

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
      fd.append('timezone', profile.timezone || '');
      if (isVendor) {
        fd.append('company_timezone', profile.company_timezone || profile.timezone || '');
      }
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

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await api.put('/super-admin/settings', { settings });
      toast.success('Platform settings saved.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'My Profile' }]}
        title="Account Profile"
        subtitle={
          isSuperAdmin
            ? 'Manage your personal details, notification preferences, and platform configuration.'
            : 'Manage your personal details and notification preferences.'
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className={`p-6 ${isVendor ? 'lg:col-span-3' : 'lg:col-span-2'}`}>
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
              {user?.role === 'trainer' && (
                <Input label="Expertise / Skills" value={profile.expertise} onChange={(e) => setProfile({ ...profile, expertise: e.target.value })} />
              )}
            </div>
            <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#11156B]">
                  <Globe className="h-4 w-4 text-[#2638A8]" />
                  <span>Local Time Zone</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setProfile((prev) => ({
                      ...prev,
                      timezone: detectedBrowserTz,
                      ...(isVendor ? { company_timezone: detectedBrowserTz } : {}),
                    }))
                  }
                >
                  Use Browser Time Zone ({detectedBrowserTz})
                </Button>
              </div>
              <div className={`grid grid-cols-1 ${isVendor ? 'sm:grid-cols-2' : ''} gap-3`}>
                <Select
                  label="Your Time Zone"
                  value={profile.timezone}
                  onChange={(e) => setProfile({ ...profile, timezone: e.target.value })}
                >
                  <option value="">Auto ({resolveUserTimezone({ ...user, timezone: '' })})</option>
                  {timezoneOptions.map((tz) => (
                    <option key={tz.value} value={tz.value}>
                      {tz.label}
                    </option>
                  ))}
                </Select>
                {isVendor && (
                  <Select
                    label="Organization Time Zone"
                    value={profile.company_timezone}
                    onChange={(e) => setProfile({ ...profile, company_timezone: e.target.value })}
                  >
                    <option value="">Infer from Organization Location ({user?.company?.effective_timezone || detectedBrowserTz})</option>
                    {timezoneOptions.map((tz) => (
                      <option key={tz.value} value={tz.value}>
                        {tz.label}
                      </option>
                    ))}
                  </Select>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Active local time zone: <strong className="text-[#11156B]">{effectiveTimezone}</strong> · Current local time:{' '}
                <strong className="text-[#11156B]">{formatTime(nowIso, effectiveTimezone)}</strong>
              </p>
            </div>
            <Textarea label="Bio" rows={3} value={profile.bio} onChange={(e) => setProfile({ ...profile, bio: e.target.value })} />
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={profile.email_notifications}
                onChange={(e) => setProfile({ ...profile, email_notifications: e.target.checked })}
              />
              <span>Receive email notifications for classes, updates, and certificates</span>
            </label>
            <Button type="submit" loading={savingProfile}><Save className="h-4 w-4" />Save Profile Changes</Button>
          </form>
        </Card>

        {!isVendor && (
          <Card className="p-6 space-y-3 h-fit">
            <div className="flex items-center gap-2 text-[#11156B]">
              <KeyRound className="h-5 w-5 text-[#2638A8]" />
              <h3 className="font-display text-base font-bold">Account Credentials</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Your Login ID is <span className="font-mono font-bold text-[#11156B]">{user?.user_code || user?.email}</span>.
            </p>
            <p className="text-xs text-slate-500 leading-relaxed">
              For security, password resets are handled exclusively via the email-verified Forgot Password flow rather than inside your profile page.
            </p>
            <Link to="/forgot-password" className="inline-block pt-1">
              <Button size="sm" variant="outline">
                Go to Forgot Password
              </Button>
            </Link>
          </Card>
        )}
      </div>

      {isSuperAdmin && (
        <Card className="p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-[#2638A8]" />
            <div>
              <h2 className="font-display text-base font-bold text-[#11156B]">Platform Configuration</h2>
              <p className="text-xs text-slate-500">
                Configure platform-wide registration policies and default LMS settings.
              </p>
            </div>
          </div>

          {loadingSettings ? (
            <p className="text-xs text-slate-500 py-2">Loading platform settings...</p>
          ) : settings.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">No platform settings configured.</p>
          ) : (
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {settings.map((item, idx) => (
                  <Input
                    key={item.key}
                    label={item.key.replace(/_/g, ' ').toUpperCase()}
                    value={item.value || ''}
                    onChange={(e) => {
                      const next = [...settings];
                      next[idx] = { ...item, value: e.target.value };
                      setSettings(next);
                    }}
                  />
                ))}
              </div>
              <Button type="submit" loading={savingSettings}>
                <Save className="h-4 w-4" /> Save All Settings
              </Button>
            </form>
          )}
        </Card>
      )}
    </div>
  );
}
