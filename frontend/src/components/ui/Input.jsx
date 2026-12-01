import { forwardRef } from 'react';

export const Input = forwardRef(function Input(
  { label, error, icon: Icon, rightElement, className = '', ...props },
  ref
) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label className="block text-sm font-medium text-[#171A35]">
          {label}
        </label>
      )}
      <div className="relative">
        {Icon && (
          <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5c638a]" />
        )}
        <input
          ref={ref}
          className={`w-full rounded-xl border bg-white py-2.5 text-sm text-[#171A35] placeholder-[#8991b6] transition-all focus:outline-none focus:ring-2 ${
            Icon ? 'pl-10' : 'pl-3.5'
          } ${rightElement ? 'pr-10' : 'pr-3.5'} ${
            error
              ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
              : 'border-[#d8dff8] focus:border-[#4F6BED] focus:ring-[#4F6BED]/20'
          } ${className}`}
          {...props}
        />
        {rightElement && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2">
            {rightElement}
          </div>
        )}
      </div>
      {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
    </div>
  );
});

export function Select({ label, error, children, className = '', ...props }) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label className="block text-sm font-medium text-[#171A35]">{label}</label>
      )}
      <select
        className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-[#171A35] transition-all focus:outline-none focus:ring-2 ${
          error
            ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
            : 'border-[#d8dff8] focus:border-[#4F6BED] focus:ring-[#4F6BED]/20'
        } ${className}`}
        {...props}
      >
        {children}
      </select>
      {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
    </div>
  );
}

export function Textarea({ label, error, className = '', ...props }) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label className="block text-sm font-medium text-[#171A35]">{label}</label>
      )}
      <textarea
        className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-[#171A35] placeholder-[#8991b6] transition-all focus:outline-none focus:ring-2 ${
          error
            ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
            : 'border-[#d8dff8] focus:border-[#4F6BED] focus:ring-[#4F6BED]/20'
        } ${className}`}
        {...props}
      />
      {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
    </div>
  );
}
