// EZD-2185 (AC-EZD-2185-1 "sent ... in order, with the same conflict handling as other outbox items"; 11 Offline;
// assumptions EZD-1403 "Reconnect after an auto release"). An in-memory queue and a fetch stub answering like the
// markup routes (POST 201, DELETE 200, 409 stale_lock_epoch). Expected values: writes are sent oldest first and taken
// off the device once saved; refused for an old epoch the lock is taken back and the write is sent again at the new
// epoch; a lock someone else holds keeps every write and stops; no answer keeps every write; a delete of a markup
// already gone is done; a refusal for good is taken off with its code told to the store.
import { describe, expect, it, vi } from 'vitest';
import { drainMarkups, type MarkupDrainContext } from './markup-drain';
import type { MarkupQueue, MarkupWrite, QueuedMarkup } from './markup-queue';
import { onMarkupSettled, type MarkupSettled } from './markup-signal';

const P = 'p1';

function memoryQueue(writes: MarkupWrite[]): MarkupQueue & { rows: QueuedMarkup[] } {
  const rows: QueuedMarkup[] = writes.map((w, i) => ({
    ...w,
    projectId: P,
    id: `w${i + 1}`,
    queuedAt: i + 1,
  }));
  return {
    rows,
    add: async () => {
      throw new Error('unused');
    },
    list: async () => [...rows],
    remove: async (r) => {
      rows.splice(
        rows.findIndex((x) => x.id === r.id),
        1,
      );
    },
    close: () => {},
  };
}

const cloud = (lockEpoch = 3): MarkupWrite => ({
  op: 'add',
  referenceId: 'r1',
  kind: 'cloud',
  geometry: { a: { x: 0, y: 0 }, b: { x: 4, y: 4 } },
  text: null,
  lockEpoch,
});
const arrow: MarkupWrite = {
  op: 'add',
  referenceId: 'r1',
  kind: 'arrow',
  geometry: { from: { x: 0, y: 0 }, to: { x: 4, y: 4 } },
  text: null,
  lockEpoch: 3,
};
const del: MarkupWrite = { op: 'delete', markupId: 'mk1', lockEpoch: 3 };

type Call = { method: string; url: string; body: Record<string, unknown> };

function context(
  queue: MarkupQueue,
  answer: (c: Call) => Response,
  retake: MarkupDrainContext['retake'] = async () => 'refused',
) {
  const calls: Call[] = [];
  const relocked = new Map<string, number>();
  const fetchImpl = vi.fn(async (url: unknown, init?: RequestInit) => {
    const c = {
      method: init?.method ?? 'GET',
      url: String(url),
      body: JSON.parse(String(init?.body ?? 'null')) as Record<string, unknown>,
    };
    calls.push(c);
    return answer(c);
  });
  const ctx: MarkupDrainContext = {
    owner: { appUserId: 'u1', membershipId: 'm1' },
    fetchImpl: fetchImpl as unknown as typeof fetch,
    relocked,
    retake: vi.fn(retake),
    stopped: () => false,
    queue,
  };
  return { ctx, calls, relocked };
}

const ok = (c: Call) =>
  c.method === 'POST'
    ? Response.json({ id: 'new', number: null }, { status: 201 })
    : Response.json({});
const stale = () => Response.json({ error: { code: 'stale_lock_epoch' } }, { status: 409 });

describe('EZD-2185 queued markup is sent like the outbox', () => {
  it('AC-EZD-2185-1 sends every write oldest first to the markup routes and takes each off the device', async () => {
    const q = memoryQueue([cloud(), del, arrow]);
    const { ctx, calls } = context(q, ok);
    const settled: MarkupSettled[] = [];
    const off = onMarkupSettled((s) => settled.push(s));
    expect(await drainMarkups(ctx)).toBe('done');
    off();
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ['POST', `/api/projects/${P}/markups`],
      ['DELETE', `/api/projects/${P}/markups/mk1`],
      ['POST', `/api/projects/${P}/markups`],
    ]);
    expect(calls[0]!.body).toEqual({
      referenceId: 'r1',
      kind: 'cloud',
      geometry: { a: { x: 0, y: 0 }, b: { x: 4, y: 4 } },
      text: null,
      lockEpoch: 3,
    });
    expect(calls[1]!.body).toEqual({ lockEpoch: 3 });
    expect(calls[2]!.body.kind).toBe('arrow');
    expect(q.rows).toEqual([]);
    expect(settled).toEqual([{ projectId: P, sent: 3, refused: null }]);
  });

  it('refused for an old epoch: the lock is taken back and the write goes again at the new epoch', async () => {
    const q = memoryQueue([cloud(3), arrow]);
    let first = true;
    const { ctx, calls, relocked } = context(
      q,
      (c) => {
        if (first) {
          first = false;
          return stale();
        }
        return ok(c);
      },
      async (projectId) => {
        relocked.set(projectId, 4);
        return 'continue';
      },
    );
    expect(await drainMarkups(ctx)).toBe('done');
    expect(ctx.retake).toHaveBeenCalledWith(P, 3);
    expect(calls.map((c) => c.body.lockEpoch)).toEqual([3, 4, 4]);
    expect(q.rows).toEqual([]);
  });

  it('a lock someone else holds keeps every write on the device and stops', async () => {
    const q = memoryQueue([cloud(), arrow]);
    const { ctx, calls } = context(q, stale, async () => 'stop');
    expect(await drainMarkups(ctx)).toBe('stop');
    expect(calls).toHaveLength(1);
    expect(q.rows.map((r) => r.id)).toEqual(['w1', 'w2']);
  });

  it('no answer or a server error keeps every write (retried as a failed save)', async () => {
    const q = memoryQueue([cloud(), arrow]);
    const down = context(q, () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await drainMarkups(down.ctx)).toBe('failed');
    const busy = context(q, () => Response.json({}, { status: 503 }));
    expect(await drainMarkups(busy.ctx)).toBe('failed');
    expect(q.rows.map((r) => r.id)).toEqual(['w1', 'w2']);
  });

  it('a delete of a markup already gone is done; a refusal for good is taken off and told to the store', async () => {
    const q = memoryQueue([del, cloud(), arrow]);
    const { ctx, calls } = context(q, (c) => {
      if (c.method === 'DELETE') return Response.json({}, { status: 404 });
      if (c.body.kind === 'cloud')
        return Response.json({ error: { code: 'permission_denied' } }, { status: 403 });
      return ok(c);
    });
    const settled: MarkupSettled[] = [];
    const off = onMarkupSettled((s) => settled.push(s));
    expect(await drainMarkups(ctx)).toBe('done');
    off();
    expect(calls).toHaveLength(3);
    expect(q.rows).toEqual([]);
    expect(settled).toEqual([
      { projectId: P, sent: 0, refused: 'permission_denied' },
      { projectId: P, sent: 2, refused: null },
    ]);
  });
});
