// EZD-2185 (AC-EZD-2185-1 "sent through the existing offline outbox when the connection returns, in order, with the
// same conflict handling as other outbox items"; 11 Offline; assumptions EZD-1403 "Reconnect after an auto
// release"): sends the queued markup writes, oldest first, one at a time. Loaded by outbox-sync.ts with import() once
// the model outbox is empty, under the same tab lock, so markup goes after the model saves made before it and never
// races them for the lock.
// - Each write carries at least the epoch the lock was taken back at (the autosave's `relocked`).
// - Refused for an old epoch (the lock auto-released while offline): the lock is taken back by the Start editing
//   path, as the model's offline saves are (relock.ts): this person's again, the drain goes on with the new epoch;
//   someone else's, everything stays on the device and the drain stops (`stop`); no answer, `failed` (retried as a
//   failed save); refused, `refused` (blocks as a stale epoch).
// - No answer or a server error: `failed`, every write kept.
// - A delete of a markup already gone (404) is done. Any other refusal is for good: the write is taken off the device
//   and the store shows the markup note (markup has no versions to conflict with: nothing is overwritten).
import { markupSettled } from './markup-signal';
import {
  createMarkupQueue,
  type MarkupOwner,
  type MarkupQueue,
  type QueuedMarkup,
} from './markup-queue';

export type MarkupDrainResult = 'done' | 'stop' | 'failed' | 'refused';

export type MarkupDrainContext = {
  owner: MarkupOwner;
  fetchImpl: typeof fetch;
  // The epoch each project's lock was taken back at (outbox-sync.ts).
  relocked: ReadonlyMap<string, number>;
  retake(projectId: string, sent: number): Promise<'continue' | 'stop' | 'failed' | 'refused'>;
  stopped(): boolean;
  queue?: MarkupQueue;
};

type Answer = { kind: 'saved' } | { kind: 'refused'; code: string } | { kind: 'failed' };

async function codeOf(res: Response): Promise<string> {
  try {
    const b = (await res.json()) as { error?: { code?: unknown } };
    return typeof b.error?.code === 'string' ? b.error.code : 'failed';
  } catch {
    return 'failed';
  }
}

async function sendOne(
  fetchImpl: typeof fetch,
  row: QueuedMarkup,
  lockEpoch: number,
): Promise<Answer> {
  const base = `/api/projects/${encodeURIComponent(row.projectId)}/markups`;
  try {
    const res =
      row.op === 'add'
        ? await fetchImpl(base, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              referenceId: row.referenceId,
              kind: row.kind,
              geometry: row.geometry,
              text: row.text,
              lockEpoch,
            }),
          })
        : await fetchImpl(`${base}/${encodeURIComponent(row.markupId)}`, {
            method: 'DELETE',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lockEpoch }),
          });
    if (row.op === 'add' ? res.status === 201 : res.status === 200) return { kind: 'saved' };
    if (row.op === 'delete' && res.status === 404) return { kind: 'saved' };
    if (res.status >= 500 || res.status < 400) return { kind: 'failed' };
    return { kind: 'refused', code: await codeOf(res) };
  } catch {
    return { kind: 'failed' };
  }
}

export async function drainMarkups(c: MarkupDrainContext): Promise<MarkupDrainResult> {
  const queue = c.queue ?? createMarkupQueue(c.owner);
  const sentBy = new Map<string, number>();
  const settle = () => {
    for (const [projectId, sent] of sentBy) markupSettled({ projectId, sent, refused: null });
    sentBy.clear();
  };
  try {
    for (;;) {
      if (c.stopped()) return 'done';
      const row = (await queue.list())[0];
      if (row === undefined) return 'done';
      const epoch = Math.max(row.lockEpoch, c.relocked.get(row.projectId) ?? 0);
      const answer = await sendOne(c.fetchImpl, row, epoch);
      if (answer.kind === 'failed') return 'failed';
      if (answer.kind === 'refused' && answer.code === 'stale_lock_epoch') {
        const next = await c.retake(row.projectId, epoch);
        if (next === 'continue') continue;
        return next;
      }
      await queue.remove(row);
      if (answer.kind === 'saved') sentBy.set(row.projectId, (sentBy.get(row.projectId) ?? 0) + 1);
      else markupSettled({ projectId: row.projectId, sent: 0, refused: answer.code });
    }
  } finally {
    settle();
    if (c.queue === undefined) queue.close();
  }
}
