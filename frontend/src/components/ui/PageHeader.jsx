import { Breadcrumbs } from './Breadcrumbs';

export function PageHeader({ title, subtitle, breadcrumbs, backAction, actions }) {
  return (
    <div className="mb-6">
      {breadcrumbs && <Breadcrumbs items={breadcrumbs} />}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className={backAction ? 'flex items-start gap-2.5' : undefined}>
          {backAction && (
            <span className="inline-flex h-8 sm:h-[34px] items-center shrink-0">
              {backAction}
            </span>
          )}
          <div>
            <h1 className="font-display text-2xl sm:text-[26px] font-extrabold tracking-tight text-[#11156B]">
              {title}
            </h1>
            {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
      </div>
    </div>
  );
}
