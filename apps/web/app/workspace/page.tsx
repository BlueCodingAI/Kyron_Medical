'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  FilePlus2,
  History,
  MoreVertical,
  Plus,
  RotateCcw,
  Stethoscope,
  SquarePen,
  Trash2,
} from 'lucide-react';
import type { EncounterSummary } from '@scribe/shared';
import { useEncounters } from '../../lib/hooks';
import { apiJson, ApiError } from '../../lib/api';
import { cn } from '../../lib/cn';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { EmptyState, Skeleton } from '../../components/ui/misc';
import { useToast } from '../../components/ui/toast';
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownSeparator,
  DropdownTrigger,
} from '../../components/ui/dropdown';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { PageHeader } from '../../components/admin/page-header';
import { NewEncounterDialog } from '../../components/new-encounter-dialog';
import { formatDate, formatRelative } from '../../lib/format';

const VIEWS = [
  ['active', 'Active'],
  ['archived', 'Archived'],
] as const;
type View = (typeof VIEWS)[number][0];
type PendingAction = { enc: EncounterSummary; mode: 'archive' | 'delete' };

export default function WorkspacePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [view, setView] = useState<View>('active');
  const { data: encounters, isLoading } = useEncounters(view === 'archived');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);

  const archivedView = view === 'archived';
  const isDelete = pending?.mode === 'delete';

  async function confirmAction() {
    if (!pending) return;
    const { enc, mode } = pending;
    setBusy(true);
    try {
      if (mode === 'delete') {
        await apiJson(`/api/encounters/${enc.id}?permanent=true`, { method: 'DELETE' });
        toast({ title: 'Encounter deleted permanently', variant: 'success' });
      } else {
        const res = await apiJson<{ wasDraft: boolean }>(`/api/encounters/${enc.id}`, {
          method: 'DELETE',
        });
        toast({
          title: res.wasDraft ? 'Draft discarded' : 'Encounter archived',
          description: res.wasDraft ? undefined : 'Find it under the Archived tab to restore.',
          variant: 'success',
        });
      }
      await queryClient.invalidateQueries({ queryKey: ['encounters'] });
      setPending(null);
    } catch (err) {
      toast({
        title: 'Action failed',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'critical',
      });
    } finally {
      setBusy(false);
    }
  }

  async function restore(enc: EncounterSummary) {
    try {
      await apiJson(`/api/encounters/${enc.id}/restore`, { method: 'POST' });
      await queryClient.invalidateQueries({ queryKey: ['encounters'] });
      toast({ title: 'Encounter restored', description: 'Moved back to your active list.', variant: 'success' });
    } catch (err) {
      toast({
        title: 'Could not restore',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'critical',
      });
    }
  }

  const hasRows = Boolean(encounters && encounters.length > 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Clinical workspace"
        icon={Stethoscope}
        title="Encounters"
        description="Start a new visit or continue a draft. Drafts save automatically and restore across devices."
        action={
          <Button onClick={() => setDialogOpen(true)}>
            <Plus className="h-4 w-4" />
            New encounter
          </Button>
        }
      />

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-soft">
        <div className="flex items-center justify-between gap-4 border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            {archivedView ? 'Archived encounters' : 'Active encounters'}
          </h2>
          <div
            role="tablist"
            aria-label="Encounter view"
            className="inline-flex rounded-md border border-border bg-surface p-0.5 text-sm"
          >
            {VIEWS.map(([val, label]) => {
              const isActive = view === val;
              return (
                <button
                  key={val}
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setView(val)}
                  className={cn(
                    'rounded px-3 py-1 font-medium transition-colors',
                    isActive
                      ? 'bg-card text-foreground shadow-soft'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-2xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2.5 font-medium">Patient</th>
                <th className="px-4 py-2.5 font-medium">Template</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">Version</th>
                <th className="px-4 py-2.5 text-right font-medium">Updated</th>
                <th className="px-4 py-2.5 text-right font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} />)
              ) : !hasRows ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10">
                    <EmptyState
                      icon={
                        archivedView ? (
                          <Archive className="h-6 w-6" />
                        ) : (
                          <FilePlus2 className="h-6 w-6" />
                        )
                      }
                      title={archivedView ? 'No archived encounters' : 'No encounters yet'}
                      description={
                        archivedView
                          ? 'Encounters you archive appear here and can be restored at any time.'
                          : 'Start your first encounter to generate a structured SOAP note from a transcript.'
                      }
                      action={
                        archivedView ? undefined : (
                          <Button onClick={() => setDialogOpen(true)}>
                            <Plus className="h-4 w-4" />
                            New encounter
                          </Button>
                        )
                      }
                    />
                  </td>
                </tr>
              ) : (
                encounters!.map((e) => (
                  <tr
                    key={e.id}
                    onClick={() => router.push(`/workspace/${e.id}`)}
                    className="cursor-pointer transition-colors hover:bg-muted/50"
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground">
                          {e.patient.lastName}, {e.patient.firstName}
                        </span>
                        {e.patient.priorEncounterCount > 1 && (
                          <Badge tone="info">
                            <History className="h-3 w-3" /> Returning
                          </Badge>
                        )}
                      </div>
                      <span className="tnum text-xs text-muted-foreground">
                        DOB {formatDate(e.patient.dob)}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{e.templateName ?? '—'}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={e.status === 'finalized' ? 'success' : 'warning'}>
                        {e.status === 'finalized' ? 'Finalized' : 'Draft'}
                      </Badge>
                    </td>
                    <td className="tnum px-4 py-2.5 text-right text-muted-foreground">
                      {e.currentVersionNumber ? `v${e.currentVersionNumber}` : '—'}
                    </td>
                    <td className="tnum px-4 py-2.5 text-right text-muted-foreground">
                      {formatRelative(e.updatedAt)}
                    </td>
                    <td className="px-4 py-2.5 text-right" onClick={(ev) => ev.stopPropagation()}>
                      <Dropdown>
                        <DropdownTrigger
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                          aria-label="Encounter actions"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </DropdownTrigger>
                        <DropdownContent>
                          <DropdownItem onSelect={() => router.push(`/workspace/${e.id}`)}>
                            <SquarePen className="h-4 w-4" />
                            Open encounter
                          </DropdownItem>
                          <DropdownSeparator />
                          {archivedView ? (
                            <DropdownItem onSelect={() => restore(e)}>
                              <RotateCcw className="h-4 w-4" />
                              Restore
                            </DropdownItem>
                          ) : (
                            <DropdownItem onSelect={() => setPending({ enc: e, mode: 'archive' })}>
                              <Archive className="h-4 w-4" />
                              Archive
                            </DropdownItem>
                          )}
                          <DropdownItem onSelect={() => setPending({ enc: e, mode: 'delete' })} danger>
                            <Trash2 className="h-4 w-4" />
                            Delete permanently
                          </DropdownItem>
                        </DropdownContent>
                      </Dropdown>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <NewEncounterDialog open={dialogOpen} onOpenChange={setDialogOpen} />

      <Dialog open={pending !== null} onOpenChange={(o) => !o && setPending(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {isDelete ? 'Delete encounter permanently?' : 'Archive encounter?'}
            </DialogTitle>
            <DialogDescription>
              {pending && (
                <>
                  {pending.enc.patient.lastName}, {pending.enc.patient.firstName} · DOB{' '}
                  {formatDate(pending.enc.patient.dob)}
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          {isDelete ? (
            <div className="rounded-md border border-critical/30 bg-critical/5 p-3 text-sm text-foreground">
              This <span className="font-semibold">permanently deletes</span> the encounter and{' '}
              <span className="font-semibold">all of its saved note versions and history</span>.
              This cannot be undone. To keep the record but hide it, use Archive instead.
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              This moves the encounter to the Archived tab. Its saved note versions and the audit
              trail are preserved and never deleted — you can restore it anytime.
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} onClick={confirmAction}>
              {isDelete ? 'Delete permanently' : 'Archive'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SkeletonRow() {
  return (
    <tr>
      {Array.from({ length: 6 }).map((_, i) => (
        <td key={i} className="px-4 py-3">
          <Skeleton
            className={cn(
              'h-4',
              i === 0 ? 'w-44' : 'w-16',
              (i === 3 || i === 4) && 'ml-auto',
              i === 5 && 'ml-auto w-8',
            )}
          />
        </td>
      ))}
    </tr>
  );
}
