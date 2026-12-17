// EZD-2188: the acceptance criteria that are about the record and the browser tests themselves, checked from the
// files (as lazy/sheets-screen/ezd-2186-acs.test.ts does for EZD-2186). The app fix and its test (AC-EZD-2188-2) are
// convert.ts and convert.yield.test.ts, next to this file.
// AC-EZD-2188-5 (the gate passes): the gate's test stage (scripts/check.mjs) runs this file and convert.yield.test.ts;
// its e2e stage runs the two browser tests named below, unchanged.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const count = (text: string, part: string) => text.split(part).length - 1;
const edition = read('../../../../e2e/ezd-2118-code-edition-live.spec.ts');
const dialogs = read('../../../../e2e/ezd-2123-field-pack-dialogs.spec.ts');
const rows = read('../../../../../vault/build/assumptions/EZD-2188.md')
  .split('\n')
  .filter((line) => line.startsWith('| EZD-2188 |'));

// The desktop Layers test of ezd-2123-field-pack-dialogs.spec.ts (:212), from its title to the next test.
const layersTest = dialogs.slice(
  dialogs.indexOf("'AC-EZD-2123-2 with a photo pin sheet open a tap on another pin shows that pin;"),
  dialogs.indexOf("'AC-EZD-2123-1, -2, -4 offline:"),
);

describe('EZD-2188 the record and the two browser tests', () => {
  it('AC-EZD-2188-1: the real cause is recorded in the ticket file with its evidence', () => {
    const cause = rows.find((row) => row.includes('AC-EZD-2188-1: what is the real cause'));
    expect(cause).toBeDefined();
    // The cause: the server answers nothing while the benchmark drawing converts in its own process.
    expect(cause).toContain('The app server stops answering every request while a 150,000-entity reference drawing is converted');
    expect(cause).toContain('`POST /api/benchmark/project`');
    expect(cause).toContain('without once returning to Node\'s event loop');
    // The evidence: the three CI runs' kept traces, and a local reproduction with a profile.
    for (const run of ['49811448017', '49830195838', '49928006438']) expect(cause, run).toContain(run);
    expect(cause).toContain('answered together after 5,137, 5,346 and 5,348 ms');
    expect(cause).toContain('reproduced in this worktree on 2026-12-17');
    expect(cause).toContain('every answer took under 250 ms except one of 924 ms');
    expect(cause).toContain('633 ms of a 981 ms busy stretch');
  });

  // The 10 runs in a row are a run, not a test: they are recorded in vault/build/assumptions/EZD-2188.md (held
  // here). What a test can hold besides is that the two tests still prove what their acceptance criteria say.
  it('AC-EZD-2188-3: the 10 runs are recorded, and the two tests still prove their acceptance criteria', () => {
    const runs = rows.find((row) => row.includes('AC-EZD-2188-3 says 10 runs in a row'));
    expect(runs).toBeDefined();
    expect(runs).toContain('`--repeat-each=10 --workers=4`');
    expect(runs).toContain('30 passed, 0 failed');
    // EZD-2118: both editions on the status bar and the title block, each way across 12/31/2026, with no reload.
    expect(edition).toContain("test('a permit date moved across 12/31/2026 changes the status bar and the Sheets title block without a reload'");
    for (const check of [
      "await expect(tid(page, 'project-settings-code-edition')).toHaveValue('by_permit_date');",
      "await setPermitDate(page, '2026-12-31');",
      "await setPermitDate(page, '2026-12-30');",
      "await expect(tid(page, 'sheet-preview')).toHaveAttribute('data-sheet', /.+/);",
      "await expect(titleEdition(page)).toHaveText('FBC 9th ed. · NEC 2023');",
      "await expect(titleEdition(page)).toHaveText('FBC 8th ed. · NEC 2020');",
      'expect(loads).toBe(0);',
    ]) {
      expect(edition, check).toContain(check);
    }
    expect(count(edition, "toHaveText('NEC 2020 · FBC 8th ed.')")).toBe(2);
    expect(count(edition, "toHaveText('NEC 2023 · FBC 9th ed.')")).toBe(1);
    // EZD-2123: another pin shows that pin's note with the sheet still open; the Layers button closes its own sheet.
    expect(layersTest).toContain("{ tag: ['@phone', '@desktop'] }");
    for (const check of [
      "await expect(note).toHaveText('Outlet behind the fridge');",
      "await expect(note).toHaveText('Vent above the range');",
      'await expect(sheet).toHaveCount(0);',
      'await expect(layers).toBeVisible();',
      'await expect(layers).toHaveCount(0);',
      "await expect(layersButton).toHaveAttribute('aria-expanded', 'false');",
    ]) {
      expect(layersTest, check).toContain(check);
    }
    expect(count(layersTest, 'await expect(sheet).toBeVisible();')).toBe(3);
  });

  it('AC-EZD-2188-4: no timeout is raised, no bound is relaxed and no check is loosened', () => {
    // EZD-2118: its one timeout is the test's own 180 s, as before; every wait keeps Playwright's 5 s.
    expect(count(edition, 'imeout')).toBe(1);
    expect(edition).toContain('test.setTimeout(180_000);');
    // EZD-2123: the Layers test sets no timeout at all; the file's others are the offline test's, as before.
    expect(count(layersTest, 'imeout')).toBe(0);
    expect(count(dialogs, 'imeout')).toBe(5);
    expect(dialogs).toContain('test.setTimeout(150_000);');
    expect(count(dialogs, '{ timeout: 30_000 }')).toBe(4);
    // No check is skipped, retried or left to do.
    for (const file of [edition, dialogs]) {
      for (const loose of ['.skip(', '.fixme(', '.fail(', 'retries', 'expect.soft']) {
        expect(file, loose).not.toContain(loose);
      }
    }
    // The run-wide limits as they were: 60 s a test, no retry, no wider expect wait.
    const config = read('../../../../playwright.config.ts');
    expect(config).toContain('  timeout: 60000,\n  retries: 0,');
    expect(config).not.toContain('expect: {');
    // The record says no test was changed.
    const untouched = rows.find((row) => row.includes('Were the two failing tests, or any other test, changed'));
    expect(untouched).toContain('no timeout, bound or check changed');
  });
});
