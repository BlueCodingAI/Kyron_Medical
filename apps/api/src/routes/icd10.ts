import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, parse } from '../lib/http.js';
import { requireAuth } from '../auth/middleware.js';
import { retrieveIcd10 } from '../ai/icd10Retrieval.js';

const QuerySchema = z.object({
  q: z.string().trim().min(1, 'Query is required').max(300),
  rerank: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v !== 'false'),
});

export function icd10Router(): Router {
  const r = Router();
  r.use(requireAuth);

  // Standalone semantic ICD-10 search for the workspace widget.
  r.get(
    '/search',
    asyncHandler(async (req, res) => {
      const { q, rerank } = parse(QuerySchema, req.query);
      const results = await retrieveIcd10(q, { topK: 8, rerank });
      res.json({ results });
    }),
  );

  return r;
}
