import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import type { CreateTemplateRequest, Template, UpdateTemplateRequest } from '@scribe/shared';
import { getDb } from '../db/pool.js';
import { templates, templateVersions } from '../db/schema.js';
import { notFound } from '../lib/errors.js';

export interface ResolvedTemplate {
  id: string;
  name: string;
  encounterType: string | null;
  promptBody: string;
  versionId: string;
  versionNumber: number;
}

function selection() {
  return {
    id: templates.id,
    name: templates.name,
    encounterType: templates.encounterType,
    promptBody: templateVersions.promptBody,
    currentVersionNumber: templateVersions.versionNumber,
    isActive: templates.isActive,
    updatedAt: templates.updatedAt,
  };
}

function toDto(r: {
  id: string;
  name: string;
  encounterType: string | null;
  promptBody: string;
  currentVersionNumber: number;
  isActive: boolean;
  updatedAt: Date;
}): Template {
  return {
    id: r.id,
    name: r.name,
    encounterType: r.encounterType,
    promptBody: r.promptBody,
    currentVersionNumber: r.currentVersionNumber,
    isActive: r.isActive,
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** Active, non-deleted templates for the provider's selector. */
export async function listActiveTemplates(): Promise<Template[]> {
  const rows = await getDb()
    .select(selection())
    .from(templates)
    .innerJoin(templateVersions, eq(templateVersions.id, templates.currentVersionId))
    .where(and(eq(templates.isActive, true), isNull(templates.deletedAt)))
    .orderBy(asc(templates.name));
  return rows.map(toDto);
}

/** All non-deleted templates for the admin manager (active + inactive). */
export async function adminListTemplates(): Promise<Template[]> {
  const rows = await getDb()
    .select(selection())
    .from(templates)
    .innerJoin(templateVersions, eq(templateVersions.id, templates.currentVersionId))
    .where(isNull(templates.deletedAt))
    .orderBy(desc(templates.updatedAt));
  return rows.map(toDto);
}

/**
 * Resolve a template's CURRENT content fresh from the DB at generation time —
 * never cached — so an admin's edit takes effect on the next generation.
 */
export async function resolveTemplateForGeneration(
  templateId: string,
): Promise<ResolvedTemplate | null> {
  const [row] = await getDb()
    .select({
      id: templates.id,
      name: templates.name,
      encounterType: templates.encounterType,
      promptBody: templateVersions.promptBody,
      versionId: templateVersions.id,
      versionNumber: templateVersions.versionNumber,
      isActive: templates.isActive,
      deletedAt: templates.deletedAt,
    })
    .from(templates)
    .innerJoin(templateVersions, eq(templateVersions.id, templates.currentVersionId))
    .where(eq(templates.id, templateId));
  if (!row || !row.isActive || row.deletedAt) return null;
  return {
    id: row.id,
    name: row.name,
    encounterType: row.encounterType,
    promptBody: row.promptBody,
    versionId: row.versionId,
    versionNumber: row.versionNumber,
  };
}

export async function createTemplate(
  adminId: string,
  req: CreateTemplateRequest,
): Promise<Template> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [tmpl] = await tx
      .insert(templates)
      .values({ name: req.name, encounterType: req.encounterType ?? null, createdBy: adminId })
      .returning({ id: templates.id });
    const [ver] = await tx
      .insert(templateVersions)
      .values({ templateId: tmpl!.id, versionNumber: 1, promptBody: req.promptBody, createdBy: adminId })
      .returning({ id: templateVersions.id });
    await tx
      .update(templates)
      .set({ currentVersionId: ver!.id })
      .where(eq(templates.id, tmpl!.id));
    const [row] = await tx
      .select(selection())
      .from(templates)
      .innerJoin(templateVersions, eq(templateVersions.id, templates.currentVersionId))
      .where(eq(templates.id, tmpl!.id));
    return toDto(row!);
  });
}

/** Edit a template. A changed prompt body becomes a NEW version (history preserved). */
export async function updateTemplate(
  adminId: string,
  templateId: string,
  req: UpdateTemplateRequest,
): Promise<{ template: Template; newVersionNumber: number }> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        id: templates.id,
        currentVersionId: templates.currentVersionId,
        promptBody: templateVersions.promptBody,
        versionNumber: templateVersions.versionNumber,
      })
      .from(templates)
      .innerJoin(templateVersions, eq(templateVersions.id, templates.currentVersionId))
      .where(and(eq(templates.id, templateId), isNull(templates.deletedAt)));
    if (!current) throw notFound('Template not found');

    let versionNumber = current.versionNumber;
    if (req.promptBody !== undefined && req.promptBody !== current.promptBody) {
      versionNumber = current.versionNumber + 1;
      const [ver] = await tx
        .insert(templateVersions)
        .values({ templateId, versionNumber, promptBody: req.promptBody, createdBy: adminId })
        .returning({ id: templateVersions.id });
      await tx.update(templates).set({ currentVersionId: ver!.id }).where(eq(templates.id, templateId));
    }

    const fields: Record<string, unknown> = { updatedAt: new Date() };
    if (req.name !== undefined) fields.name = req.name;
    if (req.encounterType !== undefined) fields.encounterType = req.encounterType;
    await tx.update(templates).set(fields).where(eq(templates.id, templateId));

    const [row] = await tx
      .select(selection())
      .from(templates)
      .innerJoin(templateVersions, eq(templateVersions.id, templates.currentVersionId))
      .where(eq(templates.id, templateId));
    return { template: toDto(row!), newVersionNumber: versionNumber };
  });
}

export async function softDeleteTemplate(templateId: string): Promise<void> {
  const res = await getDb()
    .update(templates)
    .set({ deletedAt: new Date(), isActive: false, updatedAt: new Date() })
    .where(and(eq(templates.id, templateId), isNull(templates.deletedAt)))
    .returning({ id: templates.id });
  if (res.length === 0) throw notFound('Template not found');
}

export async function getTemplateName(templateId: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ name: templates.name })
    .from(templates)
    .where(eq(templates.id, templateId));
  return row?.name ?? null;
}
