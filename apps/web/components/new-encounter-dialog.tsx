'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, FileText, History, KeyRound, UserPlus } from 'lucide-react';
import type { EncounterSummary } from '@scribe/shared';
import { apiJson, ApiError } from '../lib/api';
import { useTemplates } from '../lib/hooks';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from './ui/dialog';
import { Button } from './ui/button';
import { Input, Label } from './ui/input';
import { Select } from './ui/select';
import { Badge } from './ui/badge';

interface LookupResult {
  matched: boolean;
  priorEncounterCount: number;
}

export function NewEncounterDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: templates } = useTemplates();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [dob, setDob] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Debounced returning-patient lookup once all three identity fields are filled.
  useEffect(() => {
    if (!firstName.trim() || !lastName.trim() || !dob) {
      setLookup(null);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await apiJson<LookupResult>('/api/patients/lookup', {
          method: 'POST',
          body: { firstName: firstName.trim(), lastName: lastName.trim(), dob },
          signal: ctrl.signal,
        });
        setLookup(res);
      } catch {
        /* ignore lookup errors */
      }
    }, 450);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [firstName, lastName, dob]);

  async function onCreate() {
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiJson<{ encounter: EncounterSummary }>('/api/encounters', {
        method: 'POST',
        body: {
          patient: { firstName: firstName.trim(), lastName: lastName.trim(), dob },
          templateId: templateId || null,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ['encounters'] });
      onOpenChange(false);
      router.push(`/workspace/${res.encounter.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start the encounter.');
    } finally {
      setSubmitting(false);
    }
  }

  const ready = firstName.trim() && lastName.trim() && dob;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-inset ring-primary/15">
              <UserPlus className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <DialogTitle>New encounter</DialogTitle>
              <DialogDescription>Start a chart-ready SOAP note for a patient.</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-card p-4 shadow-soft">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-2xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Patient identity
              </p>
              <span className="inline-flex items-center gap-1.5 text-2xs text-muted-foreground">
                <KeyRound className="h-3 w-3" />
                Match key
              </span>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="fn">First name</Label>
                  <Input
                    id="fn"
                    autoComplete="off"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ln">Last name</Label>
                  <Input
                    id="ln"
                    autoComplete="off"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dob">Date of birth</Label>
                <Input
                  id="dob"
                  type="date"
                  className="tnum"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                />
              </div>
            </div>

            <p className="mt-3 text-2xs leading-relaxed text-muted-foreground">
              Name and date of birth are the match key — prior notes on record are linked
              automatically so past visits inform generation.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="tmpl">Note template</Label>
            <Select id="tmpl" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              <option value="">Default clinical format</option>
              {templates?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </div>

          {lookup?.matched && (
            <div className="flex items-start gap-3 rounded-xl border border-info/30 bg-info/5 p-3 text-sm text-foreground">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-info/10 text-info ring-1 ring-inset ring-info/20">
                <History className="h-4 w-4" />
              </span>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-foreground">Returning patient</p>
                  <Badge tone="info">
                    <span className="tnum">{lookup.priorEncounterCount}</span> prior{' '}
                    {lookup.priorEncounterCount === 1 ? 'note' : 'notes'}
                  </Badge>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  History on record will inform generation and be linked to this encounter.
                </p>
              </div>
            </div>
          )}
          {lookup && !lookup.matched && ready && (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3 text-sm text-muted-foreground">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground ring-1 ring-inset ring-border">
                <FileText className="h-4 w-4" />
              </span>
              <span>First-time patient — a new chart will be created.</span>
            </div>
          )}

          {error && (
            <p className="animate-fade-in rounded-md border border-critical/30 bg-critical/5 px-3 py-2 text-sm text-critical">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={onCreate} loading={submitting} disabled={!ready}>
            Start encounter
            {!submitting && <ArrowRight className="h-4 w-4" />}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
