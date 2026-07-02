import { desc, eq, sql } from 'drizzle-orm';
import type { CreateProviderRequest, ProviderRow } from '@scribe/shared';
import { getDb } from '../db/pool.js';
import { users } from '../db/schema.js';
import { conflict, notFound } from '../lib/errors.js';
import { hashPassword } from '../auth/password.js';

/** All users (providers + admins) with their encounter counts, for the admin roster. */
export async function listProviders(): Promise<ProviderRow[]> {
  const rows = await getDb()
    .select({
      id: users.id,
      email: users.email,
      fullName: users.fullName,
      role: users.role,
      isActive: users.isActive,
      createdAt: users.createdAt,
      encounterCount: sql<number>`(
        select count(*) from encounters e where e.provider_id = ${users.id}
      )::int`,
    })
    .from(users)
    .orderBy(desc(users.isActive), users.fullName);
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

export async function createProvider(req: CreateProviderRequest): Promise<ProviderRow> {
  const db = getDb();
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, req.email));
  if (existing) throw conflict('A user with that email already exists');

  const passwordHash = await hashPassword(req.password);
  const [created] = await db
    .insert(users)
    .values({ email: req.email, fullName: req.fullName, role: req.role, passwordHash })
    .returning({
      id: users.id,
      email: users.email,
      fullName: users.fullName,
      role: users.role,
      isActive: users.isActive,
      createdAt: users.createdAt,
    });
  return { ...created!, createdAt: created!.createdAt.toISOString(), encounterCount: 0 };
}

export async function setProviderActive(
  providerId: string,
  active: boolean,
  byUserId: string,
): Promise<void> {
  const res = await getDb()
    .update(users)
    .set({
      isActive: active,
      deactivatedAt: active ? null : new Date(),
      deactivatedBy: active ? null : byUserId,
      updatedAt: new Date(),
    })
    .where(eq(users.id, providerId))
    .returning({ id: users.id });
  if (res.length === 0) throw notFound('User not found');
}
