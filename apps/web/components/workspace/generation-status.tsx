'use client';

import { Check, Loader2, Sparkles } from 'lucide-react';
import { cn } from '../../lib/cn';

// The pipeline phases the backend emits (in order). Some run in parallel
// (red_flags + validating) and `history` is skipped for first-time patients.
const PHASE_ORDER = ['starting', 'template', 'red_flags', 'validating', 'history', 'icd10', 'generating'];

const STEPS: { key: string; label: string }[] = [
  { key: 'red_flags', label: 'Screening for clinical red flags' },
  { key: 'validating', label: 'Validating clinical content' },
  { key: 'history', label: 'Retrieving patient history' },
  { key: 'generating', label: 'Composing the SOAP note' },
];

export function GenerationStatus({
  statusPhase,
  message,
}: {
  statusPhase: string | null;
  message: string;
}) {
  const currentIdx = statusPhase ? PHASE_ORDER.indexOf(statusPhase) : -1;
  const doneCount = STEPS.filter((step) => currentIdx > PHASE_ORDER.indexOf(step.key)).length;

  return (
    <div className="animate-fade-in overflow-hidden rounded-xl border border-border bg-card shadow-soft">
      {/* Live header — brand chip, pulsing status pill, progress count */}
      <div className="flex items-center gap-2.5 border-b border-border bg-surface/50 px-4 py-3">
        <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-inset ring-primary/15">
          <Sparkles className="h-3.5 w-3.5" />
          <span className="absolute -right-0.5 -top-0.5 flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-pulse-soft rounded-full bg-primary/70" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-foreground">
            Generating note
            <Loader2 className="h-3 w-3 animate-spin text-primary" />
          </p>
          <p className="text-2xs text-muted-foreground">Live clinical pipeline · streaming</p>
        </div>
        <span className="tnum shrink-0 text-2xs font-medium text-muted-foreground">
          {doneCount}/{STEPS.length}
        </span>
      </div>

      {/* Phase checklist with a connecting rail for a real-time timeline feel */}
      <ol className="relative space-y-3 px-4 py-3.5">
        <span aria-hidden className="absolute left-[26px] top-6 bottom-6 w-px bg-border" />
        {STEPS.map((step) => {
          const stepIdx = PHASE_ORDER.indexOf(step.key);
          const state = currentIdx > stepIdx ? 'done' : currentIdx === stepIdx ? 'active' : 'pending';
          return (
            <li key={step.key} className="relative flex items-center gap-2.5 text-sm">
              <span
                className={cn(
                  'z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border bg-card transition-colors',
                  state === 'done' && 'border-success bg-success text-success-foreground',
                  state === 'active' && 'border-primary text-primary ring-2 ring-primary/15',
                  state === 'pending' && 'border-border text-muted-foreground',
                )}
              >
                {state === 'done' ? (
                  <Check className="h-3 w-3" />
                ) : state === 'active' ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-current opacity-40" />
                )}
              </span>
              <span
                className={cn(
                  'transition-colors',
                  state === 'pending' && 'text-muted-foreground',
                  state === 'done' && 'text-foreground',
                  state === 'active' && 'font-medium text-foreground',
                )}
              >
                {step.label}
              </span>
              {state === 'active' && (
                <span className="ml-auto text-2xs font-medium uppercase tracking-[0.14em] text-primary">
                  Working
                </span>
              )}
            </li>
          );
        })}
      </ol>

      {message && (
        <p className="border-t border-border bg-surface/40 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
          {message}
        </p>
      )}
    </div>
  );
}
