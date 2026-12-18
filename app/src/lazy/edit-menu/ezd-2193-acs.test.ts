// EZD-2193 (flaky-test audit 2026-12-17 T8): the cause is recorded with its evidence, and the iPad Edit menu test
// (app/e2e/ezd-2003-ipad-touch-targets.spec.ts) still checks what it did, with no time limit written or raised.
// AC-EZD-2193-3 is proven by running that test 10 times in a row while other lanes' gates run (recorded in the
// commit); this file proves its half "still proves what its acceptance criteria say".
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function repoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
    dir = up;
  }
}
const read = (rel: string) => readFileSync(path.join(repoRoot(), rel), 'utf8');

// The Edit menu test of the EZD-2003 iPad spec, from its title to the next test.
function editMenuTest(): string {
  const text = read('app/e2e/ezd-2003-ipad-touch-targets.spec.ts');
  const start = text.indexOf('"EZD-2003 Edit menu: the plan\'s menu rows');
  expect(start, 'the EZD-2003 Edit menu test').toBeGreaterThan(0);
  const end = text.indexOf('\n  test(', start);
  return text.slice(start, end < 0 ? undefined : end);
}

describe('EZD-2193 Edit menu fit: cause recorded, the iPad test and its limits kept', () => {
  it('AC-EZD-2193-1 the real cause is recorded in the ticket assumptions with its evidence', () => {
    const rows = read('vault/build/assumptions/EZD-2193.md')
      .split('\n')
      .filter((l) => l.startsWith('| EZD-2193 |'));
    const cause = rows.find((l) =>
      l.includes('Real cause of app/e2e/ezd-2003-ipad-touch-targets.spec.ts:765'),
    );
    expect(cause, 'the cause row').toBeDefined();
    // The CI artifact's numbers and run, and the cause read from them.
    expect(cause).toMatch(/CI 48967680879/);
    expect(cause).toMatch(/"Delete" bottom 897, viewport 1180x820/);
    expect(cause).toMatch(/fitted once from a height measured before its 44 px touch rows/);
    // The correction row with the measured press point.
    const press = rows.find((l) => l.includes('Correction to the first EZD-2193 row'));
    expect(press).toMatch(/page y 476/);
    expect(press).toMatch(/h <= 820 - 8 - 476 = 336 px/);
  });

  it('AC-EZD-2193-3 the iPad Edit menu test still checks the menu rows, the save-group dialog and the More menu', () => {
    const t = editMenuTest();
    expect(t).toContain("{ tag: ['@ipad'] }");
    expect(t).toContain(
      "expect(await expectTouchTargets(page, tid(page, 'context-menu'))).toBeGreaterThanOrEqual(9);",
    );
    expect(t).toMatch(
      /expectTouchTargets\(page, tid\(page, 'save-group-dialog'\)\)\)\.toBeGreaterThanOrEqual\(\s*3,\s*\)/,
    );
    expect(t).toContain(
      "expect(await expectTouchTargets(page, tid(page, 'more-menu'))).toBeGreaterThanOrEqual(6);",
    );
  });

  it('AC-EZD-2193-4 no time limit is written or raised, and the 44 px touch rows and 8 px margin are kept', () => {
    // Before EZD-2193 the Edit menu test wrote no time limit and had 8 `expect(`s (counted at 189dc230c).
    const t = editMenuTest();
    expect(t).not.toMatch(/timeout|waitForTimeout|setTimeout/);
    expect((t.match(/\bexpect\(/g) ?? []).length).toBeGreaterThanOrEqual(8);
    const fit = read('app/src/lazy/edit-menu/menu-fit.ts');
    expect(fit).toContain('export const MENU_EDGE = 8;');
    expect(read('app/src/lazy/edit-menu/EditMenu.tsx')).not.toMatch(
      /setTimeout|requestAnimationFrame/,
    );
    expect(read('app/src/lazy/edit-menu/EditMenu.module.css')).toMatch(
      /@media \(any-pointer: coarse\) \{\s*\.item,[\s\S]*?min-height: var\(--ez-touch-target\);/,
    );
  });
});
