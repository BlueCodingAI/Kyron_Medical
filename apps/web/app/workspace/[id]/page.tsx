'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  CircleAlert,
  FileText,
  History as HistoryIcon,
  Loader2,
  Save,
  Sparkles,
  StopCircle,
  X,
} from 'lucide-react';
import type { Icd10Suggestion, RedFlag, SoapSection } from '@scribe/shared';
import { SOAP_SECTIONS } from '@scribe/shared';
import { apiJson, ApiError } from '../../../lib/api';
import { useDraft, useEncounter, useTemplates } from '../../../lib/hooks';
import { useGeneration } from '../../../lib/useGeneration';
import { formatRelative } from '../../../lib/format';
import { cn } from '../../../lib/cn';
import { Button } from '../../../components/ui/button';
import { Select } from '../../../components/ui/select';
import { Label } from '../../../components/ui/input';
import { Badge } from '../../../components/ui/badge';
import { PageLoader } from '../../../components/ui/misc';
import { useToast } from '../../../components/ui/toast';
import { RedFlagBanner } from '../../../components/workspace/red-flag-banner';
import { Icd10Widget } from '../../../components/workspace/icd10-widget';
import { VersionHistory } from '../../../components/workspace/version-history';
import { AutoTextarea } from '../../../components/workspace/auto-textarea';
import { GenerationStatus } from '../../../components/workspace/generation-status';

type Sections = Record<SoapSection, string>;
const EMPTY: Sections = { subjective: '', objective: '', assessment: '', plan: '' };

const SECTION_META: Record<SoapSection, { letter: string; label: string; hint: string }> = {
  subjective: { letter: 'S', label: 'Subjective', hint: 'History, symptoms & patient-reported context' },
  objective: { letter: 'O', label: 'Objective', hint: 'Exam findings, vitals & measurable data' },
  assessment: { letter: 'A', label: 'Assessment', hint: 'Clinical impression with ICD-10 diagnoses' },
  plan: { letter: 'P', label: 'Plan', hint: 'Treatment, follow-up & return precautions' },
};

export default function EncounterWorkspace() {
  const params = useParams<{ id: string }>();
  const encounterId = params.id;
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: encounter, isLoading: encLoading } = useEncounter(encounterId);
  const { data: draft, isLoading: draftLoading } = useDraft(encounterId);
  const { data: templates } = useTemplates();

  const [note, setNote] = useState<Sections>(EMPTY);
  const [codes, setCodes] = useState<Icd10Suggestion[]>([]);
  const [redFlags, setRedFlags] = useState<RedFlag[]>([]);
  const [transcript, setTranscript] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [rejection, setRejection] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);

  const aiGenRef = useRef(false);
  const initedRef = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const gen = useGeneration(encounterId, {
    onSectionStart: (s) => setNote((p) => ({ ...p, [s]: '' })),
    onToken: (s, t) => setNote((p) => ({ ...p, [s]: p[s] + t })),
    onIcd10: (s) => setCodes((p) => (p.some((c) => c.code === s.code) ? p : [...p, s])),
    onRedFlags: (f) => setRedFlags(f),
    onComplete: (n) => {
      setNote({ subjective: n.subjective, objective: n.objective, assessment: n.assessment, plan: n.plan });
      setCodes(n.icd10Codes);
      aiGenRef.current = true;
    },
    onReject: (m) => setRejection(m),
  });

  // Hydrate local state from the persisted draft exactly once (cross-device restore).
  useEffect(() => {
    if (!draft || initedRef.current) return;
    initedRef.current = true;
    setTranscript(draft.transcript ?? '');
    setTemplateId(draft.selectedTemplateId ?? '');
    setRedFlags(draft.redFlags ?? []);
    if (draft.draftNote) {
      setNote({
        subjective: draft.draftNote.subjective ?? '',
        objective: draft.draftNote.objective ?? '',
        assessment: draft.draftNote.assessment ?? '',
        plan: draft.draftNote.plan ?? '',
      });
      setCodes(draft.draftNote.icd10Codes ?? []);
    }
  }, [draft]);

  // Debounced autosave of the draft (skipped during streaming).
  useEffect(() => {
    if (!initedRef.current || gen.phase === 'streaming') return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        const res = await apiJson<{ lastSavedAt: string }>(`/api/encounters/${encounterId}/draft`, {
          method: 'PUT',
          body: {
            transcript,
            selectedTemplateId: templateId || null,
            draftNote: { ...note, icd10Codes: codes },
          },
        });
        setDraftSavedAt(res.lastSavedAt);
      } catch {
        /* autosave is best-effort; the user can still save a version */
      }
    }, 800);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transcript, templateId, note, codes, gen.phase]);

  function onGenerate() {
    if (!transcript.trim()) return;
    setRejection(null);
    setCodes([]);
    setRedFlags([]);
    setNote(EMPTY);
    void gen.start(templateId || null);
  }

  function appendCode(code: string, description: string) {
    setCodes((p) => (p.some((c) => c.code === code) ? p : [...p, { code, description }]));
  }
  function removeCode(code: string) {
    setCodes((p) => p.filter((c) => c.code !== code));
  }

  const canSave = note.assessment.trim().length > 0 && codes.length > 0;

  async function onSave() {
    if (!canSave) {
      toast({
        title: 'Cannot save yet',
        description: 'An Assessment and at least one ICD-10 code are required.',
        variant: 'warning',
      });
      return;
    }
    setSaving(true);
    try {
      const res = await apiJson<{ version: { versionNumber: number } }>(
        `/api/encounters/${encounterId}/versions`,
        {
          method: 'POST',
          body: {
            subjective: note.subjective,
            objective: note.objective,
            assessment: note.assessment,
            plan: note.plan,
            icd10Codes: codes.map((c) => ({ code: c.code, description: c.description })),
            isAiGenerated: aiGenRef.current,
          },
        },
      );
      toast({ title: `Saved version ${res.version.versionNumber}`, variant: 'success' });
      queryClient.invalidateQueries({ queryKey: ['versions', encounterId] });
      queryClient.invalidateQueries({ queryKey: ['encounter', encounterId] });
      queryClient.invalidateQueries({ queryKey: ['encounters'] });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        // Non-happy path: session expired mid-save. The draft is already persisted
        // server-side and in local state, so nothing is lost.
        toast({
          title: 'Session expired',
          description: 'Your draft is saved. Sign in again to finalize this version — no work was lost.',
          variant: 'warning',
          durationMs: 8000,
        });
      } else {
        toast({
          title: 'Could not save',
          description: err instanceof ApiError ? err.message : 'Please try again.',
          variant: 'critical',
        });
      }
    } finally {
      setSaving(false);
    }
  }

  if (encLoading || draftLoading) return <PageLoader label="Loading encounter…" />;
  if (!encounter) return <PageLoader label="Encounter not found" />;

  const streaming = gen.phase === 'streaming';
  const words = transcript.trim() ? transcript.trim().split(/\s+/).length : 0;
  const hasNote = Object.values(note).some((v) => v.trim().length > 0);

  return (
    <div className="space-y-5">
      {/* Encounter header */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3 pr-4 shadow-soft sm:gap-4">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => router.push('/workspace')}
          aria-label="Back to encounters"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-sm font-semibold text-primary ring-1 ring-inset ring-primary/15">
          {encounter.patient.firstName.charAt(0)}
          {encounter.patient.lastName.charAt(0)}
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight text-foreground">
              {encounter.patient.lastName}, {encounter.patient.firstName}
            </h1>
            {encounter.patient.priorEncounterCount > 0 && (
              <Badge tone="info">
                <HistoryIcon className="h-3 w-3" /> Returning · {encounter.patient.priorEncounterCount} prior
              </Badge>
            )}
            <Badge tone={encounter.status === 'finalized' ? 'success' : 'warning'}>
              {encounter.status === 'finalized' ? 'Finalized' : 'Draft'}
            </Badge>
          </div>
          <p className="tnum mt-0.5 text-xs text-muted-foreground">
            DOB {encounter.patient.dob}
            {draftSavedAt && (
              <span className="ml-2 inline-flex items-center gap-1 text-success">
                <CheckCircle2 className="h-3 w-3" /> Draft saved {formatRelative(draftSavedAt)}
              </span>
            )}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="ghost" onClick={() => router.push(`/patients/${encounter.patient.id}`)}>
            <Activity className="h-4 w-4" /> Timeline
          </Button>
          <Button variant="outline" onClick={() => setHistoryOpen(true)}>
            <HistoryIcon className="h-4 w-4" /> History
          </Button>
          <Button onClick={onSave} loading={saving} disabled={!canSave || streaming}>
            <Save className="h-4 w-4" /> Save note
          </Button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: input */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-xl border border-border bg-card shadow-soft">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-muted-foreground" />
                <h2 className="text-sm font-semibold tracking-tight text-foreground">Encounter input</h2>
              </div>
              <span className="tnum text-2xs text-muted-foreground">{words} words</span>
            </div>

            <div className="space-y-4 p-4">
              <div className="space-y-1.5">
                <Label htmlFor="template">Note template</Label>
                <Select
                  id="template"
                  value={templateId}
                  onChange={(e) => setTemplateId(e.target.value)}
                  disabled={streaming}
                >
                  <option value="">Default clinical format</option>
                  {templates?.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="transcript">Transcript / observations</Label>
                <textarea
                  id="transcript"
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  disabled={streaming}
                  placeholder="Paste the visit transcript or type freeform clinical observations…"
                  className="scroll-thin min-h-[300px] w-full rounded-md border border-input bg-background px-3 py-2.5 text-sm leading-relaxed text-foreground shadow-soft transition-colors placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-70"
                />
              </div>

              {streaming ? (
                <Button variant="outline" className="w-full" onClick={() => gen.abort()}>
                  <StopCircle className="h-4 w-4" /> Stop generation
                </Button>
              ) : (
                <Button
                  className="w-full"
                  size="lg"
                  onClick={onGenerate}
                  disabled={!transcript.trim()}
                >
                  <Sparkles className="h-4 w-4" /> Generate SOAP note
                </Button>
              )}
            </div>
          </div>

          {streaming && <GenerationStatus statusPhase={gen.statusPhase} message={gen.statusMessage} />}

          <RedFlagBanner flags={redFlags} />
        </div>

        {/* Right: SOAP note document */}
        <div className="lg:col-span-7">
          {rejection && (
            <div className="mb-4 flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/5 p-4">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div>
                <p className="text-sm font-semibold text-foreground">No note generated</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{rejection}</p>
              </div>
            </div>
          )}

          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
            <div className="flex items-center justify-between border-b border-border bg-surface/50 px-5 py-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold tracking-tight text-foreground">SOAP note</h2>
                {aiGenRef.current && (
                  <Badge tone="primary">
                    <Sparkles className="h-3 w-3" /> AI-generated
                  </Badge>
                )}
              </div>
              {streaming && (
                <span className="flex items-center gap-1.5 text-2xs font-medium text-primary">
                  <Loader2 className="h-3 w-3 animate-spin" /> Streaming…
                </span>
              )}
            </div>

            {!hasNote && !streaming ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-surface text-muted-foreground">
                  <FileText className="h-6 w-6" />
                </span>
                <p className="text-sm font-medium text-foreground">Your SOAP note appears here</p>
                <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
                  Add a transcript and click <span className="font-medium text-foreground">Generate</span> —
                  sections stream in live and stay fully editable before you save.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {SOAP_SECTIONS.map((section) => {
                  const meta = SECTION_META[section];
                  const isActive = streaming && gen.activeSection === section;
                  return (
                    <div key={section} className="p-4 sm:p-5">
                      <div className="mb-2 flex items-center gap-2.5">
                        <span
                          className={cn(
                            'flex h-6 w-6 items-center justify-center rounded-md text-xs font-semibold ring-1 ring-inset transition-colors',
                            isActive
                              ? 'bg-primary text-primary-foreground ring-primary'
                              : 'bg-primary/10 text-primary ring-primary/15',
                          )}
                        >
                          {meta.letter}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold leading-none text-foreground">
                            {meta.label}
                          </p>
                          <p className="mt-1 text-2xs text-muted-foreground">{meta.hint}</p>
                        </div>
                        {isActive && (
                          <span className="ml-auto flex items-center gap-1 text-2xs font-medium text-primary">
                            <Loader2 className="h-3 w-3 animate-spin" /> writing
                          </span>
                        )}
                      </div>

                      <AutoTextarea
                        value={note[section]}
                        onChange={(e) => setNote((p) => ({ ...p, [section]: e.target.value }))}
                        placeholder={streaming ? '' : `Write the ${meta.label.toLowerCase()} section…`}
                        minRows={section === 'assessment' ? 4 : 3}
                        className={cn(isActive && 'ring-1 ring-primary/40')}
                      />

                      {section === 'assessment' && (
                        <div className="mt-3 space-y-2.5">
                          {codes.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {codes.map((c) => (
                                <span
                                  key={c.code}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/5 py-1 pl-2.5 pr-1 text-xs"
                                  title={c.description}
                                >
                                  <span className="tnum font-semibold text-primary">{c.code}</span>
                                  <span className="max-w-[14rem] truncate text-muted-foreground">
                                    {c.description}
                                  </span>
                                  <button
                                    onClick={() => removeCode(c.code)}
                                    className="rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-critical/10 hover:text-critical"
                                    aria-label={`Remove ${c.code}`}
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                          {!canSave && !streaming && (
                            <p className="text-2xs text-muted-foreground">
                              An Assessment and at least one ICD-10 code are required to save.
                            </p>
                          )}
                          <Icd10Widget onAppend={appendCode} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <VersionHistory encounterId={encounterId} open={historyOpen} onOpenChange={setHistoryOpen} />
    </div>
  );
}
