'use client';

import { BarChart3, ClipboardList, FileText, ScrollText, Users } from 'lucide-react';
import { RouteGuard } from '../../components/route-guard';
import { AppShell, type NavItem } from '../../components/app-shell';
import { RealtimeEvents } from '../../components/realtime-events';
import { CommandPaletteProvider } from '../../components/command-palette';

const NAV: NavItem[] = [
  { href: '/admin', label: 'Encounters', icon: ClipboardList },
  { href: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
  { href: '/admin/providers', label: 'Providers', icon: Users },
  { href: '/admin/templates', label: 'Templates', icon: FileText },
  { href: '/admin/audit', label: 'Audit log', icon: ScrollText },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <RouteGuard role="admin">
      <CommandPaletteProvider>
        <AppShell nav={NAV}>
          <RealtimeEvents />
          {children}
        </AppShell>
      </CommandPaletteProvider>
    </RouteGuard>
  );
}
