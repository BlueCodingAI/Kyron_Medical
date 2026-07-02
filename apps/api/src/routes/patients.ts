import { Router } from 'express';
import { PatientInputSchema } from '@scribe/shared';
import { asyncHandler, parse } from '../lib/http.js';
import { requireAuth } from '../auth/middleware.js';
import { countPriorSavedEncounters, matchPatient } from '../services/patients.js';
import { exportPatientPdf } from '../services/export.js';
import { getPatientTimeline } from '../services/timeline.js';
import { writeAudit } from '../services/audit.js';

export function patientsRouter(): Router {
  const r = Router();
  r.use(requireAuth);

  // Returning-patient indicator: does this patient already exist + prior notes?
  r.post(
    '/lookup',
    asyncHandler(async (req, res) => {
      const input = parse(PatientInputSchema, req.body);
      const patient = await matchPatient(input);
      if (!patient) {
        res.json({ matched: false, priorEncounterCount: 0 });
        return;
      }
      const priorEncounterCount = await countPriorSavedEncounters(patient.id);
      res.json({ matched: true, patientId: patient.id, priorEncounterCount });
    }),
  );

  // Chronological visit timeline for a patient (role-scoped).
  r.get(
    '/:id/timeline',
    asyncHandler(async (req, res) => {
      const timeline = await getPatientTimeline(req.params.id!, req.user!);
      res.json(timeline);
    }),
  );

  // Pioneer: bulk export of all of a patient's encounters as a single PDF.
  r.get(
    '/:id/export',
    asyncHandler(async (req, res) => {
      const { buffer, filename } = await exportPatientPdf(req.params.id!, req.user!);
      await writeAudit({
        actorId: req.user!.id,
        action: 'export_generated',
        targetType: 'patient',
        targetId: req.params.id!,
        ip: req.ip,
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    }),
  );

  return r;
}
