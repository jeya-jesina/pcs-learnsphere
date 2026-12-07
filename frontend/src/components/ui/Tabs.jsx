export function Tabs({ tabs, items, activeTab, activeKey, onChange, className = '' }) {
  const resolvedTabs = tabs || items || [];
  const resolvedActive = activeTab ?? activeKey;

  return (
    <div
      role="tablist"
      className={`inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#E2E7FB] bg-[#F5F7FF] p-1 ${className}`}
    >
      {resolvedTabs.map((tab) => {
        const tabValue = tab.value ?? tab.key;
        const isActive = resolvedActive === tabValue;
        const Icon = tab.icon;
        return (
          <button
            key={tabValue}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tabValue)}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
              isActive
                ? 'bg-white text-[#11156B] shadow-xs'
                : 'text-slate-600 hover:text-[#11156B]'
            }`}
          >
            {Icon && <Icon className="h-3.5 w-3.5" />}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  isActive ? 'bg-[#E9EDFF] text-[#2638A8]' : 'bg-white/70 text-slate-500'
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
