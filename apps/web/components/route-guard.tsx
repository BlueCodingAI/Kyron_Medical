'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { type ReactNode } from 'react';
import { useAuth } from '../lib/auth';
import { PageLoader } from './ui/misc';

/** Client-side auth gate. Redirects unauthenticated users to /login and enforces role. */
export function RouteGuard({
  role,
  children,
}: {
  role?: 'provider' | 'admin';
  children: ReactNode;
}) {
  const { status, user } = useAuth();
  const router = useRouter();

  const roleMismatch = status === 'authed' && !!role && user?.role !== role;

  useEffect(() => {
    if (status === 'anon') router.replace('/login');
    else if (roleMismatch) router.replace(user?.role === 'admin' ? '/admin' : '/workspace');
  }, [status, roleMismatch, user, router]);

  if (status === 'loading') return <PageLoader />;
  if (status === 'anon') return <PageLoader label="Redirecting to sign in…" />;
  if (roleMismatch) return <PageLoader label="Redirecting…" />;
  return <>{children}</>;
}
