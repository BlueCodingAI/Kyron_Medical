import { API_BASE, ApiError, refreshAccessToken } from './api';
import { tokenStore } from './tokenStore';

export type SseEventHandler = (event: string, data: unknown) => void;

interface OpenStreamOpts {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  onEvent: SseEventHandler;
}

/**
 * Open an SSE stream over fetch (so we can send an Authorization header, unlike
 * the native EventSource). Parses `event:`/`data:` frames, ignores heartbeat
 * comments, refreshes the access token once on a 401, and resolves when the
 * stream ends or the caller aborts.
 */
export async function openSseStream(path: string, opts: OpenStreamOpts): Promise<void> {
  const call = (token: string | null) =>
    fetch(`${API_BASE}${path}`, {
      method: opts.method ?? 'GET',
      credentials: 'include',
      headers: {
        Accept: 'text/event-stream',
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });

  let res = await call(tokenStore.get());
  if (res.status === 401) {
    const token = await refreshAccessToken();
    if (token) res = await call(token);
  }
  if (!res.ok || !res.body) {
    let message = `Stream failed (${res.status})`;
    try {
      const data = await res.json();
      message = data?.error?.message ?? message;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, 'stream_error', message);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      dispatchFrame(frame, opts.onEvent);
    }
  }
}

function dispatchFrame(frame: string, onEvent: SseEventHandler): void {
  let event = 'message';
  const dataLines: string[] = [];
  for (const line of frame.split('\n')) {
    if (line.startsWith(':')) continue; // heartbeat / comment
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
  }
  if (dataLines.length === 0) {
    onEvent(event, null);
    return;
  }
  const raw = dataLines.join('\n');
  try {
    onEvent(event, JSON.parse(raw));
  } catch {
    onEvent(event, raw);
  }
}
