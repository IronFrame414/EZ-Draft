// EZD-2162: the acceptance criteria that are about the record and the tests themselves, checked from the files.
// The tap itself is in ezd-2162-tap-outside.test.ts and e2e/ezd-2123-field-pack-dialogs.spec.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const spec = read('../../e2e/ezd-2123-field-pack-dialogs.spec.ts');
const count = (text: string, part: string) => text.split(part).length - 1;

describe('EZD-2162 the record and the EZD-2123 browser tests', () => {
  it('AC-EZD-2162-1: the real cause is recorded in the ticket file with its evidence', () => {
    const rows = read('../../../vault/build/assumptions/EZD-2162.md')
      .split('\n')
      .filter((line) => line.startsWith('| EZD-2162 |'));
    const cause = rows.find((row) => row.includes('AC-EZD-2162-1, the real cause'));
    expect(cause).toBeDefined();
    // Why the sheets stayed open after the tap at field-plan-canvas 8,8 on the runner.
    expect(cause).toContain('field-plan-canvas 8,8');
    expect(cause).toContain('no click followed it');
    expect(cause).toContain('Linux WebKit (the runner) sends no click after a tap on something that is not a control');
    // The evidence: the CI trace of the failed release run, and a local run with the phone project's browser.
    expect(cause).toContain('release run 49866356137, artifact gate-logs-e2e-3');
    expect(cause).toContain('e2e/ezd-2123-field-pack-dialogs.spec.ts:150 and :247');
    expect(cause).toContain('iPhone 13');
    expect(rows.some((row) => row.includes('the local reproduction with the phone project'))).toBe(true);
  });

  // The 10 runs in a row are a run, not a test: they are recorded in vault/build/assumptions/EZD-2162.md (40 of 40
  // on Linux WebKit and on macOS WebKit). What a test can hold is the second half: the file still proves each one.
  it('AC-EZD-2162-3: the EZD-2123 browser tests still prove focus in, Escape, focus back and a tap outside closes', () => {
    // Focus in, Escape, focus back, for the Layers sheet (online and offline) and the photo pin sheet.
    expect(spec).toContain('await expect(close).toBeFocused();');
    expect(spec).toContain("await page.keyboard.press('Escape');\n  await expect(dialog).toHaveCount(0);");
    expect(spec).toContain('await expect(opener).toBeFocused();');
    expect(count(spec, 'await focusInEscapeBack(page, ')).toBe(3);
    // The stale actions sheet and the detail view.
    expect(spec).toContain("await expect(page.getByTestId('stale-actions-close')).toBeFocused();");
    expect(spec).toContain('await expect(tasksTab).toBeFocused();');
    expect(spec).toContain("await expect(page.getByTestId('detail-view-close')).toBeFocused();");
    expect(spec).toContain('await expect(bubble).toBeFocused();');
    // A tap outside closes each of the three sheets: the tap is followed at once by the sheet being gone.
    for (const sheet of ['layers', 'pinSheet', 'stale']) {
      expect(spec).toContain(`await tapOutside(page);\n      await expect(${sheet}).toHaveCount(0);`);
    }
    expect(count(spec, 'await tapOutside(page);')).toBe(3);
    // All on the phone project.
    expect(count(spec, "{ tag: ['@phone'] }")).toBe(3);
    expect(count(spec, "{ tag: ['@phone', '@desktop'] }")).toBe(1);
  });

  it('AC-EZD-2162-4: no timeout is raised and the tap outside is the tap that failed on the runner', () => {
    // The tap of release PR #86's failed tests, unchanged: the plan canvas at 8,8, which is not a control.
    expect(spec).toContain(
      "const tapOutside = (page: Page) => page.getByTestId('field-plan-canvas').tap({ position: { x: 8, y: 8 } });",
    );
    // The file's timeouts as they were before this ticket: one test of 150 s and four waits of 30 s, no other.
    expect(count(spec, 'test.setTimeout(150_000);')).toBe(1);
    expect(count(spec, '{ timeout: 30_000 }')).toBe(4);
    expect(count(spec, 'imeout')).toBe(5);
    // No check is skipped, retried or made soft.
    for (const loose of ['.skip(', '.fixme(', '.fail(', 'expect.soft', 'retries', 'toPass(', 'waitForTimeout']) {
      expect(spec, loose).not.toContain(loose);
    }
    // The run-wide timeout and retries, as they were (60 s, none).
    const config = read('../../playwright.config.ts');
    expect(config).toContain('  timeout: 60000,\n  retries: 0,');
  });
});
