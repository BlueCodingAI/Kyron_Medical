# Entity-Relationship Design

PostgreSQL 16 + `pgvector`. Schema is hand-written SQL (`apps/api/src/db/migrations/`) mirrored by a Drizzle schema (`apps/api/src/db/schema.ts`) used for type-safe queries.

## Design principles

1. **Append-only versioning.** An `encounters` row is the durable workspace; `note_versions` is an immutable, monotonically-numbered log. The "current" note is the highest `version_number`, denormalized to `encounters.current_version_id` for O(1) reads. Prior versions are never updated or deleted.
2. **Drafts are not versions.** A `drafts` row is mutable, server-side, one-per-encounter, restorable cross-device, and cleared/overwritten freely. Keeping it separate protects the integrity of the version log.
3. **Patient identity is a real entity** matched once by `(lower(first), lower(last), dob)`, so returning-patient history is a single indexed FK lookup.
4. **FK-link everything defensible; jsonb only for genuinely document-shaped payloads** (the draft buffer, audit metadata, style features).
5. **Provenance.** Every saved note records *which template version* produced it, *who* saved it, and *when*.

## Cardinalities

```
users(provider|admin) 1──< sessions                 (revocable refresh sessions)
users 1──< encounters (provider_id)                  (a provider owns many encounters)
users 1──< note_versions (saved_by)
users 1──< templates / template_versions (created_by)
users 1──< audit_logs (actor_id)
users 1──1 provider_style_profiles                   (one style profile per provider)

patients 1──< encounters                             (a patient has many visits)
patients 1──< exports

encounters 1──< note_versions                        (immutable version log)
encounters 1──1 drafts                               (one live draft per encounter)
encounters 1──< encounter_red_flags
encounters *──1 templates (template_id chosen)
encounters 0..1──1 note_versions (current_version_id)  (latest-version pointer)

templates 1──< template_versions                     (content history)
templates 0..1──1 template_versions (current_version_id)

note_versions *──1 templates / template_versions     (provenance: exact prompt used)
note_versions 1──< note_version_icd10_codes >──1 icd10_codes   (M:N diagnoses, per version)
```

## Tables

| Table | Purpose / key columns |
|---|---|
| `users` | Providers + admins (`role` enum). Soft deactivation (`is_active`, `deactivated_at/by`) preserves historical authorship. `email` is `citext` (case-insensitive unique). |
| `sessions` | DB-backed refresh sessions. Stores only `refresh_token_hash` (SHA-256). `revoked_at`/`revoked_reason`/`replaced_by` enable revocation + rotation-reuse (theft) detection. Deactivating a provider bulk-revokes here. |
| `patients` | `(lower(first_name), lower(last_name), dob)` unique match key. |
| `templates` | Stable identity + `current_version_id` live pointer; soft `deleted_at`. |
| `template_versions` | Immutable content history; `(template_id, version_number)` unique. An edit inserts a new version and repoints the template. |
| `encounters` | One visit. `provider_id` owner, `patient_id`, chosen `template_id`, `transcript`, `status` (draft\|finalized), `current_version_id`. |
| `note_versions` | Immutable SOAP versions. Four discrete text columns (clean per-section diff), `is_ai_generated`, `model_name`, `template_version_id` (provenance), `saved_by`, `created_at`. `(encounter_id, version_number)` unique. |
| `note_version_icd10_codes` | Join table (assessment ↔ ICD-10) per version; `description_snapshot`, `position`. PK `(note_version_id, icd10_code)`. |
| `icd10_codes` | `code` PK, `description`, `category`, `embedding vector(1536)`. ~346 seeded rows. |
| `drafts` | One mutable draft per encounter (`UNIQUE(encounter_id)`): patient fields, `transcript_buffer`, `selected_template_id`, `draft_note jsonb`. Cross-device restore. |
| `audit_logs` | `bigint` identity. `actor_id`, `action`, polymorphic `target_type`/`target_id` (intentionally **not** FK'd — write-once history must outlive referenced rows), `metadata jsonb`, `ip_address inet`. |
| `encounter_red_flags` | Pioneer: pre-generation red flags per encounter (severity, category, message, source span). |
| `provider_style_profiles` | Pioneer: 1:1 per provider; LLM-derived `style_summary` injected into prompts. |
| `exports` | Pioneer: bulk patient PDF export request log. |

## Indexes (and why)

- `ux_users_email` — login + uniqueness (citext → case-insensitive).
- **`ux_patient_match`** `(lower(first_name), lower(last_name), dob)` — the patient match key + dedupe.
- `idx_encounters_provider_created` `(provider_id, created_at DESC)` — a provider's own list.
- `idx_encounters_created` `(created_at)` — admin date-range filter.
- `idx_encounters_patient` — prior-history retrieval + PDF export aggregation.
- `ux_note_versions_enc_ver` `(encounter_id, version_number)` — integrity + ordered history.
- `idx_sessions_user_active` `(user_id) WHERE revoked_at IS NULL` — active sessions + bulk revoke.
- `ux_sessions_token` — refresh validation.
- **`idx_icd10_embedding_cosine`** HNSW `vector_cosine_ops` — semantic ICD-10 search.
- Plus btree indexes on FK columns (Postgres does not auto-index them).

## Notes for the walkthrough

- **Why HNSW over IVFFlat:** no training step (works on a tiny/empty table), better recall/latency, handles incremental inserts; IVFFlat's only wins are irrelevant at ~346 rows.
- **Why hand-written vector migration:** `drizzle-kit` strips the operator class from HNSW index DDL (drizzle-orm #5792), so the extension + index live in `0001_pgvector.sql`; the ORM owns everything else.
- **At-least-one-ICD-10 rule** is enforced in the application layer at save time (a plain CHECK cannot count join rows); a deferred-constraint trigger was considered and rejected as overkill.
