// EZD-2187: the acceptance criteria that are about the record and the tests themselves, checked from the files as
// text. The behaviour (AC-EZD-2187-2) is in AssistantPanel.redraw.test.tsx and e2e/assistant-draft-redraw.spec.ts.
// AC-EZD-2187-5 (the gate passes) is the gate itself, `node scripts/check.mjs`: its test step runs the app Vitest
// project, which takes this file and AssistantPanel.redraw.test.tsx, and its e2e step runs
// e2e/assistant-preview.spec.ts and e2e/assistant-draft-redraw.spec.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const spec = read('../../../e2e/assistant-preview.spec.ts');
const count = (text: string, part: string) => text.split(part).length - 1;
const rows = read('../../../../vault/build/assumptions/EZD-2187.md')
  .split('\n')
  .filter((line) => line.startsWith('| EZD-2187 |'));

describe('EZD-2187 the record and the assistant preview browser test', () => {
  it('AC-EZD-2187-1: the real cause is recorded in the ticket file with its evidence', () => {
    const cause = rows.find((row) => row.includes('AC-EZD-2187-1: what leaves the Assistant box empty'));
    expect(cause).toBeDefined();
    // The cause: the test's text insert did nothing when the key answer's redraw landed inside Playwright's fill.
    expect(cause).toContain('The app never got the text');
    expect(cause).toContain('The key answer landed inside the fill');
    expect(cause).toContain(
      "the fault is the test's text insert doing nothing on WebKit when the panel's redraw for the key answer lands inside `fill`",
    );
    // The evidence: a local reproduction while other lanes ran their checks, with the two kept traces.
    expect(cause).toContain('Reproduced locally on lane 3 while other lanes ran their checks');
    expect(cause).toContain('failed 2 of 240 runs');
    expect(cause).toContain('--trace=retain-on-failure');
    expect(cause).toContain("the two traces' action log, network log, DOM snapshots and screencast");
    // What was ruled out and what is not established is on the record too.
    const limits = rows.find((row) => row.includes('AC-EZD-2187-1: what was ruled out, and what is not established?'));
    expect(limits).toBeDefined();
    expect(limits).toContain("Not established: why WebKit's insert does nothing in that order");
  });

  // The 10 runs in a row are a run, not a test: they are recorded in vault/build/assumptions/EZD-2187.md (the whole
  // spec 180 of 180, B4 @ipad 30 in a row, under other lanes' checks). What a test can hold is that record and the
  // second half: B4 still proves what it did.
  it('AC-EZD-2187-3: B4 @ipad still proves the preview buttons are touch targets, and its runs are recorded', () => {
    expect(spec).toContain(
      [
        '  test(',
        "    'EZD-5604b B4 the preview buttons are touch targets',",
        "    { tag: ['@ipad'] },",
        '    async ({ page, signInAs }) => {',
        '      await ready(page, signInAs, DOOR);',
        "      await expect(id(page, 'assistant-preview-actions')).toBeVisible();",
        "      expect(await expectTouchTargets(page, id(page, 'assistant-preview-actions'))).toBe(3);",
        '    },',
        '  );',
      ].join('\n'),
    );
    // B4 takes the key-first path of ready(), and that path still asserts each thing Send needs before the click.
    expect(spec).toContain(
      [
        "  if (keyFirst) await expect(id(page, 'assistant-photo')).toBeEnabled();",
        "  await prompt.fill('add a door');",
        "  await expect(prompt).toHaveValue('add a door');",
        "  await expect(id(page, 'assistant-send')).toBeEnabled();",
        "  await id(page, 'assistant-send').click();",
      ].join('\n'),
    );
    expect(spec).toContain('  keyFirst = true,\n) {');
    const runs = rows.find((row) => row.includes('AC-EZD-2187-3, -4: how does B4 stop failing'));
    expect(runs).toBeDefined();
    expect(runs).toContain('the whole spec 180 of 180');
    expect(runs).toContain('so B4 @ipad 30 in a row');
    expect(runs).toContain("with the load average at 9 to 13 from other lanes' checks");
  });

  // The one-line reason for the test change is in the ticket's commit message, which a test cannot read; the
  // reviewer checks it.
  it('AC-EZD-2187-4: no timeout is raised and no check is loosened in the assistant preview browser test', () => {
    // The file's time values as they were before this ticket: the 15 s wait for the save and B5's 1.5 s held key
    // read, no other. The added key-read check runs at the default limit.
    expect(count(spec, "toHaveText('Saved just now', { timeout: 15_000 })")).toBe(1);
    expect(count(spec, 'setTimeout(done, 1500)')).toBe(1);
    expect(count(spec, 'imeout')).toBe(2);
    // One check more than before (42 expect( calls before this ticket, counted in the file on develop), none fewer.
    expect(count(spec, 'expect(')).toBe(43);
    // Only B5, which must type before its held key read lands, opts out of the added check.
    expect(count(spec, '}, false);')).toBe(1);
    expect(count(spec, 'await ready(')).toBeGreaterThan(1);
    // No check is skipped, retried or made soft.
    for (const loose of ['.skip(', '.fixme(', '.fail(', '.slow(', 'expect.soft', 'retries', 'toPass(', 'waitForTimeout']) {
      expect(spec, loose).not.toContain(loose);
    }
    // The run-wide timeout and retries, as they were (60 s, none).
    const config = read('../../../playwright.config.ts');
    expect(config).toContain('  timeout: 60000,\n  retries: 0,');
  });
});
