import toast from 'react-hot-toast';
import { getActiveTimezone, isValidTimezone } from './timezone';

export function formatCurrency(amount, currency = 'INR') {
  const parsed = Number(amount);
  const num = Number.isFinite(parsed) ? parsed : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(num);
}

export function formatDate(dateString, includeTime = false, timeZone = getActiveTimezone()) {
  if (!dateString) return '—';
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return '—';

  const resolvedTz = isValidTimezone(timeZone) ? timeZone : getActiveTimezone();
  const options = {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    ...(resolvedTz ? { timeZone: resolvedTz } : {}),
  };

  try {
    return date.toLocaleDateString(undefined, options);
  } catch {
    return date.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    });
  }
}

export function formatTime(dateString, timeZone = getActiveTimezone()) {
  if (!dateString) return '—';
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return '—';

  const resolvedTz = isValidTimezone(timeZone) ? timeZone : getActiveTimezone();
  try {
    return date.toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      ...(resolvedTz ? { timeZone: resolvedTz } : {}),
    });
  } catch {
    return date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  }
}

export function requiresPasswordSetup(user) {
  return Boolean(user?.must_change_password) && user?.role !== 'trainer' && user?.role !== 'student';
}

export function getHomePathForUser(user) {
  if (!user) return '/login';
  if (requiresPasswordSetup(user)) return '/profile?force_password_change=1';
  if (user.role === 'super_admin') return '/super-admin/dashboard';
  if (user.role === 'organization') {
    return '/organization/dashboard';
  }
  if (user.role === 'trainer') return '/trainer/dashboard';
  return '/student/dashboard';
}

export function getApiErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  const data = err?.response?.data;
  if (!data) return fallback;
  if (data.errors) {
    const firstKey = Object.keys(data.errors)[0];
    if (firstKey && Array.isArray(data.errors[firstKey]) && data.errors[firstKey][0]) {
      return data.errors[firstKey][0];
    }
  }
  return data.message || fallback;
}

export function showApiErrorToast(errOrMessage, fallback = 'Something went wrong. Please try again.') {
  const msg = typeof errOrMessage === 'string' ? errOrMessage : getApiErrorMessage(errOrMessage, fallback);
  toast.error(msg, { id: `api-error:${msg}` });
  return msg;
}
