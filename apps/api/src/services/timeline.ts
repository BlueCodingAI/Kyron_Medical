import { and, desc, eq, sql } from 'drizzle-orm';
import type { RedFlagSeverity } from '@scribe/shared';
import type { AuthUser } from '../auth/types.js';
import { getDb } from '../db/pool.js';
import { encounterRedFlags, encounters, noteVersionIcd10Codes, noteVersions, patients, users } from '../db/schema.js';
import { forbidden, notFound } from '../lib/errors.js';

export interface TimelineEvent {
  encounterId: string;
  date: string;
  status: 'draft' | 'finalized';
  providerName: string;
  versionNumber: number | null;
  assessment: string;
  diagnoses: { code: string; description: string }[];
  redFlags: { severity: RedFlagSeverity; message: string }[];
}

export interface PatientTimeline {
  patient: { id: string; firstName: string; lastName: string; dob: string };
  events: TimelineEvent[];
}

/** A patient's chronological visit history (role-scoped: providers see only their own). */
export async function getPatientTimeline(
  patientId: string,
  user: AuthUser,
): Promise<PatientTimeline> {
  const db = getDb();
  const [patient] = await db.select().from(patients).where(eq(patients.id, patientId));
  if (!patient) throw notFound('Patient not found');

  const scope = user.role === 'admin' ? sql`true` : eq(encounters.providerId, user.id);

  if (user.role !== 'admin') {
    const [own] = await db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(encounters)
      .where(and(eq(encounters.patientId, patientId), eq(encounters.providerId, user.id)));
    if (!own || own.cnt === 0) throw forbidden('You have no encounters for this patient');
  }

  const rows = await db
    .select({
      encounterId: encounters.id,
      status: encounters.status,
      createdAt: encounters.createdAt,
      providerName: users.fullName,
      versionId: encounters.currentVersionId,
      versionNumber: noteVersions.versionNumber,
      assessment: noteVersions.assessment,
    })
    .from(encounters)
    .innerJoin(users, eq(users.id, encounters.providerId))
    .leftJoin(noteVersions, eq(noteVersions.id, encounters.currentVersionId))
    .where(and(eq(encounters.patientId, patientId), scope))
    .orderBy(desc(encounters.createdAt));

  const events: TimelineEvent[] = [];
  for (const r of rows) {
    let diagnoses: { code: string; description: string }[] = [];
    if (r.versionId) {
      const dx = await db
        .select({
          code: noteVersionIcd10Codes.icd10Code,
          description: noteVersionIcd10Codes.descriptionSnapshot,
        })
        .from(noteVersionIcd10Codes)
        .where(eq(noteVersionIcd10Codes.noteVersionId, r.versionId));
      diagnoses = dx.map((d) => ({ code: d.code, description: d.description ?? '' }));
    }
    const flags = await db
      .select({ severity: encounterRedFlags.severity, message: encounterRedFlags.message })
      .from(encounterRedFlags)
      .where(eq(encounterRedFlags.encounterId, r.encounterId));

    events.push({
      encounterId: r.encounterId,
      date: r.createdAt.toISOString(),
      status: r.status,
      providerName: r.providerName,
      versionNumber: r.versionNumber ?? null,
      assessment: r.assessment ?? '',
      diagnoses,
      redFlags: flags.map((f) => ({ severity: f.severity, message: f.message })),
    });
  }

  return {
    patient: {
      id: patient.id,
      firstName: patient.firstName,
      lastName: patient.lastName,
      dob: patient.dob,
    },
    events,
  };
}
