'use client';

import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Download,
  History as HistoryIcon,
  Inbox,
  Layers,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { EncounterSummary } from '@scribe/shared';
import { useAdminEncounters, useProviders } from '../../lib/hooks';
import { apiFetch, apiJson, ApiError } from '../../lib/api';
import { formatDate, formatRelative, initials } from '../../lib/format';
import { cn } from '../../lib/cn';
import { Button } from '../../components/ui/button';
import { Input, Label } from '../../components/ui/input';
import { Select } from '../../components/ui/select';
import { Badge } from '../../components/ui/badge';
import { Skeleton, EmptyState } from '../../components/ui/misc';
import { useToast } from '../../components/ui/toast';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { PageHeader } from '../../components/admin/page-header';

const PAGE_SIZE = 20;

export default function AdminEncountersPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: providers } = useProviders();

  const [providerId, setProviderId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<EncounterSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const params = useMemo(
    () => ({
      providerId: providerId || undefined,
      from: from || undefined,
      to: to || undefined,
      archived,
      page,
      pageSize: PAGE_SIZE,
    }),
    [providerId, from, to, archived, page],
  );

  const { data, isLoading, isError } = useAdminEncounters(params);

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters = Boolean(providerId || from || to);

  function clearFilters() {
    setProviderId('');
    setFrom('');
    setTo('');
    setPage(1);
  }

  async function restoreEncounter(id: string) {
    try {
      await apiJson(`/api/encounters/${id}/restore`, { method: 'POST' });
      await queryClient.invalidateQueries({ queryKey: ['admin-encounters'] });
      toast({ title: 'Encounter restored', variant: 'success' });
    } catch (err) {
      toast({
        title: 'Could not restore',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'critical',
      });
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await apiJson(`/api/encounters/${pendingDelete.id}?permanent=true`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['admin-encounters'] });
      toast({ title: 'Encounter deleted permanently', variant: 'success' });
      setPendingDelete(null);
    } catch (err) {
      toast({
        title: 'Could not delete',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'critical',
      });
    } finally {
      setDeleting(false);
    }
  }

  async function exportPatient(patientId: string, patientName: string) {
    setDownloadingId(patientId);
    try {
      const res = await apiFetch(`/api/patients/${patientId}/export`);
      if (!res.ok) {
        throw new ApiError(res.status, 'export_failed', 'Unable to export this patient.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `patient-${patientName.replace(/\s+/g, '-').toLowerCase()}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({
        title: 'Export failed',
        description: err instanceof ApiError ? err.message : 'Could not download the PDF.',
        variant: 'critical',
      });
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Practice operations"
        icon={Layers}
        title="Encounters"
        description="Every encounter across all providers. Filter, review, and export patient records."
      />

      {/* Filters */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">Filters</h2>
          <div className="inline-flex rounded-md border border-border bg-surface p-0.5 text-xs">
            {[
              ['active', 'Active'],
              ['archived', 'Archived'],
            ].map(([val, label]) => {
              const isActive = archived === (val === 'archived');
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setArchived(val === 'archived');
                    setPage(1);
                  }}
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
        <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_auto] lg:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="provider-filter">Provider</Label>
            <Select
              id="provider-filter"
              value={providerId}
              onChange={(e) => {
                setProviderId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All providers</option>
              {(providers ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="from-filter">From</Label>
            <Input
              id="from-filter"
              type="date"
              className="tnum"
              value={from}
              max={to || undefined}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="to-filter">To</Label>
            <Input
              id="to-filter"
              type="date"
              className="tnum"
              value={to}
              min={from || undefined}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Button
            variant="outline"
            onClick={clearFilters}
            disabled={!hasFilters}
            className="justify-self-start lg:justify-self-auto"
          >
            <X className="h-4 w-4" />
            Clear
          </Button>
        </div>
      </div>

      {/* Results */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-soft">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-2xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2.5 font-medium">Patient</th>
                <th className="px-4 py-2.5 font-medium">Provider</th>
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
                Array.from({ length: 8 }).map((_, i) => <SkeletonRow key={i} />)
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10">
                    <EmptyState
                      icon={<Inbox className="h-6 w-6" />}
                      title={isError ? 'Could not load encounters' : 'No encounters found'}
                      description={
                        isError
                          ? 'Something went wrong fetching the feed. Try adjusting your filters.'
                          : hasFilters
                            ? 'No encounters match the current filters.'
                            : 'Encounters will appear here as providers document visits.'
                      }
                      action={
                        hasFilters ? (
                          <Button variant="outline" size="sm" onClick={clearFilters}>
                            Clear filters
                          </Button>
                        ) : undefined
                      }
                    />
                  </td>
                </tr>
              ) : (
                rows.map((enc) => (
                  <EncounterRow
                    key={enc.id}
                    encounter={enc}
                    archived={archived}
                    downloading={downloadingId === enc.patient.id}
                    onExport={exportPatient}
                    onRestore={restoreEncounter}
                    onDelete={setPendingDelete}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between gap-4 border-t border-border px-4 py-3">
          <p className="text-xs text-muted-foreground">
            {total > 0 ? (
              <>
                <span className="tnum font-medium text-foreground">{total}</span> encounter
                {total === 1 ? '' : 's'}
              </>
            ) : (
              'No results'
            )}
          </p>
          <div className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground">
              Page <span className="tnum font-medium text-foreground">{page}</span> of{' '}
              <span className="tnum font-medium text-foreground">{pageCount}</span>
            </span>
            <div className="flex gap-1">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1 || isLoading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Prev
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= pageCount || isLoading}
                onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      </div>

      <Dialog open={pendingDelete !== null} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete encounter permanently?</DialogTitle>
            <DialogDescription>
              {pendingDelete && (
                <>
                  {pendingDelete.patient.lastName}, {pendingDelete.patient.firstName} · DOB{' '}
                  <span className="tnum">{formatDate(pendingDelete.patient.dob)}</span>
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border border-critical/30 bg-critical/5 p-3 text-sm leading-relaxed text-foreground">
            This <span className="font-semibold">permanently deletes</span> the encounter and{' '}
            <span className="font-semibold">all of its saved note versions and history</span>. This
            cannot be undone.
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingDelete(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={deleting} onClick={confirmDelete}>
              <Trash2 className="h-4 w-4" />
              Delete permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function EncounterRow({
  encounter,
  archived,
  downloading,
  onExport,
  onRestore,
  onDelete,
}: {
  encounter: EncounterSummary;
  archived: boolean;
  downloading: boolean;
  onExport: (patientId: string, patientName: string) => void;
  onRestore: (id: string) => void;
  onDelete: (encounter: EncounterSummary) => void;
}) {
  const { patient } = encounter;
  const patientName = `${patient.lastName}, ${patient.firstName}`;
  return (
    <tr className="transition-colors hover:bg-muted/50">
      <td className="px-4 py-2.5">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-2xs font-semibold text-primary ring-1 ring-inset ring-primary/15">
            {initials(`${patient.firstName} ${patient.lastName}`)}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-medium text-foreground">{patientName}</span>
              {patient.priorEncounterCount > 0 && (
                <Badge tone="info">
                  <HistoryIcon className="h-3 w-3" />
                  {patient.priorEncounterCount} prior
                </Badge>
              )}
            </div>
            <div className="tnum text-xs text-muted-foreground">DOB {formatDate(patient.dob)}</div>
          </div>
        </div>
      </td>
      <td className="px-4 py-2.5 text-foreground">{encounter.providerName}</td>
      <td className="px-4 py-2.5 text-muted-foreground">{encounter.templateName ?? '—'}</td>
      <td className="px-4 py-2.5">
        <Badge tone={encounter.status === 'finalized' ? 'success' : 'warning'}>
          {encounter.status === 'finalized' ? 'Finalized' : 'Draft'}
        </Badge>
      </td>
      <td className="tnum px-4 py-2.5 text-right text-foreground">
        {encounter.currentVersionNumber ?? '—'}
      </td>
      <td className="tnum px-4 py-2.5 text-right text-muted-foreground">
        {formatRelative(encounter.updatedAt)}
      </td>
      <td className="px-4 py-2.5 text-right">
        <div className="flex items-center justify-end gap-1">
          {archived && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Restore ${patientName} encounter`}
              title="Restore encounter"
              onClick={() => onRestore(encounter.id)}
            >
              <RotateCcw className="h-4 w-4" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            loading={downloading}
            aria-label={`Export ${patientName} record`}
            title="Export patient record (PDF)"
            onClick={() => onExport(patient.id, patientName)}
          >
            {!downloading && <Download className="h-4 w-4" />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Delete ${patientName} encounter`}
            title="Delete permanently"
            className="text-muted-foreground hover:bg-critical/10 hover:text-critical"
            onClick={() => onDelete(encounter)}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </td>
    </tr>
  );
}

function SkeletonRow() {
  return (
    <tr>
      <td className="px-4 py-3">
        <div className="flex items-center gap-3">
          <Skeleton className="h-8 w-8 rounded-lg" />
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
      </td>
      {Array.from({ length: 6 }).map((_, i) => (
        <td key={i} className="px-4 py-3">
          <Skeleton className={cn('h-4', i === 5 ? 'ml-auto w-8' : 'w-20')} />
        </td>
      ))}
    </tr>
  );
}
