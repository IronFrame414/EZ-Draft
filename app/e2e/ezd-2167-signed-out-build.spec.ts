// EZD-2167 (AC-EZD-2167-1; external security audit 2026-12-17 X7): at the real server, no script file the
// signed-out pages /sign-in, /sign-up and /c/<token> load holds the build time or a full git commit. The audit found
// the build time in Unix seconds (`let e="1797468825"`) and the 40-hex commit in a chunk all three pages load. The
// short build number may stay public (it is the same number the signed-in build header names, and no longer a
// time: vault/build/assumptions/EZD-2167.md). The gate builds without a deploy commit, so the commit side is also
// held by the server-only module (src/lib/app-build-not-time.test.ts); here any 40-hex word in a script fails.
// Desktop project only (no device tag).
import type { APIRequestContext } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  test,
} from '../test-harness/e2e/test';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde';
const PAGES = ['/sign-in', '/sign-up', `/c/${TOKEN}`];
const DAY_S = 24 * 60 * 60;

/** Every script file the signed-out pages name, with its text. */
async function signedOutScripts(request: APIRequestContext): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const path of PAGES) {
    const r = await request.get(path, { maxRedirects: 0 });
    expect(r.status(), path).toBe(200);
    const html = await r.text();
    const srcs = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]!.replaceAll('&amp;', '&'));
    expect(srcs.length, path).toBeGreaterThan(0);
    for (const src of srcs) {
      if (files.has(src) || !src.startsWith('/')) continue;
      const s = await request.get(src);
      expect(s.status(), src).toBe(200);
      files.set(src, await s.text());
    }
  }
  // The service worker is served to everyone at the root too.
  const sw = await request.get('/sw.js');
  expect(sw.status()).toBe(200);
  files.set('/sw.js', await sw.text());
  return files;
}

/** Numbers in the text that read as a time within 60 days of now: Unix seconds or milliseconds. */
function timesIn(text: string): string[] {
  const nowS = Date.now() / 1000;
  const near = (s: number) => s > nowS - 60 * DAY_S && s < nowS + DAY_S;
  return [...text.matchAll(/(?<![0-9])([0-9]{10}|[0-9]{13})(?![0-9])/g)]
    .map((m) => m[1]!)
    .filter((n) => near(n.length === 10 ? Number(n) : Number(n) / 1000));
}

test.describe('EZD-2167 signed-out scripts hold no build time or commit', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2167-1 the scripts of /sign-in, /sign-up and /c/<token>', async ({ page, request, signInAs }) => {
    const files = await signedOutScripts(request);

    // The build number the server names to a signed-in caller is in the scripts (so the scan reads the files that
    // carry it), and it is not a time.
    const tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await signInAs(m.email);
    const build = (await page.request.get('/api/health')).headers()['x-ezdraft-app-build'];
    expect(build).toMatch(/^[1-9][0-9]{9}$/);
    expect(timesIn(build!)).toEqual([]);
    expect([...files.values()].some((text) => text.includes(`"${build}"`))).toBe(true);

    for (const [src, text] of files) {
      expect(timesIn(text), src).toEqual([]);
      expect(text.match(/(?<![0-9a-fA-F])[0-9a-f]{40}(?![0-9a-fA-F])/g), src).toBeNull();
    }
  });
});
