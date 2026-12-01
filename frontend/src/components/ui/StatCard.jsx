import { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { Card } from './Card';

export function StatCard({ title, value, subtitle, icon: Icon, isCurrency = false, suffix = '', delay = 0 }) {
  const reduced = useReducedMotion();
  const numericValue = Number(value || 0);
  const [animatedValue, setAnimatedValue] = useState(0);

  useEffect(() => {
    if (reduced) return undefined;
    let frame = 0;
    const totalFrames = 22;
    const timer = setInterval(() => {
      frame += 1;
      const progress = Math.min(1, frame / totalFrames);
      const eased = 1 - Math.pow(1 - progress, 3);
      setAnimatedValue(Math.round(numericValue * eased));
      if (frame >= totalFrames) clearInterval(timer);
    }, 18);
    return () => clearInterval(timer);
  }, [numericValue, reduced]);

  const display = reduced ? numericValue : animatedValue;

  const formatted = isCurrency
    ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(display)
    : `${display.toLocaleString('en-IN')}${suffix}`;

  return (
    <Card hover delay={delay} className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{title}</p>
          <p className="mt-2 font-display text-2xl font-extrabold text-[#11156B] truncate">{formatted}</p>
          {subtitle && <p className="mt-1 text-xs text-slate-500 truncate">{subtitle}</p>}
        </div>
        {Icon && (
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
            <Icon className="h-5 w-5" />
          </div>
        )}
      </div>
    </Card>
  );
}
