'use client';

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';
import { cn } from '../../lib/cn';

type Variant = 'default' | 'success' | 'warning' | 'critical' | 'info';

interface ToastItem {
  id: number;
  title: string;
  description?: string;
  variant: Variant;
}

interface ToastContextValue {
  toast(input: { title: string; description?: string; variant?: Variant; durationMs?: number }): void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const ICONS: Record<Variant, typeof Info> = {
  default: Info,
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  critical: XCircle,
};

const ACCENT: Record<Variant, string> = {
  default: 'border-l-primary',
  info: 'border-l-info',
  success: 'border-l-success',
  warning: 'border-l-warning',
  critical: 'border-l-critical',
};

const ICON_COLOR: Record<Variant, string> = {
  default: 'text-primary',
  info: 'text-info',
  success: 'text-success',
  warning: 'text-warning',
  critical: 'text-critical',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(0);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback<ToastContextValue['toast']>(
    ({ title, description, variant = 'default', durationMs = 5000 }) => {
      const id = (idRef.current += 1);
      setItems((prev) => [...prev, { id, title, description, variant }]);
      window.setTimeout(() => dismiss(id), durationMs);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-full max-w-sm flex-col gap-2">
        {items.map((t) => {
          const Icon = ICONS[t.variant];
          return (
            <div
              key={t.id}
              role="status"
              className={cn(
                'pointer-events-auto flex animate-slide-in-right items-start gap-3 rounded-lg border border-l-4 bg-elevated p-3.5 shadow-elevated',
                ACCENT[t.variant],
              )}
            >
              <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', ICON_COLOR[t.variant])} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{t.title}</p>
                {t.description && (
                  <p className="mt-0.5 text-xs text-muted-foreground">{t.description}</p>
                )}
              </div>
              <button
                onClick={() => dismiss(t.id)}
                className="text-muted-foreground transition-colors hover:text-foreground"
                aria-label="Dismiss"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
