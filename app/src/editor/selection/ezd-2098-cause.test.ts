// EZD-2098 (AC-EZD-2098-1): the cause of the EZD-217 B4 "the tablet bar" @ipad failure, found from the kept CI
// traces (gate-logs artifacts of runs 47860834983 and 47966014337), is written in the ticket's assumptions file with
// the evidence: the runs read, the live message that arrived between the paste and the duplicate, and the two view
// centres. The numbers are the ones in the traces: the centre read after the paste (87.75, 19.125) and the middle of
// the duplicated wall (87.75, 30.375).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('EZD-2098 cause from the CI traces', () => {
  const file = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../../../vault/build/assumptions/EZD-2098.md',
  );
  const rows = readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('| EZD-2098 |'));

  it('AC-EZD-2098-1 the cause of the B4 failure is written with its runs and evidence', () => {
    const cause = rows.find((row) => row.includes('AC-EZD-2098-1: the cause of the EZD-217 B4'));
    expect(cause).toBeDefined();
    for (const run of ['47860834983', '47966014337']) expect(cause, run).toContain(run);
    expect(cause).toContain('gate-logs-e2e-3');
    expect(cause).toContain('notification.created');
    expect(cause).toContain('(87.75, 19.125)');
    expect(cause).toContain('(87.75, 30.375)');
    expect(cause).toContain('60 px shorter');
  });
});
