import 'dotenv/config';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

// Minimal, dependency-light migration runner: applies pending *.sql files from
// ./migrations in lexical order, each inside a transaction, tracked in a
// _migrations table. Decoupled from the app config so it needs only DATABASE_URL
// (no OpenAI/JWT secrets required to migrate).

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, 'migrations');

function makePool(): Pool {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required to run migrations');
  return new Pool({
    connectionString: url,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    max: 1,
  });
}

async function reset(pool: Pool): Promise<void> {
  console.log('[migrate] --reset: dropping and recreating schema "public"');
  await pool.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
}

async function run(): Promise<void> {
  const shouldReset = process.argv.includes('--reset');
  const pool = makePool();
  try {
    if (shouldReset) await reset(pool);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        filename    text PRIMARY KEY,
        applied_at  timestamptz NOT NULL DEFAULT now()
      );
    `);

    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    const { rows } = await pool.query<{ filename: string }>('SELECT filename FROM _migrations');
    const applied = new Set(rows.map((r) => r.filename));

    let count = 0;
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = readFileSync(join(migrationsDir, file), 'utf8');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO _migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`[migrate] applied ${file}`);
        count += 1;
      } catch (err) {
        await client.query('ROLLBACK');
        console.error(`[migrate] FAILED on ${file}`);
        throw err;
      } finally {
        client.release();
      }
    }

    console.log(count === 0 ? '[migrate] already up to date' : `[migrate] done (${count} applied)`);
  } finally {
    await pool.end();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
