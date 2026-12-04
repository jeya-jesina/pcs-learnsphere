import { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { Card } from './Card';

function parseNumericStat(value) {
  if (value === null || value === undefined || value === '') {
    return { isNumeric: true, num: 0, autoSuffix: '' };
  }
  if (typeof value === 'number') {
    return { isNumeric: true, num: Number.isFinite(value) ? value : 0, autoSuffix: '' };
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const match = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*(%?)$/);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed)) {
        return { isNumeric: true, num: parsed, autoSuffix: match[2] || '' };
      }
    }
    return { isNumeric: false, text: trimmed };
  }
  return { isNumeric: true, num: 0, autoSuffix: '' };
}

export function StatCard({ title, value, subtitle, icon: Icon, isCurrency = false, suffix = '', delay = 0 }) {
  const reduced = useReducedMotion();
  const parsed = parseNumericStat(value);
  const numericValue = parsed.isNumeric ? parsed.num : 0;
  const effectiveSuffix = suffix || (parsed.isNumeric ? parsed.autoSuffix : '');
  const isFloat = parsed.isNumeric && !Number.isInteger(numericValue);
  const [animatedValue, setAnimatedValue] = useState(0);

  useEffect(() => {
    if (reduced || !parsed.isNumeric) return undefined;
    let frame = 0;
    const totalFrames = 22;
    const timer = setInterval(() => {
      frame += 1;
      const progress = Math.min(1, frame / totalFrames);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = numericValue * eased;
      setAnimatedValue(isFloat ? Number(next.toFixed(1)) : Math.round(next));
      if (frame >= totalFrames) clearInterval(timer);
    }, 18);
    return () => clearInterval(timer);
  }, [numericValue, isFloat, reduced, parsed.isNumeric]);

  let formatted;
  if (!parsed.isNumeric) {
    formatted = `${parsed.text || '0'}${effectiveSuffix}`;
  } else {
    const display = reduced ? numericValue : animatedValue;
    const safeDisplay = Number.isFinite(display) ? display : 0;
    formatted = isCurrency
      ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(safeDisplay)
      : `${safeDisplay.toLocaleString('en-IN')}${effectiveSuffix}`;
  }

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
