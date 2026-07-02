'use client';

import { useEffect, useMemo, useState } from 'react';
import { diffWords } from 'diff';
import {
  ArrowRight,
  CheckCircle2,
  GitCompareArrows,
  Minus,
  PencilLine,
  Plus,
  ScrollText,
  Sparkles,
} from 'lucide-react';
import type { NoteVersion } from '@scribe/shared';
import { SOAP_SECTIONS, type SoapSection } from '@scribe/shared';
import { useVersions } from '../../lib/hooks';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Select } from '../ui/select';
import { Badge } from '../ui/badge';
import { Spinner, EmptyState } from '../ui/misc';
import { formatDateTime, initials } from '../../lib/format';
import { cn } from '../../lib/cn';

const SECTION_LABEL: Record<SoapSection, string> = {
  subjective: 'Subjective',
  objective: 'Objective',
  assessment: 'Assessment',
  plan: 'Plan',
};

const SECTION_LETTER: Record<SoapSection, string> = {
  subjective: 'S',
  objective: 'O',
  assessment: 'A',
  plan: 'P',
};

function DiffText({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => diffWords(before || '', after || ''), [before, after]);
  if (!before && !after) return <span className="text-muted-foreground">—</span>;
  return (
    <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
      {parts.map((p, i) => (
        <span
          key={i}
          className={cn(
            p.added && 'rounded-sm bg-success/10 px-0.5 text-success ring-1 ring-inset ring-success/20',
            p.removed &&
              'rounded-sm bg-critical/10 px-0.5 text-critical line-through decoration-critical/50 ring-1 ring-inset ring-critical/20',
            !p.added && !p.removed && 'text-foreground',
          )}
        >
          {p.value}
        </span>
      ))}
    </p>
  );
}

export function VersionHistory({
  encounterId,
  open,
  onOpenChange,
}: {
  encounterId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { data: versions, isLoading } = useVersions(encounterId);
  const [baseNum, setBaseNum] = useState<number | null>(null);
  const [compareNum, setCompareNum] = useState<number | null>(null);

  // Default to comparing the two most recent versions.
  useEffect(() => {
    if (versions && versions.length > 0) {
      setCompareNum((c) => c ?? versions[0]!.versionNumber);
      setBaseNum((b) => b ?? (versions[1]?.versionNumber ?? versions[0]!.versionNumber));
    }
  }, [versions]);

  const byNum = useMemo(() => {
    const m = new Map<number, NoteVersion>();
    versions?.forEach((v) => m.set(v.versionNumber, v));
    return m;
  }, [versions]);

  const base = baseNum != null ? byNum.get(baseNum) : undefined;
  const compare = compareNum != null ? byNum.get(compareNum) : undefined;

  const codeDiff = useMemo(() => {
    const beforeCodes = new Set((base?.icd10Codes ?? []).map((c) => c.code));
    const afterCodes = new Set((compare?.icd10Codes ?? []).map((c) => c.code));
    const added = (compare?.icd10Codes ?? []).filter((c) => !beforeCodes.has(c.code));
    const removed = (base?.icd10Codes ?? []).filter((c) => !afterCodes.has(c.code));
    return { added, removed };
  }, [base, compare]);

  const currentNumber = versions && versions.length > 0 ? versions[0]!.versionNumber : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            <span className="flex items-center gap-2">
              <GitCompareArrows className="h-4 w-4 text-primary" />
              Version history
            </span>
          </DialogTitle>
          <DialogDescription>
            Every save is an immutable, audited version. Compare any two to see exactly what changed.
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex justify-center py-14">
            <Spinner className="h-5 w-5" />
          </div>
        ) : !versions || versions.length === 0 ? (
          <EmptyState
            icon={<ScrollText className="h-6 w-6" />}
            title="No saved versions yet"
            description="Save the note to create version 1 — every save is captured as an immutable, audited entry."
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,15rem)_1fr]">
            {/* Left: immutable audit trail */}
            <div className="overflow-hidden rounded-xl border border-border bg-card shadow-soft">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <p className="text-2xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                  Audit trail
                </p>
                <span className="tnum text-2xs text-muted-foreground">
                  {versions.length} {versions.length === 1 ? 'version' : 'versions'}
                </span>
              </div>
              <ul className="scroll-thin max-h-[55vh] divide-y divide-border overflow-y-auto">
                {versions.map((v) => {
                  const isCurrent = v.versionNumber === currentNumber;
                  const isBase = v.versionNumber === baseNum;
                  const isCompare = v.versionNumber === compareNum;
                  return (
                    <li
                      key={v.id}
                      className={cn(
                        'flex items-start gap-3 px-3.5 py-3 transition-colors',
                        (isBase || isCompare) && 'bg-primary/[0.04]',
                      )}
                    >
                      <span
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-2xs font-semibold uppercase ring-1 ring-inset',
                          v.isAiGenerated
                            ? 'bg-primary/10 text-primary ring-primary/20'
                            : 'bg-muted text-muted-foreground ring-border',
                        )}
                        aria-hidden
                      >
                        {initials(v.savedByName)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="tnum text-sm font-semibold tracking-tight text-foreground">
                            v{v.versionNumber}
                          </span>
                          {isCurrent && (
                            <Badge tone="success">
                              <CheckCircle2 className="h-3 w-3" /> Current
                            </Badge>
                          )}
                          {v.isAiGenerated ? (
                            <Badge tone="primary">
                              <Sparkles className="h-3 w-3" /> AI
                            </Badge>
                          ) : (
                            <Badge tone="neutral">
                              <PencilLine className="h-3 w-3" /> Edited
                            </Badge>
                          )}
                        </div>
                        <p className="mt-1 truncate text-xs font-medium text-foreground">
                          {v.savedByName}
                        </p>
                        <p className="tnum mt-0.5 text-2xs text-muted-foreground">
                          {formatDateTime(v.createdAt)}
                        </p>
                        {(isBase || isCompare) && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {isBase && (
                              <span className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
                                Base
                              </span>
                            )}
                            {isBase && isCompare && (
                              <span className="text-2xs text-muted-foreground">·</span>
                            )}
                            {isCompare && (
                              <span className="text-2xs font-medium uppercase tracking-wide text-primary">
                                Compare
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Right: compare controls + diff */}
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-surface/50 p-4">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-2xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                      Base
                    </p>
                    <Select
                      value={baseNum ?? ''}
                      onChange={(e) => setBaseNum(Number(e.target.value))}
                      className="h-8 text-sm"
                      aria-label="Base version"
                    >
                      {versions.map((v) => (
                        <option key={v.id} value={v.versionNumber}>
                          v{v.versionNumber} · {formatDateTime(v.createdAt)}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <ArrowRight className="mb-2 h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-2xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                      Compare
                    </p>
                    <Select
                      value={compareNum ?? ''}
                      onChange={(e) => setCompareNum(Number(e.target.value))}
                      className="h-8 text-sm"
                      aria-label="Compare version"
                    >
                      {versions.map((v) => (
                        <option key={v.id} value={v.versionNumber}>
                          v{v.versionNumber} · {formatDateTime(v.createdAt)}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
                {compare && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-2.5 text-xs text-muted-foreground">
                    Comparing against{' '}
                    <span className="font-medium text-foreground">{compare.savedByName}</span>
                    {compare.isAiGenerated && (
                      <Badge tone="primary">
                        <Sparkles className="h-3 w-3" /> AI-assisted
                      </Badge>
                    )}
                  </div>
                )}
              </div>

              <div className="scroll-thin max-h-[55vh] space-y-3 overflow-y-auto pr-1">
                {SOAP_SECTIONS.map((section) => (
                  <div
                    key={section}
                    className="overflow-hidden rounded-xl border border-border bg-card shadow-soft"
                  >
                    <div className="flex items-center gap-2 border-b border-border px-4 py-3">
                      <span className="flex h-5 w-5 items-center justify-center rounded-md bg-primary/10 text-2xs font-semibold text-primary ring-1 ring-inset ring-primary/15">
                        {SECTION_LETTER[section]}
                      </span>
                      <p className="text-sm font-semibold tracking-tight text-foreground">
                        {SECTION_LABEL[section]}
                      </p>
                    </div>
                    <div className="px-4 py-3">
                      <DiffText before={base?.[section] ?? ''} after={compare?.[section] ?? ''} />
                    </div>
                  </div>
                ))}

                {(codeDiff.added.length > 0 || codeDiff.removed.length > 0) && (
                  <div className="overflow-hidden rounded-xl border border-border bg-card shadow-soft">
                    <div className="border-b border-border px-4 py-3">
                      <p className="text-sm font-semibold tracking-tight text-foreground">
                        ICD-10 changes
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5 px-3.5 py-3">
                      {codeDiff.added.map((c) => (
                        <Badge key={`a-${c.code}`} tone="success" title={c.description}>
                          <Plus className="h-3 w-3" />
                          <span className="tnum">{c.code}</span>
                        </Badge>
                      ))}
                      {codeDiff.removed.map((c) => (
                        <Badge key={`r-${c.code}`} tone="critical" title={c.description}>
                          <Minus className="h-3 w-3" />
                          <span className="tnum">{c.code}</span>
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
