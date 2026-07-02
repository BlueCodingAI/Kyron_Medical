import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { NoteVersion, SaveNoteVersionRequest } from '@scribe/shared';
import { getDb } from '../db/pool.js';
import {
  encounters,
  icd10Codes,
  noteVersionIcd10Codes,
  noteVersions,
  templates,
  users,
} from '../db/schema.js';
import { notFound } from '../lib/errors.js';
import { models } from '../ai/openai.js';

async function loadVersionDto(versionId: string): Promise<NoteVersion | null> {
  const db = getDb();
  const [row] = await db
    .select({
      id: noteVersions.id,
      encounterId: noteVersions.encounterId,
      versionNumber: noteVersions.versionNumber,
      subjective: noteVersions.subjective,
      objective: noteVersions.objective,
      assessment: noteVersions.assessment,
      plan: noteVersions.plan,
      isAiGenerated: noteVersions.isAiGenerated,
      modelName: noteVersions.modelName,
      savedById: noteVersions.savedBy,
      savedByName: users.fullName,
      createdAt: noteVersions.createdAt,
    })
    .from(noteVersions)
    .innerJoin(users, eq(users.id, noteVersions.savedBy))
    .where(eq(noteVersions.id, versionId));
  if (!row) return null;

  const codes = await db
    .select({
      code: noteVersionIcd10Codes.icd10Code,
      description: noteVersionIcd10Codes.descriptionSnapshot,
      position: noteVersionIcd10Codes.position,
    })
    .from(noteVersionIcd10Codes)
    .where(eq(noteVersionIcd10Codes.noteVersionId, versionId))
    .orderBy(asc(noteVersionIcd10Codes.position));

  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    icd10Codes: codes.map((c) => ({ code: c.code, description: c.description ?? '' })),
  };
}

/**
 * Save a new IMMUTABLE note version. Prior versions are never touched. Uses
 * SELECT ... FOR UPDATE on the encounter to assign the next version number
 * race-free, then writes the version + ICD-10 links and repoints the encounter's
 * current-version pointer — all in one transaction.
 */
export async function saveNoteVersion(
  encounterId: string,
  userId: string,
  req: SaveNoteVersionRequest,
): Promise<NoteVersion> {
  const db = getDb();
  const versionId = await db.transaction(async (tx) => {
    const [enc] = await tx
      .select()
      .from(encounters)
      .where(eq(encounters.id, encounterId))
      .for('update');
    if (!enc) throw notFound('Encounter not found');

    const [agg] = await tx
      .select({ maxV: sql<number>`coalesce(max(${noteVersions.versionNumber}), 0)::int` })
      .from(noteVersions)
      .where(eq(noteVersions.encounterId, encounterId));
    const nextVersion = (agg?.maxV ?? 0) + 1;

    // Record which exact template version produced this note (provenance).
    let templateVersionId: string | null = null;
    if (enc.templateId) {
      const [t] = await tx
        .select({ cv: templates.currentVersionId })
        .from(templates)
        .where(eq(templates.id, enc.templateId));
      templateVersionId = t?.cv ?? null;
    }

    const [nv] = await tx
      .insert(noteVersions)
      .values({
        encounterId,
        versionNumber: nextVersion,
        subjective: req.subjective,
        objective: req.objective,
        assessment: req.assessment,
        plan: req.plan,
        isAiGenerated: req.isAiGenerated,
        templateId: enc.templateId,
        templateVersionId,
        modelName: req.isAiGenerated ? models().generation : null,
        savedBy: userId,
      })
      .returning({ id: noteVersions.id });

    // Link ICD-10 codes — only those present in the corpus (FK-safe).
    if (req.icd10Codes.length > 0) {
      const requested = req.icd10Codes;
      const existing = await tx
        .select({ code: icd10Codes.code })
        .from(icd10Codes)
        .where(inArray(icd10Codes.code, requested.map((c) => c.code)));
      const present = new Set(existing.map((e) => e.code));
      const rows = requested
        .filter((c) => present.has(c.code))
        .map((c, i) => ({
          noteVersionId: nv!.id,
          icd10Code: c.code,
          descriptionSnapshot: c.description,
          position: i,
        }));
      if (rows.length > 0) await tx.insert(noteVersionIcd10Codes).values(rows);
    }

    await tx
      .update(encounters)
      .set({ currentVersionId: nv!.id, status: 'finalized', updatedAt: new Date() })
      .where(eq(encounters.id, encounterId));

    return nv!.id;
  });

  const dto = await loadVersionDto(versionId);
  if (!dto) throw notFound('Saved version not found');
  return dto;
}

export async function listNoteVersions(encounterId: string): Promise<NoteVersion[]> {
  const db = getDb();
  const ids = await db
    .select({ id: noteVersions.id })
    .from(noteVersions)
    .where(eq(noteVersions.encounterId, encounterId))
    .orderBy(desc(noteVersions.versionNumber));
  const result: NoteVersion[] = [];
  for (const { id } of ids) {
    const dto = await loadVersionDto(id);
    if (dto) result.push(dto);
  }
  return result;
}

export async function getNoteVersion(
  encounterId: string,
  versionNumber: number,
): Promise<NoteVersion | null> {
  const [row] = await getDb()
    .select({ id: noteVersions.id })
    .from(noteVersions)
    .where(
      and(eq(noteVersions.encounterId, encounterId), eq(noteVersions.versionNumber, versionNumber)),
    );
  return row ? loadVersionDto(row.id) : null;
}
