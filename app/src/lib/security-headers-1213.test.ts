// EZD-1213 (vault/build/assumptions/EZD-1213.md Settled "What the link is": "/c/<token> for a render-scoped link
// answers the labelled image (Referrer-Policy no-referrer, no-store)"): the image is answered at /api/c/<token>, whose
// path holds the token too, so next.config.ts answers /api/c/... with no-referrer. Next's own header matcher is run,
// so the rule order is tested as Next applies it. Other /api paths keep the site-wide policy.
import { AsyncLocalStorage } from 'node:async_hooks';
import { describe, expect, it } from 'vitest';

async function answer(pathname: string) {
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage;
  const { unstable_getResponseFromNextConfig } = await import('next/experimental/testing/server');
  return unstable_getResponseFromNextConfig({
    url: `https://ezdraft.ezcontractorbinder.com${pathname}`,
    nextConfig: (await import('../../next.config')).default,
  });
}

describe('EZD-1213 client link API answers send no referrer', () => {
  it('/api/c/<token> and the routes under it answer no-referrer', async () => {
    for (const p of ['/api/c/abc', '/api/c/abc/renders']) {
      expect((await answer(p)).headers.get('referrer-policy'), p).toBe('no-referrer');
    }
  });

  it('other API paths keep the site-wide policy', async () => {
    expect((await answer('/api/health')).headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
  });
});
