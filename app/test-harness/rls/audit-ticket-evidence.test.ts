// EZD-2149: static checks of the ticket's acceptance criteria that are about files, not the database.
// Expected values come from the criteria (vault/spec/acceptance-criteria.md) and the ticket record: the
// 15 s limit is app/vitest.config.mts testTimeout as the ticket names it, and the failing test is
// rls.audit.test.ts 'T16 the audit catches each problem'.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..', '..');
const repoRoot = path.resolve(appDir, '..');
const read = (...parts: string[]) => readFileSync(path.join(...parts), 'utf8');

const NEW_TESTS = ['audit-repo-scan.test.ts', 'audit-repo-scan.db.test.ts'];
const LOCKED_AUDIT_TEST = path.join('src', 'server', 'db', 'rls.audit.test.ts');
// A timeout given to one test or hook: the closing of its function followed by a number, `}, 20000)`.
const OWN_TIMEOUT = /\}\s*,\s*[0-9][0-9_]*\s*\)/;
// A timeout set from inside a file.
const SET_TIMEOUT = /testTimeout|hookTimeout|setConfig\s*\(/;

describe('EZD-2149 the real T16 failure is on record', () => {
  it('AC-EZD-2149-1: the assumptions file gives the failing message, where it failed and the timing', () => {
    const rows = read(repoRoot, 'vault', 'build', 'assumptions', 'EZD-2149.md')
      .split('\n')
      .filter((line) => line.startsWith('| EZD-2149 |'));
    const evidence = rows.find((row) => row.includes('AC-EZD-2149-1'));
    expect(evidence, 'a row for AC-EZD-2149-1').toBeDefined();
    // The failing message, as Vitest prints it for the 15 s limit.
    expect(evidence).toContain('Test timed out in 15000ms.');
    // Where: the locked audit test, T16's line (ticket spec_ref).
    expect(evidence).toContain('src/server/db/rls.audit.test.ts:75');
    // Timing: a measured time for T16 that is past the limit.
    const reported = evidence?.match(/T16 reported at ([0-9]+) ms/);
    expect(reported, 'the time T16 was reported at').not.toBeNull();
    expect(Number(reported?.[1])).toBeGreaterThan(15000);
    // How it was reproduced.
    expect(evidence).toContain('Command:');
  });
});

describe('EZD-2149 no timeout is raised', () => {
  it('AC-EZD-2149-3: the app test timeout is still 15000 ms and is set once', () => {
    const config = read(appDir, 'vitest.config.mts');
    expect(config.match(/testTimeout\s*:/g)).toHaveLength(1);
    expect(config).toContain('testTimeout: 15000,');
    expect(config).not.toMatch(/hookTimeout/);
  });

  it('AC-EZD-2149-3: T16 and the other audit tests run on that limit, with no timeout of their own', () => {
    const locked = read(appDir, LOCKED_AUDIT_TEST);
    expect(locked).toContain("it('T16 the audit catches each problem', async () => {");
    expect(locked).not.toMatch(OWN_TIMEOUT);
    expect(locked).not.toMatch(SET_TIMEOUT);
  });

  it("AC-EZD-2149-3: this ticket's tests give no test a longer limit and skip nothing", () => {
    for (const name of NEW_TESTS) {
      const text = read(here, name);
      expect(text, name).not.toMatch(OWN_TIMEOUT);
      expect(text, name).not.toMatch(/\b(testTimeout|hookTimeout)\s*:|setConfig\s*\(/);
      expect(text, name).not.toMatch(/\.(skip|todo|only|fails)\b|\bretry\b/);
    }
  });
});

describe('EZD-2149 the gate runs the tests of this ticket', () => {
  // AC-EZD-2149-4: the gate (node scripts/check.mjs) passes with this ticket's tests in it. Its unit and
  // database step runs the app Vitest project, which takes the locked audit test and every test file here.
  it('AC-EZD-2149-4: the app Vitest project includes T16, the two audit scan tests and this file', () => {
    const config = read(appDir, 'vitest.config.mts');
    expect(config).toContain("include: ['src/**/*.test.{ts,tsx}', 'test-harness/**/*.test.ts']");
    expect(existsSync(path.join(appDir, LOCKED_AUDIT_TEST))).toBe(true);
    for (const name of [...NEW_TESTS, 'audit-ticket-evidence.test.ts']) {
      expect(existsSync(path.join(here, name)), name).toBe(true);
    }
    expect(path.relative(appDir, here)).toBe(path.join('test-harness', 'rls'));
  });
});
