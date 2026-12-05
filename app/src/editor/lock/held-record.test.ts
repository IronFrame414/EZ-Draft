// EZD-1403 (S06 States "Offline (lock holder)"; vault/build/assumptions/EZD-1403.md Settled "What the cached copy
// must record" and Open row "When the device's lock record ... is cleared"): while the session holds the lock, the
// device records this person and the epoch when the lock code arms (first action or edit); a session that does not
// hold it records nothing; Stop editing removes the record. project-cache-held and leave.ts are stubbed.
import { describe, expect, it, vi } from 'vitest';

const writeHeld = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../lib/pwa/project-cache-held', () => ({ writeHeld }));
vi.mock('./leave', () => ({ stopEditingSession: vi.fn(async () => ({ ok: true })) }));

import { armTabClose, stopEditing } from './session-lock';

const P = '11111111-1111-4111-8111-111111111111';
const U = '44444444-4444-4444-8444-444444444444';

function sessionOf(holding: boolean) {
  const sync = { getState: () => ({ status: 'saved' }), subscribe: () => () => {} };
  return {
    model: { project: { id: P }, viewer: { appUserId: U }, lockEpoch: 7 },
    sync,
    lock: { canEditModel: true, holding, count: 0, cleanAt: 0, commits: 0, stored: 0 },
    queued: async () => [],
  } as unknown as Parameters<typeof armTabClose>[0];
}

const page = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('EZD-1403 the device records the lock this person holds', () => {
  it('the holder: armed, it records this person and the epoch', async () => {
    writeHeld.mockClear();
    armTabClose(sessionOf(true), page, vi.fn() as unknown as typeof fetch);
    await settle();
    expect(writeHeld).toHaveBeenCalledWith(P, { appUserId: U, lockEpoch: 7 });
  });

  it('a session that does not hold the lock records nothing', async () => {
    writeHeld.mockClear();
    armTabClose(sessionOf(false), page, vi.fn() as unknown as typeof fetch);
    await settle();
    expect(writeHeld).not.toHaveBeenCalled();
  });

  it('Stop editing removes the record', async () => {
    writeHeld.mockClear();
    const s = sessionOf(true);
    expect((await stopEditing(s, async () => null)).ok).toBe(true);
    await settle();
    expect(writeHeld).toHaveBeenCalledWith(P, null);
    expect(s.lock.holding).toBe(false);
  });
});
