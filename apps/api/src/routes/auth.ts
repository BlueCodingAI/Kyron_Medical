import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { LoginRequestSchema, type AuthResponse, type SafeUser } from '@scribe/shared';
import { getDb } from '../db/pool.js';
import { users } from '../db/schema.js';
import { asyncHandler, parse } from '../lib/http.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import { rateLimit } from '../lib/rateLimit.js';
import { verifyPassword } from '../auth/password.js';
import { signAccessToken } from '../auth/jwt.js';
import { createSession, revokeByRawToken, rotateSession } from '../auth/sessions.js';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from '../auth/cookies.js';
import { requireAuth } from '../auth/middleware.js';
import { writeAudit } from '../services/audit.js';

type DbUser = typeof users.$inferSelect;

function toSafeUser(u: DbUser): SafeUser {
  return { id: u.id, email: u.email, fullName: u.fullName, role: u.role, isActive: u.isActive };
}

// Blunt brute-force attempts: 10 login tries per IP per 15 minutes.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many login attempts. Please wait a few minutes and try again.',
});

export function authRouter(): Router {
  const router = Router();

  router.post(
    '/login',
    loginLimiter,
    asyncHandler(async (req, res) => {
      const body = parse(LoginRequestSchema, req.body);
      const [user] = await getDb().select().from(users).where(eq(users.email, body.email));
      const ok = user ? await verifyPassword(user.passwordHash, body.password) : false;

      if (!user || !ok) {
        await writeAudit({
          actorId: user?.id ?? null,
          action: 'login_failure',
          metadata: { email: body.email },
          ip: req.ip,
        });
        throw unauthorized('Invalid email or password');
      }
      if (!user.isActive) {
        await writeAudit({ actorId: user.id, action: 'login_failure', metadata: { reason: 'inactive' }, ip: req.ip });
        throw forbidden('Your account has been deactivated');
      }

      const session = await createSession(user.id, {
        userAgent: req.headers['user-agent'],
        ip: req.ip,
      });
      const { token, expiresIn } = signAccessToken({
        sub: user.id,
        email: user.email,
        role: user.role,
        name: user.fullName,
        sid: session.sessionId,
      });
      setRefreshCookie(res, session.rawToken, session.expiresAt);
      await writeAudit({ actorId: user.id, action: 'login_success', ip: req.ip });

      const payload: AuthResponse = {
        user: toSafeUser(user),
        accessToken: token,
        accessTokenExpiresIn: expiresIn,
      };
      res.json(payload);
    }),
  );

  router.post(
    '/refresh',
    asyncHandler(async (req, res) => {
      const raw = readRefreshCookie(req);
      if (!raw) throw unauthorized('No active session');

      let rotated;
      try {
        rotated = await rotateSession(raw, { userAgent: req.headers['user-agent'], ip: req.ip });
      } catch (err) {
        clearRefreshCookie(res);
        throw err;
      }

      const [user] = await getDb().select().from(users).where(eq(users.id, rotated.userId));
      if (!user || !user.isActive) {
        clearRefreshCookie(res);
        throw unauthorized('Account is inactive');
      }

      const { token, expiresIn } = signAccessToken({
        sub: user.id,
        email: user.email,
        role: user.role,
        name: user.fullName,
        sid: rotated.sessionId,
      });
      setRefreshCookie(res, rotated.rawToken, rotated.expiresAt);
      await writeAudit({ actorId: user.id, action: 'token_refresh', ip: req.ip });

      const payload: AuthResponse = {
        user: toSafeUser(user),
        accessToken: token,
        accessTokenExpiresIn: expiresIn,
      };
      res.json(payload);
    }),
  );

  router.post(
    '/logout',
    asyncHandler(async (req, res) => {
      const raw = readRefreshCookie(req);
      if (raw) {
        await revokeByRawToken(raw, 'logout');
        await writeAudit({ action: 'logout', ip: req.ip });
      }
      clearRefreshCookie(res);
      res.status(204).end();
    }),
  );

  router.get('/me', requireAuth, (req, res) => {
    const u = req.user!;
    const safe: SafeUser = {
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      isActive: true,
    };
    res.json({ user: safe });
  });

  return router;
}
