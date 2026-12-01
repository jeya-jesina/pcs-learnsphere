import { ChevronRight, Home } from 'lucide-react';
import { Link } from 'react-router-dom';

export function Breadcrumbs({ items = [] }) {
  if (!items.length) return null;

  return (
    <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
      <Link
        to="/"
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-slate-500 transition hover:bg-[#EEF2FF] hover:text-[#11156B]"
      >
        <Home className="h-3.5 w-3.5" />
        <span className="sr-only">Home</span>
      </Link>
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <span key={`${item.label}-${idx}`} className="inline-flex items-center gap-1.5">
            <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
            {item.to && !isLast ? (
              <Link
                to={item.to}
                className="rounded-md px-1.5 py-0.5 font-medium text-slate-600 transition hover:bg-[#EEF2FF] hover:text-[#2638A8]"
              >
                {item.label}
              </Link>
            ) : (
              <span className="px-1 font-semibold text-[#11156B]">{item.label}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}
