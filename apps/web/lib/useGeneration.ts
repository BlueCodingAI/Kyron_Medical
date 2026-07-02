'use client';

import { useCallback, useRef, useState } from 'react';
import type { Icd10Suggestion, RedFlag, SoapNote, SoapSection } from '@scribe/shared';
import { openSseStream } from './sse';

export type GenPhase = 'idle' | 'streaming' | 'done' | 'rejected' | 'error';

export interface GenerationCallbacks {
  onSectionStart(section: SoapSection): void;
  onToken(section: SoapSection, text: string): void;
  onIcd10(suggestion: Icd10Suggestion): void;
  onRedFlags(flags: RedFlag[]): void;
  onComplete(note: SoapNote): void;
  onReject(message: string): void;
}

interface StatusData {
  message?: string;
}

/**
 * Drives the SSE generation stream and maps each event type to UI state and the
 * page's note setters. The active section is tracked in a ref so the rapid token
 * stream always appends to the correct section without stale closures.
 */
export function useGeneration(encounterId: string, callbacks: GenerationCallbacks) {
  const [phase, setPhase] = useState<GenPhase>('idle');
  const [statusPhase, setStatusPhase] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [activeSection, setActiveSection] = useState<SoapSection | null>(null);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const activeRef = useRef<SoapSection | null>(null);
  const cbRef = useRef(callbacks);
  cbRef.current = callbacks;

  const start = useCallback(
    async (templateId: string | null) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      setPhase('streaming');
      setError(null);
      setStatusMessage('Preparing generation…');
      setStatusPhase('starting');
      activeRef.current = null;
      setActiveSection(null);

      try {
        await openSseStream(`/api/encounters/${encounterId}/generate`, {
          method: 'POST',
          body: { templateId },
          signal: ac.signal,
          onEvent: (event, data) => {
            const d = (data ?? {}) as Record<string, unknown>;
            switch (event) {
              case 'status':
                setStatusMessage((d as StatusData).message ?? '');
                if (typeof d.phase === 'string') setStatusPhase(d.phase);
                break;
              case 'redflag':
                cbRef.current.onRedFlags((d.flags as RedFlag[]) ?? []);
                break;
              case 'section': {
                const name = d.name as SoapSection;
                activeRef.current = name;
                setActiveSection(name);
                cbRef.current.onSectionStart(name);
                break;
              }
              case 'token':
                if (activeRef.current) cbRef.current.onToken(activeRef.current, (d.text as string) ?? '');
                break;
              case 'icd10':
                cbRef.current.onIcd10(d as unknown as Icd10Suggestion);
                break;
              case 'rejected':
                cbRef.current.onReject((d.message as string) ?? 'Input was not clinically meaningful.');
                setPhase('rejected');
                break;
              case 'error':
                setError((d.message as string) ?? 'Generation failed.');
                setPhase('error');
                break;
              case 'done': {
                const status = d.status as string;
                if (status === 'complete' && d.note) {
                  cbRef.current.onComplete(d.note as SoapNote);
                  setPhase('done');
                } else if (status === 'rejected') {
                  setPhase('rejected');
                } else if (status === 'error') {
                  setPhase('error');
                }
                activeRef.current = null;
                setActiveSection(null);
                break;
              }
            }
          },
        });
      } catch (err) {
        if (ac.signal.aborted) {
          setPhase('idle');
          return;
        }
        setError(err instanceof Error ? err.message : 'Generation failed.');
        setPhase('error');
      } finally {
        abortRef.current = null;
      }
    },
    [encounterId],
  );

  const abort = useCallback(() => {
    abortRef.current?.abort();
    setPhase('idle');
    activeRef.current = null;
    setActiveSection(null);
  }, []);

  return { phase, statusPhase, statusMessage, activeSection, error, start, abort };
}
