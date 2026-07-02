'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  Clock,
  FileText,
  LayoutTemplate,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { Template } from '@scribe/shared';
import { useAdminTemplates } from '../../../lib/hooks';
import { apiJson, ApiError } from '../../../lib/api';
import { formatRelative } from '../../../lib/format';
import { Button } from '../../../components/ui/button';
import { Input, Textarea, Label } from '../../../components/ui/input';
import { Badge } from '../../../components/ui/badge';
import { Skeleton, EmptyState } from '../../../components/ui/misc';
import { useToast } from '../../../components/ui/toast';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from '../../../components/ui/dialog';
import { PageHeader } from '../../../components/admin/page-header';

export default function TemplatesPage() {
  const { data: templates, isLoading, isError } = useAdminTemplates();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Template | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Template | null>(null);

  function openNew() {
    setEditing(null);
    setEditorOpen(true);
  }

  function openEdit(t: Template) {
    setEditing(t);
    setEditorOpen(true);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin"
        icon={LayoutTemplate}
        title="Note templates"
        description="Prompt templates that shape note generation. Edits take effect on providers’ next generation immediately."
        action={
          <Button onClick={openNew}>
            <Plus className="h-4 w-4" />
            New template
          </Button>
        }
      />

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-xl border border-border bg-card p-5 shadow-soft">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-24" />
                </div>
                <Skeleton className="h-8 w-16 rounded-md" />
              </div>
              <Skeleton className="mt-4 h-3 w-full" />
              <Skeleton className="mt-2 h-3 w-5/6" />
              <Skeleton className="mt-2 h-3 w-2/3" />
            </div>
          ))}
        </div>
      ) : (templates ?? []).length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title={isError ? 'Could not load templates' : 'No templates yet'}
          description={
            isError
              ? 'Something went wrong fetching templates.'
              : 'Create a template to standardize how notes are generated.'
          }
          action={
            !isError ? (
              <Button size="sm" onClick={openNew}>
                <Plus className="h-4 w-4" />
                New template
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {(templates ?? []).map((t) => (
            <TemplateCard
              key={t.id}
              template={t}
              onEdit={() => openEdit(t)}
              onDelete={() => setDeleteTarget(t)}
            />
          ))}
        </div>
      )}

      <TemplateEditorDialog
        key={editing?.id ?? 'new'}
        open={editorOpen}
        onOpenChange={setEditorOpen}
        template={editing}
      />
      <DeleteTemplateDialog template={deleteTarget} onClose={() => setDeleteTarget(null)} />
    </div>
  );
}

function TemplateCard({
  template: t,
  onEdit,
  onDelete,
}: {
  template: Template;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="group flex flex-col rounded-xl border border-border bg-card shadow-soft transition-colors hover:border-input">
      <div className="flex items-start justify-between gap-3 border-b border-border p-5">
        <div className="min-w-0 space-y-2">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-inset ring-primary/15">
              <FileText className="h-4 w-4" />
            </span>
            <h3 className="truncate text-sm font-semibold tracking-tight text-foreground">
              {t.name}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {t.encounterType && <Badge tone="info">{t.encounterType}</Badge>}
            <Badge tone="neutral" className="tnum">
              v{t.currentVersionNumber}
            </Badge>
            <Badge tone={t.isActive ? 'success' : 'warning'}>
              {t.isActive ? 'Active' : 'Inactive'}
            </Badge>
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Edit ${t.name}`}
            title="Edit"
            onClick={onEdit}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Delete ${t.name}`}
            title="Delete"
            onClick={onDelete}
          >
            <Trash2 className="h-4 w-4 text-critical" />
          </Button>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <details className="group/disc rounded-lg border border-border bg-surface/50">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 [&::-webkit-details-marker]:hidden">
            <span className="text-2xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
              System prompt
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open/disc:rotate-180" />
          </summary>
          <p className="scroll-thin max-h-64 overflow-y-auto whitespace-pre-wrap border-t border-border px-3 py-3 font-mono text-xs leading-relaxed text-foreground/80">
            {t.promptBody}
          </p>
        </details>

        <p className="mt-auto flex items-center gap-1.5 text-2xs text-muted-foreground">
          <Clock className="h-3 w-3" />
          Updated <span className="tnum">{formatRelative(t.updatedAt)}</span>
        </p>
      </div>
    </div>
  );
}

function TemplateEditorDialog({
  open,
  onOpenChange,
  template,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  template: Template | null;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const isEdit = !!template;
  const [name, setName] = useState(template?.name ?? '');
  const [encounterType, setEncounterType] = useState(template?.encounterType ?? '');
  const [promptBody, setPromptBody] = useState(template?.promptBody ?? '');
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    const trimmedType = encounterType.trim();
    try {
      if (isEdit && template) {
        await apiJson(`/api/admin/templates/${template.id}`, {
          method: 'PUT',
          body: {
            name: name.trim(),
            encounterType: trimmedType || null,
            promptBody,
          },
        });
      } else {
        await apiJson('/api/admin/templates', {
          method: 'POST',
          body: {
            name: name.trim(),
            ...(trimmedType ? { encounterType: trimmedType } : {}),
            promptBody,
          },
        });
      }
      await qc.invalidateQueries({ queryKey: ['admin-templates'] });
      toast({
        title: isEdit ? 'Template updated' : 'Template created',
        description: isEdit
          ? 'Changes apply on providers’ next generation.'
          : `${name.trim()} is ready to use.`,
        variant: 'success',
      });
      onOpenChange(false);
    } catch (err) {
      toast({
        title: isEdit ? 'Could not update template' : 'Could not create template',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit template' : 'New template'}</DialogTitle>
          <DialogDescription>
            Edits take effect on providers&apos; next generation immediately.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="tpl-name">Name</Label>
              <Input
                id="tpl-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="General SOAP note"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tpl-type">Encounter type (optional)</Label>
              <Input
                id="tpl-type"
                value={encounterType}
                onChange={(e) => setEncounterType(e.target.value)}
                placeholder="e.g. Follow-up, Annual physical"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tpl-body">Prompt body</Label>
            <Textarea
              id="tpl-body"
              required
              rows={12}
              value={promptBody}
              onChange={(e) => setPromptBody(e.target.value)}
              className="min-h-[12rem] font-mono text-xs leading-relaxed"
              placeholder="Instructions that guide how the SOAP note is generated…"
            />
            <p className="text-2xs text-muted-foreground">
              Minimum 10 characters. This text is sent to the model when generating notes.
            </p>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" loading={submitting}>
              {isEdit ? 'Save changes' : 'Create template'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteTemplateDialog({
  template,
  onClose,
}: {
  template: Template | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [submitting, setSubmitting] = useState(false);

  async function onConfirm() {
    if (!template) return;
    setSubmitting(true);
    try {
      await apiJson(`/api/admin/templates/${template.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['admin-templates'] });
      toast({
        title: 'Template deleted',
        description: `${template.name} has been removed.`,
        variant: 'success',
      });
      onClose();
    } catch (err) {
      toast({
        title: 'Could not delete template',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={!!template} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete template</DialogTitle>
          <DialogDescription>
            Delete <span className="font-medium text-foreground">{template?.name}</span>? Providers
            will no longer be able to select it. This cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="danger" loading={submitting} onClick={onConfirm}>
            Delete template
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
