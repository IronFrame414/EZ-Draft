// EZD-2156 U10, U11.
// AC-EZD-2156-5 (no check is loosened and no timeout raised): U10 holds the seven existing test files this ticket
// changed to what they had before it. Expected values were counted in each file at the commit before this ticket's
// (c6f4a19d6): the number of tests, the number of expect( calls and every time limit written in the file, and the
// app test project's own limits (15 s a test). A file may gain tests and checks; it may not lose one, and no time
// limit may differ. This ticket adds no page and changes no client code, and no perf budget file names it (U10).
// The one-line reason for each changed test is in the commit message, which a test cannot read.
// AC-EZD-2156-6 (the gate passes): the gate's test step runs the app Vitest project; U11 shows that project takes
// every test file of this ticket.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => readFileSync(path.join(appDir, rel), 'utf8');

// [file, tests, expect( calls, time limits in ms (sorted)] before EZD-2156.
const BEFORE: [string, number, number, number[]][] = [
  ['src/server/permissions/context-touch.test.ts', 2, 6, []],
  ['src/server/permissions/can-any.test.ts', 1, 11, []],
  ['src/app/api/route-failure.test.ts', 7, 26, [180000, 180000]],
  ['src/app/api/settings/users/route.test.ts', 3, 19, [180000, 180000, 180000]],
  ['src/server/auth/session.test.ts', 12, 69, []],
  ['src/server/auth/session-expiry.test.ts', 7, 29, []],
  ['src/app/api/ended-session-routes.test.ts', 2, 12, []],
];

const NEW_TESTS = [
  'src/server/request-context/request-context.test.ts',
  'src/server/request-context/request-context.db.test.ts',
  'src/server/request-context/page-render.test.tsx',
  'src/server/request-context/last-active.test.ts',
  'src/server/request-context/token-client.test.ts',
  'src/server/request-context/kept-checks.test.ts',
];

describe('EZD-2156 nothing loosened', () => {
  it('U10 AC-EZD-2156-5 the changed test files keep every test, check and time limit', () => {
    for (const [file, tests, expects, limits] of BEFORE) {
      const text = read(file);
      expect((text.match(/^\s*(it|test)\(/gm) ?? []).length, file).toBeGreaterThanOrEqual(tests);
      expect((text.match(/\bexpect(\.poll)?\(/g) ?? []).length, file).toBeGreaterThanOrEqual(
        expects,
      );
      const now = [...text.matchAll(/\},\s*([0-9_]{4,})\s*\);/g)]
        .map((m) => Number(m[1].replaceAll('_', '')))
        .sort((a, b) => a - b);
      expect(now, file).toEqual(limits);
      expect(text, file).not.toMatch(/\.(skip|todo|only)\(/);
    }
    const config = read('vitest.config.mts');
    expect(config).toContain('testTimeout: 15000');
    for (const budgets of ['../scripts/perf/budgets.mjs', '../scripts/perf/perf.config.mjs']) {
      expect(read(budgets), budgets).not.toContain('EZD-2156');
    }
  });

  it("U11 AC-EZD-2156-6 the gate's test step takes this ticket's test files", () => {
    expect(read('vitest.config.mts')).toContain(
      "include: ['src/**/*.test.{ts,tsx}', 'test-harness/**/*.test.ts']",
    );
    for (const file of NEW_TESTS) expect(existsSync(path.join(appDir, file)), file).toBe(true);
  });
});
