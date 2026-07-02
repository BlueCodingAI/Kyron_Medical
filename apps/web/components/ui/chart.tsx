'use client';

import { useId, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { AnimatedNumber } from './animated-number';

export interface SeriesPoint {
  label: string;
  value: number;
}

export const CHART_COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
  'hsl(var(--chart-6))',
];

/** Time-series area chart (pure SVG). Stroke stays crisp via non-scaling-stroke. */
export function AreaChart({
  data,
  height = 160,
  color = 'hsl(var(--chart-1))',
  className,
}: {
  data: SeriesPoint[];
  height?: number;
  color?: string;
  className?: string;
}) {
  const gradientId = useId().replace(/:/g, '');
  if (data.length === 0) {
    return <div className="text-xs text-muted-foreground">No data</div>;
  }
  const max = Math.max(1, ...data.map((d) => d.value));
  const n = data.length;
  const x = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100);
  const y = (v: number) => 100 - (v / max) * 92 - 4; // 4% padding top/bottom
  const line = data.map((d, i) => `${x(i)},${y(d.value)}`).join(' ');
  const area = `0,100 ${line} 100,100`;

  return (
    <div className={cn('w-full', className)}>
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        style={{ height, width: '100%' }}
        aria-hidden
      >
        <defs>
          <linearGradient id={`area-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[25, 50, 75].map((gy) => (
          <line
            key={gy}
            x1="0"
            y1={gy}
            x2="100"
            y2={gy}
            stroke="hsl(var(--border))"
            strokeWidth="0.5"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <polygon points={area} fill={`url(#area-${gradientId})`} />
        <polyline
          points={line}
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="mt-1 flex justify-between text-2xs text-muted-foreground">
        <span>{data[0]!.label}</span>
        <span>{data[data.length - 1]!.label}</span>
      </div>
    </div>
  );
}

/** Ranked horizontal bars (e.g. top ICD-10 codes). */
export function BarList({
  data,
  color = 'hsl(var(--chart-2))',
  valueFormatter = (v) => String(v),
}: {
  data: SeriesPoint[];
  color?: string;
  valueFormatter?: (v: number) => string;
}) {
  if (data.length === 0) return <div className="text-xs text-muted-foreground">No data</div>;
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="space-y-2">
      {data.map((d) => (
        <div key={d.label} className="flex items-center gap-3 text-sm">
          <div className="w-40 shrink-0 truncate text-muted-foreground" title={d.label}>
            {d.label}
          </div>
          <div className="relative h-5 flex-1 overflow-hidden rounded-md bg-muted">
            <div
              className="absolute inset-y-0 left-0 rounded-md transition-[width] duration-500"
              style={{ width: `${(d.value / max) * 100}%`, backgroundColor: color, opacity: 0.9 }}
            />
          </div>
          <div className="tnum w-10 shrink-0 text-right font-medium text-foreground">
            {valueFormatter(d.value)}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Donut / ring chart for distributions. */
export function Donut({
  segments,
  size = 132,
  thickness = 16,
  centerLabel,
  centerValue,
}: {
  segments: { label: string; value: number; color: string }[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string | number;
}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="flex items-center gap-5">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="hsl(var(--muted))"
            strokeWidth={thickness}
          />
          {total > 0 &&
            segments.map((seg, i) => {
              const len = (seg.value / total) * c;
              const dash = `${len} ${c - len}`;
              const el = (
                <circle
                  key={i}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={thickness}
                  strokeDasharray={dash}
                  strokeDashoffset={-offset}
                  strokeLinecap="butt"
                />
              );
              offset += len;
              return el;
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="tnum text-xl font-semibold text-foreground">
            {centerValue ?? total}
          </span>
          {centerLabel && <span className="text-2xs text-muted-foreground">{centerLabel}</span>}
        </div>
      </div>
      <ul className="space-y-1.5">
        {segments.map((seg) => (
          <li key={seg.label} className="flex items-center gap-2 text-xs">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: seg.color }} />
            <span className="text-muted-foreground">{seg.label}</span>
            <span className="tnum ml-auto font-medium text-foreground">{seg.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** KPI stat tile with optional trend delta. */
export function StatCard({
  label,
  value,
  icon,
  delta,
  hint,
}: {
  label: string;
  value: string | number;
  icon?: ReactNode;
  delta?: { value: number; positiveIsGood?: boolean };
  hint?: string;
}) {
  const up = delta && delta.value >= 0;
  const good = delta ? (delta.positiveIsGood ?? true) === up : true;
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-soft">
      <div className="flex items-center justify-between">
        <span className="text-2xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
          {label}
        </span>
        {icon && (
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-inset ring-primary/15">
            {icon}
          </span>
        )}
      </div>
      <div className="mt-3 flex items-end gap-2">
        <span className="tnum text-[1.75rem] font-semibold leading-none tracking-tight text-foreground">
          {typeof value === 'number' ? <AnimatedNumber value={value} /> : value}
        </span>
        {delta && (
          <span
            className={cn(
              'tnum mb-0.5 text-xs font-medium',
              good ? 'text-success' : 'text-critical',
            )}
          >
            {up ? '+' : ''}
            {delta.value}%
          </span>
        )}
      </div>
      {hint && <p className="mt-1.5 text-2xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
