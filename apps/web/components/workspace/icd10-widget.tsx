'use client';

import { useEffect, useRef, useState } from 'react';
import { CornerDownLeft, Plus, ScanSearch, Search } from 'lucide-react';
import type { Icd10SearchResult } from '@scribe/shared';
import { searchIcd10 } from '../../lib/hooks';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import { Spinner } from '../ui/misc';
import { cn } from '../../lib/cn';

/**
 * Standalone semantic ICD-10 search. Type a symptom/condition in plain English;
 * the backend does pgvector recall + LLM rerank. Click a result to append it to
 * the open note's Assessment.
 */
export function Icd10Widget({ onAppend }: { onAppend: (code: string, description: string) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Icd10SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const reqRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const t = setTimeout(async () => {
      reqRef.current?.abort();
      const ctrl = new AbortController();
      reqRef.current = ctrl;
      try {
        const res = await searchIcd10(q, ctrl.signal);
        setResults(res);
      } catch {
        /* aborted or failed */
      } finally {
        setLoading(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [query]);

  const active = query.trim().length >= 2;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface/60 shadow-soft">
      {/* Section header */}
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <ScanSearch className="h-4 w-4 text-primary" />
          <p className="text-sm font-semibold tracking-tight text-foreground">
            ICD-10 semantic search
          </p>
        </div>
        {loading ? (
          <Spinner className="h-3.5 w-3.5 text-primary" />
        ) : results.length > 0 ? (
          <Badge tone="primary" className="tnum">
            {results.length} ranked
          </Badge>
        ) : (
          <Badge tone="neutral">pgvector · reranked</Badge>
        )}
      </div>

      <div className="p-4">
        {/* Search input */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. shortness of breath, knee pain…"
            className="h-9 bg-card pl-8"
            aria-label="Search ICD-10 codes"
          />
        </div>

        {/* Ranked results */}
        {results.length > 0 && (
          <ul className="scroll-thin mt-2 max-h-60 space-y-0.5 overflow-y-auto">
            {results.map((r, i) => (
              <li key={r.code}>
                <button
                  onClick={() => onAppend(r.code, r.description)}
                  className={cn(
                    'group flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors',
                    'hover:bg-card hover:shadow-soft focus-visible:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                  )}
                  aria-label={`Append ${r.code} — ${r.description}`}
                >
                  {/* Rank */}
                  <span className="tnum flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-muted text-2xs font-semibold text-muted-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary">
                    {i + 1}
                  </span>

                  {/* Code + description */}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="tnum font-mono text-sm font-semibold text-foreground">
                        {r.code}
                      </span>
                      <RelevanceMeter score={r.score} />
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {r.description}
                    </span>
                  </span>

                  {/* Append affordance */}
                  <span className="flex shrink-0 items-center gap-1 text-2xs font-medium text-muted-foreground/50 transition-colors group-hover:text-primary">
                    <Plus className="h-3.5 w-3.5" />
                    <CornerDownLeft className="hidden h-3 w-3 group-hover:inline sm:inline" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {/* Empty / hint states */}
        {active && !loading && results.length === 0 && (
          <p className="mt-3 px-1 text-xs text-muted-foreground">
            No matching codes for that description.
          </p>
        )}
        {!active && (
          <p className="mt-2 px-1 text-2xs leading-relaxed text-muted-foreground">
            Describe the condition in plain language — results are semantically ranked and click to
            append.
          </p>
        )}
      </div>
    </div>
  );
}

/** Subtle relevance bar derived from the backend recall/rerank score (0–1). */
function RelevanceMeter({ score }: { score: number }) {
  const pct = Math.max(0, Math.min(100, Math.round(score * 100)));
  return (
    <span className="flex items-center gap-1.5" title={`Relevance ${pct}%`}>
      <span className="h-1 w-8 overflow-hidden rounded-full bg-muted">
        <span
          className="block h-full rounded-full bg-primary/60 transition-all"
          style={{ width: `${pct}%` }}
        />
      </span>
      <span className="tnum text-2xs font-medium text-muted-foreground">{pct}%</span>
    </span>
  );
}
