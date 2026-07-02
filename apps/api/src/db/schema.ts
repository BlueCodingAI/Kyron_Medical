import {
  bigint,
  boolean,
  date,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';
import type { DraftNote, Icd10Suggestion, RedFlag } from '@scribe/shared';

// ============================================================================
// Enums (mirror the CREATE TYPE statements in migrations/0000_init.sql).
// ============================================================================
export const userRoleEnum = pgEnum('user_role', ['provider', 'admin']);
export const encounterStatusEnum = pgEnum('encounter_status', ['draft', 'finalized']);
export const redFlagSeverityEnum = pgEnum('red_flag_severity', ['info', 'warning', 'critical']);

// Indexes/constraints live in the hand-written SQL migrations (see migrations/),
// which is also where the pgvector extension + HNSW index are owned. These table
// definitions provide typed columns + FK relationships for query building only.

const createdAt = () => timestamp('created_at', { withTimezone: true }).defaultNow().notNull();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).defaultNow().notNull();

// users — providers + admins (role enum). Soft deactivation preserves history.
export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull(), // citext in SQL (case-insensitive uniqueness)
  passwordHash: text('password_hash').notNull(),
  fullName: text('full_name').notNull(),
  role: userRoleEnum('role').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
  deactivatedBy: uuid('deactivated_by'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// sessions — DB-backed, revocable refresh sessions (the revocation story).
export const sessions = pgTable('sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  refreshTokenHash: text('refresh_token_hash').notNull(),
  issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  revokedReason: text('revoked_reason'),
  replacedBy: uuid('replaced_by'),
  userAgent: text('user_agent'),
  ipAddress: text('ip_address'),
});

// patients — matched by (lower(first), lower(last), dob) [unique index in SQL].
export const patients = pgTable('patients', {
  id: uuid('id').defaultRandom().primaryKey(),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  dob: date('dob').notNull(),
  createdAt: createdAt(),
});

// templates + template_versions — versioned structured prompts.
export const templates = pgTable('templates', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  encounterType: text('encounter_type'),
  // FK -> template_versions.id; circular, enforced in SQL (ALTER TABLE).
  currentVersionId: uuid('current_version_id'),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const templateVersions = pgTable('template_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  templateId: uuid('template_id')
    .notNull()
    .references(() => templates.id, { onDelete: 'cascade' }),
  versionNumber: integer('version_number').notNull(),
  promptBody: text('prompt_body').notNull(),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
});

// encounters — durable per-visit workspace.
export const encounters = pgTable('encounters', {
  id: uuid('id').defaultRandom().primaryKey(),
  patientId: uuid('patient_id')
    .notNull()
    .references(() => patients.id),
  providerId: uuid('provider_id')
    .notNull()
    .references(() => users.id),
  templateId: uuid('template_id').references(() => templates.id),
  status: encounterStatusEnum('status').notNull().default('draft'),
  transcript: text('transcript'),
  chiefSummary: text('chief_summary'),
  // FK -> note_versions.id; circular, enforced in SQL.
  currentVersionId: uuid('current_version_id'),
  // Soft-delete: archived encounters are hidden from lists but never destroyed
  // (clinical records + audit trail stay append-only / immutable).
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// note_versions — immutable SOAP history (append-only audit trail).
export const noteVersions = pgTable('note_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  encounterId: uuid('encounter_id')
    .notNull()
    .references(() => encounters.id, { onDelete: 'cascade' }),
  versionNumber: integer('version_number').notNull(),
  subjective: text('subjective').notNull().default(''),
  objective: text('objective').notNull().default(''),
  assessment: text('assessment').notNull().default(''),
  plan: text('plan').notNull().default(''),
  isAiGenerated: boolean('is_ai_generated').notNull().default(false),
  templateId: uuid('template_id').references(() => templates.id),
  templateVersionId: uuid('template_version_id').references(() => templateVersions.id),
  modelName: text('model_name'),
  savedBy: uuid('saved_by')
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
});

// note_version_icd10_codes — join table (assessment <-> ICD-10), per version.
export const noteVersionIcd10Codes = pgTable('note_version_icd10_codes', {
  noteVersionId: uuid('note_version_id')
    .notNull()
    .references(() => noteVersions.id, { onDelete: 'cascade' }),
  icd10Code: text('icd10_code')
    .notNull()
    .references(() => icd10Codes.code),
  descriptionSnapshot: text('description_snapshot'),
  position: integer('position'),
});

// icd10_codes — vector-search corpus. HNSW index in migrations/0001_pgvector.sql.
export const icd10Codes = pgTable('icd10_codes', {
  code: text('code').primaryKey(),
  description: text('description').notNull(),
  category: text('category'),
  embedding: vector('embedding', { dimensions: 1536 }).notNull(),
  createdAt: createdAt(),
});

// drafts — one mutable, cross-device-restorable draft per encounter.
export const drafts = pgTable('drafts', {
  id: uuid('id').defaultRandom().primaryKey(),
  encounterId: uuid('encounter_id')
    .notNull()
    .references(() => encounters.id, { onDelete: 'cascade' }),
  patientFirstName: text('patient_first_name'),
  patientLastName: text('patient_last_name'),
  patientDob: date('patient_dob'),
  transcriptBuffer: text('transcript_buffer'),
  selectedTemplateId: uuid('selected_template_id').references(() => templates.id),
  draftNote: jsonb('draft_note').$type<DraftNote>(),
  lastSavedAt: timestamp('last_saved_at', { withTimezone: true }).defaultNow().notNull(),
  updatedBy: uuid('updated_by')
    .notNull()
    .references(() => users.id),
});

// audit_logs — who did what (write-once; target_id intentionally not FK'd).
export const auditLogs = pgTable('audit_logs', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  actorId: uuid('actor_id').references(() => users.id),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  metadata: jsonb('metadata'),
  ipAddress: text('ip_address'),
  createdAt: createdAt(),
});

// encounter_red_flags — pioneer: detected pre-generation, per encounter.
export const encounterRedFlags = pgTable('encounter_red_flags', {
  id: uuid('id').defaultRandom().primaryKey(),
  encounterId: uuid('encounter_id')
    .notNull()
    .references(() => encounters.id, { onDelete: 'cascade' }),
  severity: redFlagSeverityEnum('severity').notNull(),
  category: text('category'),
  message: text('message').notNull(),
  sourceSpan: text('source_span'),
  modelName: text('model_name'),
  detectedAt: timestamp('detected_at', { withTimezone: true }).defaultNow().notNull(),
});

// provider_style_profiles — pioneer: 1:1 per provider, injected into prompts.
export const providerStyleProfiles = pgTable('provider_style_profiles', {
  providerId: uuid('provider_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  styleSummary: text('style_summary'),
  styleFeatures: jsonb('style_features'),
  derivedFromVersionCount: integer('derived_from_version_count').notNull().default(0),
  lastRebuiltAt: timestamp('last_rebuilt_at', { withTimezone: true }),
});

// exports — pioneer: bulk patient PDF export request log.
export const exports = pgTable('exports', {
  id: uuid('id').defaultRandom().primaryKey(),
  patientId: uuid('patient_id')
    .notNull()
    .references(() => patients.id),
  requestedBy: uuid('requested_by')
    .notNull()
    .references(() => users.id),
  status: text('status').notNull().default('completed'),
  fileUri: text('file_uri'),
  createdAt: createdAt(),
});

export type { DraftNote, Icd10Suggestion, RedFlag };
