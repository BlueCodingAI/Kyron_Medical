# Kyron Medical — AI Clinical Scribe Platform

A provider-facing AI clinical documentation platform. A physician pastes a raw encounter transcript (or types freeform observations) and the AI **streams back a structured SOAP note** — Subjective, Objective, Assessment, Plan — with **ICD-10 codes grounded in a real corpus**, aware of the patient's prior history, versioned and auditable.

> Built for the AI Clinical Scribe technical challenge. See [`docs/WALKTHROUGH.md`](docs/WALKTHROUGH.md) for the full architecture rationale and [`docs/ERD.md`](docs/ERD.md) for the schema.

## Highlights

- **Real-time streaming generation** over SSE — the note renders progressively, section by section, never a spinner-then-dump.
- **Patient-history injection via a backend tool call** during generation (not prompt-stuffing) — the AI demonstrably behaves differently for returning vs. first-time patients.
- **Grounded ICD-10 coding** — pgvector recall + LLM rerank; codes come from a `search_icd10` tool over an embedded corpus, so they can't be hallucinated. Plus a standalone ICD-10 search widget.
- **Append-only versioning + audit trail** in RDS — every save is an immutable version with who/when; full history with a **diff view**.
- **Admin dashboard** — all encounters (filter by provider + date), provider roster (add/deactivate), and a **live-updating template library** (admin edits propagate to open workspaces over SSE without a refresh).
- **Session persistence** — in-progress drafts autosave to the DB and restore across browsers/devices.
- **Two distinct roles** (Provider / Admin) with JWT access + revocable DB-backed refresh sessions.
- **Pioneer features:** version diff, clinical red-flag detection, provider writing-style learning, bulk patient PDF export.
- **Polished, modern UX:** light/dark theme with system detection, a ⌘K command palette (keyboard-driven navigation + global search), an admin **analytics dashboard** with self-contained SVG charts (encounter trends, top ICD-10 codes, per-provider activity, red-flag breakdown) and a live activity feed, and a per-patient **visit timeline**. Built to a clean, dense, high-trust clinical aesthetic — not consumer-bubbly.
- **Production infrastructure as code** — Terraform for a VPC-isolated RDS, EC2 + nginx + Let's Encrypt, Secrets Manager, least-privilege IAM, connection pooling.

## Stack

| Layer | Choice |
|---|---|
| Frontend | Next.js 15 (App Router, TypeScript), Tailwind, Radix, TanStack Query |
| Backend | Node.js + Express (TypeScript), Drizzle ORM over `pg.Pool` |
| Database | PostgreSQL 16 + `pgvector` (AWS RDS) |
| AI | OpenAI (`gpt-4o` generation, `gpt-4o-mini` guardrails/rerank, `text-embedding-3-small`) — model IDs are config-driven |
| Infra | AWS EC2 + nginx + RDS + Secrets Manager, Terraform IaC |

## Repository layout

```
apps/
  web/      Next.js frontend (login, provider workspace, admin dashboard)
  api/      Express backend (auth, encounters, AI generation, ICD-10, admin, realtime)
            src/db (schema, migrations, seed), src/ai (orchestrator, tools, retrieval)
packages/
  shared/   Zod contracts + types shared by web & api (SSE events, DTOs, enums)
infra/      Terraform + nginx + systemd + deployment RUNBOOK
docs/       project_description.txt, ERD.md, WALKTHROUGH.md
```

## Local development

**Prerequisites:** Node ≥ 20, pnpm ≥ 9, and PostgreSQL 16 with the `pgvector` extension. The easiest path is Docker:

```bash
docker compose up -d            # Postgres 16 + pgvector on :5432
```

(No Docker? Install Postgres 16 + pgvector natively and point `DATABASE_URL` at it.)

```bash
# 1. Install
pnpm install

# 2. Configure env (never commit real .env files)
cp apps/api/.env.example apps/api/.env       # set a real OPENAI_API_KEY
cp apps/web/.env.example apps/web/.env.local

# 3. Migrate + seed (creates extension, schema, accounts, ~346 ICD-10 codes, demo data)
pnpm db:migrate
pnpm db:seed                                  # first run generates + caches ICD-10 embeddings (needs the OpenAI key)

# 4. Run (web on :3000, api on :4000; Next proxies /api -> api)
pnpm dev
```

Open http://localhost:3000.

### Demo accounts

| Role | Email | Password |
|---|---|---|
| Provider | `dr.chen@kyronmedical.com` | `Provider!Demo123` |
| Provider | `dr.okafor@kyronmedical.com` | `Provider!Demo123` |
| Provider | `dr.silva@kyronmedical.com` | `Provider!Demo123` |
| Admin | `admin@kyronmedical.com` | `Admin!Demo123` |

(Passwords come from `SEED_*` env vars — change them for any real deployment.) The seed also creates a **returning patient, "Jordan Reyes" (DOB 1979-04-12)**, with a prior note so you can demo history injection immediately.

## Scripts

```bash
pnpm dev            # run web + api
pnpm build          # build shared, api, web
pnpm typecheck      # typecheck all packages
pnpm lint           # lint all packages
pnpm db:migrate     # apply SQL migrations  (--reset to drop & recreate)
pnpm db:seed        # seed accounts, templates, ICD-10 corpus, demo data
```

Backend unit tests (e.g. the streaming section parser):

```bash
cd apps/api && node --import tsx --test src/ai/streamParser.test.ts
```

## Deployment (AWS)

Everything required is in [`infra/`](infra/): Terraform for the VPC/RDS/EC2/Secrets Manager/IAM, the nginx config, systemd units, and a step-by-step [`infra/RUNBOOK.md`](infra/RUNBOOK.md) — including how to **demonstrate** that RDS is private and the app is reachable only through nginx. You run it with your own AWS account and domain.

## Try the core flow

1. Sign in as a provider → **New encounter** → enter a patient (try the returning patient **Jordan Reyes / 1979-04-12**).
2. Paste a transcript, pick a template, **Generate** — watch the SOAP note stream in with grounded ICD-10 codes; for the returning patient the status shows "Retrieving patient history…".
3. Edit inline, add codes via the ICD-10 widget, **Save** → open **History** to see the version and diff.
4. Sign in as **admin** → edit a template while a provider has it open (live toast), deactivate a provider (their workspace locks), filter encounters, export a patient PDF.
5. Edge cases: paste gibberish (graceful rejection); the version history and audit log show the full trail.

## Notes

- Model IDs are read from config (`OPENAI_MODEL_*`); confirm them against your account's available models before deploying.
- ICD-10 embeddings are cached to `apps/api/src/db/seed-data/icd10-embeddings.json` on first seed so subsequent seeds need no OpenAI key.
