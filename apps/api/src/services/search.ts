import { getPool } from '../db/pool.js';
import type { AuthUser } from '../auth/types.js';

export interface SearchResult {
  type: 'patient' | 'encounter';
  id: string;
  title: string;
  subtitle: string;
}

function isoDate(value: unknown): string {
  const d = new Date(value as string);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

/**
 * Role-scoped global search across patients and encounters (by patient name).
 * Providers only match their own encounters / patients they've seen; admins see all.
 */
export async function searchAll(user: AuthUser, q: string): Promise<SearchResult[]> {
  const like = `%${q}%`;
  const pool = getPool();
  const admin = user.role === 'admin';

  const patients = admin
    ? await pool.query<{ id: string; first_name: string; last_name: string; dob: string }>(
        `SELECT id, first_name, last_name, dob FROM patients
          WHERE first_name ILIKE $1 OR last_name ILIKE $1 OR (first_name || ' ' || last_name) ILIKE $1
          ORDER BY last_name LIMIT 5`,
        [like],
      )
    : await pool.query<{ id: string; first_name: string; last_name: string; dob: string }>(
        `SELECT DISTINCT p.id, p.first_name, p.last_name, p.dob FROM patients p
           JOIN encounters e ON e.patient_id = p.id AND e.provider_id = $2
          WHERE p.first_name ILIKE $1 OR p.last_name ILIKE $1 OR (p.first_name || ' ' || p.last_name) ILIKE $1
          ORDER BY p.last_name LIMIT 5`,
        [like, user.id],
      );

  const encounters = admin
    ? await pool.query<{ id: string; status: string; updated_at: string; first_name: string; last_name: string }>(
        `SELECT e.id, e.status, e.updated_at, p.first_name, p.last_name FROM encounters e
           JOIN patients p ON p.id = e.patient_id
          WHERE p.first_name ILIKE $1 OR p.last_name ILIKE $1 OR (p.first_name || ' ' || p.last_name) ILIKE $1
          ORDER BY e.updated_at DESC LIMIT 5`,
        [like],
      )
    : await pool.query<{ id: string; status: string; updated_at: string; first_name: string; last_name: string }>(
        `SELECT e.id, e.status, e.updated_at, p.first_name, p.last_name FROM encounters e
           JOIN patients p ON p.id = e.patient_id
          WHERE e.provider_id = $2
            AND (p.first_name ILIKE $1 OR p.last_name ILIKE $1 OR (p.first_name || ' ' || p.last_name) ILIKE $1)
          ORDER BY e.updated_at DESC LIMIT 5`,
        [like, user.id],
      );

  const results: SearchResult[] = [];
  for (const p of patients.rows) {
    results.push({
      type: 'patient',
      id: p.id,
      title: `${p.last_name}, ${p.first_name}`,
      subtitle: `Patient · DOB ${isoDate(p.dob)}`,
    });
  }
  for (const e of encounters.rows) {
    results.push({
      type: 'encounter',
      id: e.id,
      title: `${e.last_name}, ${e.first_name}`,
      subtitle: `Encounter · ${e.status} · ${isoDate(e.updated_at)}`,
    });
  }
  return results;
}
