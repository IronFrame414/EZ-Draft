// EZD-2166 (AC-EZD-2166-1, -2, -3; external security audit 2026-12-17 X20, X19): at the real server, a signed-out
// request to a page path ending in .json, .js or .css is sent to sign-in by the request gate as /projects is, while
// static files, icons, the manifest, robots and the service worker still load without it; and /invite, /auth/confirm
// and /terms answer with the sign-in page's per-request nonce script policy, every script tag carries the nonce,
// the browser reports no policy violation and the page's scripts run. Expected values: the acceptance criteria.
// Desktop project only (no device tag). Nothing calls a live service.
// AC-EZD-2166-4 ("The gate passes.") is the gate itself, `node scripts/check.mjs`: its test step runs the EZD-2166
// cases of proxy.test.ts and script-policy.test.ts, its e2e step runs this spec, and its page budget step runs with
// no budget raised.
import type { Page } from '@playwright/test';
import { expect, test } from '../test-harness/e2e/test';

const POLICY =
  /^script-src 'nonce-([A-Za-z0-9+/]{22}==)' 'strict-dynamic'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'$/;
const NO_INVITE = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde';
const PAGES = [
  `/invite/${NO_INVITE}`,
  '/auth/confirm?token_hash=not-a-token&type=magiclink',
  '/terms',
];

function nonceOf(policy: string | undefined, where: string): string {
  expect(policy ?? '', where).toMatch(POLICY);
  return POLICY.exec(policy!)![1]!;
}

/** Records every policy violation the browser reports on the page: the DOM event and the console line. */
async function watchViolations(page: Page): Promise<string[]> {
  const found: string[] = [];
  await page.exposeFunction('__ezdCspViolation', (line: string) => {
    found.push(line);
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      void (
        window as unknown as { __ezdCspViolation(line: string): Promise<void> }
      ).__ezdCspViolation(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  page.on('console', (msg) => {
    if (/content security policy/i.test(msg.text())) found.push(msg.text());
  });
  return found;
}

test.describe('EZD-2166 the request gate and the script policy', () => {
  test('AC-EZD-2166-1 a page path ending in .json, .js or .css is sent to sign-in, as /projects is', async ({
    request,
  }) => {
    const projects = await request.get('/projects', { maxRedirects: 0 });
    expect(projects.status()).toBe(307);
    for (const path of [
      '/projects/a.json',
      '/projects/a.js',
      '/projects/a.css',
      '/settings/a.css',
    ]) {
      const r = await request.get(path, { maxRedirects: 0 });
      expect(r.status(), path).toBe(307);
      const to = new URL(r.headers()['location'] ?? '', 'http://localhost');
      expect(to.pathname, path).toBe('/sign-in');
      expect(to.searchParams.get('next'), path).toBe(path);
    }
  });

  test('AC-EZD-2166-1 static files, icons, the manifest, robots and the service worker load without the gate', async ({
    request,
  }) => {
    const signIn = await request.get('/sign-in');
    const chunk = /<script\b[^>]*\bsrc="(\/_next\/static\/[^"]+\.js)"/.exec(
      await signIn.text(),
    )?.[1];
    expect(chunk).toBeDefined();
    for (const path of [
      chunk!,
      '/robots.txt',
      '/manifest.webmanifest',
      '/sw.js',
      '/icon.png',
      '/apple-icon.png',
      '/icons/sprite.svg',
      '/app-icons/icon-192.png',
      '/draco/draco_wasm_wrapper.js',
      '/licenses/heic-to.txt',
    ]) {
      const r = await request.get(path, { maxRedirects: 0 });
      expect(r.status(), path).toBe(200);
      expect(r.headers()['location'], path).toBeUndefined();
    }
  });

  test('AC-EZD-2166-2 each page answers with the nonce policy, every script tag carries it, and two requests differ', async ({
    request,
  }) => {
    for (const path of PAGES) {
      const nonces: string[] = [];
      for (let i = 0; i < 2; i += 1) {
        const r = await request.get(path, { maxRedirects: 0 });
        expect(r.status(), path).toBe(200);
        const nonce = nonceOf(r.headers()['content-security-policy'], path);
        const tags = (await r.text()).match(/<script\b[^>]*>/g) ?? [];
        expect(tags.length, path).toBeGreaterThan(1);
        for (const tag of tags) expect(tag, path).toContain(`nonce="${nonce}"`);
        nonces.push(nonce);
      }
      expect(nonces[1], path).not.toBe(nonces[0]);
    }
  });

  test('AC-EZD-2166-2 each page opens and its scripts run with no policy violation', async ({
    page,
  }) => {
    const violations = await watchViolations(page);
    for (const path of PAGES) {
      const res = await page.goto(path);
      nonceOf(res?.headers()['content-security-policy'], path);
      // The scripts ran on this page: each full load starts a new window, where Next's nonced inline scripts make
      // self.__next_f and its nonced client code takes it over (empties it and replaces its push). A blocked script
      // leaves the plain array.
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const f = (self as unknown as { __next_f?: unknown[] }).__next_f;
              return Array.isArray(f) && f.push !== Array.prototype.push;
            }),
          { message: path },
        )
        .toBe(true);
      // The app's own service worker (registered by a script of the root layout) is not blocked.
      expect(
        await page.evaluate(() => navigator.serviceWorker.ready.then((r) => r.active !== null)),
        path,
      ).toBe(true);
    }
    await page.goto(`/invite/${NO_INVITE}`);
    await expect(page.getByTestId('invite-invalid')).toBeVisible();
    await page.goto('/terms');
    await expect(page.getByTestId('terms-card')).toBeVisible();
    await page.goto('/auth/confirm?token_hash=not-a-token&type=magiclink');
    await page.getByTestId('confirm-submit').click();
    await expect(page.getByTestId('confirm-error')).toBeVisible();
    expect(violations).toEqual([]);
  });
});
