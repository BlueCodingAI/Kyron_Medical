import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { getConfig } from '../config/index.js';
import * as schema from './schema.js';

/**
 * A single process-wide connection pool. Built once and reused for every
 * request — this is the "EC2 must not open a new DB connection per request"
 * requirement. `max` is kept modest (default 10): the latency bottleneck is the
 * OpenAI streaming call, not the DB, and a small pool leaves ample headroom
 * under RDS `max_connections` (~80-110 on db.t4g.micro).
 */
let pool: Pool | null = null;
let db: ReturnType<typeof drizzle<typeof schema>> | null = null;

export function getPool(): Pool {
  if (pool) return pool;
  const cfg = getConfig();
  pool = new Pool({
    connectionString: cfg.db.url,
    max: cfg.db.poolMax,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ssl: cfg.db.ssl ? { rejectUnauthorized: false } : undefined,
  });
  pool.on('error', (err) => {
    // A pooled idle client errored — log and let the pool recycle it.
    console.error('[pg.Pool] idle client error', err);
  });
  return pool;
}

export function getDb(): ReturnType<typeof drizzle<typeof schema>> {
  if (db) return db;
  db = drizzle(getPool(), { schema });
  return db;
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
    db = null;
  }
}

export { schema };
