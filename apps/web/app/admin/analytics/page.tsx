'use client';

import { type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  FileText,
  History,
  LineChart,
  LogIn,
  Pencil,
  PieChart,
  Stethoscope,
  Trash2,
  Users,
} from 'lucide-react';
import { useAnalytics, useAudit, type Analytics, type AuditEntry } from '../../../lib/hooks';
import { formatRelative } from '../../../lib/format';
import { cn } from '../../../lib/cn';
import { AreaChart, BarList, Donut } from '../../../components/ui/chart';
import { AnimatedNumber } from '../../../components/ui/animated-number';
import { Skeleton, EmptyState } from '../../../components/ui/misc';
import { PageHeader } from '../../../components/admin/page-header';

/* -------------------------------------------------------------------------- */
/* Activity-feed action mapping                                                */
/* -------------------------------------------------------------------------- */

type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'critical' | 'info';

/** Dot color + icon per action tone, using design tokens only. */
const TONE_STYLES: Record<Tone, { dot: string; icon: string }> = {
  neutral: { dot: 'bg-muted-foreground/40', icon: 'text-muted-foreground' },
  primary: { dot: 'bg-primary', icon: 'text-primary' },
  success: { dot: 'bg-success', icon: 'text-success' },
  warning: { dot: 'bg-warning', icon: 'text-warning' },
  critical: { dot: 'bg-critical', icon: 'text-critical' },
  info: { dot: 'bg-info', icon: 'text-info' },
};

/** Humanize + classify a raw audit action string. */
function describeAction(action: string): { label: string; tone: Tone; icon: ReactNode } {
  const a = action.toLowerCase();
  const cls = 'h-3.5 w-3.5';

  // Specific, friendly labels for known clinical actions first.
  if (a === 'note_version_created' || /note.*(creat|sav)/.test(a)) {
    return { label: 'Note saved', tone: 'success', icon: <FileText className={cls} /> };
  }
  if (/finaliz/.test(a)) {
    return { label: 'Note finalized', tone: 'success', icon: <CheckCircle2 className={cls} /> };
  }
  if (/(deactivat|delet|revok|remov)/.test(a)) {
    return { label: humanize(action), tone: 'critical', icon: <Trash2 className={cls} /> };
  }
  if (/(login|logged_in|sign_in|auth)/.test(a)) {
    return { label: 'Signed in', tone: 'neutral', icon: <LogIn className={cls} /> };
  }
  if (/(creat|reactivat|restor|grant|add)/.test(a)) {
    return { label: humanize(action), tone: 'success', icon: <CheckCircle2 className={cls} /> };
  }
  if (/(updat|edit|chang)/.test(a)) {
    return { label: humanize(action), tone: 'info', icon: <Pencil className={cls} /> };
  }
  if (/(export|download|view)/.test(a)) {
    return { label: humanize(action), tone: 'primary', icon: <ClipboardList className={cls} /> };
  }
  return { label: humanize(action), tone: 'neutral', icon: <Activity className={cls} /> };
}

/** `note_version_created` -> `Note version created`. */
function humanize(action: string): string {
  const words = action.replace(/[_-]+/g, ' ').trim().split(/\s+/);
  if (words.length === 0) return action;
  return words
    .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(' ');
}

/* -------------------------------------------------------------------------- */
/* Page                                                                        */
/* -------------------------------------------------------------------------- */

export default function AnalyticsPage() {
  const { data: analytics, isLoading } = useAnalytics();

  return (
    <div className="animate-fade-in-up space-y-6">
      <PageHeader
        eyebrow="Practice overview"
        icon={BarChart3}
        title="Analytics"
        description="Platform activity across all providers — encounters, coding, and clinical signals at a glance."
      />

      {isLoading || !analytics ? <LoadingState /> : <Dashboard analytics={analytics} />}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Section primitives                                                          */
/* -------------------------------------------------------------------------- */

/** Container card with the canonical section-header row. */
function Panel({
  title,
  icon: Icon,
  className,
  bodyClassName,
  children,
}: {
  title: string;
  icon?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn('rounded-xl border border-border bg-card shadow-soft', className)}>
      <header className="flex items-center gap-2 border-b border-border px-5 py-3">
        {Icon && <span className="text-muted-foreground">{Icon}</span>}
        <h2 className="text-sm font-semibold tracking-tight text-foreground">{title}</h2>
      </header>
      <div className={cn('p-5', bodyClassName)}>{children}</div>
    </section>
  );
}

/** Eyebrow label used to group dashboard sections. */
function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="text-2xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
      {children}
    </p>
  );
}

/**
 * KPI stat tile — canonical stat-card pattern: eyebrow label, icon chip,
 * animated `.tnum` value, optional hint.
 */
function StatTile({
  label,
  value,
  icon,
  tone = 'primary',
  hint,
}: {
  label: string;
  value: number;
  icon: ReactNode;
  tone?: 'primary' | 'critical';
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-soft">
      <div className="flex items-start justify-between gap-3">
        <span className="text-2xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
          {label}
        </span>
        <span
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset',
            tone === 'critical'
              ? 'bg-critical/10 text-critical ring-critical/15'
              : 'bg-primary/10 text-primary ring-primary/15',
          )}
        >
          {icon}
        </span>
      </div>
      <p className="tnum mt-3 text-2xl font-semibold tracking-tight text-foreground">
        <AnimatedNumber value={value} />
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Loaded dashboard                                                            */
/* -------------------------------------------------------------------------- */

function Dashboard({ analytics }: { analytics: Analytics }) {
  const { totals, encountersByDay, topIcd10, perProvider, statusSplit, redFlagSeverity } = analytics;

  const statusColors: Record<string, string> = {
    finalized: 'hsl(var(--chart-1))',
    draft: 'hsl(var(--chart-3))',
  };
  const statusSegments = statusSplit.map((s, i) => ({
    label: s.label.charAt(0).toUpperCase() + s.label.slice(1),
    value: s.value,
    color: statusColors[s.label.toLowerCase()] ?? `hsl(var(--chart-${(i % 6) + 1}))`,
  }));

  return (
    <div className="space-y-6">
      {/* KPI row */}
      <section className="space-y-3">
        <SectionLabel>Key metrics</SectionLabel>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
          <StatTile label="Total encounters" value={totals.encounters} icon={<Activity className="h-4 w-4" />} />
          <StatTile label="Finalized notes" value={totals.finalized} icon={<CheckCircle2 className="h-4 w-4" />} />
          <StatTile label="Patients" value={totals.patients} icon={<Users className="h-4 w-4" />} />
          <StatTile label="Active providers" value={totals.providers} icon={<Stethoscope className="h-4 w-4" />} />
          <StatTile label="Red flags" value={totals.redFlags} icon={<AlertTriangle className="h-4 w-4" />} tone="critical" />
          <StatTile label="Note versions" value={totals.noteVersions} icon={<FileText className="h-4 w-4" />} />
        </div>
      </section>

      {/* Trend + status */}
      <section className="space-y-3">
        <SectionLabel>Encounter activity</SectionLabel>
        <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <Panel title="Encounters — last 14 days" icon={<LineChart className="h-4 w-4" />}>
            <AreaChart data={encountersByDay} color="hsl(var(--chart-1))" height={180} />
          </Panel>

          <Panel
            title="Encounter status"
            icon={<PieChart className="h-4 w-4" />}
            bodyClassName="flex items-center justify-center py-6"
          >
            <Donut
              segments={statusSegments}
              centerLabel="total"
              centerValue={fmt(totals.encounters)}
            />
          </Panel>
        </div>
      </section>

      {/* Rankings */}
      <section className="space-y-3">
        <SectionLabel>Coding &amp; providers</SectionLabel>
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Top ICD-10 codes" icon={<ClipboardList className="h-4 w-4" />}>
            {topIcd10.length > 0 ? (
              <BarList
                data={topIcd10.map((c) => ({ label: `${c.code} · ${c.description}`, value: c.value }))}
                color="hsl(var(--chart-2))"
              />
            ) : (
              <p className="text-xs text-muted-foreground">No diagnoses recorded yet.</p>
            )}
          </Panel>

          <Panel title="Encounters by provider" icon={<Stethoscope className="h-4 w-4" />}>
            {perProvider.length > 0 ? (
              <BarList data={perProvider} color="hsl(var(--chart-5))" />
            ) : (
              <p className="text-xs text-muted-foreground">No provider activity yet.</p>
            )}
          </Panel>
        </div>
      </section>

      {/* Red flags + activity */}
      <section className="space-y-3">
        <SectionLabel>Clinical signals &amp; activity</SectionLabel>
        <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
          <RedFlagCard severity={redFlagSeverity} />
          <ActivityCard />
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Red flags                                                                   */
/* -------------------------------------------------------------------------- */

const SEVERITY_META: Record<string, { color: string; tone: Tone; label: string }> = {
  critical: { color: 'hsl(var(--critical))', tone: 'critical', label: 'Critical' },
  warning: { color: 'hsl(var(--warning))', tone: 'warning', label: 'Warning' },
  info: { color: 'hsl(var(--info))', tone: 'info', label: 'Info' },
};

function RedFlagCard({ severity }: { severity: { label: string; value: number }[] }) {
  const total = severity.reduce((sum, s) => sum + s.value, 0);

  return (
    <Panel title="Clinical red flags by severity" icon={<AlertTriangle className="h-4 w-4" />}>
      {total === 0 ? (
        <div className="flex items-center gap-2 rounded-md border border-border bg-surface/50 px-3 py-4 text-sm text-muted-foreground">
          <CheckCircle2 className="h-4 w-4 text-success" />
          No red flags recorded.
        </div>
      ) : (
        <div className="space-y-2.5">
          {severity.map((s) => {
            const meta = SEVERITY_META[s.label.toLowerCase()] ?? {
              color: 'hsl(var(--muted-foreground))',
              tone: 'neutral' as Tone,
              label: s.label,
            };
            const pct = total > 0 ? Math.round((s.value / total) * 100) : 0;
            return (
              <div key={s.label} className="flex items-center gap-3">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-sm"
                  style={{ backgroundColor: meta.color }}
                  aria-hidden
                />
                <span className="w-16 shrink-0 text-sm text-foreground">{meta.label}</span>
                <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="absolute inset-y-0 left-0 rounded-full"
                    style={{ width: `${pct}%`, backgroundColor: meta.color, opacity: 0.85 }}
                  />
                </div>
                <span className="tnum w-8 shrink-0 text-right text-sm font-medium text-foreground">
                  {s.value}
                </span>
              </div>
            );
          })}
          <p className="pt-1 text-2xs text-muted-foreground">
            <span className="tnum font-medium text-foreground">{fmt(total)}</span> red flag
            {total === 1 ? '' : 's'} across all encounters.
          </p>
        </div>
      )}
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Recent activity feed                                                        */
/* -------------------------------------------------------------------------- */

function ActivityCard() {
  const { data: entries, isLoading, isError } = useAudit();
  const recent = (entries ?? []).slice(0, 12);

  return (
    <Panel title="Recent activity" icon={<History className="h-4 w-4" />}>
      {isLoading ? (
        <ul className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <li key={i} className="flex items-center gap-3">
              <Skeleton className="h-7 w-7 rounded-full" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="h-3 w-12" />
            </li>
          ))}
        </ul>
      ) : recent.length === 0 ? (
        <EmptyState
          icon={<History className="h-6 w-6" />}
          title={isError ? 'Could not load activity' : 'No recent activity'}
          description={
            isError
              ? 'Something went wrong fetching the activity feed.'
              : 'Administrative and clinical actions will appear here as they happen.'
          }
        />
      ) : (
        <ul className="-my-1 divide-y divide-border">
          {recent.map((entry) => (
            <ActivityRow key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function ActivityRow({ entry }: { entry: AuditEntry }) {
  const { label, tone, icon } = describeAction(entry.action);
  const styles = TONE_STYLES[tone];

  return (
    <li className="flex items-center gap-3 py-2.5">
      <span
        className={cn(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted/60',
          styles.icon,
        )}
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 truncate text-sm text-foreground">
          <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', styles.dot)} aria-hidden />
          <span className="truncate font-medium">{label}</span>
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {entry.actorName ?? 'system'}
          {entry.targetType ? ` · ${entry.targetType}` : ''}
        </p>
      </div>
      <span className="tnum shrink-0 text-2xs text-muted-foreground">
        {formatRelative(entry.createdAt)}
      </span>
    </li>
  );
}

/* -------------------------------------------------------------------------- */
/* Loading state                                                               */
/* -------------------------------------------------------------------------- */

function LoadingState() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-5 shadow-soft">
            <div className="flex items-start justify-between">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-8 w-8 rounded-lg" />
            </div>
            <Skeleton className="mt-3 h-7 w-16" />
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <ChartSkeleton lines={1} chartClass="h-[180px]" />
        <ChartSkeleton lines={1} chartClass="h-[132px]" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartSkeleton lines={5} />
        <ChartSkeleton lines={5} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <ChartSkeleton lines={3} />
        <ChartSkeleton lines={6} />
      </div>
    </div>
  );
}

function ChartSkeleton({ lines, chartClass }: { lines: number; chartClass?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card shadow-soft">
      <div className="border-b border-border px-5 py-3">
        <Skeleton className="h-4 w-40" />
      </div>
      <div className="p-5">
        {chartClass ? (
          <Skeleton className={cn('w-full', chartClass)} />
        ) : (
          <div className="space-y-2.5">
            {Array.from({ length: lines }).map((_, i) => (
              <Skeleton key={i} className="h-5 w-full" />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Utils                                                                       */
/* -------------------------------------------------------------------------- */

function fmt(n: number): string {
  return n.toLocaleString('en-US');
}
