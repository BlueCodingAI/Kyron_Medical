import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, parse } from '../lib/http.js';
import { requireAuth } from '../auth/middleware.js';
import { searchAll } from '../services/search.js';

const QuerySchema = z.object({ q: z.string().trim().min(2).max(120) });

/** Role-scoped global search (patients + encounters) — powers the command palette. */
export function searchRouter(): Router {
  const r = Router();
  r.get(
    '/',
    requireAuth,
    asyncHandler(async (req, res) => {
      const { q } = parse(QuerySchema, req.query);
      const results = await searchAll(req.user!, q);
      res.json({ results });
    }),
  );
  return r;
}
