import { Router } from 'express';
import { asyncHandler } from '../lib/http.js';
import { requireAuth } from '../auth/middleware.js';
import { listActiveTemplates } from '../services/templates.js';

/** Provider-facing: the active templates available in the workspace selector. */
export function templatesRouter(): Router {
  const r = Router();
  r.get(
    '/',
    requireAuth,
    asyncHandler(async (_req, res) => {
      const templates = await listActiveTemplates();
      res.json({ templates });
    }),
  );
  return r;
}
