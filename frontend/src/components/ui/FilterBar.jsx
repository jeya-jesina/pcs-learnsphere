import { RotateCcw, Search } from 'lucide-react';
import { Button } from './Button';
import { Card } from './Card';
import { Input, Select } from './Input';

/**
 * Reusable filter bar with search input, select dropdowns, optional date inputs, and a clear action.
 */
export function FilterBar({
  search = '',
  onSearchChange,
  searchPlaceholder = 'Search...',
  selects = [],
  dates = [],
  onClear,
  hasActiveFilters,
  resultCount,
  totalCount,
  className = '',
}) {
  const showClear =
    hasActiveFilters ??
    (Boolean(search.trim()) ||
      selects.some((s) => Boolean(s.value)) ||
      dates.some((d) => Boolean(d.value)));

  const colCount =
    (onSearchChange ? 2 : 0) + selects.length + dates.length;
  const gridColsClass =
    colCount <= 2
      ? 'md:grid-cols-2'
      : colCount === 3
      ? 'md:grid-cols-3'
      : colCount === 4
      ? 'md:grid-cols-4'
      : 'md:grid-cols-5';

  return (
    <Card className={`p-4 space-y-3 ${className}`}>
      <div className={`grid grid-cols-1 ${gridColsClass} gap-3 items-end`}>
        {onSearchChange && (
          <div className={colCount > 2 ? 'md:col-span-2' : ''}>
            <Input
              icon={Search}
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
            />
          </div>
        )}

        {selects.map((sel) => (
          <Select
            key={sel.key}
            value={sel.value}
            onChange={(e) => sel.onChange(e.target.value)}
            aria-label={sel.ariaLabel || sel.allLabel || 'Filter'}
          >
            <option value="">{sel.allLabel || 'All'}</option>
            {(sel.options || []).map((opt) => {
              const value = typeof opt === 'string' ? opt : opt.value;
              const label = typeof opt === 'string' ? opt : opt.label;
              return (
                <option key={value} value={value}>
                  {label}
                </option>
              );
            })}
          </Select>
        ))}

        {dates.map((d) => (
          <Input
            key={d.key}
            type="date"
            label={d.label}
            value={d.value}
            onChange={(e) => d.onChange(e.target.value)}
            aria-label={d.ariaLabel || d.label || 'Date filter'}
          />
        ))}
      </div>

      {(showClear || (resultCount !== undefined && totalCount !== undefined)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            {resultCount !== undefined && totalCount !== undefined
              ? `Showing ${resultCount} of ${totalCount} items`
              : ''}
          </span>
          {showClear && onClear && (
            <Button type="button" size="sm" variant="ghost" onClick={onClear}>
              <RotateCcw className="h-3.5 w-3.5" /> Clear Filters
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
