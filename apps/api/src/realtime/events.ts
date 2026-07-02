import { Client } from 'pg';
import { getConfig } from '../config/index.js';
import { getPool } from '../db/pool.js';
import type { SseWriter } from '../lib/sse.js';
import { logger } from '../lib/logger.js';

// Admin -> provider realtime push (template updates, account deactivation).
// Backed by Postgres LISTEN/NOTIFY so it works across multiple app processes
// without Redis: every process LISTENs and fans out to its locally-connected
// SSE clients. A single in-memory Map alone would only work single-process.

const CHANNEL = 'scribe_events';
const registry = new Map<string, Set<SseWriter>>();
const WILDCARD = '*';
let listener: Client | null = null;

async function ensureListener(): Promise<void> {
  if (listener) return;
  const cfg = getConfig();
  const client = new Client({
    connectionString: cfg.db.url,
    ssl: cfg.db.ssl ? { rejectUnauthorized: false } : undefined,
  });
  await client.connect();
  await client.query(`LISTEN ${CHANNEL}`);
  client.on('notification', (msg) => {
    if (!msg.payload) return;
    try {
      const { userId, event, data } = JSON.parse(msg.payload) as {
        userId: string;
        event: string;
        data: unknown;
      };
      const targets =
        userId === WILDCARD ? [...registry.values()] : [registry.get(userId)].filter(Boolean);
      for (const set of targets) {
        for (const writer of set!) writer.event(event, data);
      }
    } catch (err) {
      logger.warn({ err }, 'failed to handle events notification');
    }
  });
  client.on('error', (err) => {
    logger.error({ err }, 'events LISTEN client error; will re-init on next publish');
    listener = null;
  });
  listener = client;
  logger.info('events bus listening');
}

export async function initEventsBus(): Promise<void> {
  await ensureListener();
}

/** Register an SSE writer for a user; returns an unregister function. */
export function registerClient(userId: string, writer: SseWriter): () => void {
  let set = registry.get(userId);
  if (!set) {
    set = new Set();
    registry.set(userId, set);
  }
  set.add(writer);
  return () => {
    const s = registry.get(userId);
    if (!s) return;
    s.delete(writer);
    if (s.size === 0) registry.delete(userId);
  };
}

export async function publishToUser(
  userId: string,
  event: string,
  data: unknown,
): Promise<void> {
  await ensureListener();
  await getPool().query('SELECT pg_notify($1, $2)', [
    CHANNEL,
    JSON.stringify({ userId, event, data }),
  ]);
}

/** Notify every connected client (e.g. a template changed). */
export async function publishBroadcast(event: string, data: unknown): Promise<void> {
  await publishToUser(WILDCARD, event, data);
}
