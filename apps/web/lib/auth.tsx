'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { SafeUser } from '@scribe/shared';
import { apiJson, refreshAccessToken, type AuthResult } from './api';
import { tokenStore } from './tokenStore';

type Status = 'loading' | 'authed' | 'anon';

interface AuthContextValue {
  user: SafeUser | null;
  status: Status;
  /** Set when the account was deactivated mid-session (drives the lock screen). */
  deactivatedReason: string | null;
  login(email: string, password: string): Promise<SafeUser>;
  logout(): Promise<void>;
  markDeactivated(reason: string): void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [deactivatedReason, setDeactivatedReason] = useState<string | null>(null);

  // On load, re-mint an access token from the refresh cookie (cross-device /
  // refresh restore), then hydrate the user.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const token = await refreshAccessToken();
      if (!token) {
        if (!cancelled) setStatus('anon');
        return;
      }
      try {
        const me = await apiJson<{ user: SafeUser }>('/api/auth/me');
        if (!cancelled) {
          setUser(me.user);
          setStatus('authed');
        }
      } catch {
        if (!cancelled) setStatus('anon');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiJson<AuthResult>('/api/auth/login', {
      method: 'POST',
      body: { email, password },
      retry: false,
    });
    tokenStore.set(res.accessToken);
    setUser(res.user);
    setStatus('authed');
    setDeactivatedReason(null);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiJson('/api/auth/logout', { method: 'POST', retry: false });
    } catch {
      /* best-effort */
    }
    tokenStore.clear();
    setUser(null);
    setStatus('anon');
    setDeactivatedReason(null);
  }, []);

  // Deactivated mid-session: clear the token (so further calls 401) but keep the
  // page rendered so the lock overlay can show with the draft preserved beneath.
  const markDeactivated = useCallback((reason: string) => {
    tokenStore.clear();
    setDeactivatedReason(reason);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, status, deactivatedReason, login, logout, markDeactivated }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
