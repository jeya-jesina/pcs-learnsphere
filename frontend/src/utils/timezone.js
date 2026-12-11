export const COMMON_TIMEZONES = [
  { value: 'Asia/Kolkata', label: 'India Standard Time — Asia/Kolkata (UTC+05:30)' },
  { value: 'Asia/Dubai', label: 'Gulf Standard Time — Asia/Dubai (UTC+04:00)' },
  { value: 'Asia/Riyadh', label: 'Arabia Standard Time — Asia/Riyadh (UTC+03:00)' },
  { value: 'Asia/Singapore', label: 'Singapore Time — Asia/Singapore (UTC+08:00)' },
  { value: 'Asia/Tokyo', label: 'Japan Standard Time — Asia/Tokyo (UTC+09:00)' },
  { value: 'Europe/London', label: 'UK / London — Europe/London (UTC+00:00 / +01:00)' },
  { value: 'Europe/Berlin', label: 'Central Europe — Europe/Berlin (UTC+01:00 / +02:00)' },
  { value: 'America/New_York', label: 'US Eastern — America/New_York (UTC-05:00 / -04:00)' },
  { value: 'America/Chicago', label: 'US Central — America/Chicago (UTC-06:00 / -05:00)' },
  { value: 'America/Denver', label: 'US Mountain — America/Denver (UTC-07:00 / -06:00)' },
  { value: 'America/Los_Angeles', label: 'US Pacific — America/Los_Angeles (UTC-08:00 / -07:00)' },
  { value: 'Australia/Sydney', label: 'Australia Eastern — Australia/Sydney (UTC+10:00 / +11:00)' },
  { value: 'Pacific/Auckland', label: 'New Zealand — Pacific/Auckland (UTC+12:00 / +13:00)' },
  { value: 'UTC', label: 'Coordinated Universal Time — UTC' },
];

const LOCATION_RULES = [
  {
    timezone: 'Asia/Kolkata',
    keywords: [
      'india', 'tamil nadu', 'tamilnadu', 'chennai', 'coimbatore', 'madurai', 'trichy',
      'bangalore', 'bengaluru', 'karnataka', 'mumbai', 'pune', 'maharashtra', 'delhi',
      'new delhi', 'noida', 'gurgaon', 'gurugram', 'hyderabad', 'telangana', 'andhra',
      'kerala', 'kochi', 'kolkata', 'west bengal', 'ahmedabad', 'gujarat', 'jaipur',
      'rajasthan', 'lucknow', 'uttar pradesh', 'chandigarh', 'punjab', 'odisha', 'indore',
    ],
  },
  {
    timezone: 'America/New_York',
    keywords: [
      'new york', 'nyc', 'boston', 'massachusetts', 'florida', 'miami', 'georgia',
      'atlanta', 'new jersey', 'pennsylvania', 'virginia', 'north carolina', 'washington dc',
      'toronto', 'ontario', 'montreal', 'quebec', 'eastern time',
    ],
  },
  {
    timezone: 'America/Chicago',
    keywords: ['texas', 'austin', 'dallas', 'houston', 'chicago', 'illinois', 'minnesota', 'central time'],
  },
  {
    timezone: 'America/Denver',
    keywords: ['colorado', 'denver', 'arizona', 'phoenix', 'utah', 'mountain time'],
  },
  {
    timezone: 'America/Los_Angeles',
    keywords: [
      'california', 'san francisco', 'los angeles', 'silicon valley', 'san jose',
      'seattle', 'washington', 'oregon', 'vancouver', 'pacific time',
    ],
  },
  {
    timezone: 'Europe/London',
    keywords: ['united kingdom', 'uk', 'london', 'manchester', 'birmingham', 'england', 'scotland', 'ireland', 'dublin'],
  },
  {
    timezone: 'Europe/Berlin',
    keywords: ['germany', 'berlin', 'munich', 'frankfurt', 'france', 'paris', 'netherlands', 'amsterdam', 'spain', 'madrid', 'italy', 'rome', 'switzerland', 'zurich'],
  },
  {
    timezone: 'Asia/Dubai',
    keywords: ['uae', 'united arab emirates', 'dubai', 'abu dhabi', 'sharjah', 'oman', 'muscat'],
  },
  {
    timezone: 'Asia/Riyadh',
    keywords: ['saudi arabia', 'riyadh', 'jeddah', 'qatar', 'doha', 'kuwait', 'bahrain'],
  },
  {
    timezone: 'Asia/Singapore',
    keywords: ['singapore', 'malaysia', 'kuala lumpur'],
  },
  {
    timezone: 'Asia/Tokyo',
    keywords: ['japan', 'tokyo', 'osaka'],
  },
  {
    timezone: 'Australia/Sydney',
    keywords: ['australia', 'sydney', 'melbourne', 'brisbane'],
  },
  {
    timezone: 'Pacific/Auckland',
    keywords: ['new zealand', 'auckland', 'wellington'],
  },
];

export function isValidTimezone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function getBrowserTimezone() {
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimezone(detected) ? detected : 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

export function inferTimezoneFromLocation(...parts) {
  const combined = parts
    .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
    .join(' ')
    .toLowerCase();
  if (!combined) return null;

  for (const rule of LOCATION_RULES) {
    for (const kw of rule.keywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escaped}\\b`, 'i').test(combined)) {
        return rule.timezone;
      }
    }
  }
  return null;
}

export function resolveUserTimezone(user) {
  if (user?.timezone && isValidTimezone(user.timezone)) {
    return user.timezone;
  }
  if (user?.company?.timezone && isValidTimezone(user.company.timezone)) {
    return user.company.timezone;
  }
  const fromCompanyLocation = inferTimezoneFromLocation(
    user?.company?.state,
    user?.company?.district,
    user?.company?.address
  );
  if (fromCompanyLocation && isValidTimezone(fromCompanyLocation)) {
    return fromCompanyLocation;
  }
  return getBrowserTimezone() || user?.effective_timezone || 'Asia/Kolkata';
}

export function getTimezoneOptions(extraTimezones = []) {
  const browserTz = getBrowserTimezone();
  const seen = new Set(COMMON_TIMEZONES.map((t) => t.value));
  const merged = [...COMMON_TIMEZONES];

  [browserTz, ...extraTimezones].forEach((tz) => {
    if (tz && isValidTimezone(tz) && !seen.has(tz)) {
      seen.add(tz);
      merged.unshift({ value: tz, label: `${tz} (Detected Local Time Zone)` });
    }
  });

  return merged;
}

let activeTimezoneCache = (() => {
  try {
    const raw = localStorage.getItem('pcs_user');
    if (raw) {
      return resolveUserTimezone(JSON.parse(raw));
    }
  } catch {
    // ignore storage errors
  }
  return getBrowserTimezone();
})();

export function setActiveTimezone(tz) {
  if (tz && isValidTimezone(tz)) {
    activeTimezoneCache = tz;
  } else {
    activeTimezoneCache = getBrowserTimezone();
  }
}

export function getActiveTimezone() {
  return isValidTimezone(activeTimezoneCache) ? activeTimezoneCache : getBrowserTimezone();
}
