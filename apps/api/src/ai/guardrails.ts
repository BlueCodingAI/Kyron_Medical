import type { RedFlag } from '@scribe/shared';
import { logger } from '../lib/logger.js';
import { getOpenAI, models } from './openai.js';

export interface ValidationResult {
  clinical: boolean;
  reason: string;
}

/**
 * Cheap pre-generation classifier (fast/nano tier). Detects transcripts with no
 * clinically meaningful content so we can decline gracefully instead of
 * hallucinating a SOAP note (non-happy path #1). Fails OPEN on error — a
 * guardrail outage must not block the core workflow.
 */
export async function validateClinicalContent(transcript: string): Promise<ValidationResult> {
  const trimmed = transcript.trim();
  if (trimmed.length < 15) {
    return { clinical: false, reason: 'The input is too short to contain clinical information.' };
  }
  try {
    const res = await getOpenAI().chat.completions.create({
      model: models().fast,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'You decide whether a block of text contains clinically meaningful information about a ' +
            'patient encounter (symptoms, history, exam findings, vitals, assessment, or plan). ' +
            'Reply ONLY as JSON: {"clinical": boolean, "reason": string}. Gibberish, empty notes, ' +
            'lorem ipsum, or unrelated text is NOT clinical.',
        },
        { role: 'user', content: trimmed.slice(0, 4000) },
      ],
    });
    const parsed = JSON.parse(res.choices[0]?.message?.content ?? '{}') as Partial<ValidationResult>;
    return {
      clinical: parsed.clinical ?? true,
      reason: parsed.reason ?? '',
    };
  } catch (err) {
    logger.warn({ err }, 'content validation failed; failing open');
    return { clinical: true, reason: 'validation_unavailable' };
  }
}

/**
 * Pioneer feature: scan the transcript for urgent clinical red flags before
 * generation. Fast tier; fails open (returns no flags on error) so it never
 * blocks generation.
 */
export async function detectRedFlags(transcript: string): Promise<RedFlag[]> {
  const trimmed = transcript.trim();
  if (trimmed.length < 15) return [];
  try {
    const res = await getOpenAI().chat.completions.create({
      model: models().fast,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'You are a clinical safety screen. Identify URGENT red flags in the encounter text that ' +
            'warrant immediate clinician attention (e.g. chest pain with dyspnea/diaphoresis suggesting ' +
            'ACS, suicidal/homicidal ideation, stroke/FAST signs, anaphylaxis, sepsis, severe ' +
            'hemorrhage, pregnancy with bleeding, pediatric fever with lethargy). Respond ONLY as JSON: ' +
            '{"flags":[{"severity":"info|warning|critical","category":string,"message":string,"evidence":string}]}. ' +
            'Return an empty array if none. Do not invent findings not supported by the text.',
        },
        { role: 'user', content: trimmed.slice(0, 6000) },
      ],
    });
    const parsed = JSON.parse(res.choices[0]?.message?.content ?? '{}') as { flags?: RedFlag[] };
    const flags = Array.isArray(parsed.flags) ? parsed.flags : [];
    return flags.filter((f) => f && f.message && f.severity);
  } catch (err) {
    logger.warn({ err }, 'red-flag detection failed; continuing without flags');
    return [];
  }
}
