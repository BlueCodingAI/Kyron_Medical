import { getPool } from '../db/pool.js';

export interface AnalyticsPoint {
  label: string;
  value: number;
}

export interface Analytics {
  totals: {
    encounters: number;
    finalized: number;
    patients: number;
    providers: number;
    redFlags: number;
    noteVersions: number;
  };
  encountersByDay: AnalyticsPoint[];
  topIcd10: { code: string; description: string; value: number }[];
  perProvider: AnalyticsPoint[];
  statusSplit: AnalyticsPoint[];
  redFlagSeverity: AnalyticsPoint[];
}

/** Aggregate metrics for the admin analytics dashboard (admin-only route). */
export async function getAnalytics(): Promise<Analytics> {
  const pool = getPool();

  const totals = await pool.query<{
    encounters: number;
    finalized: number;
    patients: number;
    providers: number;
    red_flags: number;
    note_versions: number;
  }>(
    `SELECT
       (SELECT COUNT(*) FROM encounters)::int AS encounters,
       (SELECT COUNT(*) FROM encounters WHERE status = 'finalized')::int AS finalized,
       (SELECT COUNT(*) FROM patients)::int AS patients,
       (SELECT COUNT(*) FROM users WHERE role = 'provider' AND is_active)::int AS providers,
       (SELECT COUNT(*) FROM encounter_red_flags)::int AS red_flags,
       (SELECT COUNT(*) FROM note_versions)::int AS note_versions`,
  );

  const byDay = await pool.query<{ label: string; value: number }>(
    `SELECT to_char(d::date, 'Mon DD') AS label, COUNT(e.id)::int AS value
       FROM generate_series((now()::date - interval '13 days'), now()::date, interval '1 day') d
       LEFT JOIN encounters e ON e.created_at::date = d::date
      GROUP BY d ORDER BY d`,
  );

  const topIcd10 = await pool.query<{ code: string; description: string; value: number }>(
    `SELECT nv.icd10_code AS code, ic.description, COUNT(*)::int AS value
       FROM note_version_icd10_codes nv
       JOIN icd10_codes ic ON ic.code = nv.icd10_code
      GROUP BY nv.icd10_code, ic.description
      ORDER BY value DESC LIMIT 8`,
  );

  const perProvider = await pool.query<{ label: string; value: number }>(
    `SELECT u.full_name AS label, COUNT(e.id)::int AS value
       FROM users u LEFT JOIN encounters e ON e.provider_id = u.id
      WHERE u.role = 'provider'
      GROUP BY u.id, u.full_name ORDER BY value DESC LIMIT 8`,
  );

  const statusSplit = await pool.query<{ label: string; value: number }>(
    `SELECT status AS label, COUNT(*)::int AS value FROM encounters GROUP BY status`,
  );

  const redFlagSeverity = await pool.query<{ label: string; value: number }>(
    `SELECT severity AS label, COUNT(*)::int AS value FROM encounter_red_flags GROUP BY severity`,
  );

  const t = totals.rows[0]!;
  return {
    totals: {
      encounters: t.encounters,
      finalized: t.finalized,
      patients: t.patients,
      providers: t.providers,
      redFlags: t.red_flags,
      noteVersions: t.note_versions,
    },
    encountersByDay: byDay.rows,
    topIcd10: topIcd10.rows,
    perProvider: perProvider.rows,
    statusSplit: statusSplit.rows,
    redFlagSeverity: redFlagSeverity.rows,
  };
}
