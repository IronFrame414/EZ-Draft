'use client';
// EZD-1405: a lazy module for a field pack part: its value once loaded, whether the load failed, and a retry. In a
// file with no styles, so a part that loads on a tap (plan/PlanViews.tsx) can use it without tying its own styles to
// the page's (the build then keeps them in the part's file).
import { useEffect, useState } from 'react';
import type { LazyModule } from '../lib/lazy/lazy-module';

export function useLazy<T>(module: LazyModule<T>): { mod: T | undefined; failed: boolean; retry: () => void } {
  const [mod, setMod] = useState<T | undefined>(() => module.peek());
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (mod !== undefined) return;
    let live = true;
    module.load().then(
      (m) => {
        if (live) setMod(() => m);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [module, mod, attempt]);
  return {
    mod,
    failed,
    retry: () => {
      setFailed(false);
      setAttempt((n) => n + 1);
    },
  };
}
