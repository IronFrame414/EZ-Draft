// EZD-2185 (AC-EZD-2185-1 "Markup made while offline is kept and sent through the existing offline outbox when the
// connection returns, in order"; S11 States "Offline: edits saved on device and synced"; audit 2026-12-17 N14
// "comments stay online"). The markup store on fake-indexeddb with a switchable connection and a fetch stub answering
// like the markup routes. Expected values: offline, a cloud is written to the device (no request), listed at once as
// queued in the file's inches, and stored in the DXF's units (12 inches per unit: 24 in is 2 units); a server
// markup deleted offline is queued and hidden; a queued add deleted before it is sent leaves nothing on the device;
// a comment offline is refused (no request, nothing queued); online with a write still waiting, a new write queues
// behind it; when the autosave says the writes were sent, the list is read again.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMarkupQueue } from '../../lib/outbox/markup-queue';
import { markupSettled, onMarkupQueued } from '../../lib/outbox/markup-signal';
import { createMarkupStore } from './markup-store';

const P = 'proj';
const R = 'ref1';
const owner = { appUserId: 'u1', membershipId: 'm1' };
const serverCloud = {
  id: 'mk1',
  kind: 'cloud',
  geometry: { a: { x: 0, y: 0 }, b: { x: 1, y: 1 } },
  text: null,
  number: null,
  authorId: 'u1',
  authorName: 'Josh Bishop',
  createdAt: '2026-12-19T00:00:00Z',
};

function setup() {
  let online = true;
  let list: unknown[] = [serverCloud];
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (url: unknown, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${String(url)}`);
    if (!online) throw new TypeError('Failed to fetch');
    if (method === 'GET')
      return Response.json({
        markups: list,
        canAdd: true,
        canEditModel: true,
        me: owner.appUserId,
        membership: owner.membershipId,
      });
    return Response.json({ id: 'x', number: 1 }, { status: 201 });
  }) as unknown as typeof fetch;
  const store = createMarkupStore(P, fetchImpl, { isOnline: () => online });
  return {
    store,
    calls,
    setOnline: (v: boolean) => {
      online = v;
    },
    setList: (l: unknown[]) => {
      list = l;
    },
  };
}

const cloud = {
  kind: 'cloud' as const,
  geometry: { a: { x: 0, y: 0 }, b: { x: 24, y: 24 } },
  text: null,
  lockEpoch: 3,
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe('EZD-2185 markup made offline', () => {
  it('AC-EZD-2185-1 an offline cloud is kept on the device, listed as queued, and sent nothing', async () => {
    const s = setup();
    await s.store.load(R);
    s.store.setUnits(12);
    const told = vi.fn();
    const off = onMarkupQueued(told);
    s.setOnline(false);
    const before = s.calls.length;
    expect(await s.store.add(cloud)).toBe(true);
    off();
    expect(s.calls.length).toBe(before);
    expect(told).toHaveBeenCalledTimes(1);
    const queued = s.store.get().markups.filter((m) => m.queued);
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      kind: 'cloud',
      geometry: { a: { x: 0, y: 0 }, b: { x: 24, y: 24 } },
      authorId: 'u1',
    });
    const rows = await createMarkupQueue(owner).list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      op: 'add',
      projectId: P,
      referenceId: R,
      kind: 'cloud',
      geometry: { a: { x: 0, y: 0 }, b: { x: 2, y: 2 } },
      lockEpoch: 3,
    });
    expect(s.store.get().error).toBeNull();
  });

  it('a server markup deleted offline is queued and hidden; a queued add deleted is gone from the device', async () => {
    const s = setup();
    await s.store.load(R);
    s.store.setUnits(1);
    s.setOnline(false);
    expect(await s.store.remove('mk1', 3)).toBe(true);
    expect(s.store.get().markups.map((m) => m.id)).toEqual([]);
    await s.store.add(cloud);
    const local = s.store.get().markups.find((m) => m.queued)!;
    expect(await s.store.remove(local.id, 3)).toBe(true);
    const rows = await createMarkupQueue(owner).list();
    expect(rows.map((r) => r.op)).toEqual(['delete']);
    expect(rows[0]).toMatchObject({ op: 'delete', markupId: 'mk1', lockEpoch: 3 });
    expect(s.store.get().markups).toEqual([]);
  });

  it('comments need connection: refused offline, nothing sent or queued', async () => {
    const s = setup();
    await s.store.load(R);
    s.store.setUnits(1);
    s.setOnline(false);
    const before = s.calls.length;
    expect(
      await s.store.add({
        kind: 'comment',
        geometry: { at: { x: 1, y: 1 } },
        text: 'Hi',
        lockEpoch: null,
      }),
    ).toBe(false);
    expect(s.calls.length).toBe(before);
    expect(await createMarkupQueue(owner).list()).toEqual([]);
  });

  it('online behind a waiting write, a new write queues after it; sent writes read the list again', async () => {
    const s = setup();
    await s.store.load(R);
    s.store.setUnits(1);
    s.setOnline(false);
    await s.store.add(cloud);
    s.setOnline(true);
    const before = s.calls.length;
    await s.store.add({
      ...cloud,
      kind: 'arrow',
      geometry: { from: { x: 0, y: 0 }, to: { x: 5, y: 0 } },
    });
    expect(s.calls.length).toBe(before);
    expect((await createMarkupQueue(owner).list()).map((r) => r.op === 'add' && r.kind)).toEqual([
      'cloud',
      'arrow',
    ]);

    // The autosave sent both (markup-drain.ts takes them off the device and says so).
    const q = createMarkupQueue(owner);
    for (const r of await q.list()) await q.remove(r);
    s.setList([
      serverCloud,
      { ...serverCloud, id: 'mk2' },
      { ...serverCloud, id: 'mk3', kind: 'arrow' },
    ]);
    markupSettled({ projectId: P, sent: 2, refused: null });
    await vi.waitFor(() =>
      expect(s.store.get().markups.map((m) => m.id)).toEqual(['mk1', 'mk2', 'mk3']),
    );
    expect(s.store.get().markups.some((m) => m.queued)).toBe(false);
    expect(s.calls.filter((c) => c.startsWith('GET')).length).toBeGreaterThanOrEqual(2);
  });

  it('a write the server refused for good shows the markup note', async () => {
    const s = setup();
    await s.store.load(R);
    markupSettled({ projectId: P, sent: 0, refused: 'permission_denied' });
    await vi.waitFor(() => expect(s.store.get().error).toBe('permission_denied'));
  });
});
