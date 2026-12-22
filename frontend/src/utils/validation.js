export const INDIAN_PHONE_REGEX = /^[6-9]\d{9}$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PINCODE_REGEX = /^\d{6}$/;

export const PHONE_PLACEHOLDER = 'Enter 10-digit mobile number';

/**
 * Normalize a pre-existing stored phone string (e.g. "+91 98400 12345" from legacy seeds)
 * into clean 10 digits when loading an Edit / Profile form.
 */
export function normalizeStoredIndianPhone(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const withoutCountry = raw.startsWith('+91') ? raw.slice(3) : raw;
  const digits = withoutCountry.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits.slice(0, 10);
}

/**
 * Sanitize live user input for a phone field:
 * - Rejects alphabets and special characters (strips them out).
 * - Prevents entering more than 10 digits.
 * - Returns an immediate inline hint if non-digits were attempted.
 */
export function sanitizePhoneInput(rawValue) {
  const raw = String(rawValue ?? '');
  const hasInvalidChars = /[^0-9]/.test(raw);
  const digitsOnly = raw.replace(/\D/g, '').slice(0, 10);

  return {
    value: digitsOnly,
    hadInvalidChars: hasInvalidChars,
    error: hasInvalidChars
      ? 'Phone number must contain only digits (no letters, spaces, or special characters).'
      : validateIndianPhone(digitsOnly, { required: false }),
  };
}

/**
 * Strict Indian mobile number validator (mirrors App\Rules\IndianPhoneRule).
 */
export function validateIndianPhone(value, { required = true } = {}) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) {
    return required ? 'Phone number is required.' : '';
  }

  if (/[^0-9]/.test(trimmed)) {
    return 'Phone number must contain only digits (no letters, spaces, or special characters).';
  }

  if (trimmed.length !== 10) {
    return 'Phone number must be exactly 10 digits.';
  }

  if (!INDIAN_PHONE_REGEX.test(trimmed)) {
    return 'Indian mobile number must start with 6, 7, 8, or 9.';
  }

  return '';
}

export function validateEmail(value, { required = true } = {}) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) {
    return required ? 'Email address is required.' : '';
  }
  if (!EMAIL_REGEX.test(trimmed)) {
    return 'Please enter a valid email address.';
  }
  return '';
}

export function validateUrl(value, { required = false, label = 'URL' } = {}) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) {
    return required ? `${label} is required.` : '';
  }
  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return `Please enter a valid ${label} starting with http:// or https://.`;
    }
    return '';
  } catch {
    return `Please enter a valid ${label} (e.g. https://example.com).`;
  }
}

export function validatePincode(value, { required = false } = {}) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) {
    return required ? 'Pincode is required.' : '';
  }
  if (!PINCODE_REGEX.test(trimmed)) {
    return 'Pincode must be exactly 6 digits.';
  }
  return '';
}

export function validateDateRange(startDate, endDate) {
  if (!startDate || !endDate) return '';
  if (new Date(endDate) < new Date(startDate)) {
    return 'End date must be on or after start date.';
  }
  return '';
}

/**
 * Extract field-level validation messages from a Laravel 422 JSON response.
 */
export function extractApiFieldErrors(err) {
  const apiErrors = err?.response?.data?.errors;
  if (!apiErrors || typeof apiErrors !== 'object') return {};
  const mapped = {};
  Object.entries(apiErrors).forEach(([key, val]) => {
    if (Array.isArray(val) && val[0]) {
      mapped[key] = val[0];
    } else if (typeof val === 'string' && val) {
      mapped[key] = val;
    }
  });
  return mapped;
}

/**
 * Shared input attributes for all Indian 10-digit mobile number fields.
 */
export const PHONE_INPUT_ATTRS = {
  type: 'tel',
  inputMode: 'numeric',
  maxLength: 10,
  autoComplete: 'tel',
  placeholder: PHONE_PLACEHOLDER,
};
