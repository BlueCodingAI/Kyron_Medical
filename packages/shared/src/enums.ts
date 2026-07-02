import { z } from 'zod';

/** Two distinct roles per the spec: providers see only their own work; admins see all. */
export const UserRole = z.enum(['provider', 'admin']);
export type UserRole = z.infer<typeof UserRole>;

/** An encounter is a draft until a note version is saved (finalized). */
export const EncounterStatus = z.enum(['draft', 'finalized']);
export type EncounterStatus = z.infer<typeof EncounterStatus>;

/** Clinical red-flag severity (pioneer feature). */
export const RedFlagSeverity = z.enum(['info', 'warning', 'critical']);
export type RedFlagSeverity = z.infer<typeof RedFlagSeverity>;

/** The four SOAP sections, in canonical order. */
export const SoapSection = z.enum(['subjective', 'objective', 'assessment', 'plan']);
export type SoapSection = z.infer<typeof SoapSection>;
export const SOAP_SECTIONS: SoapSection[] = ['subjective', 'objective', 'assessment', 'plan'];

/** Audit actions recorded in audit_logs. */
export const AuditAction = z.enum([
  'login_success',
  'login_failure',
  'logout',
  'token_refresh',
  'note_version_created',
  'draft_saved',
  'encounter_archived',
  'encounter_restored',
  'encounter_deleted',
  'template_created',
  'template_updated',
  'template_deleted',
  'provider_created',
  'provider_deactivated',
  'provider_reactivated',
  'session_revoked',
  'export_generated',
]);
export type AuditAction = z.infer<typeof AuditAction>;
