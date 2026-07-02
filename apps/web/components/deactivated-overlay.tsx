'use client';

import { useRouter } from 'next/navigation';
import { LogOut, ShieldAlert } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Button } from './ui/button';
import { Badge } from './ui/badge';

/**
 * Full-screen lock shown when an admin deactivates the provider mid-session
 * (pushed in real time over the events channel). The in-progress draft is
 * already persisted server-side, so no work is lost — this just blocks further
 * edits and routes the provider to re-authenticate.
 */
export function DeactivatedOverlay() {
  const { deactivatedReason, logout } = useAuth();
  const router = useRouter();
  if (!deactivatedReason) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-sidebar/70 px-4 backdrop-blur-sm">
      <div
        role="alertdialog"
        aria-labelledby="deactivated-title"
        aria-describedby="deactivated-reason"
        className="w-full max-w-md animate-scale-in overflow-hidden rounded-xl border border-border bg-card text-center shadow-elevated"
      >
        <div className="p-6 sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-critical/10 text-critical ring-1 ring-inset ring-critical/20">
            <ShieldAlert className="h-7 w-7" />
          </div>

          <Badge tone="critical" className="mt-5 uppercase tracking-[0.14em]">
            Account deactivated
          </Badge>

          <h2
            id="deactivated-title"
            className="mt-3 text-xl font-semibold tracking-tight text-foreground"
          >
            Your account has been deactivated
          </h2>

          <p id="deactivated-reason" className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {deactivatedReason}
          </p>

          <div className="mt-5 rounded-lg border border-border bg-surface px-4 py-3 text-left">
            <p className="text-xs leading-relaxed text-muted-foreground">
              Your in-progress work has been{' '}
              <span className="font-medium text-foreground">saved automatically</span> and will be
              here when access is restored. Sign out to return to the login screen.
            </p>
          </div>

          <Button
            className="mt-6 w-full"
            size="lg"
            onClick={async () => {
              await logout();
              router.replace('/login');
            }}
          >
            <LogOut className="h-4 w-4" />
            Return to sign in
          </Button>
        </div>
      </div>
    </div>
  );
}
