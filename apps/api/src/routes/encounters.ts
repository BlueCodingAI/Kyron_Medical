import { Router } from 'express';
import { z } from 'zod';
import {
  CreateEncounterRequestSchema,
  SaveDraftRequestSchema,
  SaveNoteVersionRequestSchema,
} from '@scribe/shared';
import { asyncHandler, parse } from '../lib/http.js';
import { badRequest, notFound } from '../lib/errors.js';
import { requireAuth } from '../auth/middleware.js';
import {
  archiveEncounter,
  assertEncounterAccess,
  createEncounter,
  deleteEncounter,
  getEncounterById,
  getEncounterSummary,
  listProviderEncounters,
  restoreEncounter,
} from '../services/encounters.js';
import { getDraftState, saveDraft } from '../services/drafts.js';
import { getNoteVersion, listNoteVersions, saveNoteVersion } from '../services/notes.js';
import { writeAudit } from '../services/audit.js';
import { rebuildStyleProfile } from '../services/style.js';
import { registerGenerateRoute } from './generate.js';

export function encountersRouter(): Router {
  const r = Router();
  r.use(requireAuth);

  // Create a new encounter (and its draft row) for a patient.
  r.post(
    '/',
    asyncHandler(async (req, res) => {
      const body = parse(CreateEncounterRequestSchema, req.body);
      const { encounterId } = await createEncounter(
        req.user!.id,
        body.patient,
        body.templateId ?? null,
      );
      const summary = await getEncounterSummary(encounterId);
      res.status(201).json({ encounter: summary });
    }),
  );

  // The signed-in provider's own encounters (admins use the admin feed).
  // ?view=archived lists soft-deleted encounters for review/restore.
  r.get(
    '/',
    asyncHandler(async (req, res) => {
      const { view } = parse(z.object({ view: z.enum(['active', 'archived']).default('active') }), req.query);
      const rows = await listProviderEncounters(req.user!.id, { archived: view === 'archived' });
      res.json({ encounters: rows });
    }),
  );

  r.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const enc = await getEncounterById(req.params.id!);
      assertEncounterAccess(enc, req.user!);
      const summary = await getEncounterSummary(enc.id);
      if (!summary) throw notFound('Encounter not found');
      res.json({ encounter: summary });
    }),
  );

  // Remove an encounter. Default = archive (soft, recoverable). ?permanent=true
  // = hard delete: the encounter and all its note versions/history are destroyed.
  r.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      const permanent = req.query.permanent === 'true';
      if (permanent) {
        await deleteEncounter(req.params.id!, req.user!);
        await writeAudit({
          actorId: req.user!.id,
          action: 'encounter_deleted',
          targetType: 'encounter',
          targetId: req.params.id!,
          ip: req.ip,
        });
        res.json({ ok: true, permanent: true });
        return;
      }
      const { wasDraft } = await archiveEncounter(req.params.id!, req.user!);
      await writeAudit({
        actorId: req.user!.id,
        action: 'encounter_archived',
        targetType: 'encounter',
        targetId: req.params.id!,
        metadata: { wasDraft },
        ip: req.ip,
      });
      res.json({ ok: true, wasDraft });
    }),
  );

  // Restore an archived encounter back to the active list.
  r.post(
    '/:id/restore',
    asyncHandler(async (req, res) => {
      await restoreEncounter(req.params.id!, req.user!);
      await writeAudit({
        actorId: req.user!.id,
        action: 'encounter_restored',
        targetType: 'encounter',
        targetId: req.params.id!,
        ip: req.ip,
      });
      res.json({ ok: true });
    }),
  );

  // --- Draft (session persistence) ---
  r.get(
    '/:id/draft',
    asyncHandler(async (req, res) => {
      const enc = await getEncounterById(req.params.id!);
      assertEncounterAccess(enc, req.user!);
      const draft = await getDraftState(enc.id);
      if (!draft) throw notFound('Draft not found');
      res.json({ draft });
    }),
  );

  r.put(
    '/:id/draft',
    asyncHandler(async (req, res) => {
      const enc = await getEncounterById(req.params.id!);
      assertEncounterAccess(enc, req.user!);
      if (enc.status === 'finalized') {
        // Still allow continued editing post-save; the draft is the working copy.
      }
      const patch = parse(SaveDraftRequestSchema, req.body);
      const result = await saveDraft(enc.id, req.user!.id, patch);
      res.json(result);
    }),
  );

  // --- Note versions (append-only history) ---
  r.post(
    '/:id/versions',
    asyncHandler(async (req, res) => {
      const enc = await getEncounterById(req.params.id!);
      assertEncounterAccess(enc, req.user!);
      const body = parse(SaveNoteVersionRequestSchema, req.body);
      const version = await saveNoteVersion(enc.id, req.user!.id, body);
      await writeAudit({
        actorId: req.user!.id,
        action: 'note_version_created',
        targetType: 'note_version',
        targetId: version.id,
        metadata: { encounterId: enc.id, versionNumber: version.versionNumber },
        ip: req.ip,
      });
      // Pioneer: refresh the provider's style profile out-of-band (don't block save).
      void rebuildStyleProfile(req.user!.id);
      res.status(201).json({ version });
    }),
  );

  r.get(
    '/:id/versions',
    asyncHandler(async (req, res) => {
      const enc = await getEncounterById(req.params.id!);
      assertEncounterAccess(enc, req.user!);
      const versions = await listNoteVersions(enc.id);
      res.json({ versions });
    }),
  );

  r.get(
    '/:id/versions/:n',
    asyncHandler(async (req, res) => {
      const enc = await getEncounterById(req.params.id!);
      assertEncounterAccess(enc, req.user!);
      const n = Number.parseInt(req.params.n!, 10);
      if (!Number.isInteger(n) || n < 1) throw badRequest('Invalid version number');
      const version = await getNoteVersion(enc.id, n);
      if (!version) throw notFound('Version not found');
      res.json({ version });
    }),
  );

  // --- AI generation (SSE) — registered here so it lives under /api/encounters/ ---
  registerGenerateRoute(r);

  return r;
}
