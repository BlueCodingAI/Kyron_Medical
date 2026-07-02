import { and, desc, eq, ne, sql } from 'drizzle-orm';
import type { PatientInput } from '@scribe/shared';
import { getDb } from '../db/pool.js';
import { encounters, noteVersions, noteVersionIcd10Codes, patients } from '../db/schema.js';

export interface PriorEncounter {
  encounterId: string;
  date: string;
  assessment: string;
  plan: string;
  diagnoses: { code: string; description: string }[];
}

/** Find a patient by the case-insensitive (first, last, dob) match key. */
export async function matchPatient(input: PatientInput) {
  const [row] = await getDb()
    .select()
    .from(patients)
    .where(
      and(
        sql`lower(${patients.firstName}) = lower(${input.firstName})`,
        sql`lower(${patients.lastName}) = lower(${input.lastName})`,
        eq(patients.dob, input.dob),
      ),
    );
  return row ?? null;
}

/** Find-or-create a patient, returning its id (idempotent on the match key). */
export async function upsertPatient(input: PatientInput): Promise<string> {
  const existing = await matchPatient(input);
  if (existing) return existing.id;
  const [created] = await getDb()
    .insert(patients)
    .values({ firstName: input.firstName, lastName: input.lastName, dob: input.dob })
    .returning({ id: patients.id });
  return created!.id;
}

/** Count the patient's encounters that already have a saved note version. */
export async function countPriorSavedEncounters(
  patientId: string,
  excludeEncounterId?: string,
): Promise<number> {
  const conditions = [
    eq(encounters.patientId, patientId),
    sql`${encounters.currentVersionId} IS NOT NULL`,
  ];
  if (excludeEncounterId) conditions.push(ne(encounters.id, excludeEncounterId));
  const [row] = await getDb()
    .select({ count: sql<number>`count(*)::int` })
    .from(encounters)
    .where(and(...conditions));
  return row?.count ?? 0;
}

/**
 * Retrieve a compact, structured prior history for a patient — the data the
 * `get_patient_history` tool returns to the model during generation. Returns the
 * latest saved note per prior encounter (most recent first), with diagnoses.
 */
export async function getPatientHistory(
  patientId: string,
  opts: { excludeEncounterId?: string; limit?: number } = {},
): Promise<PriorEncounter[]> {
  const db = getDb();
  const limit = opts.limit ?? 5;

  // Latest version row per encounter for this patient (excluding the current one).
  const rows = await db
    .select({
      encounterId: encounters.id,
      createdAt: noteVersions.createdAt,
      assessment: noteVersions.assessment,
      plan: noteVersions.plan,
      noteVersionId: noteVersions.id,
    })
    .from(encounters)
    .innerJoin(noteVersions, eq(noteVersions.id, encounters.currentVersionId))
    .where(
      and(
        eq(encounters.patientId, patientId),
        opts.excludeEncounterId ? ne(encounters.id, opts.excludeEncounterId) : sql`true`,
      ),
    )
    .orderBy(desc(noteVersions.createdAt))
    .limit(limit);

  if (rows.length === 0) return [];

  // Attach diagnoses for each note version.
  const result: PriorEncounter[] = [];
  for (const r of rows) {
    const dx = await db
      .select({
        code: noteVersionIcd10Codes.icd10Code,
        description: noteVersionIcd10Codes.descriptionSnapshot,
      })
      .from(noteVersionIcd10Codes)
      .where(eq(noteVersionIcd10Codes.noteVersionId, r.noteVersionId));
    result.push({
      encounterId: r.encounterId,
      date: r.createdAt.toISOString().slice(0, 10),
      assessment: r.assessment,
      plan: r.plan,
      diagnoses: dx.map((d) => ({ code: d.code, description: d.description ?? '' })),
    });
  }
  return result;
}
