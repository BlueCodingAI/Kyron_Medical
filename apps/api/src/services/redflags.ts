import { eq } from 'drizzle-orm';
import type { RedFlag } from '@scribe/shared';
import { getDb } from '../db/pool.js';
import { encounterRedFlags } from '../db/schema.js';

/** Replace the encounter's red flags with a freshly-detected set. */
export async function replaceRedFlags(
  encounterId: string,
  flags: RedFlag[],
  modelName: string,
): Promise<void> {
  const db = getDb();
  await db.delete(encounterRedFlags).where(eq(encounterRedFlags.encounterId, encounterId));
  if (flags.length === 0) return;
  await db.insert(encounterRedFlags).values(
    flags.map((f) => ({
      encounterId,
      severity: f.severity,
      category: f.category ?? 'general',
      message: f.message,
      sourceSpan: f.evidence ?? null,
      modelName,
    })),
  );
}
