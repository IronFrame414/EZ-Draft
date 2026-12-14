// EZD-2159 (AC-EZD-2159-4 "A conventions test ... lists the allowed window.location.assign call sites so a new in-app
// use is caught"; AC-EZD-2159-1). A full-page navigation (location.assign, location.replace, or setting location or
// location.href) reloads the whole app and repeats every server read, so a hop to a page inside the app uses
// appNavigate (lib/nav/app-navigate) or a Link. The only files that may navigate by the browser are listed here, each
// with its reason. A new one is added only for an address outside the app or a sign-out.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** File (from app/src) to the number of browser navigations it holds, and why. */
const ALLOWED: Record<string, { count: number; why: string }> = {
  'components/billing/BillingButton.tsx': { count: 1, why: 'Stripe checkout and portal address' },
  'components/client/ApprovedCard.tsx': { count: 1, why: 'Stripe payment address on the client page' },
  'lib/realtime/index.ts': { count: 1, why: 'sign-out redirect when the session has ended' },
  'lib/auth/device-sign-out.ts': { count: 1, why: 'sign-out on this device (replace, no way back)' },
  'lib/nav/app-navigate.ts': { count: 1, why: 'the hop made before the router is mounted' },
};

// location.assign( / location.replace( / location.href = / location = (not ==, not a `const location =`).
const FULL_LOAD =
  /\blocation\s*\.\s*(?:assign|replace)\s*\(|\blocation\s*\.\s*href\s*=(?!=)|(?:window|document|globalThis|self)\s*\.\s*location\s*=(?!=)/g;

function files(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.(ts|tsx|mjs)$/.test(e.name) && !/\.test\.(ts|tsx|mjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

const uncommented = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('EZD-2159 full-page navigation call sites', () => {
  it('the pattern catches each form and leaves ordinary code alone', () => {
    const hits = (s: string) => (s.match(FULL_LOAD) ?? []).length;
    expect(hits('window.location.assign(href)')).toBe(1);
    expect(hits('env.location.replace("/sign-in")')).toBe(1);
    expect(hits('window.location.href = url')).toBe(1);
    expect(hits('window.location = url')).toBe(1);
    expect(hits('const location = res.headers.location; if (window.location.href === a) x();')).toBe(0);
    expect(hits('const m = re.exec(window.location.pathname)')).toBe(0);
  });

  it('only the listed files navigate by the browser', () => {
    const found: Record<string, number> = {};
    for (const f of files(src)) {
      const n = (uncommented(readFileSync(f, 'utf8')).match(FULL_LOAD) ?? []).length;
      if (n > 0) found[path.relative(src, f).split(path.sep).join('/')] = n;
    }
    const allowed = Object.fromEntries(Object.entries(ALLOWED).map(([f, a]) => [f, a.count]));
    expect(found).toEqual(allowed);
  });
});
