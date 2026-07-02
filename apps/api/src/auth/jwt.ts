import jwt from 'jsonwebtoken';
import { getConfig } from '../config/index.js';
import type { UserRole } from '@scribe/shared';

/**
 * Access tokens are short-lived (default 15 min) signed JWTs — the stateless
 * fast path. They carry the principal; revocation is enforced separately via the
 * DB-backed refresh session + a per-request active-user check (see middleware).
 */
export interface AccessTokenClaims {
  sub: string; // user id
  email: string;
  role: UserRole;
  name: string;
  sid: string; // session id
}

export function signAccessToken(claims: AccessTokenClaims): { token: string; expiresIn: number } {
  const { secret, accessTtl } = getConfig().jwt;
  const token = jwt.sign(claims, secret, { expiresIn: accessTtl, algorithm: 'HS256' });
  return { token, expiresIn: accessTtl };
}

export function verifyAccessToken(token: string): AccessTokenClaims {
  const { secret } = getConfig().jwt;
  return jwt.verify(token, secret, { algorithms: ['HS256'] }) as AccessTokenClaims;
}
