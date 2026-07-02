import type { Icd10SearchResult } from '@scribe/shared';
import { getPool } from '../db/pool.js';
import { logger } from '../lib/logger.js';
import { embedText, toVectorLiteral } from './embeddings.js';
import { getOpenAI, models } from './openai.js';

export interface Icd10Candidate {
  code: string;
  description: string;
  score: number; // cosine similarity in [0,1]
}

/**
 * Stage 1 — pgvector cosine recall. Embeds the query and returns the nearest
 * codes by cosine distance (`<=>`). At ~346 rows this is instant; the HNSW index
 * keeps it scalable. The shared entry point for BOTH the widget and the tool.
 */
export async function recallIcd10(query: string, limit = 20): Promise<Icd10Candidate[]> {
  const embedding = await embedText(query);
  const literal = toVectorLiteral(embedding);
  const { rows } = await getPool().query<{ code: string; description: string; score: string }>(
    `SELECT code, description, 1 - (embedding <=> $1::vector) AS score
       FROM icd10_codes
      ORDER BY embedding <=> $1::vector
      LIMIT $2`,
    [literal, limit],
  );
  return rows.map((r) => ({ code: r.code, description: r.description, score: Number(r.score) }));
}

/**
 * Stage 2 — LLM rerank for clinical precision. Vector recall surfaces synonyms
 * ("SOB" -> dyspnea); the rerank picks the most clinically specific codes
 * ("knee gives out" -> instability over generic knee pain). Falls back to recall
 * order if the model call/parse fails — search must never hard-fail.
 */
async function rerank(
  query: string,
  candidates: Icd10Candidate[],
  topK: number,
): Promise<Icd10SearchResult[]> {
  try {
    const list = candidates
      .map((c, i) => `${i + 1}. ${c.code} — ${c.description}`)
      .join('\n');
    const res = await getOpenAI().chat.completions.create({
      model: models().rerank,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'You are a clinical coding assistant. Given a clinician query and candidate ICD-10 ' +
            'codes, return the most clinically relevant codes ordered by relevance. Respond ONLY ' +
            'with JSON: {"results":[{"code":"<code>","relevance":<0..1>}]}. Use only codes from ' +
            'the candidate list. Prefer specific codes over unspecified ones when the query supports it.',
        },
        { role: 'user', content: `Query: ${query}\n\nCandidates:\n${list}\n\nReturn up to ${topK}.` },
      ],
    });
    const content = res.choices[0]?.message?.content ?? '{}';
    const parsed = JSON.parse(content) as { results?: { code: string; relevance?: number }[] };
    const byCode = new Map(candidates.map((c) => [c.code, c]));
    const ordered: Icd10SearchResult[] = [];
    for (const item of parsed.results ?? []) {
      const cand = byCode.get(item.code);
      if (cand) {
        ordered.push({
          code: cand.code,
          description: cand.description,
          score: typeof item.relevance === 'number' ? item.relevance : cand.score,
        });
      }
    }
    if (ordered.length > 0) return ordered.slice(0, topK);
  } catch (err) {
    logger.warn({ err }, 'icd10 rerank failed; falling back to vector recall');
  }
  return candidates.slice(0, topK).map((c) => ({ code: c.code, description: c.description, score: c.score }));
}

/** Full hybrid retrieval: recall + optional rerank. */
export async function retrieveIcd10(
  query: string,
  opts: { topK?: number; rerank?: boolean } = {},
): Promise<Icd10SearchResult[]> {
  const topK = opts.topK ?? 8;
  const candidates = await recallIcd10(query, 20);
  if (candidates.length === 0) return [];
  if (opts.rerank === false) {
    return candidates.slice(0, topK).map((c) => ({ code: c.code, description: c.description, score: c.score }));
  }
  return rerank(query, candidates, topK);
}
