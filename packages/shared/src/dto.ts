import { z } from 'zod';
import { EncounterStatus, UserRole } from './enums.js';
import { Icd10SuggestionSchema, RedFlagSchema } from './sse.js';

// --- Common -------------------------------------------------------------------

/** ISO date (YYYY-MM-DD) for date-of-birth. */
export const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected date as YYYY-MM-DD');

export const PatientInputSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  dob: IsoDate,
});
export type PatientInput = z.infer<typeof PatientInputSchema>;

// --- Auth ---------------------------------------------------------------------

export const LoginRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(200),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const SafeUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  fullName: z.string(),
  role: UserRole,
  isActive: z.boolean(),
});
export type SafeUser = z.infer<typeof SafeUserSchema>;

export const AuthResponseSchema = z.object({
  user: SafeUserSchema,
  accessToken: z.string(),
  accessTokenExpiresIn: z.number().int(),
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

// --- Patients & encounters ----------------------------------------------------

export const CreateEncounterRequestSchema = z.object({
  patient: PatientInputSchema,
  templateId: z.string().uuid().nullable().optional(),
});
export type CreateEncounterRequest = z.infer<typeof CreateEncounterRequestSchema>;

export const PatientSummarySchema = z.object({
  id: z.string().uuid(),
  firstName: z.string(),
  lastName: z.string(),
  dob: IsoDate,
  priorEncounterCount: z.number().int(),
});
export type PatientSummary = z.infer<typeof PatientSummarySchema>;

export const EncounterSummarySchema = z.object({
  id: z.string().uuid(),
  status: EncounterStatus,
  patient: PatientSummarySchema,
  providerId: z.string().uuid(),
  providerName: z.string(),
  templateId: z.string().uuid().nullable(),
  templateName: z.string().nullable(),
  currentVersionNumber: z.number().int().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type EncounterSummary = z.infer<typeof EncounterSummarySchema>;

// --- Draft (session persistence) ----------------------------------------------

export const DraftNoteSchema = z.object({
  subjective: z.string().default(''),
  objective: z.string().default(''),
  assessment: z.string().default(''),
  plan: z.string().default(''),
  icd10Codes: z.array(Icd10SuggestionSchema).default([]),
});
export type DraftNote = z.infer<typeof DraftNoteSchema>;

export const SaveDraftRequestSchema = z.object({
  patient: PatientInputSchema.partial().optional(),
  transcript: z.string().optional(),
  selectedTemplateId: z.string().uuid().nullable().optional(),
  draftNote: DraftNoteSchema.partial().optional(),
});
export type SaveDraftRequest = z.infer<typeof SaveDraftRequestSchema>;

export const DraftStateSchema = z.object({
  encounterId: z.string().uuid(),
  patient: PatientInputSchema.partial().nullable(),
  transcript: z.string(),
  selectedTemplateId: z.string().uuid().nullable(),
  draftNote: DraftNoteSchema.nullable(),
  redFlags: z.array(RedFlagSchema).default([]),
  lastSavedAt: z.string(),
});
export type DraftState = z.infer<typeof DraftStateSchema>;

// --- Generation ---------------------------------------------------------------

export const GenerateRequestSchema = z.object({
  templateId: z.string().uuid().nullable().optional(),
});
export type GenerateRequest = z.infer<typeof GenerateRequestSchema>;

// --- Note versions ------------------------------------------------------------

export const SaveNoteVersionRequestSchema = z.object({
  subjective: z.string(),
  objective: z.string(),
  assessment: z.string().min(1, 'Assessment is required'),
  plan: z.string(),
  icd10Codes: z
    .array(z.object({ code: z.string().min(1), description: z.string().min(1) }))
    .min(1, 'At least one ICD-10 code is required in the Assessment'),
  isAiGenerated: z.boolean().default(false),
});
export type SaveNoteVersionRequest = z.infer<typeof SaveNoteVersionRequestSchema>;

export const NoteVersionSchema = z.object({
  id: z.string().uuid(),
  encounterId: z.string().uuid(),
  versionNumber: z.number().int(),
  subjective: z.string(),
  objective: z.string(),
  assessment: z.string(),
  plan: z.string(),
  icd10Codes: z.array(Icd10SuggestionSchema),
  isAiGenerated: z.boolean(),
  modelName: z.string().nullable(),
  savedById: z.string().uuid(),
  savedByName: z.string(),
  createdAt: z.string(),
});
export type NoteVersion = z.infer<typeof NoteVersionSchema>;

// --- ICD-10 search ------------------------------------------------------------

export const Icd10SearchResultSchema = z.object({
  code: z.string(),
  description: z.string(),
  score: z.number(),
});
export type Icd10SearchResult = z.infer<typeof Icd10SearchResultSchema>;

// --- Templates ----------------------------------------------------------------

export const TemplateSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  encounterType: z.string().nullable(),
  promptBody: z.string(),
  currentVersionNumber: z.number().int(),
  isActive: z.boolean(),
  updatedAt: z.string(),
});
export type Template = z.infer<typeof TemplateSchema>;

export const CreateTemplateRequestSchema = z.object({
  name: z.string().trim().min(1).max(160),
  encounterType: z.string().trim().max(160).optional(),
  promptBody: z.string().trim().min(10),
});
export type CreateTemplateRequest = z.infer<typeof CreateTemplateRequestSchema>;

export const UpdateTemplateRequestSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  encounterType: z.string().trim().max(160).nullable().optional(),
  promptBody: z.string().trim().min(10).optional(),
});
export type UpdateTemplateRequest = z.infer<typeof UpdateTemplateRequestSchema>;

// --- Admin: providers ---------------------------------------------------------

export const CreateProviderRequestSchema = z.object({
  email: z.string().trim().email(),
  fullName: z.string().trim().min(1).max(160),
  password: z.string().min(8).max(200),
  role: UserRole.default('provider'),
});
export type CreateProviderRequest = z.infer<typeof CreateProviderRequestSchema>;

export const ProviderRowSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  fullName: z.string(),
  role: UserRole,
  isActive: z.boolean(),
  encounterCount: z.number().int(),
  createdAt: z.string(),
});
export type ProviderRow = z.infer<typeof ProviderRowSchema>;

// --- Admin: encounter feed filters --------------------------------------------

export const EncounterFilterSchema = z.object({
  providerId: z.string().uuid().optional(),
  from: IsoDate.optional(),
  to: IsoDate.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  /** When true, list archived encounters instead of active ones. */
  archived: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});
export type EncounterFilter = z.infer<typeof EncounterFilterSchema>;

// --- API error shape ----------------------------------------------------------

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
