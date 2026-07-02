'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useRouter } from 'next/navigation';
import {
  Activity,
  BarChart3,
  CornerDownLeft,
  FileText,
  LayoutDashboard,
  LogOut,
  Plus,
  ScrollText,
  Search,
  Stethoscope,
  SunMoon,
  User,
  Users,
} from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';
import { apiJson } from '../lib/api';
import { cn } from '../lib/cn';

interface PaletteContextValue {
  open(): void;
}
const PaletteContext = createContext<PaletteContextValue | null>(null);

export function useCommandPalette(): PaletteContextValue {
  const ctx = useContext(PaletteContext);
  if (!ctx) throw new Error('useCommandPalette must be used within CommandPaletteProvider');
  return ctx;
}

interface SearchResult {
  type: 'patient' | 'encounter';
  id: string;
  title: string;
  subtitle: string;
}

interface Item {
  key: string;
  group: string;
  label: string;
  hint?: string;
  icon: typeof Search;
  run(): void;
}

export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [results, setResults] = useState<SearchResult[]>([]);
  const router = useRouter();
  const { user, logout } = useAuth();
  const { toggle } = useTheme();

  const go = useCallback(
    (href: string) => {
      setOpen(false);
      router.push(href);
    },
    [router],
  );

  // Global ⌘K / Ctrl+K toggle.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Reset transient state when closing.
  useEffect(() => {
    if (!open) {
      setQuery('');
      setResults([]);
      setActive(0);
    }
  }, [open]);

  const commands = useMemo<Item[]>(() => {
    const items: Item[] = [
      { key: 'new', group: 'Actions', label: 'New encounter', icon: Plus, run: () => go('/workspace') },
      { key: 'ws', group: 'Navigate', label: 'Workspace', icon: Stethoscope, run: () => go('/workspace') },
    ];
    if (user?.role === 'admin') {
      items.push(
        { key: 'a-enc', group: 'Navigate', label: 'Admin · Encounters', icon: LayoutDashboard, run: () => go('/admin') },
        { key: 'a-ana', group: 'Navigate', label: 'Admin · Analytics', icon: BarChart3, run: () => go('/admin/analytics') },
        { key: 'a-prov', group: 'Navigate', label: 'Admin · Providers', icon: Users, run: () => go('/admin/providers') },
        { key: 'a-tmpl', group: 'Navigate', label: 'Admin · Templates', icon: FileText, run: () => go('/admin/templates') },
        { key: 'a-audit', group: 'Navigate', label: 'Admin · Audit log', icon: ScrollText, run: () => go('/admin/audit') },
      );
    }
    items.push(
      { key: 'theme', group: 'Preferences', label: 'Toggle theme', icon: SunMoon, run: () => { toggle(); } },
      { key: 'logout', group: 'Account', label: 'Sign out', icon: LogOut, run: () => { setOpen(false); void logout(); } },
    );
    return items;
  }, [user, go, toggle, logout]);

  // Debounced global search.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await apiJson<{ results: SearchResult[] }>(
          `/api/search?q=${encodeURIComponent(q)}`,
          { signal: ctrl.signal },
        );
        setResults(r.results);
      } catch {
        /* ignore */
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query]);

  const filteredCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) => `${c.label} ${c.group}`.toLowerCase().includes(q));
  }, [commands, query]);

  const resultItems = useMemo<Item[]>(
    () =>
      results.map((r) => ({
        key: `${r.type}-${r.id}`,
        group: 'Results',
        label: r.title,
        hint: r.subtitle,
        icon: r.type === 'patient' ? User : Activity,
        run: () => go(r.type === 'patient' ? `/patients/${r.id}` : `/workspace/${r.id}`),
      })),
    [results, go],
  );

  const items = useMemo(() => [...filteredCommands, ...resultItems], [filteredCommands, resultItems]);

  useEffect(() => setActive(0), [items.length]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (items.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      items[active]?.run();
    }
  };

  return (
    <PaletteContext.Provider value={{ open: () => setOpen(true) }}>
      {children}
      <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-[90] animate-fade-in bg-sidebar/50 backdrop-blur-[2px]" />
          <DialogPrimitive.Content
            aria-label="Command palette"
            className="fixed left-1/2 top-[14%] z-[100] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 animate-popover-in overflow-hidden rounded-xl border border-border bg-elevated shadow-elevated focus:outline-none"
          >
            <DialogPrimitive.Title className="sr-only">Command palette</DialogPrimitive.Title>
            <div className="flex items-center gap-2 border-b border-border px-3">
              <Search className="h-4 w-4 text-muted-foreground" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Search patients, encounters, or run a command…"
                className="h-12 w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
              />
              <kbd className="hidden rounded border border-border bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground sm:block">
                ESC
              </kbd>
            </div>
            <div className="max-h-80 overflow-y-auto scroll-thin p-1.5">
              {items.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">No matches.</p>
              ) : (
                items.map((item, i) => {
                  const showGroup = i === 0 || items[i - 1]!.group !== item.group;
                  const Icon = item.icon;
                  return (
                    <div key={item.key}>
                      {showGroup && (
                        <p className="px-2 pb-1 pt-2 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
                          {item.group}
                        </p>
                      )}
                      <button
                        onMouseEnter={() => setActive(i)}
                        onClick={() => item.run()}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-sm transition-colors',
                          i === active ? 'bg-primary/10 text-foreground' : 'text-foreground/90',
                        )}
                      >
                        <Icon
                          className={cn(
                            'h-4 w-4 shrink-0',
                            i === active ? 'text-primary' : 'text-muted-foreground',
                          )}
                        />
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        {item.hint && (
                          <span className="truncate text-xs text-muted-foreground">{item.hint}</span>
                        )}
                        {i === active && <CornerDownLeft className="h-3.5 w-3.5 text-muted-foreground" />}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </PaletteContext.Provider>
  );
}
