import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { createSse } from '../lib/sse.js';
import { registerClient } from '../realtime/events.js';

/**
 * Persistent admin -> provider notification channel. The client opens this once
 * when the workspace mounts (via fetch-stream with a Bearer token) and receives
 * `template_updated` / `account_deactivated` pushes without polling or refresh.
 */
export function eventsRouter(): Router {
  const r = Router();
  r.get('/', requireAuth, (req, res) => {
    const sse = createSse(req, res);
    const unregister = registerClient(req.user!.id, sse);
    sse.onClose(unregister);
    sse.event('connected', { userId: req.user!.id });
  });
  return r;
}
