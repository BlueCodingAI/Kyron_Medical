'use client';

import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/auth';
import { openSseStream } from '../lib/sse';
import { useToast } from './ui/toast';

/**
 * Subscribes to the persistent admin -> provider events channel (SSE over fetch)
 * for the whole authenticated session. Handles `template_updated` (refresh +
 * toast, and a window event the workspace listens for) and `account_deactivated`
 * (lock the session via the deactivation overlay). Auto-reconnects with backoff.
 */
export function RealtimeEvents() {
  const queryClient = useQueryClient();
  const { markDeactivated } = useAuth();
  const { toast } = useToast();

  const handlerRef = useRef<(event: string, data: unknown) => void>(() => {});
  handlerRef.current = (event, data) => {
    const payload = (data ?? {}) as { name?: string; reason?: string };
    if (event === 'template_updated') {
      queryClient.invalidateQueries({ queryKey: ['templates'] });
      queryClient.invalidateQueries({ queryKey: ['admin-templates'] });
      toast({
        title: 'Template updated',
        description: `"${payload.name ?? 'A template'}" was changed by an administrator. Your next generation will use the new version.`,
        variant: 'info',
      });
      window.dispatchEvent(new CustomEvent('scribe:template-updated', { detail: data }));
    } else if (event === 'account_deactivated') {
      markDeactivated(payload.reason ?? 'Your account has been deactivated by an administrator.');
    }
  };

  useEffect(() => {
    const ac = new AbortController();
    let stopped = false;
    (async function loop() {
      while (!stopped) {
        try {
          await openSseStream('/api/events', {
            signal: ac.signal,
            onEvent: (e, d) => handlerRef.current(e, d),
          });
        } catch {
          /* connection dropped — reconnect after a short delay */
        }
        if (stopped) break;
        await new Promise((r) => setTimeout(r, 3000));
      }
    })();
    return () => {
      stopped = true;
      ac.abort();
    };
  }, []);

  return null;
}
