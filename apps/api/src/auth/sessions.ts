import { createHash, randomBytes } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { getDb } from '../db/pool.js';
import { sessions } from '../db/schema.js';
import { getConfig } from '../config/index.js';
import { unauthorized } from '../lib/errors.js';

// Refresh sessions live in the DB so they can be REVOKED. The raw token is sent
// to the client (httpOnly cookie); only its SHA-256 hash is stored — a DB leak
// yields no usable tokens. Rotation chains let us detect token reuse (theft).

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export interface IssuedSession {
  sessionId: string;
  userId: string;
  rawToken: string;
  expiresAt: Date;
}

export async function createSession(
  userId: string,
  meta: { userAgent?: string; ip?: string } = {},
): Promise<IssuedSession> {
  const db = getDb();
  const rawToken = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + getConfig().jwt.refreshTtl * 1000);
  const [row] = await db
    .insert(sessions)
    .values({
      userId,
      refreshTokenHash: sha256(rawToken),
      expiresAt,
      userAgent: meta.userAgent ?? null,
      ipAddress: meta.ip ?? null,
    })
    .returning({ id: sessions.id });
  return { sessionId: row!.id, userId, rawToken, expiresAt };
}

/** Validate a refresh token and rotate it (old revoked, new issued, chain linked). */
export async function rotateSession(
  rawToken: string,
  meta: { userAgent?: string; ip?: string } = {},
): Promise<IssuedSession> {
  const db = getDb();
  const hash = sha256(rawToken);
  const [existing] = await db.select().from(sessions).where(eq(sessions.refreshTokenHash, hash));

  if (!existing) throw unauthorized('Invalid session');

  if (existing.revokedAt) {
    // A revoked token is being reused -> likely theft. Revoke the whole chain.
    await revokeAllForUser(existing.userId, 'token_reuse_detected');
    throw unauthorized('Session has been revoked');
  }
  if (existing.expiresAt.getTime() <= Date.now()) {
    throw unauthorized('Session expired');
  }

  const next = await createSession(existing.userId, meta);
  await db
    .update(sessions)
    .set({ revokedAt: new Date(), revokedReason: 'rotation', replacedBy: next.sessionId })
    .where(eq(sessions.id, existing.id));
  return next;
}

/** Revoke whichever active session owns this raw refresh token (used on logout). */
export async function revokeByRawToken(rawToken: string, reason: string): Promise<void> {
  const db = getDb();
  await db
    .update(sessions)
    .set({ revokedAt: new Date(), revokedReason: reason })
    .where(and(eq(sessions.refreshTokenHash, sha256(rawToken)), isNull(sessions.revokedAt)));
}

/** Revoke every active session for a user — used when a provider is deactivated. */
export async function revokeAllForUser(userId: string, reason: string): Promise<number> {
  const db = getDb();
  const revoked = await db
    .update(sessions)
    .set({ revokedAt: new Date(), revokedReason: reason })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });
  return revoked.length;
}

export async function isSessionActive(sessionId: string): Promise<boolean> {
  const db = getDb();
  const [row] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
  return !!row && !row.revokedAt && row.expiresAt.getTime() > Date.now();
}
