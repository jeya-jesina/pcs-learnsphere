import { CalendarRange, Loader2, RotateCcw } from 'lucide-react';
import { DATE_PRESETS } from '../../hooks/useDashboardDateFilter';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Input } from '../ui/Input';

export function DashboardDateFilter({
  datePreset,
  dateFrom,
  dateTo,
  onPresetSelect,
  onDateFromChange,
  onDateToChange,
  onReset,
  hasActiveFilters,
  activeRangeSummary,
  activeScopeTitle,
  refreshing = false,
  extraSelect = null,
}) {
  return (
    <Card className="p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#5c638a] mr-1">
            <CalendarRange className="h-4 w-4 text-[#2638A8]" />
            Date Filter
          </span>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick date presets">
            {DATE_PRESETS.map((preset) => {
              const isSelected = datePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onPresetSelect(preset.id)}
                  aria-pressed={isSelected}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#2638A8] text-white shadow-sm shadow-[#2638A8]/20'
                      : 'bg-[#F5F7FF] text-[#171A35] border border-[#E2E7FB] hover:border-[#4F6BED] hover:bg-[#E9EDFF]/70'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {refreshing && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2638A8]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Updating...
            </span>
          )}
          {hasActiveFilters && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onReset}
              className="text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Filters
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
        <div className={extraSelect ? 'lg:col-span-3' : 'lg:col-span-4'}>
          <Input
            type="date"
            label="From Date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(e) => onDateFromChange(e.target.value)}
            aria-label="Filter dashboard from date"
          />
        </div>
        <div className={extraSelect ? 'lg:col-span-3' : 'lg:col-span-4'}>
          <Input
            type="date"
            label="To Date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(e) => onDateToChange(e.target.value)}
            aria-label="Filter dashboard to date"
          />
        </div>
        {extraSelect && (
          <div className="sm:col-span-2 lg:col-span-4">
            {extraSelect}
          </div>
        )}
        <div className={extraSelect ? 'sm:col-span-2 lg:col-span-2 flex items-center lg:justify-end' : 'sm:col-span-2 lg:col-span-4 flex items-center lg:justify-end'}>
          <div className="w-full rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] px-3 py-2 text-xs">
            <p className="text-[11px] font-medium text-[#5c638a]">Active Scope</p>
            <p
              className="truncate font-semibold text-[#11156B]"
              title={activeScopeTitle || activeRangeSummary}
            >
              {activeRangeSummary}
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
}
