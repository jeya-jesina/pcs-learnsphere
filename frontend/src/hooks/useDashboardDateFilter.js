import { useCallback, useMemo, useState } from 'react';

export const DATE_PRESETS = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'last_7', label: 'Last 7 Days' },
  { id: 'last_30', label: 'Last 30 Days' },
  { id: 'this_month', label: 'This Month' },
];

export function toLocalIsoDate(dateObj) {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getPresetDateRange(presetId) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayIso = toLocalIsoDate(today);

  if (presetId === 'today') {
    return { from: todayIso, to: todayIso };
  }
  if (presetId === 'yesterday') {
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayIso = toLocalIsoDate(yesterday);
    return { from: yesterdayIso, to: yesterdayIso };
  }
  if (presetId === 'last_7') {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { from: toLocalIsoDate(start), to: todayIso };
  }
  if (presetId === 'last_30') {
    const start = new Date(today);
    start.setDate(start.getDate() - 29);
    return { from: toLocalIsoDate(start), to: todayIso };
  }
  if (presetId === 'this_month') {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: toLocalIsoDate(start), to: todayIso };
  }
  return { from: '', to: '' };
}

export function formatFilterDateLabel(isoDate) {
  if (!isoDate) return '';
  const parts = String(isoDate).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const localDate = new Date(parts[0], parts[1] - 1, parts[2]);
  return localDate.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function useDashboardDateFilter({ extraActive = false, onResetExtra } = {}) {
  const [datePreset, setDatePreset] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const handlePresetSelect = useCallback((presetId) => {
    const { from, to } = getPresetDateRange(presetId);
    setDatePreset(presetId);
    setDateFrom(from);
    setDateTo(to);
  }, []);

  const handleDateFromChange = useCallback(
    (value) => {
      setDatePreset(value || dateTo ? 'custom' : 'all');
      setDateFrom(value);
      if (value && dateTo && value > dateTo) {
        setDateTo(value);
      }
    },
    [dateTo]
  );

  const handleDateToChange = useCallback(
    (value) => {
      setDatePreset(dateFrom || value ? 'custom' : 'all');
      setDateTo(value);
      if (value && dateFrom && value < dateFrom) {
        setDateFrom(value);
      }
    },
    [dateFrom]
  );

  const handleResetFilters = useCallback(() => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    onResetExtra?.();
  }, [onResetExtra]);

  const dateParams = useMemo(() => {
    const params = {};
    if (dateFrom) params.date_from = dateFrom;
    if (dateTo) params.date_to = dateTo;
    return params;
  }, [dateFrom, dateTo]);

  const activeRangeSummary = useMemo(() => {
    if (!dateFrom && !dateTo) return 'All Time';
    if (dateFrom && dateTo) {
      if (dateFrom === dateTo) {
        return formatFilterDateLabel(dateFrom);
      }
      return `${formatFilterDateLabel(dateFrom)} – ${formatFilterDateLabel(dateTo)}`;
    }
    if (dateFrom) return `From ${formatFilterDateLabel(dateFrom)}`;
    return `Until ${formatFilterDateLabel(dateTo)}`;
  }, [dateFrom, dateTo]);

  const hasActiveFilters = Boolean(dateFrom || dateTo || extraActive);

  return {
    datePreset,
    dateFrom,
    dateTo,
    dateParams,
    activeRangeSummary,
    hasActiveFilters,
    handlePresetSelect,
    handleDateFromChange,
    handleDateToChange,
    handleResetFilters,
  };
}
