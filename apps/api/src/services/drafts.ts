import { asc, eq } from 'drizzle-orm';
import type { DraftNote, DraftState, RedFlag, SaveDraftRequest } from '@scribe/shared';
import { getDb } from '../db/pool.js';
import { drafts, encounterRedFlags } from '../db/schema.js';

export async function getDraftState(encounterId: string): Promise<DraftState | null> {
  const db = getDb();
  const [d] = await db.select().from(drafts).where(eq(drafts.encounterId, encounterId));
  if (!d) return null;

  const flags = await db
    .select()
    .from(encounterRedFlags)
    .where(eq(encounterRedFlags.encounterId, encounterId))
    .orderBy(asc(encounterRedFlags.detectedAt));

  const redFlags: RedFlag[] = flags.map((f) => ({
    severity: f.severity,
    category: f.category ?? 'general',
    message: f.message,
    evidence: f.sourceSpan ?? undefined,
  }));

  return {
    encounterId,
    patient: {
      firstName: d.patientFirstName ?? undefined,
      lastName: d.patientLastName ?? undefined,
      dob: d.patientDob ?? undefined,
    },
    transcript: d.transcriptBuffer ?? '',
    selectedTemplateId: d.selectedTemplateId ?? null,
    draftNote: (d.draftNote as DraftNote | null) ?? null,
    redFlags,
    lastSavedAt: d.lastSavedAt.toISOString(),
  };
}

/** Merge-update the draft (debounced autosave). Persists cross-device. */
export async function saveDraft(
  encounterId: string,
  userId: string,
  patch: SaveDraftRequest,
): Promise<{ lastSavedAt: string }> {
  const db = getDb();
  const update: Record<string, unknown> = { lastSavedAt: new Date(), updatedBy: userId };

  if (patch.patient) {
    if (patch.patient.firstName !== undefined) update.patientFirstName = patch.patient.firstName;
    if (patch.patient.lastName !== undefined) update.patientLastName = patch.patient.lastName;
    if (patch.patient.dob !== undefined) update.patientDob = patch.patient.dob;
  }
  if (patch.transcript !== undefined) update.transcriptBuffer = patch.transcript;
  if (patch.selectedTemplateId !== undefined) update.selectedTemplateId = patch.selectedTemplateId;
  if (patch.draftNote !== undefined) {
    // Merge so partial autosaves don't clobber untouched sections.
    const [existing] = await db
      .select({ draftNote: drafts.draftNote })
      .from(drafts)
      .where(eq(drafts.encounterId, encounterId));
    const merged = { ...(existing?.draftNote ?? {}), ...patch.draftNote } as DraftNote;
    update.draftNote = merged;
  }

  const [row] = await db
    .update(drafts)
    .set(update)
    .where(eq(drafts.encounterId, encounterId))
    .returning({ lastSavedAt: drafts.lastSavedAt });
  return { lastSavedAt: (row?.lastSavedAt ?? new Date()).toISOString() };
}

/** Replace the draft note wholesale — used by the generator to persist output. */
export async function setDraftNote(
  encounterId: string,
  userId: string,
  note: DraftNote,
): Promise<void> {
  await getDb()
    .update(drafts)
    .set({ draftNote: note, lastSavedAt: new Date(), updatedBy: userId })
    .where(eq(drafts.encounterId, encounterId));
}
