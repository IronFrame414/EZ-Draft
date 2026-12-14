'use client';
// EZD-2159: hands the Next.js router to lib/nav/app-navigate, which code outside React uses for in-app hops.
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { setAppRouter } from '../../lib/nav/app-navigate';

export function AppRouterBridge(): null {
  const router = useRouter();
  useEffect(() => {
    setAppRouter(router);
    return () => setAppRouter(null);
  }, [router]);
  return null;
}
