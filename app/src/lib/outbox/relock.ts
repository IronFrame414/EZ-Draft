// EZD-1403 (S06 States "Offline (lock holder)"; assumptions EZD-1403 "Reconnect after an auto release"): takes the
// lock back by the Start editing path (the lock route) after an offline auto release. Loaded by outbox-sync.ts only
// when a save of offline changes is refused for an old epoch, so the editor's first download does not grow
// (11 Budgets).
import { acquireLock } from '../lock/lock-client';
import type { RelockOutcome, SyncState } from './outbox-sync';

export async function relockByRoute(
  fetchImpl: typeof fetch,
  projectId: string,
): Promise<RelockOutcome> {
  const r = await acquireLock(projectId, crypto.randomUUID(), { fetchImpl });
  if (r.ok) {
    return r.status === 'acquired'
      ? { kind: 'acquired', lockEpoch: r.lockEpoch }
      : { kind: 'held', name: r.holder.name };
  }
  return r.code === 'network_failed' || r.code === 'db_unavailable' || /^http_5\d\d$/.test(r.code)
    ? { kind: 'failed' }
    : { kind: 'refused' };
}

export type RetakeState = {
  // The epoch each project's lock was taken back at.
  relocked: Map<string, number>;
  // Projects whose next conflict record is marked `lockConflict`.
  lockConflicts: Set<string>;
  set(patch: Partial<SyncState>): void;
};

// The drain's next step: `continue` with the lock this person's again at a newer epoch than the one refused (`sent`);
// `stop` with someone else holding it (`heldBy`); `failed` (no answer) is retried as a failed save; `refused` (or an
// answer no newer than `sent`) blocks as the stale epoch it was, so the drain never loops.
export async function retake(
  o: {
    relock?: (projectId: string) => Promise<RelockOutcome>;
    onRelocked?: (projectId: string, lockEpoch: number) => void;
  },
  fetchImpl: typeof fetch,
  s: RetakeState,
  projectId: string,
  sent: number,
): Promise<'continue' | 'stop' | 'failed' | 'refused'> {
  const taken = await (o.relock ?? ((p: string) => relockByRoute(fetchImpl, p)))(projectId).catch(
    (): RelockOutcome => ({ kind: 'failed' }),
  );
  if (taken.kind === 'acquired' && taken.lockEpoch > sent) {
    s.relocked.set(projectId, taken.lockEpoch);
    s.lockConflicts.add(projectId);
    s.set({ heldBy: null });
    o.onRelocked?.(projectId, taken.lockEpoch);
    return 'continue';
  }
  if (taken.kind === 'held') {
    s.set({ status: 'error', problem: 'stale_lock_epoch', heldBy: taken.name });
    return 'stop';
  }
  return taken.kind === 'failed' ? 'failed' : 'refused';
}
