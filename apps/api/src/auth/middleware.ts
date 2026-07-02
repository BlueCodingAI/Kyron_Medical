import type { Request, RequestHandler } from 'express';
import { eq } from 'drizzle-orm';
import type { UserRole } from '@scribe/shared';
import { getDb } from '../db/pool.js';
import { users } from '../db/schema.js';
import { asyncHandler } from '../lib/http.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import { verifyAccessToken } from './jwt.js';
import { isSessionActive } from './sessions.js';

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7).trim();
  return null;
}

/**
 * Verifies the access token AND re-checks live state on every request:
 *  1. JWT signature/expiry (stateless fast path)
 *  2. the user still exists and is_active (so deactivation takes effect at once)
 *  3. the originating refresh session is still active (so logout/revocation bite
 *     even within the 15-minute access-token window)
 * These DB lookups are cheap thanks to connection pooling.
 */
export const requireAuth: RequestHandler = asyncHandler(async (req, _res, next) => {
  const token = extractBearer(req);
  if (!token) throw unauthorized();

  let claims;
  try {
    claims = verifyAccessToken(token);
  } catch {
    throw unauthorized('Access token is invalid or expired');
  }

  const [user] = await getDb().select().from(users).where(eq(users.id, claims.sub));
  if (!user) throw unauthorized('Account not found');
  if (!user.isActive) throw unauthorized('Your account has been deactivated');
  if (!(await isSessionActive(claims.sid))) throw unauthorized('Session has been revoked');

  req.user = {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    sessionId: claims.sid,
  };
  next();
});

/** Restrict a route to one or more roles (use after requireAuth). */
export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  };
}
