'use client';

import { ShieldCheck, Stethoscope } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { RouteGuard } from '../../components/route-guard';
import { AppShell, type NavItem } from '../../components/app-shell';
import { RealtimeEvents } from '../../components/realtime-events';
import { CommandPaletteProvider } from '../../components/command-palette';

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const nav: NavItem[] =
    user?.role === 'admin'
      ? [
          { href: '/workspace', label: 'Workspace', icon: Stethoscope },
          { href: '/admin', label: 'Admin console', icon: ShieldCheck },
        ]
      : [{ href: '/workspace', label: 'Workspace', icon: Stethoscope }];

  return (
    <RouteGuard>
      <CommandPaletteProvider>
        <AppShell nav={nav}>
          <RealtimeEvents />
          {children}
        </AppShell>
      </CommandPaletteProvider>
    </RouteGuard>
  );
}
