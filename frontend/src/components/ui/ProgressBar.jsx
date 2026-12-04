import { motion, useReducedMotion } from 'framer-motion';

export function ProgressBar({ value = 0, label, showPercent = true, size = 'md', className = '' }) {
  const reduced = useReducedMotion();
  const parsed = Number(value);
  const clamped = Math.max(0, Math.min(100, Number.isFinite(parsed) ? parsed : 0));
  const height = size === 'sm' ? 'h-1.5' : size === 'lg' ? 'h-3' : 'h-2';

  return (
    <div className={`w-full ${className}`}>
      {(label || showPercent) && (
        <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
          <span className="text-slate-600">{label || 'Progress'}</span>
          {showPercent && <span className="text-[#11156B]">{clamped}%</span>}
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        className={`w-full overflow-hidden rounded-full bg-[#E9EDFF] ${height}`}
      >
        <motion.div
          initial={reduced ? false : { width: 0 }}
          animate={{ width: `${clamped}%` }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
          className={`${height} rounded-full bg-[#2638A8]`}
        />
      </div>
    </div>
  );
}
