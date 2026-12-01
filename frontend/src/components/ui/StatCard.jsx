import { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { Card } from './Card';

export function StatCard({ title, value, subtitle, icon: Icon, isCurrency = false, delay = 0 }) {
  const reduced = useReducedMotion();
  const numericValue = Number(value || 0);
  const [display, setDisplay] = useState(reduced ? numericValue : 0);

  useEffect(() => {
    if (reduced) {
      setDisplay(numericValue);
      return;
    }
    let frame = 0;
    const totalFrames = 24;
    const timer = setInterval(() => {
      frame += 1;
      const progress = Math.min(1, frame / totalFrames);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(numericValue * eased));
      if (frame >= totalFrames) clearInterval(timer);
    }, 18);
    return () => clearInterval(timer);
  }, [numericValue, reduced]);

  const formatted = isCurrency
    ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(display)
    : display.toLocaleString('en-IN');

  return (
    <Card hover delay={delay} className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#5c638a]">{title}</p>
          <p className="mt-2 font-display text-2xl font-extrabold text-[#11156B]">{formatted}</p>
          {subtitle && <p className="mt-1 text-xs text-[#5c638a]">{subtitle}</p>}
        </div>
        {Icon && (
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#E9EDFF] text-[#2638A8]">
            <Icon className="h-5 w-5" />
          </div>
        )}
      </div>
    </Card>
  );
}
