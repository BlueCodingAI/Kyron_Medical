'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../lib/auth';
import { PageLoader } from '../components/ui/misc';

export default function Home() {
  const { status, user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === 'anon') router.replace('/login');
    else if (status === 'authed') router.replace(user?.role === 'admin' ? '/admin' : '/workspace');
  }, [status, user, router]);

  return <PageLoader label="Loading Kyron Medical…" />;
}
