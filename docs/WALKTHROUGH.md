# Architecture Walkthrough

This document is the companion to the code-review video: every significant decision and how each requirement is met.

## 1. Topology

```
Internet ──HTTPS──> nginx (:443/:80, TLS, SSE-tuned)
                      ├─ location /      -> Next.js  127.0.0.1:3000
                      └─ location /api/  -> Express  127.0.0.1:4000 ──> RDS Postgres (private)
                                                                    └─> OpenAI API
Secrets Manager (db / openai / jwt) read once at boot via EC2 instance role (IMDSv2)
```

- **Two processes, one box, nginx in front.** The app processes bind `127.0.0.1` only and appear in **no security group** — they're reachable solely through nginx (requirement: not directly exposed on 80/443).
- **Same-origin everywhere.** nginx serves the app at `/` and the API at `/api`, so auth cookies are first-party (`SameSite=Lax`). Locally, Next.js dev rewrites `/api` to the backend to reproduce this.

## 2. AI layer (OpenAI)

**Model roles** (config-driven in `apps/api/src/ai/openai.ts` + env, never hard-coded):

| Task | Default model | Why |
|---|---|---|
| SOAP generation (streamed, with tools) | `gpt-4o` | The one reasoning task that streams to the user; strong clinical synthesis + native tool calling + fast token streaming. |
| Content validation + red-flag scan | `gpt-4o-mini` | Cheap/fast guardrails that gate the expensive call. |
| ICD-10 rerank | `gpt-4o-mini` | Light judgment over ~20 candidates. |
| Embeddings | `text-embedding-3-small` (1536-d) | Tiny corpus; recall is what matters; cheapest. |

> Model IDs are read from config so they can be swapped (newer GPT family, or another provider) without code changes — defend this as future-proofing.

**Generation pipeline** (`apps/api/src/routes/generate.ts` + `ai/orchestrator.ts`), streamed over SSE:

1. AuthZ + load the draft transcript.
2. Resolve patient → `hasPriorNotes`.
3. **Fresh template read** (no cache) → admin edits take effect on the next generation.
4. **Guardrails in parallel:** content validator + red-flag scan. Non-clinical input → graceful `rejected` event, **no hallucinated note**.
5. Build the system prompt (template + provider style + patient-context hint + ICD-10 grounding rule + delimited output contract).
6. **Stream from OpenAI with tools** `[get_patient_history, search_icd10]`.
7. **Tool loop:** on a tool call we run it against the pooled DB and continue. `get_patient_history` is the *required backend tool call* that injects prior diagnoses/treatments — so the model **demonstrably differs** for returning vs first-time patients (and the "Retrieving patient history…" status only fires for returning ones).
8. **Section streaming:** the model emits `<<SECTION:…>>`-delimited prose; a server-side state machine (`ai/streamParser.ts`, unit-tested) strips the markers, emits `section`/`token` events, and accumulates structured text. ICD-10 codes come from `search_icd10` results (structured `icd10` events) — **never parsed from prose**, so every saved code is grounded in the real corpus and cannot be hallucinated.
9. Persist the assembled note to the **draft** (not a version).

**SSE event contract** (shared zod types in `packages/shared/src/sse.ts`): `status`, `redflag`, `section`, `token`, `icd10`, `rejected`, `error`, `done`. Backend sets `X-Accel-Buffering: no` + 15s heartbeat; client disconnect aborts the OpenAI call. The frontend (`lib/useGeneration.ts`) maps each event to progressive UI — section headers open, tokens stream in, ICD-10 chips pop in as they're grounded.

## 3. ICD-10 hybrid search

One shared module (`ai/icd10Retrieval.ts`) used by **both** the standalone widget (`GET /api/icd10/search`) and the in-generation `search_icd10` tool:

1. Embed the query (`text-embedding-3-small`).
2. **pgvector cosine recall**: `ORDER BY embedding <=> $1 LIMIT 20` (HNSW index).
3. **LLM rerank** to top-k for clinical specificity (falls back to recall order on failure — search never hard-fails).

## 4. Auth (explain every layer)

- **Access token:** short-lived (15 min) signed JWT (`HS256`), carried in the `Authorization` header, held only in memory on the client.
- **Refresh token:** opaque 32-byte random, stored as a **SHA-256 hash** in `sessions` (a DB leak yields no usable tokens), delivered as an httpOnly cookie. Rotated on every refresh; reuse of a rotated token revokes the whole chain (theft detection).
- **Per-request middleware** (`auth/middleware.ts`) verifies the JWT **and** re-checks live state: the user still exists, `is_active` is true, and the originating session is not revoked — so **deactivation and logout take effect immediately**, even within the access-token window. These lookups are cheap because of connection pooling.
- **Authorization:** providers can only touch their own encounters (`assertEncounterAccess`); admin routes are gated by `requireRole('admin')`.

## 5. Persistence & versioning

- **Connection pooling:** a single process-wide `pg.Pool` (`max: 10`) built once at boot (`db/pool.ts`) — never a connection per request.
- **Versioning:** saving runs in one transaction with `SELECT … FOR UPDATE` on the encounter to assign the next `version_number` race-free, inserts the immutable `note_versions` row + ICD-10 join rows, repoints `current_version_id`, and writes an audit log. Prior versions are never mutated.
- **Session persistence:** the draft (transcript, template, partially-edited note) autosaves (debounced) to `drafts` and restores from the DB on load — so refresh/close/reopen and **a different browser/device** all resume exactly where you left off.

## 6. Realtime (admin → provider)

`GET /api/events` is a persistent SSE channel (fetch-stream with Bearer auth). It's backed by **Postgres LISTEN/NOTIFY** so it works across multiple app processes without Redis. Admin actions publish:
- `template_updated` → the provider's open workspace toasts and refetches; because generation always reads the template fresh, the next run uses the new content **without a refresh**.
- `account_deactivated` → the workspace locks behind an overlay (draft preserved), and the session is revoked server-side.

## 7. Non-happy paths (3 implemented)

1. **Empty / non-clinical transcript** — the validator declines and the UI shows a graceful "No note generated" card instead of a hallucination.
2. **Session expired during save** — the editor keeps the unsaved note and the draft is already persisted server-side; the save surfaces a "your draft is saved, sign in again" message with **no data loss**.
3. **Admin deactivates a provider mid-draft** — pushed over the events channel; the workspace locks, the draft is preserved in RDS, and the provider is routed to re-authenticate. Reactivation restores access.

## 8. Pioneer features

1. **Version diff view** — per-section word-level diff (jsdiff) between any two versions, including ICD-10 codes added/removed.
2. **Clinical red-flag detection** — pre-generation scan surfaced as a severity-colored banner.
3. **Provider writing-style learning** — a style profile derived from a provider's saved notes (rebuilt out-of-band after each save) is injected into the prompt, so the same transcript reads differently per provider.
4. **Bulk patient PDF export** — `pdfkit` aggregates all of a patient's encounters/versions into one structured PDF.

## 9. Infrastructure rigor (see `infra/`)

- HTTPS via Let's Encrypt/certbot (valid cert, not self-signed).
- RDS **not publicly accessible**: private subnets with no IGW route + SG that admits 5432 only from the EC2 SG + `publicly_accessible=false` (three independent controls).
- All secrets in Secrets Manager; TF creates empty secret containers with `ignore_changes` so values never enter state/repo; the app reads them via the instance role.
- nginx tuned for SSE (`proxy_buffering off`, `gzip off`, HTTP/1.1, long read timeout).
- Full runbook incl. how to **demonstrate** RDS isolation in the review (`infra/RUNBOOK.md`).
