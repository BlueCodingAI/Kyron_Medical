'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Download,
  FileText,
  History as HistoryIcon,
  ShieldAlert,
  Stethoscope,
  User,
} from 'lucide-react';
import { usePatientTimeline, type TimelineEvent } from '../../../lib/hooks';
import { Button } from '../../../components/ui/button';
import { Badge } from '../../../components/ui/badge';
import { PageLoader, EmptyState } from '../../../components/ui/misc';
import { useToast } from '../../../components/ui/toast';
import { formatDate, formatDateTime, initials } from '../../../lib/format';
import { apiFetch, ApiError } from '../../../lib/api';
import { cn } from '../../../lib/cn';

type Severity = TimelineEvent['redFlags'][number]['severity'];

const RED_FLAG_TONE: Record<Severity, 'info' | 'warning' | 'critical'> = {
  info: 'info',
  warning: 'warning',
  critical: 'critical',
};

function hasCriticalFlag(event: TimelineEvent): boolean {
  return event.redFlags.some((f) => f.severity === 'critical');
}

export default function PatientTimelinePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { toast } = useToast();
  const { data, isLoading, error } = usePatientTimeline(id);
  const [exporting, setExporting] = useState(false);

  if (isLoading) {
    return <PageLoader label="Loading timeline…" />;
  }

  if (error || !data || data.events.length === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <BackButton onClick={() => router.back()} />
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No accessible history for this patient"
          description="There are no encounters you can view for this patient yet."
        />
      </div>
    );
  }

  const { patient, events } = data;

  async function handleExport() {
    setExporting(true);
    try {
      const res = await apiFetch(`/api/patients/${id}/export`);
      if (!res.ok) throw new ApiError(res.status, 'export', 'Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `patient_${id}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({
        title: 'Export failed',
        description: err instanceof ApiError ? err.message : 'Could not export patient PDF.',
        variant: 'critical',
      });
    } finally {
      setExporting(false);
    }
  }

  const finalizedCount = events.filter((e) => e.status === 'finalized').length;
  const flaggedCount = events.filter((e) => e.redFlags.length > 0).length;
  const lastVisit = events[0]?.date ?? null;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <BackButton onClick={() => router.back()} />

      {/* Patient header */}
      <header className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4 shadow-soft sm:gap-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-sm font-semibold text-primary ring-1 ring-inset ring-primary/15">
          {initials(`${patient.firstName} ${patient.lastName}`)}
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              {patient.lastName}, {patient.firstName}
            </h1>
            {events.length > 1 && (
              <Badge tone="info">
                <HistoryIcon className="h-3 w-3" /> Returning · {events.length} visits
              </Badge>
            )}
          </div>
          <p className="tnum mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
            <span>
              DOB <span className="font-medium text-foreground">{formatDate(patient.dob)}</span>
            </span>
            <span aria-hidden className="h-3 w-px bg-border" />
            <span>
              Match key <span className="font-medium text-foreground">Name + DOB</span>
            </span>
          </p>
        </div>
        <Button
          variant="outline"
          onClick={handleExport}
          loading={exporting}
          disabled={exporting}
          className="ml-auto"
        >
          {!exporting && <Download className="h-4 w-4" />}
          Export PDF
        </Button>
      </header>

      {/* At-a-glance stats */}
      <div className="grid grid-cols-3 gap-3">
        <StatCard
          icon={<FileText className="h-4 w-4" />}
          label="Visits"
          value={events.length}
        />
        <StatCard
          icon={<Stethoscope className="h-4 w-4" />}
          label="Finalized"
          value={finalizedCount}
        />
        <StatCard
          icon={<CalendarClock className="h-4 w-4" />}
          label="Last visit"
          value={lastVisit ? formatDate(lastVisit) : '—'}
          tone="muted"
        />
      </div>

      {/* Visit timeline */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-soft">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <div className="flex items-center gap-2">
            <HistoryIcon className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold tracking-tight text-foreground">Encounter history</h2>
          </div>
          <span className="tnum text-2xs text-muted-foreground">
            {events.length} {events.length === 1 ? 'encounter' : 'encounters'}
            {flaggedCount > 0 && ` · ${flaggedCount} flagged`}
          </span>
        </div>
        <div className="p-4 sm:p-5">
          <Timeline
            events={events}
            onOpen={(encounterId) => router.push(`/workspace/${encounterId}`)}
          />
        </div>
      </div>
    </div>
  );
}

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick} className="-ml-2">
      <ArrowLeft className="h-4 w-4" />
      Back
    </Button>
  );
}

function StatCard({
  icon,
  label,
  value,
  tone = 'primary',
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  tone?: 'primary' | 'muted';
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-soft">
      <div className="flex items-center gap-2">
        <span
          className={cn(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset',
            tone === 'primary'
              ? 'bg-primary/10 text-primary ring-primary/15'
              : 'bg-muted text-muted-foreground ring-border',
          )}
        >
          {icon}
        </span>
        <p className="text-2xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
          {label}
        </p>
      </div>
      <p className="tnum mt-2 truncate text-lg font-semibold tracking-tight text-foreground">
        {value}
      </p>
    </div>
  );
}

function Timeline({
  events,
  onOpen,
}: {
  events: TimelineEvent[];
  onOpen: (encounterId: string) => void;
}) {
  return (
    <ol className="animate-fade-in-up relative space-y-4 border-l border-border pl-6">
      {events.map((event) => (
        <TimelineItem key={event.encounterId} event={event} onOpen={onOpen} />
      ))}
    </ol>
  );
}

function TimelineItem({
  event,
  onOpen,
}: {
  event: TimelineEvent;
  onOpen: (encounterId: string) => void;
}) {
  const critical = hasCriticalFlag(event);

  return (
    <li className="relative">
      {/* rail dot */}
      <span
        aria-hidden
        className={cn(
          'absolute -left-[1.6875rem] top-4 h-3 w-3 rounded-full ring-4 ring-card',
          critical ? 'bg-critical' : 'bg-primary',
        )}
      />
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpen(event.encounterId)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpen(event.encounterId);
          }
        }}
        className="card-interactive group cursor-pointer space-y-3 rounded-lg border border-border bg-surface/40 p-4 shadow-soft transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card"
      >
        {/* top row */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="tnum flex items-center gap-1.5 text-sm font-medium text-foreground">
            <CalendarClock className="h-3.5 w-3.5 text-muted-foreground" />
            {formatDateTime(event.date)}
          </span>
          <Badge tone={event.status === 'finalized' ? 'success' : 'warning'}>
            {event.status}
          </Badge>
          {event.versionNumber !== null && (
            <span className="tnum text-2xs font-medium text-muted-foreground">
              v{event.versionNumber}
            </span>
          )}
          <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
            <User className="h-3.5 w-3.5" />
            {event.providerName}
          </span>
        </div>

        {/* assessment */}
        <div className="flex items-start gap-2">
          <Stethoscope className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          {event.assessment ? (
            <p className="line-clamp-3 text-sm leading-relaxed text-foreground">
              {event.assessment}
            </p>
          ) : (
            <p className="text-sm italic text-muted-foreground">No assessment recorded</p>
          )}
        </div>

        {/* diagnoses */}
        {event.diagnoses.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {event.diagnoses.map((dx, i) => (
              <span
                key={`${dx.code}-${i}`}
                className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-card px-2 py-0.5 text-2xs"
                title={`${dx.code} — ${dx.description}`}
              >
                <span className="tnum font-semibold text-primary">{dx.code}</span>
                <span className="truncate text-muted-foreground">{dx.description}</span>
              </span>
            ))}
          </div>
        )}

        {/* red flags */}
        {event.redFlags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {event.redFlags.map((flag, i) => (
              <Badge
                key={`${flag.severity}-${i}`}
                tone={RED_FLAG_TONE[flag.severity]}
                className="max-w-full"
                title={flag.message}
              >
                <ShieldAlert className="h-3 w-3 shrink-0" />
                <span className="truncate">{flag.message}</span>
              </Badge>
            ))}
          </div>
        )}

        {/* open encounter affordance */}
        <div className="flex items-center justify-end border-t border-border pt-2.5">
          <span className="inline-flex items-center gap-1.5 text-2xs font-medium text-muted-foreground transition-colors group-hover:text-primary">
            Open encounter
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>
    </li>
  );
}
