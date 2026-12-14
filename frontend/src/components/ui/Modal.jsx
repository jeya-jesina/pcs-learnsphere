import { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-xl',
  scrollBody = true,
}) {
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title || 'Dialog'}
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#11156B]/35 backdrop-blur-xs"
          />
          <motion.div
            initial={reduced ? false : { opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, scale: 0.97, y: 10 }}
            transition={{ duration: 0.18 }}
            className={`relative z-10 flex w-full ${maxWidth} max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-[#E2E7FB] bg-white p-6 shadow-2xl`}
          >
            <div className="mb-4 flex shrink-0 items-start justify-between gap-4 border-b border-[#EDF1FE] pb-4">
              <div className="min-w-0">
                <h3 className="font-display text-lg font-bold text-[#11156B]">{title}</h3>
                {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="shrink-0 rounded-lg p-1.5 text-slate-500 transition hover:bg-[#EEF2FF] hover:text-[#11156B] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className={scrollBody ? 'flex-1 min-h-0 overflow-y-auto pr-1' : 'flex-1 min-h-0 flex flex-col overflow-hidden'}>
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
