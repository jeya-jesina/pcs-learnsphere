export const REGISTRATION_TYPES = {
  gst: {
    label: 'GST Number',
    field: 'gst_number',
    placeholder: 'e.g. 33AABCU9603R1ZM',
    short: 'GST',
  },
  pan: {
    label: 'PAN Number',
    field: 'pan_number',
    placeholder: 'e.g. AABCU9603R',
    short: 'PAN',
  },
  license: {
    label: 'License Number',
    field: 'license_number',
    placeholder: 'e.g. TN/EDU/2026/10452',
    short: 'License',
  },
};

export function getInstitutionRegistration(item) {
  const type = item?.registration_type
    || (item?.pan_number ? 'pan' : item?.license_number ? 'license' : 'gst');
  const meta = REGISTRATION_TYPES[type] || REGISTRATION_TYPES.gst;
  const value = item?.[meta.field] || item?.gst_number || item?.pan_number || item?.license_number || '';
  return { type, ...meta, value };
}
