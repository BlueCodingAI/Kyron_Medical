'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity, ChevronsUpDown, LogOut, Menu, Search, X } from 'lucide-react';
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { useAuth } from '../lib/auth';
import { cn } from '../lib/cn';
import { initials } from '../lib/format';
import { useCommandPalette } from './command-palette';
import { ThemeToggle } from './theme-toggle';
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownSeparator,
  DropdownTrigger,
} from './ui/dropdown';

export interface NavItem {
  href: string;
  label: string;
  icon?: ComponentType<{ className?: string }>;
}

// Resolve exactly ONE active nav item: the most specific (longest) href that the
// current path matches. Prevents a root like "/admin" from staying highlighted on
// every "/admin/*" subpage alongside the real section.
function resolveActiveHref(pathname: string, nav: NavItem[]): string | null {
  const matches = nav.filter(
    (n) => pathname === n.href || pathname.startsWith(`${n.href}/`),
  );
  if (matches.length === 0) return null;
  return matches.reduce((best, n) => (n.href.length > best.href.length ? n : best)).href;
}

export function AppShell({ children, nav }: { children: ReactNode; nav: NavItem[] }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const palette = useCommandPalette();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Close the mobile drawer whenever the route changes.
  useEffect(() => setMobileOpen(false), [pathname]);

  const activeHref = resolveActiveHref(pathname, nav);
  const active = nav.find((n) => n.href === activeHref);

  return (
    <div className="min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        <SidebarContent nav={nav} activeHref={activeHref} onSearch={() => palette.open()} />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="lg:hidden">
          <div
            className="fixed inset-0 z-40 animate-fade-in bg-sidebar/60 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-sidebar-border bg-sidebar shadow-elevated">
            <SidebarContent
              nav={nav}
              activeHref={activeHref}
              onSearch={() => {
                setMobileOpen(false);
                palette.open();
              }}
              onClose={() => setMobileOpen(false)}
            />
          </aside>
        </div>
      )}

      {/* Main column */}
      <div className="flex min-h-screen flex-col lg:pl-60">
        <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur">
          <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button
              onClick={() => setMobileOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold tracking-tight text-foreground">
                {active?.label ?? 'Kyron Medical'}
              </h1>
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              <button
                onClick={() => palette.open()}
                className="hidden items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-muted-foreground shadow-soft transition-colors hover:border-input hover:text-foreground md:flex"
                aria-label="Search (Command+K)"
              >
                <Search className="h-3.5 w-3.5" />
                <span>Search patients, encounters…</span>
                <kbd className="ml-2 rounded border border-border bg-surface px-1.5 py-0.5 text-2xs">
                  ⌘K
                </kbd>
              </button>
              <button
                onClick={() => palette.open()}
                className="flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:hidden"
                aria-label="Search"
              >
                <Search className="h-4 w-4" />
              </button>
              <ThemeToggle />
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div key={pathname} className="mx-auto max-w-[1360px] animate-fade-in">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

function SidebarContent({
  nav,
  activeHref,
  onSearch,
  onClose,
}: {
  nav: NavItem[];
  activeHref: string | null;
  onSearch: () => void;
  onClose?: () => void;
}) {
  const { user, logout } = useAuth();

  return (
    <>
      {/* Brand */}
      <div className="flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4">
        <Link href="/" className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-glow">
            <Activity className="h-[18px] w-[18px]" />
          </span>
          <span className="flex min-w-0 flex-col leading-none">
            <span className="truncate text-sm font-semibold tracking-tight text-sidebar-foreground">
              Kyron Medical
            </span>
            <span className="mt-0.5 truncate text-[10px] font-medium uppercase tracking-[0.14em] text-sidebar-muted">
              Clinical Scribe
            </span>
          </span>
        </Link>
        {onClose && (
          <button
            onClick={onClose}
            className="ml-auto flex h-8 w-8 items-center justify-center rounded-md text-sidebar-muted transition-colors hover:bg-white/5 hover:text-sidebar-foreground"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Mobile search entry */}
      <div className="px-3 pt-3 md:hidden">
        <button
          onClick={onSearch}
          className="flex w-full items-center gap-2 rounded-md border border-sidebar-border bg-white/[0.03] px-2.5 py-2 text-xs text-sidebar-muted transition-colors hover:bg-white/[0.06]"
        >
          <Search className="h-3.5 w-3.5" />
          Search…
        </button>
      </div>

      {/* Nav */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto scroll-thin px-3 py-3">
        <p className="px-3 pb-1.5 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-sidebar-muted/80">
          Menu
        </p>
        {nav.map((item) => {
          const active = item.href === activeHref;
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'group relative flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                active
                  ? 'bg-white/[0.07] text-white shadow-sidebar-active'
                  : 'text-sidebar-muted hover:bg-white/[0.04] hover:text-sidebar-foreground',
              )}
            >
              {Icon && (
                <Icon
                  className={cn(
                    'h-[18px] w-[18px] shrink-0 transition-colors',
                    active ? 'text-sidebar-accent' : 'text-sidebar-muted group-hover:text-sidebar-foreground',
                  )}
                />
              )}
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* User block */}
      {user && (
        <div className="border-t border-sidebar-border p-3">
          <Dropdown>
            <DropdownTrigger className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left outline-none transition-colors hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-sidebar-accent/60">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-sidebar-foreground ring-1 ring-inset ring-white/10">
                {initials(user.fullName)}
              </span>
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className="truncate text-sm font-medium text-sidebar-foreground">
                  {user.fullName}
                </span>
                <span className="truncate text-[11px] capitalize text-sidebar-muted">
                  {user.role === 'admin' ? 'Administrator' : 'Provider'}
                </span>
              </span>
              <ChevronsUpDown className="h-4 w-4 shrink-0 text-sidebar-muted" />
            </DropdownTrigger>
            <DropdownContent align="start" className="w-[13.5rem]">
              <DropdownLabel>{user.role === 'admin' ? 'Administrator' : 'Provider'}</DropdownLabel>
              <div className="truncate px-2 pb-1.5 text-xs text-muted-foreground">{user.email}</div>
              <DropdownSeparator />
              <DropdownItem onSelect={() => void logout()} danger>
                <LogOut className="h-4 w-4" />
                Sign out
              </DropdownItem>
            </DropdownContent>
          </Dropdown>
        </div>
      )}
    </>
  );
}
