// EZD-2186: the acceptance criteria that are about the record and the tests themselves, checked from the files (as
// field-pack/ezd-2162-acs.test.ts does for EZD-2162). The fixed tests are finish-renders-sheet.test.tsx and
// revision-log.test.tsx, next to this file.
// AC-EZD-2186-4 (the gate passes): the gate's test stage (scripts/check.mjs) runs this file and the two fixed files.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const finish = read('./finish-renders-sheet.test.tsx');
const revisions = read('./revision-log.test.tsx');
const count = (text: string, part: string) => text.split(part).length - 1;

describe('EZD-2186 the record and the Sheets screen unit tests', () => {
  it('AC-EZD-2186-1: the real cause is recorded in the ticket file with its evidence', () => {
    const rows = read('../../../../vault/build/assumptions/EZD-2186.md')
      .split('\n')
      .filter((line) => line.startsWith('| EZD-2186 |'));
    const cause = rows.find((row) => row.includes('AC-EZD-2186-1: what is the real cause'));
    expect(cause).toBeDefined();
    // The cause: five timer turns, against a read made only after the first-use import() has finished.
    expect(cause).toContain('The test waited five timer turns');
    expect(cause).toContain('`finishSchedule.load().then(refresh)`');
    expect(cause).toContain('on a busy machine that import takes longer than five turns');
    // The evidence: a slowed import, and a local reproduction under a loaded machine, both with the audit's error.
    expect(cause).toContain('`AssertionError: expected false to be true` at `:111`');
    expect(cause).toContain('slowed by 50 ms');
    expect(cause).toContain('16 `yes > /dev/null` processes loading the 12-core Mac');
    expect(cause).toContain('failed 1 run in 10 with the same error at `:111`');
  });

  // The 10 runs in a row are a run, not a test: they are recorded in vault/build/assumptions/EZD-2186.md. What a test
  // can hold is the rest: no wait counts timer turns any more, and the test still proves what AC-EZD-1119-1 says.
  it('AC-EZD-2186-2: the R1.0 test waits for the finish read itself and still proves its acceptance criteria', () => {
    for (const file of [finish, revisions]) {
      // No wait on the clock or on a count of turns; every wait is a check tried again until it holds.
      expect(file).not.toContain('setTimeout');
      expect(file).not.toContain('flush()');
      expect(count(file, 'vi.waitFor(')).toBe(1);
      expect(file).toContain('const until = (check: () => void) => vi.waitFor(check, { interval: 5 });');
    }
    // The read itself is waited for: the request for the items the model's finishes name (EZD-3136: the selections
    // its filled slots name).
    expect(finish).toContain(
      'await until(() =>\n      expect(\n        fetchFn.mock.calls.some(([u]) => u === `/api/projects/${PROJECT}/finish-renders?items=${SLAB}`),\n      ).toBe(true),\n    );',
    );
    // AC-EZD-1119-1's checks, as they were: the linked cabinet row, the render through its signed link, no price.
    // EZD-3075a: R1.0 is R-1 now.
    // EZD-3136: the row is a filled slot's, no longer a linked cabinet's.
    expect(finish).toContain("it('AC-EZD-1119-1, AC-EZD-3136-1: R-1 draws the filled slot row and the client-ready render");
    for (const check of [
      "expect(req?.finish?.rows).toEqual([{ room: 'Kitchen', surface: 'Counter', material: 'Calacatta, 126\" x 63\"' }]);",
      "expect(markup).toContain('<image href=\"https://storage.example/r7/1600.jpg?token=x\"');",
      "expect(markup).toContain('>K-01<');",
      "expect(markup).toContain('>·<');",
      "expect(markup).toContain('>For illustration; drawings govern<');",
      "expect(markup).toContain('>Counter<');",
      'expect(markup).not.toMatch(/\\$|price|cost|acme-supply/i);',
      "expect(markup).not.toContain('data-print-mark');",
    ]) {
      expect(finish, check).toContain(check);
    }
    // The other two tests keep theirs: the R1.1 continuation (R-1.1 before X-1 since EZD-3075a), and one read, two,
    // still two, then three.
    expect(finish).toContain("expect(permit.sheets.map((s) => s.number).slice(-3)).toEqual(['R-1', 'R-1.1', 'X-1']);");
    for (const n of [1, 2, 3]) expect(finish).toContain(`expect(reads()).toBe(${n})`);
    expect(count(finish, 'expect(reads()).toBe(2)')).toBe(2);
  });

  it('AC-EZD-2186-3: no timeout is raised, no bound is relaxed and no check is loosened', () => {
    for (const file of [finish, revisions]) {
      // Neither file sets a timeout of its own: each wait keeps Vitest's own limit, each test the config's.
      expect(count(file, 'imeout')).toBe(0);
      // No check is skipped, retried or left to do.
      for (const loose of ['.skip(', '.skipIf(', '.todo(', '.fails(', 'retry', 'expect.soft']) {
        expect(file, loose).not.toContain(loose);
      }
    }
    // The run-wide test timeout as it was (15 s), with no other timeout and no retry in the config.
    const config = read('../../../vitest.config.mts');
    expect(config).toContain('    testTimeout: 15000,');
    expect(count(config, 'Timeout:')).toBe(1);
    expect(config).not.toContain('retry');
    // The bounds of the read counts are exact, not "at least".
    expect(finish).not.toContain('reads()).toBeGreaterThan');
  });
});
