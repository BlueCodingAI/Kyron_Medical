import type { Request, Response } from 'express';
import { getConfig } from '../config/index.js';

const COOKIE_NAME = 'scribe_rt';

// Refresh token lives in an httpOnly cookie. App + API are same-origin in every
// environment (Next.js dev proxy locally, nginx in prod), so SameSite=Lax is
// sufficient and avoids the cross-site Secure requirement.
export function setRefreshCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: getConfig().server.cookieSecure,
    path: '/',
    expires: expiresAt,
  });
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

export function readRefreshCookie(req: Request): string | undefined {
  return (req.cookies as Record<string, string> | undefined)?.[COOKIE_NAME];
}
