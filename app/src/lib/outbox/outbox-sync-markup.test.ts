// EZD-2185 (AC-EZD-2185-1 "Markup made while offline is kept and sent through the existing offline outbox when the
// connection returns, in order, with the same conflict handling as other outbox items"; 11 Offline; assumptions
// EZD-1403 "Reconnect after an auto release"). The real IndexedDB storage and markup queue on fake-indexeddb, a
// controllable online source and a fetch stub answering like the objects, checkpoints, lock and markup routes.
// Expected values: markup queued offline waits on the device with no request; on reconnect the autosave sends the
// model's queued changes first, then the markup oldest first, and the device keeps nothing; a markup refused for an
// old epoch takes the lock back once and goes again at the new epoch; a lock someone else holds keeps the markup and
// stops the autosave as it does for model changes.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  alwaysLock,
  createOnline,
  savedResponse,
  v,
} from '../../../test-harness/outbox/sync-support';
import { createMarkupQueue, type MarkupWrite } from './markup-queue';
import { markupQueued } from './markup-signal';
import type { Actor } from './outbox';
import { createIdbOutboxStorage } from './outbox-idb';
import { createOutboxSync, type RelockOutcome } from './outbox-sync';

const actor: Actor = { appUserId: 'u1', tenantId: 't1', membershipId: 'm1' };
const P = '11111111-1111-4111-8111-111111111111';
const W = '00000000-0000-4000-8000-000000000001';
const cloud: MarkupWrite = {
  op: 'add',
  referenceId: 'r1',
  kind: 'cloud',
  geometry: { a: { x: 0, y: 0 }, b: { x: 4, y: 4 } },
  text: null,
  lockEpoch: 3,
};
const arrow: MarkupWrite = {
  ...cloud,
  kind: 'arrow',
  geometry: { from: { x: 0, y: 0 }, to: { x: 4, y: 4 } },
};

type Call = { method: string; path: string; body: Record<string, unknown> | null };

function setup(o: { stale?: number; relock?: RelockOutcome } = {}) {
  const online = createOnline(false);
  const calls: Call[] = [];
  let staleLeft = o.stale ?? 0;
  const fetchImpl = vi.fn(async (input: unknown, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ method, path, body });
    if (path.endsWith('/checkpoints'))
      return Response.json({ version: { id: 'v1' } }, { status: 201 });
    if (path.endsWith('/objects')) return savedResponse({ url: path, method, body: body as never });
    if (path.endsWith('/markups')) {
      if (staleLeft > 0) {
        staleLeft -= 1;
        return Response.json({ error: { code: 'stale_lock_epoch' } }, { status: 409 });
      }
      return Response.json({ id: 'm', number: null }, { status: 201 });
    }
    return Response.json({}, { status: 404 });
  });
  const relock = vi.fn(
    async (): Promise<RelockOutcome> => o.relock ?? { kind: 'acquired', lockEpoch: 4 },
  );
  const sync = createOutboxSync({
    actor,
    storage: createIdbOutboxStorage(actor),
    fetchImpl: fetchImpl as unknown as typeof fetch,
    online: online.source,
    lock: alwaysLock,
    debounceMs: 5,
    relock,
  });
  return { online, calls, sync, relock };
}

const settle = async (sync: { flush(): Promise<void> }) => {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 10));
    await sync.flush();
  }
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe('EZD-2185 queued markup goes through the autosave', () => {
  it('AC-EZD-2185-1 offline markup waits, then is sent after the model changes, oldest first', async () => {
    const c = setup();
    await c.sync.enqueue(P, 3, [{ id: W, value: v(1) }]);
    const q = createMarkupQueue(actor);
    await q.add(P, cloud);
    await q.add(P, arrow);
    markupQueued();
    await settle(c.sync);
    expect(c.calls).toEqual([]);

    c.online.set(true);
    await settle(c.sync);
    const sent = c.calls.filter((x) => !x.path.endsWith('/checkpoints'));
    expect(sent.map((x) => [x.method, x.path])).toEqual([
      ['POST', `/api/projects/${P}/objects`],
      ['POST', `/api/projects/${P}/markups`],
      ['POST', `/api/projects/${P}/markups`],
    ]);
    expect(sent.slice(1).map((x) => x.body?.kind)).toEqual(['cloud', 'arrow']);
    expect(sent[1]!.body).toEqual({
      referenceId: 'r1',
      kind: 'cloud',
      geometry: { a: { x: 0, y: 0 }, b: { x: 4, y: 4 } },
      text: null,
      lockEpoch: 3,
    });
    expect(await q.list()).toEqual([]);
    expect(c.sync.getState().problem).toBeNull();
    c.sync.dispose();
  });

  it('markup queued while online with nothing else waiting is sent at once', async () => {
    const c = setup();
    c.online.set(true);
    await createMarkupQueue(actor).add(P, cloud);
    markupQueued();
    await settle(c.sync);
    expect(c.calls.map((x) => x.path)).toEqual([`/api/projects/${P}/markups`]);
    c.sync.dispose();
  });

  it('refused for an old epoch, the lock is taken back and the markup goes again at the new epoch', async () => {
    const c = setup({ stale: 1 });
    await createMarkupQueue(actor).add(P, cloud);
    markupQueued();
    c.online.set(true);
    await settle(c.sync);
    expect(c.relock).toHaveBeenCalledTimes(1);
    expect(c.calls.map((x) => x.body?.lockEpoch)).toEqual([3, 4]);
    expect(await createMarkupQueue(actor).list()).toEqual([]);
    c.sync.dispose();
  });

  it('a lock someone else holds keeps the markup on the device and stops, as for model changes', async () => {
    const c = setup({ stale: 5, relock: { kind: 'held', name: 'Dana Ruiz' } });
    await createMarkupQueue(actor).add(P, cloud);
    markupQueued();
    c.online.set(true);
    await settle(c.sync);
    expect(c.calls).toHaveLength(1);
    expect(c.sync.getState()).toMatchObject({
      status: 'error',
      problem: 'stale_lock_epoch',
      heldBy: 'Dana Ruiz',
    });
    expect(await createMarkupQueue(actor).list()).toHaveLength(1);
    c.sync.dispose();
  });

  it('failed markup sends count as failed saves, and a good send clears the count', async () => {
    const online = createOnline(true);
    const results: Array<'failed' | 'done'> = ['failed', 'failed', 'failed', 'done'];
    const sync = createOutboxSync({
      actor,
      storage: createIdbOutboxStorage(actor),
      fetchImpl: vi.fn(async () => Response.json({}, { status: 404 })) as unknown as typeof fetch,
      online: online.source,
      lock: alwaysLock,
      debounceMs: 60_000,
      markupsAtStart: true,
      drainMarkups: async () => results.shift() ?? 'done',
    });
    for (let i = 0; i < 3; i++) await sync.flush();
    expect(sync.getState().failures).toBe(3);
    expect(sync.getState().status).toBe('error');
    await sync.flush();
    expect(sync.getState().failures).toBe(0);
    await sync.enqueue(P, 3, [{ id: W, value: v(1) }]);
    expect(sync.getState().status).toBe('pending');
    sync.dispose();
  });
});
