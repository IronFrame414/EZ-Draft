// EZD-2185 (AC-EZD-2185-1 "Markup made while offline is kept and sent through the existing offline outbox"; 03b
// Architecture rule 9 "One outbox"). fake-indexeddb. Expected values: markup writes are kept in the device outbox
// store oldest first (writes in the same millisecond in the order made), one user and membership apart from another;
// the model outbox and the field queue never see them; the queued count (sign-out check, drain start) includes them.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { countQueued } from './device-db';
import { createFieldQueue } from './field-queue';
import { createMarkupQueue, type MarkupWrite } from './markup-queue';
import type { Actor } from './outbox';
import { createIdbOutboxStorage } from './outbox-idb';

const actor: Actor = { appUserId: 'u1', tenantId: 't1', membershipId: 'm1' };
const P = 'p1';
const cloud: MarkupWrite = {
  op: 'add',
  referenceId: 'r1',
  kind: 'cloud',
  geometry: { a: { x: 0, y: 0 }, b: { x: 4, y: 4 } },
  text: null,
  lockEpoch: 3,
};
const del: MarkupWrite = { op: 'delete', markupId: 'mk1', lockEpoch: 3 };

let n = 0;
const ids = () => `w${++n}`;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  n = 0;
});

describe('EZD-2185 markup queue on the device', () => {
  it('AC-EZD-2185-1 keeps each write, oldest first, and same-millisecond writes in the order made', async () => {
    const q = createMarkupQueue(actor, ids);
    await q.add(P, cloud, 5000);
    await q.add(P, del, 5000);
    await q.add(P, { ...cloud, kind: 'arrow' }, 5000);
    const list = await q.list();
    expect(list.map((w) => [w.id, w.op])).toEqual([
      ['w1', 'add'],
      ['w2', 'delete'],
      ['w3', 'add'],
    ]);
    expect(list[0]).toMatchObject({ ...cloud, projectId: P });
    expect(list[1]).toMatchObject({ ...del, projectId: P });
    await q.remove(list[1]!);
    expect((await q.list()).map((w) => w.id)).toEqual(['w1', 'w3']);
    q.close();
    // Kept on the device: a new connection (a reload) reads them again.
    expect((await createMarkupQueue(actor).list()).map((w) => w.id)).toEqual(['w1', 'w3']);
  });

  it('keeps people and memberships apart; the model outbox and field queue do not see markup', async () => {
    await createMarkupQueue(actor, ids).add(P, cloud, 1);
    expect(await createMarkupQueue({ appUserId: 'u2', membershipId: 'm1' }).list()).toEqual([]);
    expect(await createMarkupQueue({ appUserId: 'u1', membershipId: 'm2' }).list()).toEqual([]);
    expect(await createIdbOutboxStorage(actor).list()).toEqual([]);
    expect(await createFieldQueue(actor).list()).toEqual([]);
    expect(await createIdbOutboxStorage(actor).listConflicts()).toEqual([]);
  });

  it('the queued count includes markup writes (sign-out warning, drain start)', async () => {
    expect(await countQueued('u1', 't1')).toBe(0);
    const q = createMarkupQueue(actor, ids);
    await q.add(P, cloud, 1);
    await q.add(P, del, 2);
    q.close();
    expect(await countQueued('u1', 't1')).toBe(2);
    expect(await countQueued('u2', 't1')).toBe(0);
  });
});
