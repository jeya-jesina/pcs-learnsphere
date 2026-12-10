import { motion, useReducedMotion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';

export function Card({
  children,
  className = '',
  hover = false,
  delay = 0,
  to,
  onClick,
  onKeyDown,
  ...props
}) {
  const reduced = useReducedMotion();
  const navigate = useNavigate();
  const isClickable = Boolean(to);

  const handleClick = (event) => {
    onClick?.(event);
    if (event.defaultPrevented || !to) return;

    const interactive = event.target.closest(
      'a, button, input, select, textarea, [role="button"], [role="link"]'
    );
    if (interactive && interactive !== event.currentTarget) return;

    if (event.metaKey || event.ctrlKey) {
      window.open(to, '_blank', 'noopener,noreferrer');
      return;
    }

    navigate(to);
  };

  const handleKeyDown = (event) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || !to) return;
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      navigate(to);
    }
  };

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, delay, ease: 'easeOut' }}
      whileHover={(hover || isClickable) && !reduced ? { y: -3 } : undefined}
      role={isClickable ? 'link' : undefined}
      tabIndex={isClickable ? 0 : undefined}
      onClick={isClickable ? handleClick : onClick}
      onKeyDown={isClickable ? handleKeyDown : onKeyDown}
      className={`bg-white border border-[#E2E7FB] rounded-2xl shadow-[0_4px_20px_-6px_rgba(17,21,107,0.08)] ${
        isClickable
          ? 'cursor-pointer transition-colors hover:border-[#4F6BED]/60 hover:shadow-[0_10px_28px_-8px_rgba(38,56,168,0.16)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2638A8] focus-visible:ring-offset-2'
          : ''
      } ${className}`}
      {...props}
    >
      {children}
    </motion.div>
  );
}
