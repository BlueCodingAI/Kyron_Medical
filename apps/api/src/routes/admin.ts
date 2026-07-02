import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import {
  CreateProviderRequestSchema,
  CreateTemplateRequestSchema,
  EncounterFilterSchema,
  UpdateTemplateRequestSchema,
} from '@scribe/shared';
import { getDb } from '../db/pool.js';
import { auditLogs, users } from '../db/schema.js';
import { asyncHandler, parse } from '../lib/http.js';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { adminListEncounters } from '../services/encounters.js';
import { getAnalytics } from '../services/analytics.js';
import { createProvider, listProviders, setProviderActive } from '../services/users.js';
import {
  adminListTemplates,
  createTemplate,
  getTemplateName,
  softDeleteTemplate,
  updateTemplate,
} from '../services/templates.js';
import { writeAudit } from '../services/audit.js';
import { revokeAllForUser } from '../auth/sessions.js';
import { publishBroadcast, publishToUser } from '../realtime/events.js';

export function adminRouter(): Router {
  const r = Router();
  r.use(requireAuth, requireRole('admin'));

  // --- Analytics dashboard aggregates ---
  r.get(
    '/analytics',
    asyncHandler(async (_req, res) => {
      res.json(await getAnalytics());
    }),
  );

  // --- Encounter feed (all providers, filter by provider + date range) ---
  r.get(
    '/encounters',
    asyncHandler(async (req, res) => {
      const filter = parse(EncounterFilterSchema, req.query);
      const result = await adminListEncounters(filter);
      res.json(result);
    }),
  );

  // --- Provider roster ---
  r.get(
    '/providers',
    asyncHandler(async (_req, res) => {
      res.json({ providers: await listProviders() });
    }),
  );

  r.post(
    '/providers',
    asyncHandler(async (req, res) => {
      const body = parse(CreateProviderRequestSchema, req.body);
      const provider = await createProvider(body);
      await writeAudit({
        actorId: req.user!.id,
        action: 'provider_created',
        targetType: 'user',
        targetId: provider.id,
        metadata: { email: provider.email, role: provider.role },
        ip: req.ip,
      });
      res.status(201).json({ provider });
    }),
  );

  r.post(
    '/providers/:id/deactivate',
    asyncHandler(async (req, res) => {
      const id = req.params.id!;
      await setProviderActive(id, false, req.user!.id);
      const revoked = await revokeAllForUser(id, 'provider_deactivated');
      // Push to any open session so the workspace locks immediately (no refresh).
      await publishToUser(id, 'account_deactivated', {
        reason: 'Your account has been deactivated by an administrator.',
      });
      await writeAudit({
        actorId: req.user!.id,
        action: 'provider_deactivated',
        targetType: 'user',
        targetId: id,
        metadata: { sessionsRevoked: revoked },
        ip: req.ip,
      });
      res.json({ ok: true, sessionsRevoked: revoked });
    }),
  );

  r.post(
    '/providers/:id/reactivate',
    asyncHandler(async (req, res) => {
      const id = req.params.id!;
      await setProviderActive(id, true, req.user!.id);
      await writeAudit({
        actorId: req.user!.id,
        action: 'provider_reactivated',
        targetType: 'user',
        targetId: id,
        ip: req.ip,
      });
      res.json({ ok: true });
    }),
  );

  // --- Templates ---
  r.get(
    '/templates',
    asyncHandler(async (_req, res) => {
      res.json({ templates: await adminListTemplates() });
    }),
  );

  r.post(
    '/templates',
    asyncHandler(async (req, res) => {
      const body = parse(CreateTemplateRequestSchema, req.body);
      const template = await createTemplate(req.user!.id, body);
      await writeAudit({
        actorId: req.user!.id,
        action: 'template_created',
        targetType: 'template',
        targetId: template.id,
        metadata: { name: template.name },
        ip: req.ip,
      });
      res.status(201).json({ template });
    }),
  );

  r.put(
    '/templates/:id',
    asyncHandler(async (req, res) => {
      const id = req.params.id!;
      const body = parse(UpdateTemplateRequestSchema, req.body);
      const { template, newVersionNumber } = await updateTemplate(req.user!.id, id, body);
      // Live propagation: notify open workspaces that this template changed.
      await publishBroadcast('template_updated', {
        templateId: id,
        name: template.name,
        versionNumber: newVersionNumber,
      });
      await writeAudit({
        actorId: req.user!.id,
        action: 'template_updated',
        targetType: 'template',
        targetId: id,
        metadata: { versionNumber: newVersionNumber },
        ip: req.ip,
      });
      res.json({ template });
    }),
  );

  r.delete(
    '/templates/:id',
    asyncHandler(async (req, res) => {
      const id = req.params.id!;
      const name = (await getTemplateName(id)) ?? 'template';
      await softDeleteTemplate(id);
      await publishBroadcast('template_updated', { templateId: id, name, versionNumber: 0 });
      await writeAudit({
        actorId: req.user!.id,
        action: 'template_deleted',
        targetType: 'template',
        targetId: id,
        ip: req.ip,
      });
      res.json({ ok: true });
    }),
  );

  // --- Audit log feed (recent activity) ---
  r.get(
    '/audit',
    asyncHandler(async (req, res) => {
      const limit = Math.min(Number.parseInt(String(req.query.limit ?? '50'), 10) || 50, 200);
      const rows = await getDb()
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          actorName: users.fullName,
          targetType: auditLogs.targetType,
          targetId: auditLogs.targetId,
          metadata: auditLogs.metadata,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .leftJoin(users, eq(users.id, auditLogs.actorId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(limit);
      res.json({
        entries: rows.map((x) => ({ ...x, id: Number(x.id), createdAt: x.createdAt.toISOString() })),
      });
    }),
  );

  return r;
}
