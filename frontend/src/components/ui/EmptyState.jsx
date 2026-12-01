import { motion, useReducedMotion } from 'framer-motion';
import { BookOpen } from 'lucide-react';

export function EmptyState({
  icon: Icon = BookOpen,
  title = 'Nothing here yet',
  description = 'Items will appear here once created or assigned.',
  action,
  className = '',
}) {
  const reduced = useReducedMotion();

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className={`flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#CBD5F5] bg-white px-6 py-12 text-center ${className}`}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF2FF] text-[#2638A8]">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="mt-4 font-display text-base font-bold text-[#11156B]">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-slate-500">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </motion.div>
  );
}
