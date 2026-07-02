import 'dotenv/config';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import { Pool, type PoolClient } from 'pg';
import OpenAI from 'openai';
import { getProxyAgent } from '../ai/proxyAgent.js';

// Idempotent seed: hard-coded demo accounts, demo templates, the ~346 ICD-10
// codes (with cached embeddings so reseeding needs no OpenAI key), and one
// returning patient with a prior note so context-injection is demoable.

const here = dirname(fileURLToPath(import.meta.url));
const codesPath = join(here, 'seed-data', 'icd10-codes.json');
const embeddingsCachePath = join(here, 'seed-data', 'icd10-embeddings.json');

interface Icd10Row {
  code: string;
  description: string;
  category: string;
}

const ADMIN = { email: 'admin@kyronmedical.com', fullName: 'Avery Admin', role: 'admin' as const };
const PROVIDERS = [
  { email: 'dr.chen@kyronmedical.com', fullName: 'Dr. Maya Chen', role: 'provider' as const },
  { email: 'dr.okafor@kyronmedical.com', fullName: 'Dr. Daniel Okafor', role: 'provider' as const },
  { email: 'dr.silva@kyronmedical.com', fullName: 'Dr. Elena Silva', role: 'provider' as const },
];

function makePool(): Pool {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required to seed');
  return new Pool({
    connectionString: url,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    max: 2,
  });
}

function vectorLiteral(values: number[]): string {
  return `[${values.join(',')}]`;
}

async function loadOrGenerateEmbeddings(codes: Icd10Row[]): Promise<Record<string, number[]>> {
  let cache: Record<string, number[]> = {};
  if (existsSync(embeddingsCachePath)) {
    cache = JSON.parse(readFileSync(embeddingsCachePath, 'utf8')) as Record<string, number[]>;
  }
  const missing = codes.filter((c) => !cache[c.code]);
  if (missing.length === 0) {
    console.log(`[seed] using cached embeddings for ${codes.length} codes`);
    return cache;
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || apiKey.startsWith('sk-REPLACE')) {
    throw new Error(
      `Embeddings cache is missing ${missing.length} entries and OPENAI_API_KEY is not set. ` +
        `Set a real key to generate embeddings (they will be cached for future seeds).`,
    );
  }
  const model = process.env.OPENAI_MODEL_EMBEDDING ?? 'text-embedding-3-small';
  const dims = Number.parseInt(process.env.OPENAI_EMBEDDING_DIMENSIONS ?? '1536', 10);
  const sendDims = process.env.OPENAI_SEND_EMBEDDING_DIMENSIONS !== 'false';
  const agent = getProxyAgent();
  const client = new OpenAI({
    apiKey,
    baseURL: process.env.OPENAI_BASE_URL || undefined,
    ...(agent ? { httpAgent: agent } : {}),
  });

  console.log(`[seed] generating ${missing.length} embeddings via ${model}...`);
  const batchSize = 96;
  for (let i = 0; i < missing.length; i += batchSize) {
    const batch = missing.slice(i, i + batchSize);
    const res = await client.embeddings.create({
      model,
      input: batch.map((c) => `${c.code} ${c.description}`),
      ...(sendDims ? { dimensions: dims } : {}),
    });
    res.data.forEach((d, idx) => {
      cache[batch[idx]!.code] = d.embedding;
    });
    console.log(`[seed]   embedded ${Math.min(i + batchSize, missing.length)}/${missing.length}`);
  }
  writeFileSync(embeddingsCachePath, JSON.stringify(cache));
  console.log(`[seed] cached embeddings -> ${embeddingsCachePath}`);
  return cache;
}

async function seedUsers(client: PoolClient): Promise<Map<string, string>> {
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Admin!Demo123';
  const providerPassword = process.env.SEED_PROVIDER_PASSWORD ?? 'Provider!Demo123';
  const ids = new Map<string, string>();

  for (const u of [ADMIN, ...PROVIDERS]) {
    const password = u.role === 'admin' ? adminPassword : providerPassword;
    const hash = await argon2.hash(password, { type: argon2.argon2id });
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, full_name, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name
       RETURNING id`,
      [u.email, hash, u.fullName, u.role],
    );
    ids.set(u.email, rows[0]!.id);
  }
  console.log(`[seed] users: 1 admin + ${PROVIDERS.length} providers`);
  return ids;
}

const DEMO_TEMPLATES = [
  {
    name: 'New Patient Evaluation',
    encounterType: 'new_patient',
    promptBody:
      'This is a NEW PATIENT comprehensive evaluation. Capture a thorough history of present illness, ' +
      'full past medical/surgical/family/social history, complete review of systems, and a comprehensive ' +
      'physical exam in the Objective section. The Assessment should establish a problem list with reasoning. ' +
      'The Plan should be comprehensive and include preventive care and follow-up scheduling.',
  },
  {
    name: 'Orthopedic Follow-up',
    encounterType: 'ortho_followup',
    promptBody:
      'This is an ORTHOPEDIC FOLLOW-UP. Emphasize the injury/surgical timeline, interval change since last ' +
      'visit, range of motion, weight-bearing/functional status, and prior imaging. The Objective section must ' +
      'include a focused musculoskeletal exam (inspection, palpation, ROM, special tests, neurovascular status). ' +
      'The Plan should address rehab/PT progression, activity restrictions, and imaging if indicated.',
  },
  {
    name: 'Urgent Care Visit',
    encounterType: 'urgent_care',
    promptBody:
      'This is an URGENT CARE visit. Be concise and focused on the acute complaint. Prioritize ruling out ' +
      'emergent conditions and documenting red-flag negatives. The Plan should give clear return-precautions, ' +
      'symptomatic treatment, and explicit criteria for ED referral or escalation.',
  },
];

async function seedTemplates(client: PoolClient, adminId: string): Promise<void> {
  for (const t of DEMO_TEMPLATES) {
    const existing = await client.query<{ id: string }>(
      'SELECT id FROM templates WHERE name = $1 AND deleted_at IS NULL',
      [t.name],
    );
    if (existing.rows.length > 0) continue;

    const tmpl = await client.query<{ id: string }>(
      `INSERT INTO templates (name, encounter_type, created_by) VALUES ($1, $2, $3) RETURNING id`,
      [t.name, t.encounterType, adminId],
    );
    const templateId = tmpl.rows[0]!.id;
    const ver = await client.query<{ id: string }>(
      `INSERT INTO template_versions (template_id, version_number, prompt_body, created_by)
       VALUES ($1, 1, $2, $3) RETURNING id`,
      [templateId, t.promptBody, adminId],
    );
    await client.query('UPDATE templates SET current_version_id = $1 WHERE id = $2', [
      ver.rows[0]!.id,
      templateId,
    ]);
  }
  console.log(`[seed] templates: ${DEMO_TEMPLATES.length}`);
}

async function seedIcd10(
  client: PoolClient,
  codes: Icd10Row[],
  embeddings: Record<string, number[]>,
): Promise<void> {
  for (const c of codes) {
    const emb = embeddings[c.code];
    if (!emb) throw new Error(`Missing embedding for ${c.code}`);
    await client.query(
      `INSERT INTO icd10_codes (code, description, category, embedding)
       VALUES ($1, $2, $3, $4::vector)
       ON CONFLICT (code) DO UPDATE
         SET description = EXCLUDED.description,
             category = EXCLUDED.category,
             embedding = EXCLUDED.embedding`,
      [c.code, c.description, c.category, vectorLiteral(emb)],
    );
  }
  console.log(`[seed] icd10_codes: ${codes.length}`);
}

const DEMO_PATIENT = { firstName: 'Jordan', lastName: 'Reyes', dob: '1979-04-12' };

async function seedDemoReturningPatient(client: PoolClient, providerId: string): Promise<void> {
  const match = await client.query(
    'SELECT id FROM patients WHERE lower(first_name) = lower($1) AND lower(last_name) = lower($2) AND dob = $3',
    [DEMO_PATIENT.firstName, DEMO_PATIENT.lastName, DEMO_PATIENT.dob],
  );
  if (match.rows.length > 0) return; // already seeded

  const patient = await client.query<{ id: string }>(
    'INSERT INTO patients (first_name, last_name, dob) VALUES ($1, $2, $3) RETURNING id',
    [DEMO_PATIENT.firstName, DEMO_PATIENT.lastName, DEMO_PATIENT.dob],
  );
  const patientId = patient.rows[0]!.id;

  const encounter = await client.query<{ id: string }>(
    `INSERT INTO encounters (patient_id, provider_id, status, transcript, chief_summary)
     VALUES ($1, $2, 'finalized', $3, $4) RETURNING id`,
    [
      patientId,
      providerId,
      'Patient seen 3 months ago for routine management of type 2 diabetes and hypertension. ' +
        'Reported good adherence to metformin and lisinopril. A1c 7.8%. BP 138/86.',
      'T2DM and HTN management',
    ],
  );
  const encounterId = encounter.rows[0]!.id;

  const note = await client.query<{ id: string }>(
    `INSERT INTO note_versions
       (encounter_id, version_number, subjective, objective, assessment, plan, is_ai_generated, model_name, saved_by)
     VALUES ($1, 1, $2, $3, $4, $5, true, 'seed', $6) RETURNING id`,
    [
      encounterId,
      '54-year-old patient with type 2 diabetes mellitus and essential hypertension presenting for routine ' +
        'follow-up. Reports good medication adherence (metformin 1000mg BID, lisinopril 10mg daily). No ' +
        'polyuria, polydipsia, chest pain, or visual changes.',
      'BP 138/86, HR 74, BMI 29.4. Heart RRR, lungs clear, no peripheral edema. Feet: intact monofilament ' +
        'sensation bilaterally, no ulcers.',
      'Type 2 diabetes mellitus, currently above A1c goal (7.8%). Essential hypertension, suboptimally ' +
        'controlled.',
      'Continue metformin; reinforce diet/exercise. Increase lisinopril to 20mg daily for BP. Recheck A1c ' +
        'and BMP in 3 months. Annual diabetic eye exam ordered.',
      providerId,
    ],
  );
  const noteId = note.rows[0]!.id;

  await client.query('UPDATE encounters SET current_version_id = $1 WHERE id = $2', [
    noteId,
    encounterId,
  ]);

  for (const [pos, code, desc] of [
    [0, 'E11.9', 'Type 2 diabetes mellitus without complications'],
    [1, 'I10', 'Essential (primary) hypertension'],
  ] as const) {
    await client.query(
      `INSERT INTO note_version_icd10_codes (note_version_id, icd10_code, description_snapshot, position)
       VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [noteId, code, desc, pos],
    );
  }
  console.log('[seed] demo returning patient: Jordan Reyes (1979-04-12) with one prior note');
}

/** Run a function inside a transaction, committing on success and rolling back on error. */
async function withTx<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function run(): Promise<void> {
  const pool = makePool();

  // --- Phase 1: accounts + templates (no external deps) — committed FIRST so a
  // later embedding failure can never leave you unable to log in. ---
  const userIds = await withTx(pool, async (client) => {
    const ids = await seedUsers(client);
    await seedTemplates(client, ids.get(ADMIN.email)!);
    return ids;
  });

  // --- Phase 2: ICD-10 corpus + demo patient (needs embeddings) — BEST-EFFORT.
  // If the embedding provider is unreachable (e.g. OpenAI geo-block, no key),
  // we skip this and still leave a usable, login-able database. ---
  try {
    const codes = JSON.parse(readFileSync(codesPath, 'utf8')) as Icd10Row[];
    const embeddings = await loadOrGenerateEmbeddings(codes);
    await withTx(pool, async (client) => {
      await seedIcd10(client, codes, embeddings);
      await seedDemoReturningPatient(client, userIds.get(PROVIDERS[0]!.email)!);
    });
  } catch (err) {
    console.warn(
      `\n[seed] WARNING: skipped ICD-10 corpus + demo patient — embeddings unavailable ` +
        `(${err instanceof Error ? err.message : String(err)}).`,
    );
    console.warn(
      '[seed] Accounts and templates ARE seeded, so you can log in now. Configure a reachable ' +
        'provider (OPENAI_BASE_URL / OPENAI_API_KEY) and re-run `pnpm db:seed` to add ICD-10 ' +
        'search + demo data.',
    );
  } finally {
    await pool.end();
  }

  console.log('\n[seed] done. Demo logins:');
  console.log(`  Admin    -> ${ADMIN.email} / ${process.env.SEED_ADMIN_PASSWORD ?? 'Admin!Demo123'}`);
  for (const p of PROVIDERS) {
    console.log(
      `  Provider -> ${p.email} / ${process.env.SEED_PROVIDER_PASSWORD ?? 'Provider!Demo123'}`,
    );
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
