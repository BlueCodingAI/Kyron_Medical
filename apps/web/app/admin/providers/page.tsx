'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal, Plus, Power, ShieldCheck, Stethoscope, Users } from 'lucide-react';
import type { ProviderRow } from '@scribe/shared';
import { useProviders } from '../../../lib/hooks';
import { apiJson, ApiError } from '../../../lib/api';
import { formatDate, initials } from '../../../lib/format';
import { cn } from '../../../lib/cn';
import { Button } from '../../../components/ui/button';
import { Input, Label } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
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
import {
  Dropdown,
  DropdownTrigger,
  DropdownContent,
  DropdownItem,
} from '../../../components/ui/dropdown';
import { PageHeader } from '../../../components/admin/page-header';

export default function ProvidersPage() {
  const { data: providers, isLoading, isError } = useProviders();
  const [addOpen, setAddOpen] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<ProviderRow | null>(null);

  const rows = providers ?? [];
  const activeCount = rows.filter((p) => p.isActive).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        icon={Users}
        title="Providers"
        description="Manage clinician accounts, roles, and access."
        action={
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" />
            Add provider
          </Button>
        }
      />

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-soft">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">Roster</h2>
          {!isLoading && rows.length > 0 && (
            <span className="tnum text-2xs font-medium text-muted-foreground">
              {activeCount} active · {rows.length} total
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-2xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2.5 font-medium">Clinician</th>
                <th className="px-4 py-2.5 font-medium">Role</th>
                <th className="px-4 py-2.5 text-right font-medium">Encounters</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Joined</th>
                <th className="px-4 py-2.5 text-right font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Skeleton className="h-9 w-9 rounded-lg" />
                        <div className="space-y-1.5">
                          <Skeleton className="h-3.5 w-32" />
                          <Skeleton className="h-3 w-44" />
                        </div>
                      </div>
                    </td>
                    {Array.from({ length: 5 }).map((__, j) => (
                      <td key={j} className="px-4 py-3">
                        <Skeleton className="h-4 w-20" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10">
                    <EmptyState
                      icon={<Users className="h-6 w-6" />}
                      title={isError ? 'Could not load providers' : 'No providers yet'}
                      description={
                        isError
                          ? 'Something went wrong fetching the roster.'
                          : 'Add your first clinician to get started.'
                      }
                      action={
                        !isError ? (
                          <Button size="sm" onClick={() => setAddOpen(true)}>
                            <Plus className="h-4 w-4" />
                            Add provider
                          </Button>
                        ) : undefined
                      }
                    />
                  </td>
                </tr>
              ) : (
                rows.map((p) => {
                  const isAdmin = p.role === 'admin';
                  return (
                    <tr key={p.id} className="transition-colors hover:bg-muted/50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span
                            className={cn(
                              'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-2xs font-semibold ring-1 ring-inset',
                              isAdmin
                                ? 'bg-accent/10 text-accent ring-accent/20'
                                : 'bg-primary/10 text-primary ring-primary/15',
                            )}
                          >
                            {initials(p.fullName)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">{p.fullName}</p>
                            <p className="tnum truncate text-xs text-muted-foreground">{p.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={isAdmin ? 'primary' : 'neutral'}>
                          {isAdmin ? (
                            <>
                              <ShieldCheck className="h-3 w-3" />
                              Admin
                            </>
                          ) : (
                            <>
                              <Stethoscope className="h-3 w-3" />
                              Provider
                            </>
                          )}
                        </Badge>
                      </td>
                      <td className="tnum px-4 py-3 text-right text-foreground">
                        {p.encounterCount}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={p.isActive ? 'success' : 'critical'}>
                          {p.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="tnum px-4 py-3 text-muted-foreground">
                        {formatDate(p.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Dropdown>
                          <DropdownTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label="Provider actions">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownTrigger>
                          <DropdownContent>
                            {p.isActive ? (
                              <DropdownItem danger onSelect={() => setConfirmTarget(p)}>
                                <Power className="h-4 w-4" />
                                Deactivate
                              </DropdownItem>
                            ) : (
                              <DropdownItem onSelect={() => setConfirmTarget(p)}>
                                <Power className="h-4 w-4" />
                                Reactivate
                              </DropdownItem>
                            )}
                          </DropdownContent>
                        </Dropdown>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <AddProviderDialog open={addOpen} onOpenChange={setAddOpen} />
      <ConfirmStatusDialog
        provider={confirmTarget}
        onClose={() => setConfirmTarget(null)}
      />
    </div>
  );
}

function AddProviderDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'provider' | 'admin'>('provider');
  const [submitting, setSubmitting] = useState(false);

  function reset() {
    setEmail('');
    setFullName('');
    setPassword('');
    setRole('provider');
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiJson('/api/admin/providers', {
        method: 'POST',
        body: { email: email.trim(), fullName: fullName.trim(), password, role },
      });
      await qc.invalidateQueries({ queryKey: ['providers'] });
      toast({
        title: 'Provider added',
        description: `${fullName.trim()} can now sign in.`,
        variant: 'success',
      });
      reset();
      onOpenChange(false);
    } catch (err) {
      toast({
        title: 'Could not add provider',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add provider</DialogTitle>
          <DialogDescription>
            Create a clinician account. They&apos;ll sign in with the email and password you set.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="np-name">Full name</Label>
            <Input
              id="np-name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Dr. Jane Smith"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="np-email">Email</Label>
            <Input
              id="np-email"
              type="email"
              required
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jane.smith@kyronmedical.com"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="np-password">Temporary password</Label>
            <Input
              id="np-password"
              type="password"
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="np-role">Role</Label>
            <Select
              id="np-role"
              value={role}
              onChange={(e) => setRole(e.target.value as 'provider' | 'admin')}
            >
              <option value="provider">Provider</option>
              <option value="admin">Admin</option>
            </Select>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" loading={submitting}>
              Add provider
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmStatusDialog({
  provider,
  onClose,
}: {
  provider: ProviderRow | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [submitting, setSubmitting] = useState(false);

  const deactivating = provider?.isActive ?? false;

  async function onConfirm() {
    if (!provider) return;
    setSubmitting(true);
    try {
      const action = deactivating ? 'deactivate' : 'reactivate';
      const res = await apiJson<{ ok: boolean; sessionsRevoked?: number }>(
        `/api/admin/providers/${provider.id}/${action}`,
        { method: 'POST' },
      );
      await qc.invalidateQueries({ queryKey: ['providers'] });
      if (deactivating) {
        const revoked = res.sessionsRevoked ?? 0;
        toast({
          title: 'Provider deactivated',
          description: `${provider.fullName} can no longer sign in. ${revoked} active session${
            revoked === 1 ? '' : 's'
          } revoked.`,
          variant: 'warning',
        });
      } else {
        toast({
          title: 'Provider reactivated',
          description: `${provider.fullName} can sign in again.`,
          variant: 'success',
        });
      }
      onClose();
    } catch (err) {
      toast({
        title: 'Action failed',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'critical',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={!!provider} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{deactivating ? 'Deactivate provider' : 'Reactivate provider'}</DialogTitle>
          <DialogDescription>
            {deactivating ? (
              <>
                {provider?.fullName} will be signed out everywhere and blocked from signing in.
                Their encounters are preserved. This can be reversed.
              </>
            ) : (
              <>{provider?.fullName} will regain access and be able to sign in again.</>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={deactivating ? 'danger' : 'primary'}
            loading={submitting}
            onClick={onConfirm}
          >
            {deactivating ? 'Deactivate' : 'Reactivate'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
