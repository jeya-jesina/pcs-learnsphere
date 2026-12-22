import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

/**
 * Clean, accessible searchable dropdown matching PCS LearnSphere's Select/Input design.
 * Automatically shows a search input when options.length >= searchThreshold.
 */
export function SearchableSelect({
  value = '',
  onChange,
  options = [],
  allLabel = 'All Options',
  searchPlaceholder = 'Search...',
  emptyText = 'No matching options',
  icon: Icon,
  ariaLabel,
  searchThreshold = 5,
  className = '',
  disabled = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);
  const listId = useId();

  const selectedOption = useMemo(
    () => options.find((opt) => String(opt.value) === String(value)) || null,
    [options, value]
  );

  const showSearch = options.length >= searchThreshold;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? options.filter((opt) => {
          const haystack = `${opt.label || ''} ${opt.sublabel || ''} ${opt.searchText || ''}`.toLowerCase();
          return haystack.includes(q);
        })
      : options;

    if (!q || allLabel.toLowerCase().includes(q)) {
      return [{ value: '', label: allLabel, isAll: true }, ...list];
    }
    return list;
  }, [options, query, allLabel]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  useEffect(() => {
    if (open && showSearch) {
      const id = window.requestAnimationFrame(() => searchInputRef.current?.focus());
      return () => window.cancelAnimationFrame(id);
    }
    return undefined;
  }, [open, showSearch]);

  const handleToggle = () => {
    if (disabled) return;
    if (!open) {
      setQuery('');
      setActiveIndex(0);
    }
    setOpen((prev) => !prev);
  };

  const handleSelect = (nextValue) => {
    onChange(nextValue);
    setOpen(false);
    setQuery('');
  };

  const handleClear = (e) => {
    e.stopPropagation();
    onChange('');
    setQuery('');
    setOpen(false);
  };

  const handleKeyDown = (e) => {
    if (disabled) return;
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        setQuery('');
        setActiveIndex(0);
        setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filteredOptions.length ? (prev + 1) % filteredOptions.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filteredOptions.length ? (prev - 1 + filteredOptions.length) % filteredOptions.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredOptions[activeIndex];
      if (target) handleSelect(target.value);
    }
  };

  const displayLabel = selectedOption ? selectedOption.label : allLabel;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel || allLabel}
        disabled={disabled}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
        className={`flex w-full items-center justify-between gap-2 rounded-xl border bg-white py-2.5 text-left text-sm text-[#171A35] transition-all cursor-pointer focus:outline-none focus:ring-2 disabled:opacity-50 disabled:cursor-not-allowed ${
          Icon ? 'pl-10 pr-3' : 'px-3.5'
        } ${
          open
            ? 'border-[#4F6BED] ring-2 ring-[#4F6BED]/20'
            : 'border-[#d8dff8] hover:border-[#b7c4f4] focus:border-[#4F6BED] focus:ring-[#4F6BED]/20'
        }`}
      >
        {Icon && (
          <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5c638a]" />
        )}
        <span className={`truncate ${selectedOption ? 'font-medium text-[#11156B]' : 'text-[#171A35]'}`}>
          {displayLabel}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {selectedOption && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              aria-label={`Clear ${ariaLabel || allLabel}`}
              onClick={handleClear}
              className="rounded-md p-0.5 text-slate-400 hover:bg-[#EEF2FF] hover:text-[#11156B] transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
          <ChevronDown
            className={`h-4 w-4 text-[#5c638a] transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          />
        </span>
      </button>

      {open && (
        <div
          className="absolute left-0 right-0 z-40 mt-1.5 min-w-[260px] overflow-hidden rounded-xl border border-[#d8dff8] bg-white shadow-lg"
          onKeyDown={handleKeyDown}
        >
          {showSearch && (
            <div className="border-b border-[#EDF1FE] p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5c638a]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  className="w-full rounded-lg border border-[#E2E7FB] bg-[#F8FAFF] py-1.5 pl-8 pr-7 text-xs text-[#171A35] placeholder-[#8991b6] focus:border-[#4F6BED] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#4F6BED]/20"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear dropdown search"
                    onClick={() => {
                      setQuery('');
                      setActiveIndex(0);
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-[#11156B]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          <ul
            id={listId}
            role="listbox"
            className="max-h-60 overflow-y-auto py-1 divide-y divide-[#F5F7FF]"
          >
            {filteredOptions.length === 0 ? (
              <li className="px-3.5 py-4 text-center text-xs text-slate-500">{emptyText}</li>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = String(opt.value) === String(value);
                const isActive = idx === activeIndex;
                return (
                  <li
                    key={opt.value === '' ? '__all__' : opt.value}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelect(opt.value)}
                    className={`flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#EEF2FF] text-[#11156B]'
                        : isActive
                        ? 'bg-[#F5F7FF] text-[#171A35]'
                        : 'text-[#171A35] hover:bg-[#F5F7FF]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className={`truncate ${isSelected || opt.isAll ? 'font-semibold' : 'font-medium'}`}>
                        {opt.label}
                      </p>
                      {opt.sublabel && (
                        <p className="truncate text-[11px] text-slate-500">{opt.sublabel}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {opt.badge !== undefined && (
                        <span className="rounded-full bg-[#F5F7FF] border border-[#E2E7FB] px-1.5 py-0.5 text-[10px] font-semibold text-[#2638A8]">
                          {opt.badge}
                        </span>
                      )}
                      {isSelected && <Check className="h-3.5 w-3.5 text-[#2638A8]" />}
                    </div>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
