/**
 * Case-insensitive search helper matching a query across multiple candidate values.
 */
export function matchesSearch(parts, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  const haystack = (Array.isArray(parts) ? parts : [parts])
    .filter((v) => v !== null && v !== undefined && v !== '')
    .join(' ')
    .toLowerCase();
  return haystack.includes(q);
}

/**
 * Extract unique sorted { value, label } filter options from a collection of records.
 */
export function extractUniqueOptions(items, getValue, getLabel = getValue) {
  const seen = new Map();
  (items || []).forEach((item) => {
    const rawVal = getValue(item);
    if (rawVal === null || rawVal === undefined || rawVal === '') return;
    const val = String(rawVal);
    if (!seen.has(val)) {
      const rawLabel = getLabel(item);
      seen.set(val, { value: val, label: rawLabel ? String(rawLabel) : val });
    }
  });
  return Array.from(seen.values()).sort((a, b) => a.label.localeCompare(b.label));
}
