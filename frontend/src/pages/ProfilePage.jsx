import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, Save, ShieldCheck, Upload, User } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { PageHeader } from '../components/ui/PageHeader';
import { useAuth } from '../hooks/useAuth';
import api from '../services/api';
import { getApiErrorMessage, getHomePathForUser } from '../utils/formatters';

const ALLOWED_AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const INITIAL_PASSWORDS = {
  current_password: '',
  password: '',
  password_confirmation: '',
};

function validateName(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return 'Full name is required.';
  if (trimmed.length > 255) return 'Full name must be 255 characters or less.';
  return '';
}

function normalizeIndianPhone(value) {
  const trimmed = String(value ?? '').trim();
  const withoutCountryCode = trimmed.startsWith('+91') ? trimmed.slice(3) : trimmed;
  return withoutCountryCode.replace(/[\s-]/g, '');
}

function limitIndianPhoneDigits(value) {
  const raw = String(value ?? '');
  const leadingSpacesMatch = raw.match(/^\s*/);
  const leadingSpaces = leadingSpacesMatch ? leadingSpacesMatch[0] : '';
  const rest = raw.slice(leadingSpaces.length);

  const hasCountryCode = rest.startsWith('+91');
  const prefix = hasCountryCode ? '+91' : '';
  const mobilePart = hasCountryCode ? rest.slice(3) : rest;

  let digitCount = 0;
  let limitedMobile = '';
  for (const ch of mobilePart) {
    if (/\d/.test(ch)) {
      if (digitCount >= 10) continue;
      digitCount += 1;
    }
    limitedMobile += ch;
  }

  return `${leadingSpaces}${prefix}${limitedMobile}`;
}

function validatePhone(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return '';

  if (/[^0-9+\s-]/.test(trimmed)) {
    return 'Phone number can only contain digits, spaces, hyphens, and an optional +91 prefix.';
  }

  if (trimmed.includes('+')) {
    if (!trimmed.startsWith('+91') || trimmed.slice(3).includes('+')) {
      return 'Only Indian mobile numbers with an optional +91 prefix are supported.';
    }
  }

  const normalized = normalizeIndianPhone(trimmed);
  if (normalized.length !== 10) {
    return 'Phone number must contain exactly 10 mobile digits.';
  }

  if (!/^[6-9]\d{9}$/.test(normalized)) {
    return 'Indian mobile number must start with 6, 7, 8, or 9.';
  }

  return '';
}

function validatePasswordFields(values) {
  const errors = {};
  if (!values.current_password) {
    errors.current_password = 'Current password is required.';
  }
  if (!values.password) {
    errors.password = 'New password is required.';
  } else if (values.password.length < 8) {
    errors.password = 'New password must be at least 8 characters.';
  } else if (values.current_password && values.password === values.current_password) {
    errors.password = 'New password must be different from your current password.';
  }
  if (!values.password_confirmation) {
    errors.password_confirmation = 'Please confirm your new password.';
  } else if (values.password_confirmation !== values.password) {
    errors.password_confirmation = 'Passwords do not match.';
  }
  return errors;
}

function PasswordVisibilityToggle({ visible, onToggle, label }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="rounded-md p-1 text-slate-400 transition hover:text-[#11156B] cursor-pointer"
      aria-label={visible ? `Hide ${label}` : `Show ${label}`}
    >
      {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
    </button>
  );
}

function ProfileContent({ user, refreshMe }) {
  const isSuperAdmin = user?.role === 'super_admin';
  const organizationName = !isSuperAdmin && user?.company?.company_name ? user.company.company_name : null;

  const [profile, setProfile] = useState({
    name: user?.name || '',
    phone: user?.phone || '',
  });
  const [profileErrors, setProfileErrors] = useState({ name: '', phone: '' });
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState(user?.avatar_url || null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [passwords, setPasswords] = useState(INITIAL_PASSWORDS);
  const [passwordErrors, setPasswordErrors] = useState({});
  const [showPasswords, setShowPasswords] = useState({
    current: false,
    next: false,
    confirm: false,
  });
  const [savingPassword, setSavingPassword] = useState(false);

  const blobUrlRef = useRef(null);
  const fileInputRef = useRef(null);

  const clearPendingBlobUrl = () => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  };

  useEffect(() => () => clearPendingBlobUrl(), []);

  const handleAvatarChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_AVATAR_TYPES.includes(file.type)) {
      toast.error('Please select a PNG, JPG, or WEBP image.');
      e.target.value = '';
      return;
    }

    if (file.size > MAX_AVATAR_BYTES) {
      toast.error('Profile photo must be 2 MB or smaller.');
      e.target.value = '';
      return;
    }

    clearPendingBlobUrl();
    const previewUrl = URL.createObjectURL(file);
    blobUrlRef.current = previewUrl;
    setAvatarFile(file);
    setAvatarPreview(previewUrl);
  };

  const handleNameChange = (e) => {
    const nextName = e.target.value;
    setProfile((prev) => ({ ...prev, name: nextName }));
    setProfileErrors((prev) => ({ ...prev, name: validateName(nextName) }));
  };

  const handleNameBlur = () => {
    const trimmedName = profile.name.trim();
    setProfile((prev) => ({ ...prev, name: trimmedName }));
    setProfileErrors((prev) => ({ ...prev, name: validateName(trimmedName) }));
  };

  const handlePhoneChange = (e) => {
    const nextPhone = limitIndianPhoneDigits(e.target.value);
    setProfile((prev) => ({ ...prev, phone: nextPhone }));
    setProfileErrors((prev) => ({ ...prev, phone: validatePhone(nextPhone) }));
  };

  const handlePhoneBlur = () => {
    const trimmedPhone = profile.phone.trim();
    setProfile((prev) => ({ ...prev, phone: trimmedPhone }));
    setProfileErrors((prev) => ({ ...prev, phone: validatePhone(trimmedPhone) }));
  };

  const handleProfileCancel = () => {
    clearPendingBlobUrl();
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setProfile({
      name: user?.name || '',
      phone: user?.phone || '',
    });
    setProfileErrors({ name: '', phone: '' });
    setAvatarFile(null);
    setAvatarPreview(user?.avatar_url || null);
  };

  const handleProfileSave = async (e) => {
    e.preventDefault();

    const trimmedName = profile.name.trim();
    const trimmedPhone = profile.phone.trim();
    const nameError = validateName(trimmedName);
    const phoneError = validatePhone(trimmedPhone);

    setProfile({ name: trimmedName, phone: trimmedPhone });
    setProfileErrors({ name: nameError, phone: phoneError });

    if (nameError || phoneError) {
      return;
    }

    setSavingProfile(true);
    try {
      const fd = new FormData();
      fd.append('name', trimmedName);
      fd.append('phone', trimmedPhone);
      if (avatarFile) {
        fd.append('avatar', avatarFile);
      }

      const { data } = await api.post('/auth/profile', fd);
      const refreshed = await refreshMe();
      const updatedUser = refreshed?.user || data.user;

      clearPendingBlobUrl();
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setAvatarFile(null);
      setAvatarPreview(updatedUser?.avatar_url || null);
      setProfile({
        name: updatedUser?.name || trimmedName,
        phone: updatedUser?.phone || '',
      });
      toast.success(data.message || 'Profile updated successfully.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordFieldChange = (field) => (e) => {
    const nextValues = { ...passwords, [field]: e.target.value };
    setPasswords(nextValues);
    if (Object.keys(passwordErrors).length > 0) {
      setPasswordErrors(validatePasswordFields(nextValues));
    }
  };

  const handlePasswordCancel = () => {
    setPasswords(INITIAL_PASSWORDS);
    setPasswordErrors({});
    setShowPasswords({ current: false, next: false, confirm: false });
  };

  const handlePasswordSave = async (e) => {
    e.preventDefault();

    const nextErrors = validatePasswordFields(passwords);
    setPasswordErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setSavingPassword(true);
    try {
      const { data } = await api.put('/auth/password', passwords);
      toast.success(data.message || 'Password changed successfully.');
      handlePasswordCancel();
    } catch (err) {
      const msg = getApiErrorMessage(err);
      if (err?.response?.status === 422 && msg.toLowerCase().includes('current password')) {
        setPasswordErrors((prev) => ({ ...prev, current_password: msg }));
      }
      toast.error(msg);
    } finally {
      setSavingPassword(false);
    }
  };

  const initials = (user?.name || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: getHomePathForUser(user) }, { label: 'Account Profile' }]}
        title="Account Profile"
        subtitle={
          isSuperAdmin
            ? 'Manage your profile details, account information, and password security.'
            : 'Manage your profile details and account information.'
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card className="p-6 space-y-6">
            <div className="flex items-center gap-2.5 border-b border-[#E2E7FB] pb-4">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
                <User className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-[#11156B]">Profile Information</h2>
                <p className="text-xs text-slate-500">Update your profile photo, name, and contact number.</p>
              </div>
            </div>

            <form onSubmit={handleProfileSave} noValidate className="space-y-5">
              <div className="flex flex-wrap items-center gap-4 rounded-xl border border-[#E2E7FB] bg-[#F8FAFF]/70 p-4">
                {avatarPreview ? (
                  <img
                    src={avatarPreview}
                    alt={user?.name || 'Profile'}
                    className="h-16 w-16 shrink-0 rounded-2xl object-cover border border-[#d8dff8]"
                  />
                ) : (
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[#EEF2FF] font-display text-lg font-extrabold text-[#11156B] border border-[#d8dff8]">
                    {initials}
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 rounded-xl border border-[#d7defa] bg-white px-3.5 py-2 text-xs font-semibold text-[#11156B] cursor-pointer transition hover:border-[#4F6BED] hover:bg-[#EEF2FF]">
                      <Upload className="h-3.5 w-3.5 text-[#2638A8]" />
                      {avatarPreview ? 'Change Photo' : 'Upload Photo'}
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={handleAvatarChange}
                      />
                    </label>
                    {avatarFile && (
                      <span className="text-xs font-medium text-emerald-700 truncate max-w-[220px]">
                        {avatarFile.name}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">PNG, JPG, or WEBP up to 2 MB.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 items-start gap-5">
                <Input
                  label="Full Name"
                  placeholder="Enter your full name"
                  value={profile.name}
                  onChange={handleNameChange}
                  onBlur={handleNameBlur}
                  error={profileErrors.name}
                  className="h-11"
                  required
                />
                <Input
                  label="User ID"
                  value={user?.user_code || '—'}
                  readOnly
                  tabIndex={-1}
                  className="h-11 bg-[#F8FAFF]! text-slate-600! cursor-default focus:border-[#d8dff8]! focus:ring-0!"
                />
                <Input
                  label="Email Address"
                  value={user?.email || '—'}
                  readOnly
                  tabIndex={-1}
                  className="h-11 bg-[#F8FAFF]! text-slate-600! cursor-default focus:border-[#d8dff8]! focus:ring-0!"
                />
                <Input
                  label="Phone Number"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="+91 98400 12345"
                  value={profile.phone}
                  onChange={handlePhoneChange}
                  onBlur={handlePhoneBlur}
                  error={profileErrors.phone}
                  className="h-11"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#E2E7FB] pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleProfileCancel}
                  disabled={savingProfile}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={savingProfile}>
                  <Save className="h-4 w-4" />
                  Save Changes
                </Button>
              </div>
            </form>
          </Card>

          {isSuperAdmin && (
            <Card className="p-6 space-y-6">
              <div className="flex items-center gap-2.5 border-b border-[#E2E7FB] pb-4">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
                  <Lock className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-[#11156B]">Security</h2>
                  <p className="text-xs text-slate-500">Change your password to keep your account secure.</p>
                </div>
              </div>

              <form onSubmit={handlePasswordSave} noValidate className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 items-start gap-5">
                  <div className="sm:col-span-2">
                    <Input
                      label="Current Password"
                      type={showPasswords.current ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Enter current password"
                      value={passwords.current_password}
                      onChange={handlePasswordFieldChange('current_password')}
                      error={passwordErrors.current_password}
                      className="h-11"
                      required
                      rightElement={
                        <PasswordVisibilityToggle
                          visible={showPasswords.current}
                          onToggle={() =>
                            setShowPasswords((prev) => ({ ...prev, current: !prev.current }))
                          }
                          label="current password"
                        />
                      }
                    />
                  </div>
                  <Input
                    label="New Password"
                    type={showPasswords.next ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Minimum 8 characters"
                    value={passwords.password}
                    onChange={handlePasswordFieldChange('password')}
                    error={passwordErrors.password}
                    className="h-11"
                    required
                    rightElement={
                      <PasswordVisibilityToggle
                        visible={showPasswords.next}
                        onToggle={() =>
                          setShowPasswords((prev) => ({ ...prev, next: !prev.next }))
                        }
                        label="new password"
                      />
                    }
                  />
                  <Input
                    label="Confirm New Password"
                    type={showPasswords.confirm ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Re-enter new password"
                    value={passwords.password_confirmation}
                    onChange={handlePasswordFieldChange('password_confirmation')}
                    error={passwordErrors.password_confirmation}
                    className="h-11"
                    required
                    rightElement={
                      <PasswordVisibilityToggle
                        visible={showPasswords.confirm}
                        onToggle={() =>
                          setShowPasswords((prev) => ({ ...prev, confirm: !prev.confirm }))
                        }
                        label="confirm new password"
                      />
                    }
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#E2E7FB] pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handlePasswordCancel}
                    disabled={savingPassword}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" loading={savingPassword}>
                    <Save className="h-4 w-4" />
                    Change Password
                  </Button>
                </div>
              </form>
            </Card>
          )}
        </div>

        <Card className="p-6 space-y-5">
          <div className="flex items-center gap-2.5 border-b border-[#E2E7FB] pb-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
              <ShieldCheck className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-[#11156B]">Account Information</h2>
              <p className="text-xs text-slate-500">Your portal role and account status.</p>
            </div>
          </div>

          <dl className="divide-y divide-[#E2E7FB]">
            <div className="flex items-center justify-between gap-4 py-3 first:pt-0">
              <dt className="text-xs font-medium text-slate-500">Role</dt>
              <dd>
                <Badge tone="blue">{user?.role_display_name || user?.role || 'User'}</Badge>
              </dd>
            </div>
            {organizationName && (
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-xs font-medium text-slate-500">Organization Name</dt>
                <dd className="text-sm font-semibold text-[#11156B] text-right break-words">
                  {organizationName}
                </dd>
              </div>
            )}
            <div className="flex items-center justify-between gap-4 py-3 last:pb-0">
              <dt className="text-xs font-medium text-slate-500">Account Status</dt>
              <dd>
                <Badge status={user?.status || 'active'}>{user?.status || 'Active'}</Badge>
              </dd>
            </div>
          </dl>
        </Card>
      </div>
    </div>
  );
}

export function ProfilePage() {
  const { user, refreshMe } = useAuth();
  if (!user) return null;
  return <ProfileContent key={user.id} user={user} refreshMe={refreshMe} />;
}
