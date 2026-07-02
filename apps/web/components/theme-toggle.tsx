'use client';

import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemeMode } from '../lib/theme';
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from './ui/dropdown';

const OPTIONS: { value: ThemeMode; label: string; Icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
];

export function ThemeToggle() {
  const { mode, resolved, setMode } = useTheme();
  return (
    <Dropdown>
      <DropdownTrigger
        className="flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        aria-label="Toggle theme"
      >
        {resolved === 'dark' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
      </DropdownTrigger>
      <DropdownContent>
        {OPTIONS.map(({ value, label, Icon }) => (
          <DropdownItem key={value} onSelect={() => setMode(value)}>
            <Icon className="h-4 w-4" />
            {label}
            {mode === value && <Check className="ml-auto h-3.5 w-3.5 text-primary" />}
          </DropdownItem>
        ))}
      </DropdownContent>
    </Dropdown>
  );
}
