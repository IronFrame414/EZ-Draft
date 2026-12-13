// EZD-1709b (AC-EZD-1709b-1): one case per States row of the editor tabs S03 Plan, S05 RCP, S06 Electrical, S07 3D,
// S08 Render setup, S08b Render view, S10 Detail, S11 Reference, S12 Supplier markup, S13 Sheets and S19 Takeoff
// (vault/build/assumptions/EZD-1709b.md Settled "Which tabs"), each expecting the decided and built result. Untagged,
// so desktop 1600 x 1000. Every case makes its own company (never tenant 1) and members.
//
// The cases live in one table per group of screens (app/e2e/screen-states-editor-tabs/*.ts); each test is titled
// "<screen> · <row>", the row being the States bullet's opening words. Expected values: the States rows; Q-0214
// (empty line, failed load inline with Retry, controls hidden not greyed, common.no_access); Q-0501 (office offline
// banner wording); Q-0372 and the Settled "Allowance used up" row (tenant 1 never limited by credits); the wording
// rows of the tickets that built each screen; the Open rows of vault/build/assumptions/EZD-1709b.md.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '../test-harness/e2e/test';
import { cases as electrical3dTakeoff } from './screen-states-editor-tabs/electrical-3d-takeoff';
import { cases as planRcpDetail } from './screen-states-editor-tabs/plan-rcp-detail';
import { cases as referenceSupplierSheets } from './screen-states-editor-tabs/reference-supplier-sheets';
import { cases as render, withoutClockTimes } from './screen-states-editor-tabs/render';
import { cleanUp, register, saveSettled, settled } from './screen-states-editor-tabs/shared';

test.describe('EZD-1709b screen states: editor tabs', () => {
  test.afterAll(cleanUp);
  register([...planRcpDetail, ...electrical3dTakeoff, ...render, ...referenceSupplierSheets]);
});

// EZD-2152: the waits the cases use on a busy machine. The page says when a load or a save has ended (AC-EZD-2152-2),
// and the "no cost in the page" check of S08b Permission-denied no longer trips on a clock time (AC-EZD-2152-1).
test.describe('EZD-2152 screen states: the shared waits', () => {
  const SAVE = '<span data-testid="save-state" data-save-status="pending">Saving…</span>';
  const setStatus = (status: string) => `document.querySelector('[data-testid="save-state"]').dataset.saveStatus = '${status}'`;

  test('saveSettled waits through pending and saving and answers the status the save ended on', async ({ page }) => {
    await page.setContent(SAVE);
    let answer: string | null = null;
    const wait = saveSettled(page).then((status) => {
      answer = status;
    });
    await page.evaluate(setStatus('saving'));
    // Two frames on, the wait has still not answered: saving is not an end.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect(answer).toBeNull();
    await page.evaluate(setStatus('saved'));
    await wait;
    expect(answer).toBe('saved');
  });

  test('settled answers at once when the value is already an end, and waits for an element not yet there', async ({
    page,
  }) => {
    await page.setContent('<main></main>');
    const busy = ['loading'];
    const wait = settled(page, '[data-testid="editor-state"]', 'data-editor-state', busy);
    await page.evaluate(() => {
      const el = document.createElement('div');
      el.dataset.testid = 'editor-state';
      el.dataset.editorState = 'loading';
      document.querySelector('main')!.append(el);
      requestAnimationFrame(() => {
        el.dataset.editorState = 'error';
      });
    });
    expect(await wait).toBe('error');
    expect(await settled(page, '[data-testid="editor-state"]', 'data-editor-state', busy)).toBe('error');
  });

  test('withoutClockTimes takes out a clock time with a fraction and keeps a cost', () => {
    // The created time on the EZD-2137 lane gate (2026-12-12): its seconds read "0.14".
    expect(withoutClockTimes('"createdAt":"2026-12-12T02:03:50.14608+00:00"')).not.toContain('0.14');
    expect(withoutClockTimes('<dd data-testid="render-meta-cost">$0.14</dd>')).toContain('0.14');
    expect(withoutClockTimes('"costUsd":0.14,"createdAt":"2026-12-12T02:03:50.14608+00:00"')).toContain('0.14');
  });
});

// AC-EZD-2152-3 ("No timeout is raised past its current value and no check is loosened"): the time limits and the
// number of checks of the case files, against what they were before EZD-2152 (commit e3ccc6768 on develop, counted
// there with git show). The one limit added is the S11 Error wait for the conversion job row (120 s, a new wait in
// front of the unchanged page check).
// AC-EZD-2152-4 ("The gate passes"): this spec, with the 101 cases, the three tests above and the test below, runs in
// the gate's e2e stage.
test.describe('EZD-2152 screen states: limits and checks kept', () => {
  function repoRoot(): string {
    let dir = process.cwd();
    for (;;) {
      if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
      const up = path.dirname(dir);
      if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
      dir = up;
    }
  }
  // Per file before EZD-2152: how many times each `timeout:` value (ms) is written, and how many `expect`s.
  const BEFORE: Record<string, { timeouts: Record<number, number>; expects: number }> = {
    shared: { timeouts: { 15_000: 1 }, expects: 3 },
    'plan-rcp-detail': {
      timeouts: { 15_000: 3, 20_000: 3, 30_000: 3, 60_000: 1, 90_000: 8, 120_000: 2, 180_000: 4 },
      expects: 156,
    },
    'electrical-3d-takeoff': {
      timeouts: { 15_000: 2, 20_000: 1, 30_000: 8, 60_000: 1, 120_000: 4, 180_000: 6, 240_000: 3, 300_000: 1 },
      expects: 140,
    },
    render: { timeouts: { 2_000: 2, 15_000: 3, 20_000: 1, 30_000: 17, 120_000: 20, 180_000: 1 }, expects: 125 },
    'reference-supplier-sheets': {
      timeouts: { 15_000: 2, 20_000: 1, 30_000: 2, 60_000: 1, 90_000: 5, 120_000: 6, 180_000: 2, 240_000: 2 },
      expects: 127,
    },
  };
  // The one limit EZD-2152 added.
  const ADDED: Record<string, Record<number, number>> = { 'reference-supplier-sheets': { 120_000: 1 } };
  // EZD-2089: a wait for the editor to be ready that wrote out its 30 s now gets the same 30 s inside
  // expectEditorReady(page) (test-harness/e2e/editor-ready.ts), so it is counted there, not as a written limit.
  const IN_HELPER: Record<string, number> = { 'plan-rcp-detail': 1, 'reference-supplier-sheets': 1 };

  test('AC-EZD-2152-3 no time limit of a case file is raised or added, and no check is taken out', () => {
    const dir = path.join(repoRoot(), 'app/e2e/screen-states-editor-tabs');
    for (const [name, before] of Object.entries(BEFORE)) {
      const text = readFileSync(path.join(dir, `${name}.ts`), 'utf8');
      const now: Record<number, number> = {};
      for (const m of text.matchAll(/timeout: ([0-9_]+)/g)) {
        const ms = Number(m[1]!.replaceAll('_', ''));
        now[ms] = (now[ms] ?? 0) + 1;
      }
      const expected = { ...before.timeouts };
      for (const [ms, n] of Object.entries(ADDED[name] ?? {})) expected[Number(ms)] = (expected[Number(ms)] ?? 0) + n;
      const inHelper = IN_HELPER[name] ?? 0;
      if (inHelper > 0) expected[30_000] = (expected[30_000] ?? 0) - inHelper;
      expect((text.match(/await expectEditorReady\(page\);/g) ?? []).length, `${name}.ts ready waits`).toBeGreaterThanOrEqual(
        inHelper,
      );
      expect(now, `${name}.ts time limits`).toEqual(expected);
      // No other way to wait by the clock has come in.
      expect(text, `${name}.ts`).not.toMatch(/waitForTimeout|setDefaultTimeout|setDefaultNavigationTimeout/);
      // A plain "editor is ready" check that became editorReady(page) still makes that check, inside the helper.
      const checks =
        (text.match(/\bexpect\b/g) ?? []).length +
        (text.match(/await editorReady\(/g) ?? []).length +
        (text.match(/await expectEditorReady\(/g) ?? []).length;
      expect(checks, `${name}.ts checks`).toBeGreaterThanOrEqual(before.expects);
    }
  });
});
