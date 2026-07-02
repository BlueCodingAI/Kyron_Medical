import type { AuditAction } from '@scribe/shared';
import { getDb } from '../db/pool.js';
import { auditLogs } from '../db/schema.js';
import { logger } from '../lib/logger.js';

export interface AuditEntry {
  actorId?: string | null;
  action: AuditAction;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  ip?: string;
}

/**
 * Append an immutable audit record. Best-effort: an audit write must never fail
 * the underlying request, so errors are logged and swallowed.
 */
export async function writeAudit(entry: AuditEntry): Promise<void> {
  try {
    await getDb()
      .insert(auditLogs)
      .values({
        actorId: entry.actorId ?? null,
        action: entry.action,
        targetType: entry.targetType ?? null,
        targetId: entry.targetId ?? null,
        metadata: entry.metadata ?? null,
        ipAddress: entry.ip ?? null,
      });
  } catch (err) {
    logger.error({ err, action: entry.action }, 'audit write failed');
  }
}
