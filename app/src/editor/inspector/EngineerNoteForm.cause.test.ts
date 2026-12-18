// EZD-2191 AC-EZD-2191-1: the real cause of the bearing-wall.spec.ts B1 flake is recorded in the ticket's assumptions
// file, with evidence (a local reproduction and the failure it reproduces). Reads the file as committed.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const file = path.resolve(__dirname, '../../../../vault/build/assumptions/EZD-2191.md');
const rows = readFileSync(file, 'utf8')
  .split('\n')
  .filter((l) => l.startsWith('| EZD-2191 |'));

describe('EZD-2191 the flaky B1 cause is recorded with evidence', () => {
  it('AC-EZD-2191-1 a row names the cause, the failing check and its sources', () => {
    const cause = rows.find((r) => r.includes('Cause:'));
    expect(cause).toBeDefined();
    expect(cause).toContain('single 5 s poll');
    expect(cause).toContain('vault/plans/audit-flaky-tests-2026-12-17.md');
    expect(cause).toContain('local probe 2026-12-17');
  });

  it('AC-EZD-2191-1 a row records the local reproduction of the audit error, old test failing and new passing', () => {
    const repro = rows.find((r) => r.includes('Reproduction of the failure'));
    expect(repro).toBeDefined();
    expect(repro).toContain('`expect(received).not.toBeNull()`');
    expect(repro).toContain('The old B1 failed');
    expect(repro).toContain('The new B1 passed');
  });
});
