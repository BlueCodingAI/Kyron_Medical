'use client';

import { AlertTriangle, Info, ShieldAlert } from 'lucide-react';
import type { RedFlag, RedFlagSeverity } from '@scribe/shared';
import { cn } from '../../lib/cn';
import { Badge } from '../ui/badge';

type BadgeTone = 'critical' | 'warning' | 'info';

const SEVERITY: Record<
  RedFlagSeverity,
  { icon: string; Icon: typeof ShieldAlert; tone: BadgeTone; label: string }
> = {
  critical: { icon: 'text-critical', Icon: ShieldAlert, tone: 'critical', label: 'Critical' },
  warning: { icon: 'text-warning', Icon: AlertTriangle, tone: 'warning', label: 'Warning' },
  info: { icon: 'text-info', Icon: Info, tone: 'info', label: 'Info' },
};

export function RedFlagBanner({ flags }: { flags: RedFlag[] }) {
  if (flags.length === 0) return null;
  // Surface the most severe styling for the container header.
  const hasCritical = flags.some((f) => f.severity === 'critical');
  const header = hasCritical ? SEVERITY.critical : SEVERITY.warning;

  return (
    <div
      className={cn(
        'animate-fade-in overflow-hidden rounded-xl border shadow-soft',
        hasCritical ? 'border-critical/40' : 'border-warning/40',
      )}
    >
      <div
        className={cn(
          'flex items-center gap-2.5 border-b px-4 py-3',
          hasCritical
            ? 'border-critical/25 bg-critical/[0.07]'
            : 'border-warning/25 bg-warning/[0.07]',
        )}
      >
        <span
          className={cn(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset',
            hasCritical
              ? 'bg-critical/10 text-critical ring-critical/20'
              : 'bg-warning/10 text-warning ring-warning/25',
          )}
        >
          <header.Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-2xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Clinical safety review
          </p>
          <p className="text-sm font-semibold tracking-tight text-foreground">
            {flags.length} red {flags.length === 1 ? 'flag' : 'flags'} detected
          </p>
        </div>
      </div>

      <ul className="divide-y divide-border bg-card">
        {flags.map((f, i) => {
          const s = SEVERITY[f.severity] ?? SEVERITY.info;
          const Icon = s.Icon;
          return (
            <li key={i} className="flex items-start gap-2.5 px-4 py-3">
              <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', s.icon)} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-medium text-foreground">{f.category}</span>
                  <Badge tone={s.tone}>{s.label}</Badge>
                </div>
                <p className="mt-0.5 text-sm text-foreground">{f.message}</p>
                {f.evidence && (
                  <p className="mt-1.5 border-l-2 border-border pl-2.5 text-xs italic leading-relaxed text-muted-foreground">
                    &ldquo;{f.evidence}&rdquo;
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
