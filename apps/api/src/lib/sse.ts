import type { Request, Response } from 'express';

export interface SseWriter {
  /** Emit a named SSE event with a JSON data payload. */
  event(name: string, data: unknown): void;
  /** Emit a comment line (ignored by EventSource; used for heartbeats). */
  comment(text?: string): void;
  /** Register a callback for when the client disconnects or the stream closes. */
  onClose(cb: () => void): void;
  /** End the stream. */
  close(): void;
  readonly closed: boolean;
}

/**
 * Initialize a Server-Sent Events stream on an Express response. Sets the
 * headers that make streaming work through nginx (X-Accel-Buffering: no), starts
 * a heartbeat to keep idle proxies/connections alive, and wires client-disconnect
 * cleanup so we can abort upstream work (e.g. the OpenAI call) immediately.
 */
export function createSse(
  req: Request,
  res: Response,
  opts: { heartbeatMs?: number } = {},
): SseWriter {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders?.();

  let closed = false;
  const closeCbs: (() => void)[] = [];

  const heartbeat = setInterval(() => {
    if (!closed) res.write(': keepalive\n\n');
  }, opts.heartbeatMs ?? 15_000);
  heartbeat.unref?.();

  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    for (const cb of closeCbs) {
      try {
        cb();
      } catch {
        /* ignore */
      }
    }
  };

  req.on('close', cleanup);

  return {
    get closed() {
      return closed;
    },
    event(name, data) {
      if (closed) return;
      res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    comment(text = '') {
      if (closed) return;
      res.write(`: ${text}\n\n`);
    },
    onClose(cb) {
      closeCbs.push(cb);
    },
    close() {
      if (closed) return;
      clearInterval(heartbeat);
      closed = true;
      res.end();
    },
  };
}
