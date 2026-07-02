-- ============================================================================
-- 0000_init.sql — relational schema for the AI Clinical Scribe Platform.
-- Hand-written (not drizzle-kit generated) so the pgvector extension/column and
-- every index/constraint is explicit and walkthrough-defensible.
-- ============================================================================

-- --- Extensions --------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS citext;     -- case-insensitive email
CREATE EXTENSION IF NOT EXISTS vector;     -- pgvector (RDS PG16: no preload needed)

-- --- Enums -------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('provider', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE encounter_status AS ENUM ('draft', 'finalized');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE red_flag_severity AS ENUM ('info', 'warning', 'critical');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- --- users -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           citext NOT NULL,
  password_hash   text NOT NULL,
  full_name       text NOT NULL,
  role            user_role NOT NULL,
  is_active       boolean NOT NULL DEFAULT true,
  deactivated_at  timestamptz,
  deactivated_by  uuid REFERENCES users (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_email ON users (email);

-- --- sessions (revocable refresh sessions) -----------------------------------
CREATE TABLE IF NOT EXISTS sessions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  refresh_token_hash  text NOT NULL,
  issued_at           timestamptz NOT NULL DEFAULT now(),
  expires_at          timestamptz NOT NULL,
  revoked_at          timestamptz,
  revoked_reason      text,
  replaced_by         uuid REFERENCES sessions (id),
  user_agent          text,
  ip_address          inet
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_sessions_token ON sessions (refresh_token_hash);
-- Partial index powers "active sessions for a user" + bulk revoke on deactivation.
CREATE INDEX IF NOT EXISTS idx_sessions_user_active
  ON sessions (user_id) WHERE revoked_at IS NULL;

-- --- patients ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS patients (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name  text NOT NULL,
  last_name   text NOT NULL,
  dob         date NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- The "matched by first, last, DOB" rule — case-insensitive, DB-enforced.
CREATE UNIQUE INDEX IF NOT EXISTS ux_patient_match
  ON patients (lower(first_name), lower(last_name), dob);

-- --- templates + template_versions -------------------------------------------
CREATE TABLE IF NOT EXISTS templates (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                text NOT NULL,
  encounter_type      text,
  current_version_id  uuid,  -- FK added after template_versions exists (circular)
  created_by          uuid NOT NULL REFERENCES users (id),
  is_active           boolean NOT NULL DEFAULT true,
  deleted_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_templates_created_by ON templates (created_by);

CREATE TABLE IF NOT EXISTS template_versions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id     uuid NOT NULL REFERENCES templates (id) ON DELETE CASCADE,
  version_number  integer NOT NULL CHECK (version_number >= 1),
  prompt_body     text NOT NULL,
  created_by      uuid NOT NULL REFERENCES users (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ux_template_ver UNIQUE (template_id, version_number)
);

DO $$ BEGIN
  ALTER TABLE templates
    ADD CONSTRAINT fk_templates_current_version
    FOREIGN KEY (current_version_id) REFERENCES template_versions (id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- --- encounters --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS encounters (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id          uuid NOT NULL REFERENCES patients (id),
  provider_id         uuid NOT NULL REFERENCES users (id),
  template_id         uuid REFERENCES templates (id),
  status              encounter_status NOT NULL DEFAULT 'draft',
  transcript          text,
  chief_summary       text,
  current_version_id  uuid,  -- FK added after note_versions exists (circular)
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_encounters_provider_created
  ON encounters (provider_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_encounters_created ON encounters (created_at);
CREATE INDEX IF NOT EXISTS idx_encounters_patient ON encounters (patient_id);
CREATE INDEX IF NOT EXISTS idx_encounters_template ON encounters (template_id);

-- --- note_versions (immutable SOAP history) ----------------------------------
CREATE TABLE IF NOT EXISTS note_versions (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id         uuid NOT NULL REFERENCES encounters (id) ON DELETE CASCADE,
  version_number       integer NOT NULL CHECK (version_number >= 1),
  subjective           text NOT NULL DEFAULT '',
  objective            text NOT NULL DEFAULT '',
  assessment           text NOT NULL DEFAULT '',
  plan                 text NOT NULL DEFAULT '',
  is_ai_generated      boolean NOT NULL DEFAULT false,
  template_id          uuid REFERENCES templates (id),
  template_version_id  uuid REFERENCES template_versions (id),
  model_name           text,
  saved_by             uuid NOT NULL REFERENCES users (id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ux_note_versions_enc_ver UNIQUE (encounter_id, version_number)
);
CREATE INDEX IF NOT EXISTS idx_note_versions_saved_by ON note_versions (saved_by);

DO $$ BEGIN
  ALTER TABLE encounters
    ADD CONSTRAINT fk_encounters_current_version
    FOREIGN KEY (current_version_id) REFERENCES note_versions (id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- --- icd10_codes (vector-search corpus) --------------------------------------
CREATE TABLE IF NOT EXISTS icd10_codes (
  code         text PRIMARY KEY,
  description  text NOT NULL,
  category     text,
  embedding    vector(1536) NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
-- HNSW cosine index is created in 0001_pgvector.sql.

-- --- note_version_icd10_codes (join) -----------------------------------------
CREATE TABLE IF NOT EXISTS note_version_icd10_codes (
  note_version_id      uuid NOT NULL REFERENCES note_versions (id) ON DELETE CASCADE,
  icd10_code           text NOT NULL REFERENCES icd10_codes (code),
  description_snapshot  text,
  position             integer,
  PRIMARY KEY (note_version_id, icd10_code)
);
CREATE INDEX IF NOT EXISTS idx_nv_icd_code ON note_version_icd10_codes (icd10_code);

-- --- drafts (session persistence) --------------------------------------------
CREATE TABLE IF NOT EXISTS drafts (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id         uuid NOT NULL REFERENCES encounters (id) ON DELETE CASCADE,
  patient_first_name   text,
  patient_last_name    text,
  patient_dob          date,
  transcript_buffer    text,
  selected_template_id uuid REFERENCES templates (id),
  draft_note           jsonb,
  last_saved_at        timestamptz NOT NULL DEFAULT now(),
  updated_by           uuid NOT NULL REFERENCES users (id),
  CONSTRAINT ux_drafts_encounter UNIQUE (encounter_id)
);

-- --- audit_logs (write-once; target_id intentionally not FK'd) ----------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id     uuid REFERENCES users (id),
  action       text NOT NULL,
  target_type  text,
  target_id    text,
  metadata     jsonb,
  ip_address   inet,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_actor_time ON audit_logs (actor_id, created_at DESC);

-- --- encounter_red_flags (pioneer) -------------------------------------------
CREATE TABLE IF NOT EXISTS encounter_red_flags (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id  uuid NOT NULL REFERENCES encounters (id) ON DELETE CASCADE,
  severity      red_flag_severity NOT NULL,
  category      text,
  message       text NOT NULL,
  source_span   text,
  model_name    text,
  detected_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_redflags_encounter ON encounter_red_flags (encounter_id);

-- --- provider_style_profiles (pioneer) ---------------------------------------
CREATE TABLE IF NOT EXISTS provider_style_profiles (
  provider_id                uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  style_summary              text,
  style_features             jsonb,
  derived_from_version_count integer NOT NULL DEFAULT 0,
  last_rebuilt_at            timestamptz
);

-- --- exports (pioneer) -------------------------------------------------------
CREATE TABLE IF NOT EXISTS exports (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id    uuid NOT NULL REFERENCES patients (id),
  requested_by  uuid NOT NULL REFERENCES users (id),
  status        text NOT NULL DEFAULT 'completed',
  file_uri      text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
