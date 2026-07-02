import type { AuthUser } from '../auth/types.js';

declare global {
  namespace Express {
    interface Request {
      /** Set by requireAuth/optionalAuth once an access token is verified. */
      user?: AuthUser;
      /** Best-effort client IP (respects X-Forwarded-For behind nginx). */
      clientIp?: string;
    }
  }
}

export {};
