import type { Router } from 'express';
import { GenerateRequestSchema, type DraftNote } from '@scribe/shared';
import { createSse } from '../lib/sse.js';
import { logger } from '../lib/logger.js';
import { parse } from '../lib/http.js';
import { models } from '../ai/openai.js';
import { buildSystemPrompt, buildUserMessage } from '../ai/prompts.js';
import { detectRedFlags, validateClinicalContent } from '../ai/guardrails.js';
import { runGeneration } from '../ai/orchestrator.js';
import {
  assertEncounterAccess,
  getEncounterById,
  setEncounterInputs,
} from '../services/encounters.js';
import { countPriorSavedEncounters } from '../services/patients.js';
import { getDraftState, setDraftNote } from '../services/drafts.js';
import { resolveTemplateForGeneration } from '../services/templates.js';
import { replaceRedFlags } from '../services/redflags.js';
import { getStyleSummary } from '../services/style.js';

/**
 * Registers POST /:id/generate on the encounters router. Streams a SOAP note via
 * SSE: red-flag + content-validation pre-pass (in parallel), fresh template
 * read, then the agentic generation loop. Lives under /api/encounters/ so nginx's
 * streaming-tuned location applies.
 */
export function registerGenerateRoute(router: Router): void {
  router.post('/:id/generate', async (req, res) => {
    const user = req.user!;
    const encounter = await getEncounterById(req.params.id!);
    try {
      assertEncounterAccess(encounter, user);
    } catch (err) {
      // Not yet streaming — respond with a normal error.
      const status = (err as { status?: number }).status ?? 403;
      res.status(status).json({ error: { code: 'forbidden', message: (err as Error).message } });
      return;
    }

    const body = parse(GenerateRequestSchema, req.body ?? {});
    const draft = await getDraftState(encounter.id);
    const transcript = (draft?.transcript ?? encounter.transcript ?? '').trim();
    const templateId =
      body.templateId ?? draft?.selectedTemplateId ?? encounter.templateId ?? null;

    const sse = createSse(req, res);
    const abort = new AbortController();
    sse.onClose(() => abort.abort());

    try {
      sse.event('status', { phase: 'starting', message: 'Preparing generation…' });

      if (!transcript) {
        sse.event('rejected', {
          message: 'No transcript or clinical observations were provided. Add encounter details and try again.',
        });
        sse.event('done', { status: 'rejected' });
        sse.close();
        return;
      }

      // Fresh template read (admin edits take effect immediately, no caching).
      const template = templateId ? await resolveTemplateForGeneration(templateId) : null;
      await setEncounterInputs(encounter.id, { transcript, templateId });
      sse.event('status', {
        phase: 'template',
        message: template ? `Using template: ${template.name}` : 'Using default clinical format',
      });

      // Guardrails in parallel: red-flag scan + non-clinical content validation.
      sse.event('status', { phase: 'red_flags', message: 'Screening for clinical red flags…' });
      sse.event('status', { phase: 'validating', message: 'Checking input for clinical content…' });
      const [validation, redFlags] = await Promise.all([
        validateClinicalContent(transcript),
        detectRedFlags(transcript),
      ]);

      await replaceRedFlags(encounter.id, redFlags, models().fast);
      sse.event('redflag', { flags: redFlags });

      if (!validation.clinical) {
        sse.event('rejected', {
          message:
            'This input does not appear to contain clinically meaningful information, so a SOAP ' +
            `note was not generated. ${validation.reason}`.trim(),
        });
        sse.event('done', { status: 'rejected' });
        sse.close();
        return;
      }

      const hasPriorNotes =
        (await countPriorSavedEncounters(encounter.patientId, encounter.id)) > 0;
      const styleSummary = await getStyleSummary(encounter.providerId);

      const systemPrompt = buildSystemPrompt({
        templateName: template?.name,
        templateBody: template?.promptBody,
        styleSummary,
        hasPriorNotes,
      });

      const { note } = await runGeneration(
        {
          systemPrompt,
          userMessage: buildUserMessage(transcript),
          model: models().generation,
          toolContext: { patientId: encounter.patientId, currentEncounterId: encounter.id },
          signal: abort.signal,
        },
        {
          status: (phase, message) => sse.event('status', { phase, message }),
          section: (name) => sse.event('section', { name }),
          token: (_name, text) => sse.event('token', { text }),
          icd10: (suggestion) => sse.event('icd10', suggestion),
        },
      );

      // Persist the generated note to the draft (NOT a saved version).
      const draftNote: DraftNote = {
        subjective: note.subjective,
        objective: note.objective,
        assessment: note.assessment,
        plan: note.plan,
        icd10Codes: note.icd10Codes,
      };
      await setDraftNote(encounter.id, user.id, draftNote);

      sse.event('done', { status: 'complete', note });
      sse.close();
    } catch (err) {
      if (abort.signal.aborted || sse.closed) {
        // Client disconnected — upstream call already aborted; nothing to send.
        sse.close();
        return;
      }
      logger.error({ err, encounterId: encounter.id }, 'generation failed');
      sse.event('error', {
        message: 'Generation failed. Your input is preserved — please try again.',
        recoverable: true,
        partial: true,
      });
      sse.event('done', { status: 'error' });
      sse.close();
    }
  });
}
