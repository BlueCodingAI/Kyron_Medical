import { and, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import type { EncounterFilter, EncounterSummary, PatientInput } from '@scribe/shared';
import type { AuthUser } from '../auth/types.js';
import { getDb } from '../db/pool.js';
import { drafts, encounters, noteVersions, patients, templates, users } from '../db/schema.js';
import { forbidden, notFound } from '../lib/errors.js';
import { upsertPatient } from './patients.js';

/** The joined column set backing an EncounterSummary. */
function summarySelection() {
  return {
    id: encounters.id,
    status: encounters.status,
    providerId: encounters.providerId,
    providerName: users.fullName,
    templateId: encounters.templateId,
    templateName: templates.name,
    currentVersionNumber: noteVersions.versionNumber,
    createdAt: encounters.createdAt,
    updatedAt: encounters.updatedAt,
    patientId: patients.id,
    patientFirst: patients.firstName,
    patientLast: patients.lastName,
    patientDob: patients.dob,
    priorEncounterCount: sql<number>`(
      select count(*) from encounters e2
      where e2.patient_id = ${patients.id} and e2.current_version_id is not null
    )::int`,
  };
}

type SummaryRow = {
  id: string;
  status: 'draft' | 'finalized';
  providerId: string;
  providerName: string;
  templateId: string | null;
  templateName: string | null;
  currentVersionNumber: number | null;
  createdAt: Date;
  updatedAt: Date;
  patientId: string;
  patientFirst: string;
  patientLast: string;
  patientDob: string;
  priorEncounterCount: number;
};

function toSummary(r: SummaryRow): EncounterSummary {
  return {
    id: r.id,
    status: r.status,
    providerId: r.providerId,
    providerName: r.providerName,
    templateId: r.templateId,
    templateName: r.templateName,
    currentVersionNumber: r.currentVersionNumber,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    patient: {
      id: r.patientId,
      firstName: r.patientFirst,
      lastName: r.patientLast,
      dob: r.patientDob,
      priorEncounterCount: r.priorEncounterCount,
    },
  };
}

export async function getEncounterById(id: string) {
  const [row] = await getDb().select().from(encounters).where(eq(encounters.id, id));
  return row ?? null;
}

/** Providers may only touch their own encounters; admins may touch any. */
export function assertEncounterAccess(
  encounter: { providerId: string } | null,
  user: AuthUser,
): asserts encounter {
  if (!encounter) throw notFound('Encounter not found');
  if (user.role !== 'admin' && encounter.providerId !== user.id) {
    throw forbidden('You can only access your own encounters');
  }
}

export async function createEncounter(
  providerId: string,
  patient: PatientInput,
  templateId: string | null,
): Promise<{ encounterId: string; patientId: string }> {
  const db = getDb();
  const patientId = await upsertPatient(patient);
  const [enc] = await db
    .insert(encounters)
    .values({ patientId, providerId, templateId: templateId ?? null, status: 'draft' })
    .returning({ id: encounters.id });
  const encounterId = enc!.id;

  // Seed the draft row so session persistence works from the first keystroke.
  await db.insert(drafts).values({
    encounterId,
    patientFirstName: patient.firstName,
    patientLastName: patient.lastName,
    patientDob: patient.dob,
    selectedTemplateId: templateId ?? null,
    transcriptBuffer: '',
    updatedBy: providerId,
  });

  return { encounterId, patientId };
}

/** Persist the canonical transcript + chosen template on the encounter at generation time. */
export async function setEncounterInputs(
  encounterId: string,
  inputs: { transcript: string; templateId: string | null },
): Promise<void> {
  await getDb()
    .update(encounters)
    .set({ transcript: inputs.transcript, templateId: inputs.templateId, updatedAt: new Date() })
    .where(eq(encounters.id, encounterId));
}

export async function getEncounterSummary(id: string): Promise<EncounterSummary | null> {
  const [row] = await getDb()
    .select(summarySelection())
    .from(encounters)
    .innerJoin(patients, eq(patients.id, encounters.patientId))
    .innerJoin(users, eq(users.id, encounters.providerId))
    .leftJoin(templates, eq(templates.id, encounters.templateId))
    .leftJoin(noteVersions, eq(noteVersions.id, encounters.currentVersionId))
    .where(eq(encounters.id, id));
  return row ? toSummary(row as SummaryRow) : null;
}

export async function listProviderEncounters(
  providerId: string,
  opts: { archived?: boolean } = {},
): Promise<EncounterSummary[]> {
  const archiveCond = opts.archived
    ? sql`${encounters.archivedAt} IS NOT NULL`
    : isNull(encounters.archivedAt);
  const rows = await getDb()
    .select(summarySelection())
    .from(encounters)
    .innerJoin(patients, eq(patients.id, encounters.patientId))
    .innerJoin(users, eq(users.id, encounters.providerId))
    .leftJoin(templates, eq(templates.id, encounters.templateId))
    .leftJoin(noteVersions, eq(noteVersions.id, encounters.currentVersionId))
    .where(and(eq(encounters.providerId, providerId), archiveCond))
    .orderBy(desc(encounters.updatedAt));
  return rows.map((r) => toSummary(r as SummaryRow));
}

/** Soft-delete (archive) an encounter — preserves the row, versions, and audit. */
export async function archiveEncounter(
  encounterId: string,
  user: AuthUser,
): Promise<{ wasDraft: boolean }> {
  const enc = await getEncounterById(encounterId);
  assertEncounterAccess(enc, user);
  await getDb()
    .update(encounters)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(eq(encounters.id, encounterId));
  return { wasDraft: enc.status === 'draft' };
}

/** Restore a previously-archived encounter back into the active list. */
export async function restoreEncounter(encounterId: string, user: AuthUser): Promise<void> {
  const enc = await getEncounterById(encounterId);
  assertEncounterAccess(enc, user);
  await getDb()
    .update(encounters)
    .set({ archivedAt: null, updatedAt: new Date() })
    .where(eq(encounters.id, encounterId));
}

/**
 * PERMANENTLY delete an encounter and everything under it. Note versions, the
 * draft, red flags, and ICD-10 links are removed by ON DELETE CASCADE; the
 * audit-log entry recording the deletion persists (target_id is not FK'd). We
 * null the circular current-version pointer first to avoid FK ordering issues.
 */
export async function deleteEncounter(encounterId: string, user: AuthUser): Promise<void> {
  const enc = await getEncounterById(encounterId);
  assertEncounterAccess(enc, user);
  await getDb().transaction(async (tx) => {
    await tx.update(encounters).set({ currentVersionId: null }).where(eq(encounters.id, encounterId));
    await tx.delete(encounters).where(eq(encounters.id, encounterId));
  });
}

/** Admin feed: all encounters, filterable by provider + date range, paginated. */
export async function adminListEncounters(
  filter: EncounterFilter,
): Promise<{ rows: EncounterSummary[]; total: number; page: number; pageSize: number }> {
  const db = getDb();
  const conditions = [
    filter.archived ? sql`${encounters.archivedAt} IS NOT NULL` : isNull(encounters.archivedAt),
  ];
  if (filter.providerId) conditions.push(eq(encounters.providerId, filter.providerId));
  if (filter.from) conditions.push(gte(encounters.createdAt, new Date(`${filter.from}T00:00:00Z`)));
  if (filter.to) conditions.push(lte(encounters.createdAt, new Date(`${filter.to}T23:59:59Z`)));
  const where = conditions.length ? and(...conditions) : undefined;

  const [{ total } = { total: 0 }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(encounters)
    .where(where);

  const rows = await db
    .select(summarySelection())
    .from(encounters)
    .innerJoin(patients, eq(patients.id, encounters.patientId))
    .innerJoin(users, eq(users.id, encounters.providerId))
    .leftJoin(templates, eq(templates.id, encounters.templateId))
    .leftJoin(noteVersions, eq(noteVersions.id, encounters.currentVersionId))
    .where(where)
    .orderBy(desc(encounters.createdAt))
    .limit(filter.pageSize)
    .offset((filter.page - 1) * filter.pageSize);

  return {
    rows: rows.map((r) => toSummary(r as SummaryRow)),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}
