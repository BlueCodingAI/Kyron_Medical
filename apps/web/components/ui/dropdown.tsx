'use client';

import * as DM from '@radix-ui/react-dropdown-menu';
import { type ReactNode } from 'react';
import { cn } from '../../lib/cn';

export const Dropdown = DM.Root;
export const DropdownTrigger = DM.Trigger;

export function DropdownContent({
  children,
  align = 'end',
  className,
}: {
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  className?: string;
}) {
  return (
    <DM.Portal>
      <DM.Content
        align={align}
        sideOffset={6}
        className={cn(
          'z-50 min-w-[11rem] animate-fade-in overflow-hidden rounded-lg border border-border bg-elevated p-1 shadow-elevated',
          className,
        )}
      >
        {children}
      </DM.Content>
    </DM.Portal>
  );
}

export function DropdownItem({
  children,
  onSelect,
  danger,
}: {
  children: ReactNode;
  onSelect?: () => void;
  danger?: boolean;
}) {
  return (
    <DM.Item
      onSelect={onSelect}
      className={cn(
        'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none transition-colors',
        'data-[disabled]:opacity-50 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0',
        danger
          ? 'text-critical focus:bg-critical/10 focus:text-critical'
          : 'text-foreground focus:bg-primary/10 focus:text-primary',
      )}
    >
      {children}
    </DM.Item>
  );
}

export function DropdownSeparator() {
  return <DM.Separator className="my-1 h-px bg-border" />;
}

export function DropdownLabel({ children }: { children: ReactNode }) {
  return <div className="px-2 py-1.5 text-2xs font-medium uppercase text-muted-foreground">{children}</div>;
}
