-- ============================================================================
-- 0002_encounter_archive.sql — soft-delete for encounters.
-- Clinical records are never hard-deleted (append-only audit trail); "removing"
-- an encounter sets archived_at, hiding it from active lists while preserving
-- the row, its note versions, and the audit history.
-- ============================================================================

ALTER TABLE encounters ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- Fast filtering of active (non-archived) encounters.
CREATE INDEX IF NOT EXISTS idx_encounters_active
  ON encounters (provider_id, created_at DESC) WHERE archived_at IS NULL;
