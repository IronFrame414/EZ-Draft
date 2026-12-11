// EZD-1412 (AC-EZD-1412-1 "An action queued on Rev 1 after Rev 2 issues is flagged on reconnect"; S17 States
// "Revision conflict on reconnect: queued actions made against an older revision are flagged; a sheet lists them with
// 'Resend against Rev N' or 'Discard' per item"; vault/build/assumptions/EZD-1412.md Settled "Resend and Discard").
// The phone's side, on the real queue (fake-indexeddb) and a fetch stub that answers as the field-actions route does
// (20261211120000_stale_field_actions.sql): an action queued on Rev 1 is answered conflicted on reconnect and stays on
// the phone, marked, with the version it was made on (Rev 1) and the one issued since (Rev 2); the drain goes past it.
// Resend queues it again against Rev 2's version, naming the action it replaces; Discard tells the office and drops it.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { alwaysLock, createOnline } from '../../test-harness/outbox/sync-support';
import type { FieldAction } from '../lib/outbox/field-action';
import { createFieldQueue } from '../lib/outbox/field-queue';
import { createFieldSync } from '../lib/outbox/field-sync';
import type { Actor } from '../lib/outbox/outbox';
import { STALE_ACTION_KEYS, staleActions, staleGroups, versionText, withBase } from './stale-actions';

const actor: Actor = { appUserId: 'u1', tenantId: 't1', membershipId: 'm1' };
const P = '11111111-1111-4111-8111-111111111111';
const OTHER = '99999999-9999-4999-8999-999999999999';
const REV1 = 'a1111111-1111-4111-8111-111111111111';
const REV2 = 'a2222222-2222-4222-8222-222222222222';
const DEVICE = '22222222-2222-4222-8222-222222222222';

type Call = { url: string; body: Record<string, unknown> };

const CONFLICTED = {
  status: 'conflicted',
  syncedAt: '2026-12-10T15:00:00Z',
  made: { kind: 'rev', no: 1 },
  current: { kind: 'rev', no: 2 },
  currentVersionId: REV2,
};

function setup(answer: (call: Call) => Response) {
  let n = 0;
  const queue = createFieldQueue(actor, () => `00000000-0000-4000-8000-00000000000${++n}`);
  const online = createOnline(false);
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (input: unknown, init?: RequestInit) => {
    const call = { url: String(input), body: JSON.parse(String(init?.body ?? 'null')) as Record<string, unknown> };
    calls.push(call);
    return answer(call);
  });
  const sync = createFieldSync({
    actor,
    queue,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    online: online.source,
    device: DEVICE,
    lock: alwaysLock,
  });
  return { queue, online, calls, sync };
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe('EZD-1412 stale actions on the phone', () => {
  it('AC-EZD-1412-1 a check queued on Rev 1 is flagged on reconnect after Rev 2 and kept, marked', async () => {
    const c = setup((call) =>
      call.body.kind === 'task_check'
        ? Response.json(CONFLICTED)
        : Response.json({ status: 'synced', syncedAt: '2026-12-10T15:00:00Z' }),
    );
    const sync = withBase(c.sync, () => REV1);
    await sync.add({ projectId: P, kind: 'task_check', ops: { taskId: 'T1', done: true } });
    await sync.add({ projectId: P, kind: 'pdf_saved', ops: { issueId: 'I1', language: 'en' } });

    c.online.set(true);
    await vi.waitFor(async () => expect(await c.queue.list()).toHaveLength(1));
    // The check named the version the phone was viewing.
    expect(c.calls[0]!.body).toMatchObject({ kind: 'task_check', baseVersionId: REV1 });
    // The drain went past the flagged one to the next.
    expect(c.calls.map((x) => x.body.kind)).toEqual(['task_check', 'pdf_saved']);
    const [kept] = await c.queue.list();
    expect(kept).toMatchObject({
      kind: 'task_check',
      state: 'conflicted',
      conflict: { made: { kind: 'rev', no: 1 }, current: { kind: 'rev', no: 2 }, currentVersionId: REV2 },
    });
    // It is not sent again on the next drain.
    await c.sync.drain();
    expect(c.calls).toHaveLength(2);
  });

  it('Resend queues it again against the newest version, naming the flagged one; the flagged one leaves', async () => {
    let first = true;
    const c = setup(() => {
      if (first) {
        first = false;
        return Response.json(CONFLICTED);
      }
      return Response.json({ status: 'synced', syncedAt: '2026-12-10T15:01:00Z' });
    });
    await withBase(c.sync, () => REV1).add({ projectId: P, kind: 'task_check', ops: { taskId: 'T1', done: true } });
    c.online.set(true);
    await vi.waitFor(async () => expect((await c.queue.list())[0]?.state).toBe('conflicted'));
    const [flagged] = await c.queue.list();

    await c.sync.resend(flagged!, { taskId: 'T1', done: true });
    await vi.waitFor(async () => expect(await c.queue.list()).toEqual([]));
    expect(c.calls[1]!.body).toMatchObject({
      kind: 'task_check',
      baseVersionId: REV2,
      replaces: flagged!.id,
      ops: { taskId: 'T1', done: true },
    });
    expect(c.calls[1]!.body.id).not.toBe(flagged!.id);
  });

  it('Discard tells the office and drops it; a failed Discard keeps it', async () => {
    let discardOk = false;
    const c = setup((call) => {
      if (call.body.discard === true) {
        return discardOk
          ? Response.json({ status: 'discarded' })
          : Response.json({ error: { code: 'db_unavailable' } }, { status: 500 });
      }
      return Response.json(CONFLICTED);
    });
    await withBase(c.sync, () => REV1).add({ projectId: P, kind: 'task_check', ops: { taskId: 'T1', done: true } });
    c.online.set(true);
    await vi.waitFor(async () => expect((await c.queue.list())[0]?.state).toBe('conflicted'));
    const [flagged] = await c.queue.list();

    expect(await c.sync.discard(flagged!)).toBe('failed');
    expect(await c.queue.list()).toHaveLength(1);

    discardOk = true;
    expect(await c.sync.discard(flagged!)).toBe('done');
    expect(await c.queue.list()).toEqual([]);
    expect(c.calls.at(-1)).toEqual({
      url: `/api/projects/${P}/field-actions`,
      body: { id: flagged!.id, kind: 'task_check', discard: true },
    });
  });
});

describe('EZD-1412 stale-actions sheet rules', () => {
  const action = (over: Partial<FieldAction>): FieldAction => ({
    id: crypto.randomUUID(),
    projectId: P,
    kind: 'measurement',
    ops: {},
    baseVersionId: REV1,
    queuedAt: 1,
    photo: null,
    state: 'conflicted',
    refusal: null,
    conflict: { made: { kind: 'rev', no: 1 }, current: { kind: 'rev', no: 2 }, currentVersionId: REV2 },
    ...over,
  });

  it("lists only this project's flagged actions", () => {
    const mine = action({});
    const list = [mine, action({ state: 'queued' }), action({ state: 'refused' }), action({ projectId: OTHER })];
    expect(staleActions(list, P)).toEqual([mine]);
  });

  it('groups them by the version made on and the version issued since', () => {
    const a = action({});
    const b = action({ conflict: { made: { kind: 'version', no: 3 }, current: { kind: 'rev', no: 2 }, currentVersionId: REV2 } });
    const c = action({});
    expect(staleGroups([a, b, c])).toEqual([
      { made: { kind: 'rev', no: 1 }, current: { kind: 'rev', no: 2 }, actions: [a, c] },
      { made: { kind: 'version', no: 3 }, current: { kind: 'rev', no: 2 }, actions: [b] },
    ]);
  });

  it('names a version Rev N or Version N, and each kind', () => {
    expect(versionText({ kind: 'rev', no: 2 })).toEqual({ key: 'field.pack.rev', params: { n: 2 } });
    expect(versionText({ kind: 'version', no: 4 })).toEqual({ key: 'field.pack.version', params: { n: 4 } });
    expect(versionText(null)).toBeNull();
    expect(STALE_ACTION_KEYS.task_check).toBe('field.pack.stale.kind.task_check');
  });

  it('withBase leaves a version the action already names', async () => {
    const add = vi.fn(async (a: unknown) => a as FieldAction);
    const sync = withBase({ add } as never, () => REV2);
    await sync.add({ projectId: P, kind: 'task_check', ops: {}, baseVersionId: REV1 });
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ baseVersionId: REV1 }));
  });
});
