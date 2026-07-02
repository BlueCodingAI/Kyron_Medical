import { z } from 'zod';
import { RedFlagSeverity, SoapSection } from './enums.js';

// ============================================================================
// Server-Sent Events contract for AI note generation.
// On the wire each event is `event: <name>\ndata: <json>\n\n`.
// The client validates `data` against the schema registered for <name>.
// ============================================================================

export const RedFlagSchema = z.object({
  severity: RedFlagSeverity,
  category: z.string(),
  message: z.string(),
  /** The transcript snippet that triggered the flag, if any. */
  evidence: z.string().optional(),
});
export type RedFlag = z.infer<typeof RedFlagSchema>;

export const Icd10SuggestionSchema = z.object({
  code: z.string(),
  description: z.string(),
  /** 0..1 relevance from the rerank step, when available. */
  confidence: z.number().min(0).max(1).optional(),
});
export type Icd10Suggestion = z.infer<typeof Icd10SuggestionSchema>;

/** Structured SOAP note assembled server-side as the stream completes. */
export const SoapNoteSchema = z.object({
  subjective: z.string(),
  objective: z.string(),
  assessment: z.string(),
  plan: z.string(),
  icd10Codes: z.array(Icd10SuggestionSchema).default([]),
});
export type SoapNote = z.infer<typeof SoapNoteSchema>;

// --- Per-event payloads -------------------------------------------------------

export const GenStatusSchema = z.object({
  phase: z.enum([
    'starting',
    'red_flags',
    'validating',
    'template',
    'history',
    'icd10',
    'generating',
  ]),
  message: z.string(),
});

export const GenSectionSchema = z.object({ name: SoapSection });
export const GenTokenSchema = z.object({ text: z.string() });
export const GenRedflagSchema = z.object({ flags: z.array(RedFlagSchema) });
export const GenIcd10Schema = Icd10SuggestionSchema;
export const GenRejectedSchema = z.object({ message: z.string() });
export const GenErrorSchema = z.object({
  message: z.string(),
  recoverable: z.boolean().default(true),
  /** True if partial content already streamed and should be preserved. */
  partial: z.boolean().default(false),
});
export const GenDoneSchema = z.object({
  status: z.enum(['complete', 'rejected', 'error']),
  note: SoapNoteSchema.optional(),
});

/** Maps each generation SSE event name to its payload schema. */
export const GENERATION_EVENT_SCHEMAS = {
  status: GenStatusSchema,
  redflag: GenRedflagSchema,
  section: GenSectionSchema,
  token: GenTokenSchema,
  icd10: GenIcd10Schema,
  rejected: GenRejectedSchema,
  error: GenErrorSchema,
  done: GenDoneSchema,
} as const;

export type GenerationEventName = keyof typeof GENERATION_EVENT_SCHEMAS;
export type GenerationEventPayload<E extends GenerationEventName> = z.infer<
  (typeof GENERATION_EVENT_SCHEMAS)[E]
>;

// ============================================================================
// Persistent admin -> provider notification channel (GET /api/events).
// ============================================================================

export const NotifyTemplateUpdatedSchema = z.object({
  templateId: z.string(),
  name: z.string(),
  versionNumber: z.number().int(),
});
export const NotifyAccountDeactivatedSchema = z.object({
  reason: z.string().default('Your account was deactivated by an administrator.'),
});

export const EVENTS_CHANNEL_SCHEMAS = {
  connected: z.object({ userId: z.string() }),
  template_updated: NotifyTemplateUpdatedSchema,
  account_deactivated: NotifyAccountDeactivatedSchema,
} as const;

export type EventsChannelName = keyof typeof EVENTS_CHANNEL_SCHEMAS;
export type EventsChannelPayload<E extends EventsChannelName> = z.infer<
  (typeof EVENTS_CHANNEL_SCHEMAS)[E]
>;
