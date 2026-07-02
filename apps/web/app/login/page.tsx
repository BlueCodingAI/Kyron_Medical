'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity,
  ArrowRight,
  AudioLines,
  Database,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { ApiError } from '../../lib/api';
import { Button } from '../../components/ui/button';
import { Input, Label } from '../../components/ui/input';
import { ThemeToggle } from '../../components/theme-toggle';
import { cn } from '../../lib/cn';

interface DemoAccount {
  role: 'Provider' | 'Admin';
  specialty: string;
  fullName: string;
  email: string;
  password: string;
}

// Demo autofill passwords are env-driven so they always match the API's seed
// (apps/api SEED_PROVIDER_PASSWORD / SEED_ADMIN_PASSWORD). Set the matching
// NEXT_PUBLIC_DEMO_* values in apps/web/.env.local; fallbacks are the seed defaults.
const DEMO_PROVIDER_PASSWORD =
  process.env.NEXT_PUBLIC_DEMO_PROVIDER_PASSWORD ?? 'Provider!Demo123';
const DEMO_ADMIN_PASSWORD = process.env.NEXT_PUBLIC_DEMO_ADMIN_PASSWORD ?? 'Admin!Demo123';

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    role: 'Provider',
    specialty: 'Internal Medicine',
    fullName: 'Dr. Maya Chen',
    email: 'dr.chen@kyronmedical.com',
    password: DEMO_PROVIDER_PASSWORD,
  },
  {
    role: 'Provider',
    specialty: 'Family Medicine',
    fullName: 'Dr. Daniel Okafor',
    email: 'dr.okafor@kyronmedical.com',
    password: DEMO_PROVIDER_PASSWORD,
  },
  {
    role: 'Admin',
    specialty: 'Practice Manager',
    fullName: 'Avery Admin',
    email: 'admin@kyronmedical.com',
    password: DEMO_ADMIN_PASSWORD,
  },
];

const FEATURES = [
  { icon: AudioLines, text: 'Real-time streaming SOAP generation — no spinner-then-dump' },
  { icon: Sparkles, text: 'Patient-history-aware, semantically-ranked ICD-10 coding' },
  { icon: ShieldCheck, text: 'Every save is an immutable, audited note version' },
];

export default function LoginPage() {
  const { login, status, user } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (status === 'authed' && user) {
      router.replace(user.role === 'admin' ? '/admin' : '/workspace');
    }
  }, [status, user, router]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const u = await login(email.trim(), password);
      router.replace(u.role === 'admin' ? '/admin' : '/workspace');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemo(acct: DemoAccount) {
    setEmail(acct.email);
    setPassword(acct.password);
    setError(null);
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* Brand / value panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex xl:p-14">
        <div aria-hidden className="navy-grid pointer-events-none absolute inset-0 opacity-70" />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-primary/25 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-40 -left-24 h-96 w-96 rounded-full bg-accent/15 blur-3xl"
        />

        <div className="relative flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-glow">
            <Activity className="h-5 w-5" />
          </span>
          <div className="leading-none">
            <p className="text-base font-semibold tracking-tight">Kyron Medical</p>
            <p className="mt-1 text-[10px] font-medium uppercase tracking-[0.16em] text-sidebar-muted">
              AI Clinical Documentation
            </p>
          </div>
        </div>

        <div className="relative max-w-lg">
          <h1 className="text-[2.6rem] font-semibold leading-[1.08] tracking-tight text-white">
            Documentation should feel <span className="text-accent">invisible</span>
          </h1>
          <p className="mt-5 text-[15px] leading-relaxed text-sidebar-foreground/75">
            Turn a raw encounter transcript into a chart-ready SOAP note in seconds — with
            semantically ranked ICD-10 suggestions, full version history, and prior-visit context
            injected automatically.
          </p>
          <ul className="mt-9 space-y-3.5">
            {FEATURES.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3 text-sm text-sidebar-foreground/90">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-sidebar-accent ring-1 ring-inset ring-white/10">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="pt-1">{text}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative flex items-center gap-4 text-[11px] text-sidebar-muted">
          <span className="inline-flex items-center gap-1.5">
            <Database className="h-3.5 w-3.5" /> AWS EC2 · RDS · VPC-isolated
          </span>
          <span className="h-3 w-px bg-sidebar-border" />
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5" /> HIPAA-aware
          </span>
        </div>
      </div>

      {/* Form */}
      <div className="relative flex items-center justify-center px-6 py-12">
        <div className="absolute right-4 top-4">
          <ThemeToggle />
        </div>

        <div className="w-full max-w-sm animate-fade-in-up">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-glow">
              <Activity className="h-5 w-5" />
            </span>
            <span className="text-base font-semibold tracking-tight">Kyron Medical</span>
          </div>

          <h2 className="text-2xl font-semibold tracking-tight text-foreground">Welcome back</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Provider or Admin access to your clinical workspace.
          </p>

          <form onSubmit={onSubmit} className="mt-7 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@kyronmedical.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
              />
            </div>

            {error && (
              <p className="animate-fade-in rounded-md border border-critical/30 bg-critical/5 px-3 py-2 text-sm text-critical">
                {error}
              </p>
            )}

            <Button type="submit" className="w-full" size="lg" loading={submitting}>
              Sign in
              {!submitting && <ArrowRight className="h-4 w-4" />}
            </Button>
          </form>

          <div className="mt-8">
            <div className="flex items-center gap-3">
              <span className="h-px flex-1 bg-border" />
              <span className="text-2xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Demo accounts
              </span>
              <span className="h-px flex-1 bg-border" />
            </div>

            <div className="mt-3 space-y-2">
              {DEMO_ACCOUNTS.map((acct) => (
                <button
                  key={acct.email}
                  type="button"
                  onClick={() => fillDemo(acct)}
                  className="card-interactive group flex w-full items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-left shadow-soft hover:border-primary/40 hover:shadow-card"
                >
                  <span
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-xs font-semibold ring-1 ring-inset',
                      acct.role === 'Admin'
                        ? 'bg-accent/10 text-accent ring-accent/20'
                        : 'bg-primary/10 text-primary ring-primary/20',
                    )}
                  >
                    {acct.role === 'Admin' ? 'AD' : 'MD'}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {acct.role} · {acct.specialty}
                    </span>
                    <span className="tnum block truncate text-xs text-muted-foreground">
                      {acct.email}
                    </span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground/50 transition-colors group-hover:text-primary" />
                </button>
              ))}
            </div>

            <p className="mt-3 text-2xs leading-relaxed text-muted-foreground">
              Click an account to autofill credentials, then Sign in.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
