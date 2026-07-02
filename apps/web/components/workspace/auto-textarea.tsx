'use client';

import { useEffect, useRef, type TextareaHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

/** A textarea that grows to fit its content — ideal for streaming/editing prose. */
export function AutoTextarea({
  value,
  className,
  minRows = 3,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { minRows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, minRows * 22)}px`;
  }, [value, minRows]);

  return (
    <textarea
      ref={ref}
      value={value}
      rows={minRows}
      className={cn(
        'w-full resize-none rounded-md border border-input bg-background px-3 py-2.5 text-sm leading-relaxed text-foreground shadow-soft transition-colors',
        'placeholder:text-muted-foreground/70 hover:border-muted-foreground/40',
        'focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
        className,
      )}
      {...props}
    />
  );
}
