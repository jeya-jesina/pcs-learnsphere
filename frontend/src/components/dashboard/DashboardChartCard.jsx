import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  BarChart2,
  BarChartHorizontal,
  Check,
  CircleDot,
  PieChart as PieChartIcon,
  Settings,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card } from '../ui/Card';

const CHART_DESIGNS = [
  { id: 'bar', label: 'Bar Chart', icon: BarChart2 },
  { id: 'horizontal_bar', label: 'Horizontal Bar', icon: BarChartHorizontal },
  { id: 'pie', label: 'Pie Chart', icon: PieChartIcon },
  { id: 'donut', label: 'Donut Chart', icon: CircleDot },
  { id: 'line', label: 'Line Chart', icon: TrendingUp },
  { id: 'area', label: 'Area Chart', icon: Activity },
];

const PIE_PALETTE = ['#2638A8', '#4F6BED', '#10B981', '#F59E0B', '#EF4444', '#0EA5E9', '#8B5CF6', '#EC4899'];

const SEMANTIC_COLORS = {
  present: '#10B981',
  completed: '#10B981',
  active: '#10B981',
  'in progress / active': '#2638A8',
  'in progress': '#2638A8',
  late: '#F59E0B',
  pending: '#F59E0B',
  'pending review': '#F59E0B',
  'pending requests': '#F59E0B',
  absent: '#EF4444',
  suspended: '#EF4444',
  'excused / leave': '#4F6BED',
};

function resolveSliceColor(name, idx, explicitColor) {
  if (explicitColor) return explicitColor;
  const key = String(name || '').trim().toLowerCase();
  return SEMANTIC_COLORS[key] || PIE_PALETTE[idx % PIE_PALETTE.length];
}

function readSavedPref(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeSavedPref(storageKey, value) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

function truncateAxisLabel(value, maxChars) {
  const str = String(value ?? '');
  if (!maxChars || str.length <= maxChars) return str;
  const trimmed = str.slice(0, Math.max(1, maxChars - 1)).replace(/[.\s]+$/, '');
  return `${trimmed || str.slice(0, 1)}…`;
}

function SingleLineYAxisTick({ x, y, payload, maxChars }) {
  const fullText = String(payload?.value ?? '');
  const label = truncateAxisLabel(fullText, maxChars);
  return (
    <g transform={`translate(${x},${y})`}>
      <text
        x={0}
        y={0}
        dx={-4}
        textAnchor="end"
        dominantBaseline="central"
        fill="#64748B"
        fontSize={11}
      >
        {label}
        <title>{fullText}</title>
      </text>
    </g>
  );
}

/**
 * Unified chart card with an interactive Settings popover for switching between
 * multiple chart designs (Bar, Horizontal Bar, Pie, Donut, Line, Area) and datasets.
 */
export function DashboardChartCard({
  storageKey,
  title,
  subtitle,
  linkTo,
  linkLabel,
  cardTo,
  className = '',
  datasets = [],
  defaultDesign = 'bar',
  heightClass = 'h-68',
  inlineDataView = false,
}) {
  const initialPref = useMemo(() => (storageKey ? readSavedPref(storageKey) : {}), [storageKey]);
  const [design, setDesign] = useState(initialPref.design || defaultDesign);
  const [datasetKey, setDatasetKey] = useState(initialPref.datasetKey || datasets[0]?.key || 'default');
  const [pieSeriesKey, setPieSeriesKey] = useState(initialPref.pieSeriesKey || '');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [containerWidth, setContainerWidth] = useState(0);
  const popoverRef = useRef(null);
  const chartContainerRef = useRef(null);

  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el) return undefined;

    const updateWidth = () => {
      const next = el.getBoundingClientRect().width;
      if (next > 0) setContainerWidth(Math.round(next));
    };

    updateWidth();

    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width;
      if (width > 0) setContainerWidth(Math.round(width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!settingsOpen) return undefined;
    const handleOutside = (e) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target)) {
        setSettingsOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [settingsOpen]);

  const updatePref = (patch) => {
    const nextDesign = patch.design ?? design;
    const nextDataset = patch.datasetKey ?? datasetKey;
    const nextPieSeries = patch.pieSeriesKey ?? pieSeriesKey;
    if (patch.design !== undefined) setDesign(nextDesign);
    if (patch.datasetKey !== undefined) setDatasetKey(nextDataset);
    if (patch.pieSeriesKey !== undefined) setPieSeriesKey(nextPieSeries);
    if (storageKey) {
      writeSavedPref(storageKey, {
        design: nextDesign,
        datasetKey: nextDataset,
        pieSeriesKey: nextPieSeries,
      });
    }
  };

  const activeDataset = useMemo(
    () => datasets.find((d) => d.key === datasetKey) || datasets[0] || { data: [], series: [] },
    [datasets, datasetKey]
  );

  const rawData = useMemo(() => activeDataset.data || [], [activeDataset.data]);
  const series = activeDataset.series || [];
  const activeSeries =
    series.find((s) => s.dataKey === pieSeriesKey) ||
    series[0] || { dataKey: 'value', name: 'Value', color: '#2638A8' };

  const isPieVariant = design === 'pie' || design === 'donut';
  const pieItems = useMemo(() => {
    if (!isPieVariant) return [];
    const key = activeSeries.dataKey;
    return rawData
      .map((row, idx) => ({
        name: row.name,
        value: Number(row[key] ?? 0),
        color: resolveSliceColor(row.name, idx, row.color),
      }))
      .filter((item) => item.value > 0);
  }, [isPieVariant, rawData, activeSeries.dataKey]);

  const pieTotal = pieItems.reduce((sum, item) => sum + item.value, 0);
  const isEmpty = rawData.length === 0 || (isPieVariant && pieTotal === 0);
  const activeDesignMeta = CHART_DESIGNS.find((d) => d.id === design) || CHART_DESIGNS[0];

  const isCompact = containerWidth > 0 && containerWidth < 460;
  const isMedium = containerWidth >= 460 && containerWidth < 640;
  const horizontalYAxisWidth = isCompact ? 96 : isMedium ? 120 : 136;
  const horizontalMaxLabelChars = Math.max(10, Math.floor((horizontalYAxisWidth - 14) / 6.2));

  const baseXPadding = isCompact ? 24 : 32;
  const estimatedPlotWidth = Math.max(160, (containerWidth || 560) - 72 - baseXPadding * 2);
  const slotWidth = rawData.length > 1 ? estimatedPlotWidth / (rawData.length - 1) : estimatedPlotWidth;
  const angleCartesianXAxis = slotWidth < 110;
  const xPadding = angleCartesianXAxis ? baseXPadding : (isCompact ? 32 : 44);
  const cartesianMaxLabelChars = angleCartesianXAxis
    ? (isCompact ? 10 : 12)
    : Math.max(12, Math.floor((slotWidth - 12) / 6.8));
  const cartesianChartMargin = {
    top: 14,
    right: 24,
    left: angleCartesianXAxis ? (isCompact ? 24 : 32) : 8,
    bottom: angleCartesianXAxis ? 8 : 4,
  };

  const renderCartesianAxes = () => (
    <>
      <CartesianGrid strokeDasharray="3 3" stroke="#E9EDFF" />
      <XAxis
        dataKey="name"
        padding={{ left: xPadding, right: xPadding }}
        interval={rawData.length <= 12 ? 0 : 'preserveStartEnd'}
        tick={{ fontSize: isCompact ? 11 : 12, fill: '#64748B' }}
        tickMargin={angleCartesianXAxis ? 4 : 8}
        angle={angleCartesianXAxis ? -30 : 0}
        textAnchor={angleCartesianXAxis ? 'end' : 'middle'}
        height={angleCartesianXAxis ? 58 : 32}
        tickFormatter={(value) => truncateAxisLabel(value, cartesianMaxLabelChars)}
      />
      <YAxis
        width="auto"
        allowDecimals={false}
        tick={{ fontSize: 12, fill: '#64748B' }}
        tickMargin={6}
        domain={activeDataset.domain}
      />
      <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#E2E7FB' }} />
      {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />}
    </>
  );

  const renderPieLegend = () => (
    <div className="md:col-span-2 min-w-0 space-y-2 max-h-64 overflow-y-auto pr-1">
      {pieItems.map((item) => {
        const pct = pieTotal > 0 ? Math.round((item.value / pieTotal) * 100) : 0;
        return (
          <div
            key={item.name}
            className="flex items-center justify-between gap-2 rounded-lg border border-[#EDF1FE] bg-[#F8FAFF] px-3 py-2 text-xs"
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
              <span className="truncate font-medium text-[#171A35]" title={item.name}>
                {item.name}
              </span>
            </span>
            <span className="shrink-0 font-bold text-[#11156B]">
              {item.value} <span className="font-normal text-slate-400">({pct}%)</span>
            </span>
          </div>
        );
      })}
    </div>
  );

  const renderChartBody = () => {
    if (isEmpty) {
      return (
        <div
          className={`flex ${heightClass} items-center justify-center rounded-xl border border-dashed border-[#E2E7FB] bg-[#F8FAFF] text-xs text-slate-500`}
        >
          {activeDataset.emptyMessage || 'No analytics data recorded yet.'}
        </div>
      );
    }

    if (design === 'pie') {
      return (
        <div className="grid grid-cols-1 md:grid-cols-5 items-center gap-4">
          <div className={`md:col-span-3 ${heightClass}`}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieItems}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={0}
                  outerRadius={88}
                  paddingAngle={1}
                >
                  {pieItems.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} stroke="#ffffff" strokeWidth={1.5} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value, name) => [
                    `${value} (${pieTotal > 0 ? Math.round((Number(value) / pieTotal) * 100) : 0}%)`,
                    name,
                  ]}
                  contentStyle={{ borderRadius: 12, borderColor: '#E2E7FB', fontSize: 12 }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          {renderPieLegend()}
        </div>
      );
    }

    if (design === 'donut') {
      return (
        <div className="grid grid-cols-1 md:grid-cols-5 items-center gap-4">
          <div className={`md:col-span-3 min-w-0 w-full ${heightClass}`}>
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
                <Pie
                  data={pieItems}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius="42%"
                  outerRadius="68%"
                  paddingAngle={pieItems.length > 1 ? 3 : 0}
                >
                  {pieItems.map((entry) => (
                    <Cell
                      key={entry.name}
                      fill={entry.color}
                      stroke={pieItems.length > 1 ? '#ffffff' : 'none'}
                      strokeWidth={pieItems.length > 1 ? 1.5 : 0}
                    />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value, name) => [
                    `${value} (${pieTotal > 0 ? Math.round((Number(value) / pieTotal) * 100) : 0}%)`,
                    name,
                  ]}
                  contentStyle={{ borderRadius: 12, borderColor: '#E2E7FB', fontSize: 12 }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          {renderPieLegend()}
        </div>
      );
    }

    if (design === 'horizontal_bar') {
      return (
        <div className={`min-w-0 w-full ${heightClass}`}>
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart data={rawData} layout="vertical" margin={{ top: 8, right: 20, left: 4, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E9EDFF" />
              <XAxis
                type="number"
                allowDecimals={false}
                tick={{ fontSize: 12, fill: '#64748B' }}
                tickMargin={6}
                domain={activeDataset.domain}
              />
              <YAxis
                type="category"
                dataKey="name"
                width={horizontalYAxisWidth}
                interval={0}
                tickMargin={6}
                tick={(props) => <SingleLineYAxisTick {...props} maxChars={horizontalMaxLabelChars} />}
              />
              <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#E2E7FB' }} />
              {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />}
              {series.map((s) => (
                <Bar
                  key={s.dataKey}
                  dataKey={s.dataKey}
                  name={s.name}
                  fill={s.color}
                  radius={[0, 8, 8, 0]}
                  maxBarSize={28}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (design === 'line') {
      return (
        <div className={`min-w-0 w-full ${heightClass}`}>
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <LineChart data={rawData} margin={cartesianChartMargin}>
              {renderCartesianAxes()}
              {series.map((s) => (
                <Line
                  key={s.dataKey}
                  type="monotone"
                  dataKey={s.dataKey}
                  name={s.name}
                  stroke={s.color}
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: s.color }}
                  activeDot={{ r: 6 }}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (design === 'area') {
      return (
        <div className={`min-w-0 w-full ${heightClass}`}>
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <AreaChart data={rawData} margin={cartesianChartMargin}>
              {renderCartesianAxes()}
              {series.map((s) => (
                <Area
                  key={s.dataKey}
                  type="monotone"
                  dataKey={s.dataKey}
                  name={s.name}
                  stroke={s.color}
                  fill={s.color}
                  fillOpacity={0.18}
                  strokeWidth={2.5}
                  activeDot={{ r: 5 }}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      );
    }

    return (
      <div className={heightClass}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rawData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E9EDFF" />
            <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748B' }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748B' }} domain={activeDataset.domain} />
            <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#E2E7FB' }} />
            {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
            {series.map((s) => (
              <Bar key={s.dataKey} dataKey={s.dataKey} name={s.name} fill={s.color} radius={[8, 8, 0, 0]} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  };

  return (
    <Card to={cardTo} className={`min-w-0 flex flex-col p-6 ${className}`}>
      <div className={`${inlineDataView ? 'mb-3 flex items-start justify-between gap-3' : 'mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between'}`}>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-base font-bold text-[#11156B]">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>

        <div
          className={`flex shrink-0 items-center gap-2 ${inlineDataView ? 'justify-end' : 'justify-between sm:justify-end'}`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="relative" ref={popoverRef}>
            {inlineDataView ? (
              <button
                type="button"
                onClick={() => setSettingsOpen((prev) => !prev)}
                aria-label={`Chart design: ${activeDesignMeta.label}`}
                aria-expanded={settingsOpen}
                aria-haspopup="menu"
                title={`Chart Design: ${activeDesignMeta.label}`}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border transition cursor-pointer ${
                  settingsOpen
                    ? 'border-[#2638A8] bg-[#2638A8] text-white shadow-sm shadow-[#2638A8]/20'
                    : 'border-[#E2E7FB] bg-[#F8FAFF] text-[#2638A8] hover:border-[#4F6BED] hover:bg-[#EEF2FF] hover:text-[#11156B]'
                }`}
              >
                <Settings className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSettingsOpen((prev) => !prev)}
                aria-label="Chart settings and designs"
                aria-expanded={settingsOpen}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  settingsOpen
                    ? 'border-[#2638A8] bg-[#EEF2FF] text-[#11156B]'
                    : 'border-[#E2E7FB] bg-[#F8FAFF] text-[#2638A8] hover:border-[#4F6BED] hover:bg-[#EEF2FF]'
                }`}
              >
                <Settings className="h-3.5 w-3.5 shrink-0" />
                <span>{activeDesignMeta.label}</span>
              </button>
            )}

            {settingsOpen && (inlineDataView ? (
              <div
                role="menu"
                aria-label="Chart design options"
                className="absolute right-0 top-full z-30 mt-1.5 w-52 rounded-2xl border border-[#E2E7FB] bg-white p-2.5 shadow-[0_14px_34px_-10px_rgba(17,21,107,0.22)]"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Chart Design
                  </span>
                  <span className="truncate rounded-md bg-[#EEF2FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#2638A8]">
                    {activeDesignMeta.label}
                  </span>
                </div>
                <div className="space-y-1">
                  {CHART_DESIGNS.map((d) => {
                    const Icon = d.icon;
                    const active = design === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          updatePref({ design: d.id });
                          setSettingsOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                          active
                            ? 'border-[#2638A8] bg-[#2638A8] text-white shadow-xs'
                            : 'border-transparent bg-[#F8FAFF] text-[#171A35] hover:border-[#E2E7FB] hover:bg-[#EEF2FF]/70'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{d.label}</span>
                        </span>
                        {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="absolute left-0 sm:left-auto sm:right-0 z-30 mt-2 w-[min(18rem,calc(100vw-4.5rem))] sm:w-72 rounded-2xl border border-[#E2E7FB] bg-white p-3.5 shadow-[0_14px_34px_-10px_rgba(17,21,107,0.22)] space-y-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Chart Design
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {CHART_DESIGNS.map((d) => {
                      const Icon = d.icon;
                      const active = design === d.id;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => updatePref({ design: d.id })}
                          className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs font-semibold transition cursor-pointer ${
                            active
                              ? 'border-[#2638A8] bg-[#2638A8] text-white'
                              : 'border-[#EDF1FE] bg-[#F8FAFF] text-[#171A35] hover:border-[#4F6BED]'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{d.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {datasets.length > 1 && (
                  <div className="border-t border-[#EDF1FE] pt-2.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Data View
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {datasets.map((ds) => {
                        const active = activeDataset.key === ds.key;
                        return (
                          <button
                            key={ds.key}
                            type="button"
                            onClick={() => updatePref({ datasetKey: ds.key, pieSeriesKey: '' })}
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                              active
                                ? 'border-[#2638A8] bg-[#EEF2FF] text-[#11156B]'
                                : 'border-[#EDF1FE] bg-white text-slate-600 hover:border-[#4F6BED]'
                            }`}
                          >
                            {ds.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {isPieVariant && series.length > 1 && (
                  <div className="border-t border-[#EDF1FE] pt-2.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Slice Metric
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {series.map((s) => {
                        const active = activeSeries.dataKey === s.dataKey;
                        return (
                          <button
                            key={s.dataKey}
                            type="button"
                            onClick={() => updatePref({ pieSeriesKey: s.dataKey })}
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                              active
                                ? 'border-[#2638A8] bg-[#EEF2FF] text-[#11156B]'
                                : 'border-[#EDF1FE] bg-white text-slate-600 hover:border-[#4F6BED]'
                            }`}
                          >
                            {s.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          {linkTo && linkLabel && (
            <Link to={linkTo} className="text-xs font-semibold text-[#2638A8] hover:underline whitespace-nowrap">
              {linkLabel}
            </Link>
          )}
        </div>
      </div>

      {inlineDataView && (datasets.length > 1 || (isPieVariant && series.length > 1)) && (
        <div
          className="mb-4 flex flex-col gap-2 rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] px-3 py-2.5"
          onClick={(e) => e.stopPropagation()}
        >
          {datasets.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Data View
              </span>
              {datasets.map((ds) => {
                const active = activeDataset.key === ds.key;
                return (
                  <button
                    key={ds.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updatePref({ datasetKey: ds.key, pieSeriesKey: '' })}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      active
                        ? 'border-[#2638A8] bg-[#2638A8] text-white shadow-xs shadow-[#2638A8]/20'
                        : 'border-[#E2E7FB] bg-white text-[#171A35] hover:border-[#4F6BED] hover:bg-[#EEF2FF]/70 hover:text-[#11156B]'
                    }`}
                  >
                    {ds.label}
                  </button>
                );
              })}
            </div>
          )}

          {isPieVariant && series.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-[#E2E7FB]/80 pt-2">
              <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Slice Metric
              </span>
              {series.map((s) => {
                const active = activeSeries.dataKey === s.dataKey;
                return (
                  <button
                    key={s.dataKey}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updatePref({ pieSeriesKey: s.dataKey })}
                    className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition cursor-pointer ${
                      active
                        ? 'border-[#2638A8] bg-[#EEF2FF] text-[#11156B]'
                        : 'border-[#E2E7FB] bg-white text-slate-600 hover:border-[#4F6BED]'
                    }`}
                  >
                    {s.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div ref={chartContainerRef} className="min-w-0 w-full" onClick={(e) => e.stopPropagation()}>
        {renderChartBody()}
      </div>
    </Card>
  );
}
