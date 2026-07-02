'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type {
  DraftState,
  EncounterSummary,
  Icd10SearchResult,
  NoteVersion,
  ProviderRow,
  Template,
} from '@scribe/shared';
import { apiJson } from './api';

export interface AdminEncounterPage {
  rows: EncounterSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AuditEntry {
  id: number;
  action: string;
  actorName: string | null;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export function useTemplates(): UseQueryResult<Template[]> {
  return useQuery({
    queryKey: ['templates'],
    queryFn: async () => (await apiJson<{ templates: Template[] }>('/api/templates')).templates,
  });
}

export function useEncounters(archived = false): UseQueryResult<EncounterSummary[]> {
  return useQuery({
    queryKey: ['encounters', archived ? 'archived' : 'active'],
    queryFn: async () =>
      (
        await apiJson<{ encounters: EncounterSummary[] }>(
          `/api/encounters?view=${archived ? 'archived' : 'active'}`,
        )
      ).encounters,
  });
}

export function useEncounter(id: string): UseQueryResult<EncounterSummary> {
  return useQuery({
    queryKey: ['encounter', id],
    queryFn: async () =>
      (await apiJson<{ encounter: EncounterSummary }>(`/api/encounters/${id}`)).encounter,
    enabled: !!id,
  });
}

export function useDraft(id: string): UseQueryResult<DraftState> {
  return useQuery({
    queryKey: ['draft', id],
    queryFn: async () => (await apiJson<{ draft: DraftState }>(`/api/encounters/${id}/draft`)).draft,
    enabled: !!id,
    staleTime: 0,
  });
}

export function useVersions(id: string): UseQueryResult<NoteVersion[]> {
  return useQuery({
    queryKey: ['versions', id],
    queryFn: async () =>
      (await apiJson<{ versions: NoteVersion[] }>(`/api/encounters/${id}/versions`)).versions,
    enabled: !!id,
  });
}

export async function searchIcd10(query: string, signal?: AbortSignal): Promise<Icd10SearchResult[]> {
  const res = await apiJson<{ results: Icd10SearchResult[] }>(
    `/api/icd10/search?q=${encodeURIComponent(query)}`,
    { signal },
  );
  return res.results;
}

// --- Admin ---
export function useAdminEncounters(params: {
  providerId?: string;
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
  archived?: boolean;
}): UseQueryResult<AdminEncounterPage> {
  const qs = new URLSearchParams();
  if (params.providerId) qs.set('providerId', params.providerId);
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.archived) qs.set('archived', 'true');
  qs.set('page', String(params.page));
  qs.set('pageSize', String(params.pageSize));
  return useQuery({
    queryKey: ['admin-encounters', params],
    queryFn: () => apiJson<AdminEncounterPage>(`/api/admin/encounters?${qs.toString()}`),
  });
}

export function useProviders(): UseQueryResult<ProviderRow[]> {
  return useQuery({
    queryKey: ['providers'],
    queryFn: async () =>
      (await apiJson<{ providers: ProviderRow[] }>('/api/admin/providers')).providers,
  });
}

export function useAdminTemplates(): UseQueryResult<Template[]> {
  return useQuery({
    queryKey: ['admin-templates'],
    queryFn: async () =>
      (await apiJson<{ templates: Template[] }>('/api/admin/templates')).templates,
  });
}

export function useAudit(): UseQueryResult<AuditEntry[]> {
  return useQuery({
    queryKey: ['audit'],
    queryFn: async () => (await apiJson<{ entries: AuditEntry[] }>('/api/admin/audit')).entries,
  });
}

// --- Analytics ---
export interface Analytics {
  totals: {
    encounters: number;
    finalized: number;
    patients: number;
    providers: number;
    redFlags: number;
    noteVersions: number;
  };
  encountersByDay: { label: string; value: number }[];
  topIcd10: { code: string; description: string; value: number }[];
  perProvider: { label: string; value: number }[];
  statusSplit: { label: string; value: number }[];
  redFlagSeverity: { label: string; value: number }[];
}

export function useAnalytics(): UseQueryResult<Analytics> {
  return useQuery({
    queryKey: ['analytics'],
    queryFn: () => apiJson<Analytics>('/api/admin/analytics'),
    staleTime: 30_000,
  });
}

// --- Patient timeline ---
export interface TimelineEvent {
  encounterId: string;
  date: string;
  status: 'draft' | 'finalized';
  providerName: string;
  versionNumber: number | null;
  assessment: string;
  diagnoses: { code: string; description: string }[];
  redFlags: { severity: 'info' | 'warning' | 'critical'; message: string }[];
}

export interface PatientTimeline {
  patient: { id: string; firstName: string; lastName: string; dob: string };
  events: TimelineEvent[];
}

export function usePatientTimeline(patientId: string): UseQueryResult<PatientTimeline> {
  return useQuery({
    queryKey: ['timeline', patientId],
    queryFn: () => apiJson<PatientTimeline>(`/api/patients/${patientId}/timeline`),
    enabled: !!patientId,
  });
}
