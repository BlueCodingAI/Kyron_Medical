-- ============================================================================
-- 0001_pgvector.sql — the pgvector index, owned by hand.
-- Kept separate from the relational DDL because drizzle-kit strips the operator
-- class from HNSW/IVFFlat index DDL (drizzle-orm issue #5792), so we never let
-- the ORM generate this. HNSW (not IVFFlat) because it needs no training step,
-- gives better recall/latency, and handles incremental inserts — IVFFlat's only
-- wins (build speed/memory on huge static sets) are irrelevant at ~346 rows.
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_icd10_embedding_cosine
  ON icd10_codes USING hnsw (embedding vector_cosine_ops);
