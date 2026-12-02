// EZD-621 (Settled row 1; Q-0704 "RC-015 read this object and never store a second acceptance"; Q-0708): RC-015 is never
// accepted with a note, in the panel or by the server.
import { describe, expect, it, vi } from 'vitest';
import { acceptCodeWarning } from '../../server/code-check/check-run';
import { acceptAllowed } from './no-accept';

describe('EZD-621 rules never accepted with a note', () => {
  it('RC-015 is refused; other rules may be accepted', () => {
    expect(acceptAllowed('RC-015')).toBe(false);
    expect(acceptAllowed('RC-027')).toBe(true);
    expect(acceptAllowed('FC-001')).toBe(true);
  });

  it('the server refuses an RC-015 acceptance before storing anything', async () => {
    const rpc = vi.fn();
    const client = { rpc } as unknown as Parameters<typeof acceptCodeWarning>[0];
    const out = await acceptCodeWarning(client, { runId: 'r', ruleId: 'RC-015', objectId: 'w', note: 'ok' });
    expect(out).toEqual({ ok: false, code: 'invalid_input' });
    expect(rpc).not.toHaveBeenCalled();
  });
});
