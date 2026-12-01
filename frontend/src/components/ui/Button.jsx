import { Loader2 } from 'lucide-react';

const VARIANTS = {
  primary:
    'bg-[#2638A8] text-white hover:bg-[#11156B] shadow-sm shadow-[#2638A8]/20 focus:ring-[#4F6BED]',
  secondary:
    'bg-[#E9EDFF] text-[#11156B] hover:bg-[#dce3ff] focus:ring-[#4F6BED]',
  outline:
    'border border-[#d7defa] bg-white text-[#171A35] hover:border-[#4F6BED] hover:bg-[#F5F7FF] focus:ring-[#4F6BED]',
  danger:
    'bg-rose-600 text-white hover:bg-rose-700 focus:ring-rose-500',
  ghost:
    'bg-transparent text-[#171A35] hover:bg-[#E9EDFF]/70 focus:ring-[#4F6BED]',
};

const SIZES = {
  sm: 'px-3 py-1.5 text-xs rounded-lg',
  md: 'px-4 py-2.5 text-sm rounded-xl',
  lg: 'px-5 py-3 text-base rounded-xl',
};

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  className = '',
  type = 'button',
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 font-semibold transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-offset-1 disabled:opacity-55 disabled:cursor-not-allowed active:scale-[0.99] cursor-pointer ${
        VARIANTS[variant] || VARIANTS.primary
      } ${SIZES[size] || SIZES.md} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}
