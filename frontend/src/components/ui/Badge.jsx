const TONES = {
  navy: 'bg-[#11156B] text-white',
  blue: 'bg-[#E9EDFF] text-[#2638A8]',
  success: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  warning: 'bg-amber-50 text-amber-700 border border-amber-200',
  indigo: 'bg-indigo-50 text-indigo-700 border border-indigo-200',
  danger: 'bg-rose-50 text-rose-700 border border-rose-200',
  neutral: 'bg-slate-100 text-slate-700',
};

const STATUS_MAP = {
  active: 'success',
  published: 'success',
  completed: 'success',
  confirmed: 'success',
  processed: 'success',
  approved: 'success',
  assigned: 'blue',
  graded: 'success',
  present: 'success',
  pending: 'warning',
  submitted: 'warning',
  revision_requested: 'warning',
  on_leave: 'indigo',
  approved_leave: 'indigo',
  excused: 'indigo',
  scheduled: 'blue',
  draft: 'neutral',
  late: 'warning',
  rejected: 'danger',
  suspended: 'danger',
  inactive: 'neutral',
  absent: 'danger',
  expired: 'danger',
  cancelled: 'neutral',
};

export function Badge({ children, tone, status, className = '' }) {
  const resolvedTone = tone || STATUS_MAP[String(status || '').toLowerCase()] || 'blue';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
        TONES[resolvedTone] || TONES.blue
      } ${className}`}
    >
      {children}
    </span>
  );
}
