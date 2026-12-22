import {
  ArrowLeft,
  BookOpen,
  Edit3,
  FileText,
  Layers,
} from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Breadcrumbs } from '../ui/Breadcrumbs';
import { Button } from '../ui/Button';

/**
 * Shared compact Course Details header across Super Admin, Trainer, Student, and Organization views.
 * Top row: Back + Course Name + Category badge (left) | Authorized management actions (right).
 * Second row: Meta badges (Modules, Duration, Status) + Course Overview / Study Workspace tabs.
 */
export function CourseDetailsHeader({
  breadcrumbs,
  title,
  categoryName,
  modulesCount = 0,
  durationDays = 0,
  status,
  onBack,
  canManage = false,
  onEditCourse,
  onOpenMonitor,
  viewMode,
  onViewModeChange,
}) {
  const showActions = canManage && (Boolean(onEditCourse) || Boolean(onOpenMonitor));

  const badgeBase =
    'inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap shrink-0';

  const modeTabs = [
    { value: 'overview', label: 'Course Overview', icon: BookOpen },
    { value: 'player', label: 'Study Workspace', icon: FileText },
  ];

  return (
    <div className="space-y-3">
      {breadcrumbs && <Breadcrumbs items={breadcrumbs} />}

      <div className="rounded-2xl border border-[#E2E7FB] bg-white px-4 py-3.5 sm:px-5 sm:py-4 shadow-[0_4px_20px_-6px_rgba(17,21,107,0.08)] space-y-3">
        {/* Top Row: Back + Course Name + Category (Left) | Authorized Actions (Right) */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onBack}
              aria-label="Back to courses"
              title="Back"
              className="h-8 w-8 p-0 shrink-0 rounded-lg"
            >
              <ArrowLeft className="h-4 w-4 text-[#11156B]" />
            </Button>

            <h1
              title={title}
              className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#11156B] truncate leading-tight"
            >
              {title}
            </h1>

            {categoryName && (
              <Badge
                tone="blue"
                className="h-6 text-[11px] max-w-[180px] whitespace-nowrap shrink-0"
              >
                <span className="truncate">{categoryName}</span>
              </Badge>
            )}
          </div>

          {showActions && (
            <div className="flex flex-wrap items-center gap-2 shrink-0 sm:justify-end">
              {onEditCourse && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onEditCourse}
                  className="h-9 px-3 whitespace-nowrap shrink-0"
                >
                  <Edit3 className="h-3.5 w-3.5 shrink-0" />
                  Edit Course
                </Button>
              )}

              {onOpenMonitor && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onOpenMonitor}
                  className="h-9 px-3 whitespace-nowrap shrink-0"
                >
                  <Layers className="h-3.5 w-3.5 shrink-0" />
                  Course Monitor
                </Button>
              )}
            </div>
          )}
        </div>

        {/* Second Row: Information Badges (Left) | Navigation Tabs (Right) */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5 pt-2.5 border-t border-[#EDF1FE]">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="navy" className="h-6 text-[11px] whitespace-nowrap shrink-0">
              {modulesCount} {modulesCount === 1 ? 'Module' : 'Modules'}
            </Badge>
            <span className={`${badgeBase} border border-[#E2E7FB] bg-[#F5F7FF] text-[#11156B]`}>
              {durationDays} {durationDays === 1 ? 'Day' : 'Days'}
            </span>
            {status && (
              <Badge status={status} className="h-6 text-[11px] whitespace-nowrap shrink-0">
                {status}
              </Badge>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Course view mode"
            className="inline-flex h-9 w-full sm:w-auto items-center gap-1 rounded-xl border border-[#E2E7FB] bg-[#F5F7FF] p-1 shrink-0"
          >
            {modeTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = viewMode === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onViewModeChange(tab.value)}
                  className={`inline-flex flex-1 sm:flex-initial h-7 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold whitespace-nowrap transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4F6BED] ${
                    isActive
                      ? 'bg-[#11156B] text-white shadow-xs'
                      : 'text-slate-600 hover:bg-white/70 hover:text-[#11156B]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
