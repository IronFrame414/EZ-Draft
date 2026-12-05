// EZD-1403 (S06 States "Offline (lock holder)"; 11 Offline "If the lock was released while the holder was offline,
// sync detects conflicts with later changes and shows the holder a conflict list to resolve; nothing is overwritten
// silently"; vault/build/assumptions/EZD-1403.md Settled "Reconnect after an auto release, lock now free" and
// "another person holds the lock"). The real IndexedDB storage on fake-indexeddb, a controllable online source and a
// fetch stub answering like the objects, lock and sync-conflicts routes: the server's lock epoch moved on while the
// device was offline (an auto release is epoch + 1, 09o lock_epoch; a new holder's acquire is + 1 again).
// Expected values: the free lock is taken back and the queued changes go with the new epoch; a change whose base is
// older than the server's moves to the conflict list, recorded with `lockConflict`; the others save; a lock someone
// else holds keeps every change on the device and names that person; a change queued online is not taken back.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { alwaysLock, createOnline, readCall, v } from '../../../test-harness/outbox/sync-support';
import type { Actor } from './outbox';
import { createIdbOutboxStorage } from './outbox-idb';
import { createOutboxSync, type RelockOutcome } from './outbox-sync';

const actor: Actor = { appUserId: 'u1', tenantId: 't1', membershipId: 'm1' };
const P = '11111111-1111-4111-8111-111111111111';
const WALL = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';

type Server = {
  epoch: number;
  seq: Map<string, number>;
  holder: { appUserId: string; name: string } | null;
};

function setup(server: Server, opts: { relock?: (p: string) => Promise<RelockOutcome> } = {}) {
  const storage = createIdbOutboxStorage(actor);
  const online = createOnline(false);
  const sentEpochs: number[] = [];
  const records: { changes: { id: string; reason: string }[]; lockConflict?: boolean }[] = [];
  const lockCalls: string[] = [];
  const checkpoints: string[] = [];
  const fetchImpl = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/checkpoints')) {
      checkpoints.push(url);
      return Response.json({ version: { id: 'v1' } }, { status: 201 });
    }
    if (url.endsWith('/lock')) {
      lockCalls.push(url);
      if (server.holder && server.holder.appUserId !== actor.appUserId) {
        return Response.json(
          {
            error: { code: 'lock_held', message_key: 'error.lock_held' },
            holder: server.holder,
            since: '2026-12-05T10:00:00Z',
          },
          { status: 409 },
        );
      }
      if (!server.holder) {
        server.epoch += 1;
        server.holder = { appUserId: actor.appUserId, name: 'Ann' };
      }
      return Response.json({
        lock: { lockEpoch: server.epoch, since: '2026-12-05T10:05:00Z' },
      });
    }
    if (url.endsWith('/sync-conflicts')) {
      const body = JSON.parse(String(init?.body)) as (typeof records)[number];
      records.push(body);
      return Response.json(
        { ids: body.changes.map((_, n) => `rec-${n}`), notificationId: 'n1' },
        { status: 201 },
      );
    }
    const call = await readCall(input, init);
    sentEpochs.push(call.body.lockEpoch);
    if (call.body.lockEpoch !== server.epoch) {
      return Response.json(
        { error: { code: 'stale_lock_epoch', message_key: 'error.stale_lock_epoch' } },
        { status: 409 },
      );
    }
    const changes = call.body.changes as unknown as { id: string; baseSeq: number }[];
    const clashes = changes
      .filter((c) => c.baseSeq < (server.seq.get(c.id) ?? 0))
      .map((c) => ({ id: c.id, serverSeq: server.seq.get(c.id) ?? 0 }));
    if (clashes.length > 0) {
      return Response.json(
        {
          error: { code: 'save_conflict', message_key: 'error.save_conflict' },
          conflicts: clashes,
        },
        { status: 409 },
      );
    }
    return Response.json({
      objects: changes.map((c) => {
        const next = (server.seq.get(c.id) ?? 0) + 1;
        server.seq.set(c.id, next);
        return { id: c.id, updatedSeq: next };
      }),
    });
  });
  const relocked: [string, number][] = [];
  const sync = createOutboxSync({
    actor,
    storage,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    online: online.source,
    lock: alwaysLock,
    debounceMs: 5,
    ...(opts.relock ? { relock: opts.relock } : {}),
    onRelocked: (p, e) => relocked.push([p, e]),
  });
  return { storage, online, sync, sentEpochs, records, lockCalls, checkpoints, relocked };
}

// Both objects saved at seq 1 when the holder (epoch 4) went offline.
async function seed(storage: ReturnType<typeof createIdbOutboxStorage>) {
  await storage.replaceMirror(P, [
    { id: WALL, ...v(1), updatedSeq: 1 },
    { id: OTHER, ...v(2), updatedSeq: 1 },
  ]);
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe('EZD-1403 reconnect after an offline auto release', () => {
  it('a free lock is taken back; the clash goes to the conflict list marked lockConflict, the rest saves', async () => {
    // Auto release (epoch 5), the other person took it (6), saved the wall (seq 2) and stopped editing (7).
    const server: Server = {
      epoch: 7,
      seq: new Map([
        [WALL, 2],
        [OTHER, 1],
      ]),
      holder: null,
    };
    const c = setup(server);
    await seed(c.storage);
    await c.sync.enqueue(P, 4, [{ id: WALL, value: v(14) }]);
    await c.sync.enqueue(P, 4, [{ id: OTHER, value: v(15) }]);
    await c.sync.flush();
    expect(c.sync.getState().status).toBe('offline');

    c.online.set(true);
    await vi.waitFor(() => expect(c.records).toHaveLength(1));
    await vi.waitFor(() => expect(c.sync.getState().status).toBe('saved'));

    // The refused send went at 4, the lock was taken back once (free: 7 + 1 = 8), then sent at 8.
    expect(c.sentEpochs[0]).toBe(4);
    expect(c.lockCalls).toEqual([`/api/projects/${P}/lock`]);
    expect(c.sentEpochs.slice(1).every((e) => e === 8)).toBe(true);
    expect(c.relocked).toEqual([[P, 8]]);
    // The wall (base 1, server 2) is listed; the other object saved (seq 2).
    expect(c.records[0]).toEqual({
      changes: [expect.objectContaining({ id: WALL, reason: 'conflict', baseSeq: 1 })],
      lockConflict: true,
    });
    const rows = await c.storage.listConflicts();
    expect(rows.map((r) => [r.objectId, r.reason, r.serverSeq])).toEqual([[WALL, 'conflict', 2]]);
    expect(server.seq.get(OTHER)).toBe(2);
    expect(server.seq.get(WALL)).toBe(2);
    expect(await c.storage.list()).toEqual([]);
    // EZD-1402: the offline changes that saved are followed by one checkpoint.
    expect(c.checkpoints).toHaveLength(1);
  });

  it('a later edit of the same session saves with the epoch taken back', async () => {
    const server: Server = {
      epoch: 5,
      seq: new Map([
        [WALL, 1],
        [OTHER, 1],
      ]),
      holder: null,
    };
    const c = setup(server);
    await seed(c.storage);
    await c.sync.enqueue(P, 4, [{ id: WALL, value: v(14) }]);
    c.online.set(true);
    await c.sync.flush();
    await vi.waitFor(() => expect(c.sync.getState().status).toBe('saved'));
    // Still enqueued at the old epoch (the caller had not heard yet): sent at the new one.
    await c.sync.enqueue(P, 4, [{ id: OTHER, value: v(16) }]);
    await c.sync.flush();
    await vi.waitFor(() => expect(c.sync.getState().status).toBe('saved'));
    expect(c.sentEpochs[c.sentEpochs.length - 1]).toBe(6);
    expect(c.lockCalls).toHaveLength(1);
    expect(c.records).toEqual([]);
  });

  it('a lock someone else holds keeps every change on the device and names them', async () => {
    const server: Server = {
      epoch: 6,
      seq: new Map([
        [WALL, 2],
        [OTHER, 1],
      ]),
      holder: { appUserId: 'u2', name: 'Bea Second' },
    };
    const c = setup(server);
    await seed(c.storage);
    await c.sync.enqueue(P, 4, [{ id: WALL, value: v(14) }]);
    c.online.set(true);
    await c.sync.flush();
    await vi.waitFor(() => expect(c.sync.getState().problem).toBe('stale_lock_epoch'));
    expect(c.sync.getState()).toMatchObject({ status: 'error', heldBy: 'Bea Second' });
    expect((await c.storage.list()).map((e) => [e.id, e.lockEpoch])).toEqual([[WALL, 4]]);
    expect(await c.storage.listConflicts()).toEqual([]);
    expect(c.records).toEqual([]);
    expect(c.relocked).toEqual([]);
    expect(server.seq.get(WALL)).toBe(2);
  });

  it('a change queued online and refused for an old epoch is not taken back (EZD-126 answer)', async () => {
    const server: Server = { epoch: 5, seq: new Map([[WALL, 1]]), holder: null };
    const relock = vi.fn(async (): Promise<RelockOutcome> => ({ kind: 'acquired', lockEpoch: 6 }));
    const c = setup(server, { relock });
    c.online.set(true);
    await seed(c.storage);
    await c.sync.enqueue(P, 4, [{ id: WALL, value: v(14) }]);
    await c.sync.flush();
    await vi.waitFor(() => expect(c.sync.getState().problem).toBe('stale_lock_epoch'));
    expect(relock).not.toHaveBeenCalled();
    expect(c.sync.getState().heldBy ?? null).toBeNull();
    expect(await c.storage.list()).toHaveLength(1);
  });

  it('no answer from the lock route is retried as a failed save, nothing moves', async () => {
    const server: Server = { epoch: 5, seq: new Map([[WALL, 1]]), holder: null };
    const relock = vi.fn(async (): Promise<RelockOutcome> => ({ kind: 'failed' }));
    const c = setup(server, { relock });
    await seed(c.storage);
    await c.sync.enqueue(P, 4, [{ id: WALL, value: v(14) }]);
    c.online.set(true);
    await c.sync.flush();
    // The reconnect and the flush each drain once: each no-answer counts as a failure in a row.
    await vi.waitFor(() => expect(c.sync.getState().failures).toBeGreaterThanOrEqual(1));
    expect(relock).toHaveBeenCalled();
    expect(c.sync.getState().problem).toBeNull();
    expect(await c.storage.list()).toHaveLength(1);
    expect(await c.storage.listConflicts()).toEqual([]);
    c.sync.dispose();
  });
});
