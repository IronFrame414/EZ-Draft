// EZD-2161 (AC-EZD-2161-4): my-profile.spec.ts was made stable by waiting for the right thing, never by waiting
// longer or checking less. This reads the spec and fails if it gains a time limit or loses a T23 check.
// Expected values are the spec as it stood before this ticket (develop, 2026-12-14): two explicit time limits,
// 8000 ms on the password sign-in wait of signsInWithPassword and 5000 ms on the icon poll of T10; every other
// wait runs on Playwright's defaults. The T23 checks are EZD-108's (AC-EZD-2161-3 names them): the
// captcha-unavailable message and the disabled password button.
// AC-EZD-2161-5 (the gate passes): the gate's test step runs this file and Menu.test.tsx, and its e2e step runs
// my-profile.spec.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const spec = readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../e2e/my-profile.spec.ts'),
  'utf8',
);

// The body of a top-level `async function <name>(...) { ... }` of the spec, up to its closing brace at column 0.
function helper(name: string): string {
  const found = new RegExp(`\\nasync function ${name}\\([\\s\\S]*?\\n}\\n`).exec(spec);
  if (!found) throw new Error(`no helper ${name} in my-profile.spec.ts`);
  return found[0];
}

// One test of the spec, from its title to the next test.
function testBody(title: string): string {
  const start = spec.indexOf(`test('${title}'`);
  if (start < 0) throw new Error(`no test "${title}" in my-profile.spec.ts`);
  const next = spec.indexOf('\n  test(', start + 1);
  return spec.slice(start, next < 0 ? undefined : next);
}

describe('EZD-2161 my-profile.spec.ts waits', () => {
  it('AC-EZD-2161-4: the spec has the two time limits it had before, at their old values, and no other', () => {
    const limits = [...spec.matchAll(/\btimeout\b\s*:\s*([\d_]+)/g)].map((m) =>
      Number((m[1] as string).replaceAll('_', '')),
    );
    expect(limits).toEqual([8000, 5000]);
    expect(spec.match(/\btimeout\b/gi)).toHaveLength(2);
    expect(spec).not.toMatch(/setTimeout|setDefaultTimeout|setDefaultNavigationTimeout|test\.slow/);
    expect(spec).not.toMatch(/waitForTimeout|test\.(skip|fixme|fail)|retries/);
  });

  it('AC-EZD-2161-4: opening Settings, the menu and the dialog set no time limit and still require each step', () => {
    const openSettings = helper('openSettings');
    const openMenu = helper('openMenu');
    const openProfile = helper('openProfile');
    for (const body of [openSettings, openMenu, openProfile]) expect(body).not.toMatch(/timeout/i);
    expect(openSettings).toContain("page.goto('/settings')");
    expect(openSettings).toContain("u.pathname === '/settings/company'");
    expect(openSettings).toContain("await expect(tid(page, 'avatar-menu-trigger')).toBeVisible()");
    expect(openMenu).toContain("await tid(page, 'avatar-menu-trigger').click()");
    expect(openMenu).toContain("await expect(tid(page, 'avatar-menu')).toBeVisible()");
    expect(openProfile).toContain("await expect(tid(page, 'my-profile-dialog')).toBeVisible()");
  });

  it('AC-EZD-2161-4: T23 "a script that fails to load" keeps both of its EZD-108 checks', () => {
    const body = testBody(
      'T23 security check: a script that fails to load says so and the button stays disabled',
    );
    expect(body).toContain("page.route('**/dev/captcha/stub', (r) => r.abort())");
    expect(body).toMatch(
      /expect\(tid\(page, 'captcha-unavailable'\)\)\.toHaveText\(\s*T\['error\.captcha_unavailable'\] as string,\s*\)/,
    );
    expect(body).toContain("await expect(tid(page, 'profile-password-submit')).toBeDisabled()");
  });
});
