import { motion, useReducedMotion } from 'framer-motion';

export function Card({ children, className = '', hover = false, delay = 0, ...props }) {
  const reduced = useReducedMotion();

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, delay, ease: 'easeOut' }}
      whileHover={hover && !reduced ? { y: -3 } : undefined}
      className={`bg-white border border-[#E2E7FB] rounded-2xl shadow-[0_4px_20px_-6px_rgba(17,21,107,0.08)] ${className}`}
      {...props}
    >
      {children}
    </motion.div>
  );
}
