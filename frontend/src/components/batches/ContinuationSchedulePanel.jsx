import { Link } from 'react-router-dom';
import { CalendarClock, ExternalLink, Repeat, UserCheck, Video } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { formatDate } from '../../utils/formatters';

function formatPlatformLabel(platform) {
  if (platform === 'google_meet') return 'Google Meet';
  if (platform === 'zoom') return 'Zoom';
  if (platform === 'teams') return 'Microsoft Teams';
  return platform ? String(platform).replace(/_/g, ' ') : null;
}

export function ContinuationBatchCardStrip({ items = [], role }) {
  if (!Array.isArray(items) || items.length === 0) return null;

  const isContinuationOnly = items.every((i) => i.status === 'continuation_assigned');
  const first = items[0];

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800">
          {isContinuationOnly ? (
            <CalendarClock className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Repeat className="h-3.5 w-3.5 shrink-0" />
          )}
          {items.length === 1
            ? first.status === 'continuation_assigned'
              ? 'Catch-up Class Assigned'
              : 'Reallocated Batch Update'
            : `${items.length} Catch-up / Reallocation Updates`}
        </span>
        <Badge tone="green" className="text-[10px]">
          {first.status === 'continuation_assigned' ? 'Active' : 'Moved'}
        </Badge>
      </div>

      {first.status === 'continuation_assigned' ? (
        <div className="space-y-0.5 text-[11px] text-emerald-900">
          {role === 'student' && first.assigned_trainer && (
            <p className="font-semibold truncate">
              Catch-up Trainer: {first.assigned_trainer.name}
              {first.assigned_trainer.user_code ? ` (${first.assigned_trainer.user_code})` : ''}
            </p>
          )}
          {role !== 'student' && first.student && (
            <p className="font-semibold truncate">
              Student: {first.student.name}
              {first.student.user_code ? ` (${first.student.user_code})` : ''}
            </p>
          )}
          {first.catchup_schedule_summary && (
            <p className="font-semibold text-emerald-800 truncate" title={first.catchup_schedule_summary}>
              {first.catchup_schedule_summary}
            </p>
          )}
          {first.catchup_start_date && first.catchup_end_date && (
            <p className="text-emerald-700">
              {formatDate(first.catchup_start_date)} – {formatDate(first.catchup_end_date)}
            </p>
          )}
        </div>
      ) : (
        <p className="text-[11px] font-medium text-emerald-800 truncate">
          {first.current_batch?.name && first.target_batch?.name
            ? `${first.current_batch.name} → ${first.target_batch.name}`
            : 'Batch reallocation updated'}
        </p>
      )}
    </div>
  );
}

export function ContinuationSchedulePanel({
  items = [],
  role,
  regularBatchTiming = null,
  showBatchLink = false,
  basePath = '',
  title = 'Catch-up & Reallocation Details',
}) {
  if (!Array.isArray(items) || items.length === 0) return null;

  return (
    <Card className="p-5 sm:p-6 border-emerald-200 bg-gradient-to-br from-emerald-50/80 via-white to-[#F6F8FF] shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-emerald-100">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <CalendarClock className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-[#11156B]">{title}</h3>
            <p className="text-[11px] text-slate-600">
              {role === 'student'
                ? 'Your assigned missed-class catch-up schedule and batch reallocation updates from PCS Super Admin.'
                : role === 'trainer'
                ? 'Students assigned to you for catch-up / continuation sessions or batch reallocations.'
                : 'Active catch-up schedules and batch reallocations approved by PCS Super Admin.'}
            </p>
          </div>
        </div>
        <Badge tone="green">
          {items.length} {items.length === 1 ? 'Update' : 'Updates'}
        </Badge>
      </div>

      <div className="space-y-3">
        {items.map((item) => {
          const isContinuation = item.status === 'continuation_assigned';
          const platformLabel = formatPlatformLabel(item.catchup_platform);
          const targetBatchId = item.target_batch?.id || item.current_batch?.id;

          return (
            <div
              key={item.id}
              className="rounded-xl border border-emerald-200/80 bg-white p-4 shadow-xs space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={isContinuation ? 'green' : 'blue'}>
                      {isContinuation ? 'Continuation Assigned' : 'Reallocated'}
                    </Badge>
                    {item.course?.title && (
                      <Badge tone="navy">{item.course.title}</Badge>
                    )}
                    {item.current_batch?.name && (
                      <span className="text-[11px] font-semibold text-slate-500">
                        Regular Batch: {item.current_batch.name}
                        {item.current_batch.batch_code ? ` (${item.current_batch.batch_code})` : ''}
                      </span>
                    )}
                  </div>
                  {role !== 'student' && item.student && (
                    <p className="text-sm font-bold text-[#11156B]">
                      Student: {item.student.name}
                      {item.student.user_code ? ` (${item.student.user_code})` : ''}
                    </p>
                  )}
                  {role === 'student' && isContinuation && (
                    <p className="text-sm font-bold text-[#11156B]">
                      Missed-Class Catch-up Schedule
                    </p>
                  )}
                  {!isContinuation && item.target_batch && (
                    <p className="text-sm font-bold text-[#11156B]">
                      Moved: {item.current_batch?.name || 'Previous Batch'} → {item.target_batch.name}
                      {item.target_batch.batch_code ? ` (${item.target_batch.batch_code})` : ''}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isContinuation && item.catchup_meeting_url && (
                    <a
                      href={item.catchup_meeting_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Button size="sm" variant="primary">
                        <Video className="h-3.5 w-3.5" />
                        Join Catch-up Class
                        <ExternalLink className="h-3 w-3" />
                      </Button>
                    </a>
                  )}
                  {showBatchLink && basePath && targetBatchId && (
                    <Link to={`${basePath}/batches/${targetBatchId}`}>
                      <Button size="sm" variant="outline">
                        View Batch
                      </Button>
                    </Link>
                  )}
                </div>
              </div>

              {isContinuation && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                  {item.assigned_trainer && (
                    <div className="rounded-lg border border-[#EDF1FE] bg-[#F8FAFF] px-3 py-2">
                      <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        <UserCheck className="h-3 w-3 text-emerald-600" />
                        Catch-up Trainer
                      </p>
                      <p className="mt-0.5 font-semibold text-[#11156B]">
                        {item.assigned_trainer.name}
                        {item.assigned_trainer.user_code ? ` (${item.assigned_trainer.user_code})` : ''}
                      </p>
                    </div>
                  )}

                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                      Catch-up Timing (Separate)
                    </p>
                    <p className="mt-0.5 font-bold text-emerald-900">
                      {item.catchup_schedule_summary || 'Schedule pending'}
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#EDF1FE] bg-[#F8FAFF] px-3 py-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Catch-up Dates
                    </p>
                    <p className="mt-0.5 font-semibold text-slate-800">
                      {item.catchup_start_date && item.catchup_end_date
                        ? `${formatDate(item.catchup_start_date)} – ${formatDate(item.catchup_end_date)}`
                        : '—'}
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#EDF1FE] bg-[#F8FAFF] px-3 py-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Platform / Link
                    </p>
                    <p className="mt-0.5 font-semibold text-slate-800 truncate">
                      {item.catchup_meeting_url
                        ? `${platformLabel || 'Online'} · Ready`
                        : platformLabel || 'Not provided'}
                    </p>
                  </div>
                </div>
              )}

              {(regularBatchTiming || item.missed_from_date || item.admin_notes) && (
                <div className="rounded-lg bg-[#F8FAFC] border border-[#EDF1FE] px-3 py-2 text-[11px] text-slate-600 space-y-1">
                  {isContinuation && regularBatchTiming && (
                    <p>
                      <strong className="text-slate-700">Regular Class Timing (unchanged):</strong> {regularBatchTiming}
                    </p>
                  )}
                  {item.missed_from_date && item.missed_to_date && (
                    <p>
                      <strong className="text-slate-700">Missed Dates:</strong>{' '}
                      {formatDate(item.missed_from_date)} to {formatDate(item.missed_to_date)}
                      {item.reason ? ` · Reason: ${item.reason}` : ''}
                    </p>
                  )}
                  {item.admin_notes && (
                    <p>
                      <strong className="text-slate-700">Super Admin Note:</strong> {item.admin_notes}
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
