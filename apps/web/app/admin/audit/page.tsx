'use client';

import { useMemo, useState } from 'react';
import { Search, ScrollText } from 'lucide-react';
import { useAudit, type AuditEntry } from '../../../lib/hooks';
import { formatDateTime } from '../../../lib/format';
import { cn } from '../../../lib/cn';
import { Badge } from '../../../components/ui/badge';
import { Input } from '../../../components/ui/input';
import { Skeleton, EmptyState } from '../../../components/ui/misc';
import { PageHeader } from '../../../components/admin/page-header';

type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'critical' | 'info';

/** Map an action string to a badge tone based on its outcome semantics. */
function actionTone(action: string): Tone {
  const a = action.toLowerCase();
  if (/(deactivat|delet|revok|fail|error|denied|reject)/.test(a)) return 'critical';
  if (/(creat|reactivat|success|finaliz|grant|restor)/.test(a)) return 'success';
  if (/(updat|edit|chang)/.test(a)) return 'info';
  return 'neutral';
}

/** Short, human-friendly target id (UUIDs get truncated). */
function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

/** All searchable text for one entry, lowercased once for cheap filtering. */
function entryHaystack(entry: AuditEntry): string {
  return [
    entry.action,
    entry.actorName ?? 'system',
    entry.targetType ?? '',
    entry.targetId ?? '',
    entry.metadata ? JSON.stringify(entry.metadata) : '',
  ]
    .join(' ')
    .toLowerCase();
}

export default function AuditPage() {
  const { data: entries, isLoading, isError } = useAudit();
  const [query, setQuery] = useState('');

  const all = useMemo(() => entries ?? [], [entries]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((entry) => entryHaystack(entry).includes(q));
  }, [all, query]);

  const showEmpty = !isLoading && filtered.length === 0;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Immutable audit trail"
        icon={ScrollText}
        title="Audit log"
        description="An append-only, tamper-evident record of every administrative and clinical action."
      />

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-soft">
        {/* Toolbar: filter + count */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by actor, action, target…"
              aria-label="Filter audit entries"
              className="h-8 pl-8 text-xs"
            />
          </div>
          <span className="tnum inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface/60 px-2.5 py-1 text-2xs font-medium text-muted-foreground">
            <span className="font-semibold text-foreground">{filtered.length}</span>
            {query.trim() ? `of ${all.length} entries` : filtered.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-2xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2.5 font-medium">Timestamp</th>
                <th className="px-4 py-2.5 font-medium">Actor</th>
                <th className="px-4 py-2.5 font-medium">Action</th>
                <th className="px-4 py-2.5 font-medium">Target</th>
                <th className="px-4 py-2.5 font-medium">Metadata</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                Array.from({ length: 10 }).map((_, i) => (
                  <tr key={i}>
                    {Array.from({ length: 5 }).map((__, j) => (
                      <td key={j} className="px-4 py-3">
                        <Skeleton className="h-4 w-24" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : showEmpty ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10">
                    <EmptyState
                      icon={<ScrollText className="h-6 w-6" />}
                      title={
                        isError
                          ? 'Could not load audit log'
                          : query.trim()
                            ? 'No matching entries'
                            : 'No audit entries'
                      }
                      description={
                        isError
                          ? 'Something went wrong fetching the audit log.'
                          : query.trim()
                            ? 'No audit entries match your filter. Try a broader search.'
                            : 'Administrative and clinical actions will appear here as they happen.'
                      }
                    />
                  </td>
                </tr>
              ) : (
                filtered.map((entry) => <AuditRow key={entry.id} entry={entry} />)
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function AuditRow({ entry }: { entry: AuditEntry }) {
  const hasMeta = entry.metadata && Object.keys(entry.metadata).length > 0;
  return (
    <tr className="align-top transition-colors hover:bg-muted/50">
      <td className="tnum whitespace-nowrap px-4 py-2.5 text-xs text-muted-foreground">
        {formatDateTime(entry.createdAt)}
      </td>
      <td className="whitespace-nowrap px-4 py-2.5 font-medium text-foreground">
        {entry.actorName ?? <span className="font-normal italic text-muted-foreground">system</span>}
      </td>
      <td className="px-4 py-2.5">
        <Badge tone={actionTone(entry.action)}>{entry.action}</Badge>
      </td>
      <td className="px-4 py-2.5 text-muted-foreground">
        {entry.targetType ? (
          <span className="whitespace-nowrap text-xs">
            {entry.targetType}
            {entry.targetId && (
              <span className="tnum ml-1.5 font-mono text-foreground/70">{shortId(entry.targetId)}</span>
            )}
          </span>
        ) : (
          <span className="text-muted-foreground/60">—</span>
        )}
      </td>
      <td className="px-4 py-2.5">
        {hasMeta ? (
          <code
            className={cn(
              'block max-w-md overflow-x-auto whitespace-pre-wrap break-words rounded-md',
              'border border-border bg-surface/60 px-2 py-1 font-mono text-2xs leading-relaxed text-foreground/80',
            )}
          >
            {JSON.stringify(entry.metadata)}
          </code>
        ) : (
          <span className="text-muted-foreground/60">—</span>
        )}
      </td>
    </tr>
  );
}
