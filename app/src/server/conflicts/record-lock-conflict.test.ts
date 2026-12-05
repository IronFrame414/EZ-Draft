// EZD-1403 (S06 Events "lock.conflict (new) on reconnect after an offline auto release"; vault/build/assumptions/
// EZD-1403.md Settled "Which notification"): the record body may carry `lockConflict: true` (the drain that took the
// lock back after an offline auto release), and only that value; the browser sends it only for that drain.
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { postConflicts } from '../../lib/conflicts/conflict-api';
import { parseRecordRequest } from './conflicts';

const change = () => ({ id: randomUUID(), baseSeq: 1, reason: 'conflict', deleted: true });

describe('EZD-1403 record request lockConflict', () => {
  it('absent or true is accepted and kept; any other value is refused', () => {
    const c = change();
    expect(parseRecordRequest({ changes: [c] })).toEqual({ changes: [c] });
    expect(parseRecordRequest({ changes: [c], lockConflict: true })).toEqual({
      changes: [c],
      lockConflict: true,
    });
    expect(parseRecordRequest({ changes: [c], lockConflict: false })).toBeNull();
    expect(parseRecordRequest({ changes: [c], lockConflict: 'yes' })).toBeNull();
  });

  it('postConflicts sends lockConflict only when asked', async () => {
    const bodies: unknown[] = [];
    const fetchImpl = vi.fn(async (_: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return Response.json({ ids: ['r1'], notificationId: null }, { status: 201 });
    }) as unknown as typeof fetch;
    const c = { id: randomUUID(), baseSeq: 1, reason: 'conflict' as const, deleted: true as const };
    await postConflicts(fetchImpl, 'm1', 'p1', [c]);
    await postConflicts(fetchImpl, 'm1', 'p1', [c], true);
    expect(bodies).toEqual([{ changes: [c] }, { changes: [c], lockConflict: true }]);
  });
});
