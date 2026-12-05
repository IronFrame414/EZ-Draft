// EZD-1403 (S06 States "Offline (lock holder): editing continues, lock holds, changes queue and sync on reconnect";
// "Offline (viewer): view of last loaded version"; Q-0501; vault/build/assumptions/EZD-1403.md Settled "What 'lock
// holder keeps editing offline' adds" and "Reconnect after an auto release, lock now free"). Fakes: fetch, storage,
// sync and conflict list. Expected values: the device's copy marked offlineHeld opens editable with the recorded
// epoch and asks for no lock; any other open with no network is view only (EZD-1401); a lock taken back on
// reconnect moves the epoch later edits and Keep mine use, and the session holds the lock again.
import { describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';
import type {
  ConflictList,
  ConflictListOptions,
  ConflictListState,
} from '../../lib/conflicts/conflict-list';
import type { ModelLoad } from '../../lib/outbox/model-api';
import type { Actor, OutboxStorage } from '../../lib/outbox/outbox';
import type { createOutboxSync, OutboxSync, SyncState } from '../../lib/outbox/outbox-sync';

vi.mock('../../lib/errors/capture', () => ({ captureBrowserError: vi.fn() }));

import { openEditorSession } from '../editor-session';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const WALL = '33333333-3333-4333-8333-333333333333';
const ACTOR: Actor = {
  appUserId: '44444444-4444-4444-8444-444444444444',
  tenantId: '55555555-5555-4555-8555-555555555555',
  membershipId: '66666666-6666-4666-8666-666666666666',
};
const floor = { type: 'floor', schemaVersion: 1, data: { name: 'Floor 1', order: 1 } };

const modelOf = (o: { canEdit: boolean; offlineHeld?: boolean; lockEpoch: number }): ModelLoad => ({
  project: { id: PROJECT, name: 'bravo', clientName: null, planScale: 0.5 },
  viewer: { ...ACTOR, canEdit: o.canEdit },
  lockEpoch: o.lockEpoch,
  objects: [{ id: WALL, ...floor, updatedSeq: 1 }],
  invalid: [],
  numberHighs: { wall: 0, door: 0, window: 0 },
  ...(o.offlineHeld ? { offlineHeld: true } : {}),
});

const storage = (): OutboxStorage =>
  ({
    put: vi.fn(async () => {}),
    list: vi.fn(async () => []),
    commit: vi.fn(async () => {}),
    drop: vi.fn(async () => {}),
    replaceMirror: vi.fn(async () => {}),
    moveToConflicts: vi.fn(async () => {}),
    listConflicts: vi.fn(async () => []),
    setConflictServer: vi.fn(async () => []),
    deleteConflicts: vi.fn(async () => []),
    requeue: vi.fn(async () => ({ kept: false })),
    setMirror: vi.fn(async () => {}),
    close: vi.fn(),
  }) satisfies OutboxStorage;

function fakeSync(): OutboxSync {
  const store = createStore<SyncState>()(() => ({
    status: 'idle',
    failures: 0,
    problem: null,
    lastSavedAt: null,
    conflictRev: 0,
  }));
  return {
    ...store,
    keepMine: vi.fn(async () => ({ kept: false })),
    sendNow: vi.fn(async () => ({ kind: 'unsaved' as const })),
    enqueue: vi.fn(async () => {}),
    flush: vi.fn(async () => {}),
    retry: vi.fn(),
    dispose: vi.fn(),
  };
}

function fakeConflicts(): ConflictList {
  const store = createStore<ConflictListState>()(() => ({ rows: [], server: 'idle' }));
  return {
    ...store,
    refresh: vi.fn(async () => {}),
    keepMine: vi.fn(async () => ({ ok: true }) as const),
    keepTheirs: vi.fn(async () => ({ ok: true }) as const),
    remove: vi.fn(async () => ({ ok: true }) as const),
    dispose: vi.fn(),
  };
}

// The model read answers `model` (the project cache's stored copy); every other call has no network.
const offlineFetch = (model: ModelLoad) =>
  vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith('/model')) return Response.json(model);
    throw new TypeError('Failed to fetch');
  });

async function open(model: ModelLoad) {
  const sync = fakeSync();
  const fetchImpl = offlineFetch(model);
  const createSync = vi.fn<(o: Parameters<typeof createOutboxSync>[0]) => OutboxSync>(() => sync);
  let editor: ConflictListOptions['editor'];
  const result = await openEditorSession(PROJECT, {
    fetchImpl: fetchImpl as unknown as typeof fetch,
    createStorage: () => storage(),
    createSync,
    createConflicts: (o) => {
      editor = o.editor;
      return fakeConflicts();
    },
  });
  if (result.kind !== 'ready') throw new Error(`expected ready, got ${result.kind}`);
  return { session: result.session, sync, fetchImpl, createSync, editor: () => editor };
}

describe('EZD-1403 the lock holder opens offline', () => {
  it('the stored copy marked offlineHeld opens editable at the recorded epoch, asking for no lock', async () => {
    const o = await open(modelOf({ canEdit: true, offlineHeld: true, lockEpoch: 5 }));
    expect(o.session.sync).toBe(o.sync);
    expect(o.session.lock.holding).toBe(true);
    expect(o.session.model.viewer.canEdit).toBe(true);
    expect(o.session.model.lockEpoch).toBe(5);
    expect(o.fetchImpl.mock.calls.some(([u]) => String(u).endsWith('/lock'))).toBe(false);
    const change = { id: WALL, value: { ...floor, data: { name: 'Floor 2', order: 1 } } };
    o.session.store.applyEdit([change]);
    expect(o.sync.enqueue).toHaveBeenCalledWith(PROJECT, 5, [change]);
  });

  it('any other open with no network is view only (EZD-1401)', async () => {
    const o = await open(modelOf({ canEdit: false, lockEpoch: 5 }));
    expect(o.session.sync).toBeNull();
    expect(o.session.lock.holding).toBe(false);
    // Edit model on a copy with no lock record: the lock is asked for, gets no answer, view only.
    const p = await open(modelOf({ canEdit: true, lockEpoch: 5 }));
    expect(p.session.sync).toBeNull();
    expect(p.session.lock.holding).toBe(false);
  });

  it('the lock taken back on reconnect moves the epoch of later edits and of Keep mine, and holds again', async () => {
    const o = await open(modelOf({ canEdit: true, offlineHeld: true, lockEpoch: 5 }));
    const opts = o.createSync.mock.calls[0][0];
    o.session.lock.holding = false; // the lock UI saw the auto release first
    opts.onRelocked?.('another-project', 99);
    expect(o.session.model.lockEpoch).toBe(5);
    opts.onRelocked?.(PROJECT, 8);
    expect(o.session.model.lockEpoch).toBe(8);
    expect(o.editor()?.lockEpoch).toBe(8);
    expect(o.session.lock.holding).toBe(true);
    const change = { id: WALL, value: { ...floor, data: { name: 'Floor 3', order: 1 } } };
    o.session.store.applyEdit([change]);
    expect(o.sync.enqueue).toHaveBeenLastCalledWith(PROJECT, 8, [change]);
  });
});
