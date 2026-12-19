// EZD-120b Build step 6 (vault/plans/EZD-120b.md section 3 outbox-sync row; Decided "Drain", "States",
// "Refused", "Failed", "webTabLock", "Storage failure", "Request", "Saved match"; 00d; S03 States; Q-0501;
// Q-0507 gaps 4, 5): autosave. Each change is written to the device outbox first; 2,000 ms after the last one
// the outbox is sent to the objects route one request at a time, under one lock per user and company across
// the browser's tabs.
// EZD-294 Build step 10 (vault/plans/EZD-294.md section 3 createOutboxSync row; Q-0629 (b)): each saved answer is
// handed to `onSaved` before it is written to the device storage.
// EZD-5605 (vault/plans/EZD-5605.md D-SendNow; Q-0638 gap 10; AC-EZD-5605-5, -7): `sendNow` saves an accepted
// Assistant change all or nothing: it drains the outbox first, then sends the change as one batch of at most
// MAX_CHANGES_PER_SAVE marked `assistant: true`, and waits for the answer. A refusal or failure drops it from the
// device again, moves nothing to the conflict list and leaves the drains as they were.
// EZD-1402 (11 Offline "changes queue on the device and sync on reconnect the same way as an autosave, followed by
// one checkpoint"; 04 Header card subtitle "Offline, 3 changes queued"): a change queued while offline is marked;
// when a drain has saved marked changes of a project and the outbox is empty, one checkpoint of that project
// follows. `queued` is the number of changes waiting on this device.
// EZD-1403 (S06 States "Offline (lock holder)"; 11 Offline; assumptions EZD-1403 "Reconnect after an auto release"):
// a save of changes queued offline refused for an old lock epoch (the lock auto-released while this device was
// offline) takes the lock back by the Start editing path. A free lock is this person's again (epoch + 1): the
// drain goes on with the new epoch, a change whose base is older than the server's moves to the conflict list as
// any save conflict, and the record call of that drain is marked `lockConflict`. A lock someone else holds keeps
// everything on the device: the drain stops with `heldBy` naming them until the next Start editing reopens the
// editor. Changes saved online keep the EZD-126 answer (a stale epoch blocks with no retake).
// EZD-2185 (AC-EZD-2185-1; S11 States "Offline"; audit 2026-12-17 N14): the reference markup the lock holder makes
// offline waits in the same device outbox (markup-queue.ts) and goes out here, once the model outbox is empty, under
// the same tab lock: oldest first, an old epoch taken back as above, a failure retried as a failed save
// (markup-drain.ts, loaded with import() only when the markup store said writes wait, or `markupsAtStart`).
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Change } from '../../editor/model/patches';
import { APP_BUILD_HEADER, appBuild } from '../app-version';
import { createOnlineSource, type OnlineSource } from '../network';
import {
  classifySave,
  MEMBERSHIP_HEADER,
  pickBatch,
  type Actor,
  type Batch,
  type ConflictMove,
  type DeviceConflict,
  type DeviceConflictReason,
  type OutboxEntry,
  type OutboxStorage,
  type RefusedCode,
  type SavedObject,
  type SaveOutcome,
} from './outbox';

// EZD-1998: the tab lock lives in tab-lock.ts (re-exported here), so the field sender loads without this module.
import { webTabLock, type TabLock } from './tab-lock';
export { webTabLock, type TabLock };
import { onMarkupQueued } from './markup-signal';

export type SyncState = {
  status: 'idle' | 'pending' | 'saving' | 'saved' | 'offline' | 'error';
  failures: number;
  problem: RefusedCode | 'storage_failed' | null;
  lastSavedAt: number | null;
  // EZD-299b Build step 5: bumped whenever the device conflict list changes.
  conflictRev: number;
  // EZD-1402: the changes waiting in this person's outbox on this device; absent until first read.
  queued?: number;
  // EZD-1403: who holds the lock that stopped an offline sync (problem stale_lock_epoch); absent or null otherwise.
  heldBy?: string | null;
};

// EZD-1403: the answer to taking the lock back: this person's again with its epoch, someone else's, refused for
// good (blocks as a stale epoch), or no answer (retried as a failed save).
export type RelockOutcome =
  | { kind: 'acquired'; lockEpoch: number }
  | { kind: 'held'; name: string }
  | { kind: 'refused' }
  | { kind: 'failed' };

// EZD-5605 D-SendNow: `unsaved` means nothing was sent (offline, blocked, outbox not drained, no lock, storage);
// `cancelled` means `stillValid` turned false before the send.
export type SendNowOutcome = SaveOutcome | { kind: 'unsaved' } | { kind: 'cancelled' };

export type SendNowOptions = { assistant: true; stillValid: () => boolean };

// EZD-5605: what send-now.ts needs from inside the sync.
export type SendNowContext = {
  storage: OutboxStorage;
  // The drain's loop and conflict record, as one lock run does.
  drainNow(): Promise<void>;
  // Disposed, blocked by a refusal or storage failure, or offline.
  stopped(): boolean;
  store: StoreApi<SyncState>;
  storageFailed(error: unknown): Promise<void>;
  send(batch: Batch, resolves: string[], extra?: { assistant: true }): Promise<SaveOutcome>;
  onSaved?: (projectId: string, saved: SavedObject[]) => void;
  unstored: PendingWrite[];
  // Stops the debounce timer and waits for a drain under way.
  settle(): Promise<void>;
  // Runs `fn` under the tab lock as the one drain, then drains.
  exclusive<T>(fn: () => Promise<T>): Promise<{ ran: true; value: T } | { ran: false }>;
};

export type OutboxSync = StoreApi<SyncState> & {
  enqueue(projectId: string, lockEpoch: number, changes: Change[]): Promise<void>;
  flush(): Promise<void>;
  retry(): void;
  // EZD-299b Decided D-KeepMine (sync): the row's change goes back in the outbox at this base.
  keepMine(row: DeviceConflict, baseSeq: number): Promise<{ kept: boolean }>;
  sendNow(
    projectId: string,
    lockEpoch: number,
    changes: Change[],
    o: SendNowOptions,
  ): Promise<SendNowOutcome>;
  dispose(): void;
};

// Decided "Failed": the waits before each retry in a row; the last repeats.
const RETRY_DELAYS_MS = [2000, 4000, 8000, 16000, 30000];
// Decided "Drain": a lock held by another tab is tried again after this wait.
const LOCK_BUSY_RETRY_MS = 2000;
const DEFAULT_DEBOUNCE_MS = 2000;
export const UNSAVED: { readonly kind: 'unsaved' } = { kind: 'unsaved' };
const FAILED: { readonly kind: 'failed' } = { kind: 'failed' };

// Decided "Request": exactly the keys parseSaveRequest accepts.
function toRequestChange(e: OutboxEntry) {
  return e.value === null
    ? { id: e.id, baseSeq: e.baseSeq, deleted: true }
    : {
        id: e.id,
        baseSeq: e.baseSeq,
        deleted: false,
        type: e.value.type,
        schemaVersion: e.value.schemaVersion,
        data: e.value.data,
      };
}

export type PendingWrite =
  | { projectId: string; lockEpoch: number; changes: Change[]; now: number; offline?: boolean }
  | { projectId: string; sent: OutboxEntry[]; saved: SavedObject[] };

async function reportAt(error: unknown, location: string): Promise<void> {
  const { captureBrowserError } = await import('../errors/capture');
  captureBrowserError(error, location);
}

async function reportStorage(error: unknown): Promise<void> {
  await reportAt(error, 'outbox.storage');
}

export function createOutboxSync(o: {
  actor: Actor;
  storage: OutboxStorage;
  fetchImpl?: typeof fetch;
  lock?: TabLock;
  online?: OnlineSource;
  debounceMs?: number;
  onSaved?: (projectId: string, saved: SavedObject[]) => void;
  // EZD-1402: the one checkpoint after an offline sync; by default the checkpoints route.
  checkpoint?: (projectId: string) => Promise<void>;
  // EZD-1403: takes the lock back after an offline auto release; by default the lock route (Start editing).
  relock?: (projectId: string) => Promise<RelockOutcome>;
  // EZD-1403: told the new epoch once the lock is this person's again.
  onRelocked?: (projectId: string, lockEpoch: number) => void;
  // EZD-2185: queued markup may wait on the device from an earlier page (the office drain starts with it on).
  markupsAtStart?: boolean;
  // EZD-2185: sends the queued markup; by default markup-drain.ts (tests pass their own).
  drainMarkups?: (
    c: import('./markup-drain').MarkupDrainContext,
  ) => Promise<import('./markup-drain').MarkupDrainResult>;
}): OutboxSync {
  const storage = o.storage;
  const fetchImpl = o.fetchImpl ?? fetch;
  const lock = o.lock ?? webTabLock();
  const online = o.online ?? createOnlineSource();
  const debounceMs = o.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const lockName = `ezdraft-outbox:${o.actor.appUserId}:${o.actor.tenantId}`;

  const store = createStore<SyncState>()(() => ({
    status: 'idle',
    failures: 0,
    problem: null,
    lastSavedAt: null,
    conflictRev: 0,
  }));

  let timer: ReturnType<typeof setTimeout> | null = null;
  let writes: Promise<void> = Promise.resolve();
  let running: Promise<void> | null = null;
  let rerun = false;
  let disposed = false;
  // Decided "Storage failure" (Q-0596): writes the device storage refused, in order, run again by retry().
  const unstored: PendingWrite[] = [];
  // EZD-1402: projects whose offline changes were saved since their last checkpoint.
  const offlineSaved = new Set<string>();
  // EZD-1403: the epoch each project's lock was taken back at; every later save of the project sends at least it.
  const relocked = new Map<string, number>();
  // EZD-1403: projects whose next conflict record is marked `lockConflict`.
  const lockConflicts = new Set<string>();
  // EZD-2185: markup writes may wait on the device; cleared once a markup drain found none left.
  let markupsWaiting = o.markupsAtStart === true;
  const epochOf = (batch: Batch) => Math.max(batch.lockEpoch, relocked.get(batch.projectId) ?? 0);
  const checkpoint =
    o.checkpoint ??
    (async (projectId: string) => {
      const res = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/checkpoints`, {
        method: 'POST',
        headers: { [MEMBERSHIP_HEADER]: o.actor.membershipId },
      });
      if (!res.ok) throw new Error(`offline_checkpoint_${res.status}`);
    });

  const set = (patch: Partial<SyncState>) => store.setState(patch);
  const isOnline = () => online.getSnapshot();
  // Not saving: an unstored write (outranks offline), offline, an error (a refusal, a storage failure or the
  // 3rd failure in a row) or waiting.
  const restingStatus = (): SyncState['status'] => {
    const s = store.getState();
    if (unstored.length > 0) return 'error';
    if (!isOnline()) return 'offline';
    if (s.problem !== null || s.failures >= 3) return 'error';
    return 'pending';
  };

  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const schedule = (ms: number) => {
    clearTimer();
    if (disposed) return;
    timer = setTimeout(() => {
      timer = null;
      void drain();
    }, ms);
  };

  const storageFailed = async (error: unknown) => {
    set({ status: 'error', problem: 'storage_failed' });
    await reportStorage(error);
  };

  const bumpConflicts = () => set({ conflictRev: store.getState().conflictRev + 1 });

  // EZD-1402: reads the outbox count into `queued` while offline (the only time the header shows it, so an online
  // autosave reads nothing more); a failed read leaves it as it was.
  const recount = async () => {
    if (isOnline()) return;
    try {
      const n = (await storage.list()).length;
      if (!disposed && store.getState().queued !== n) set({ queued: n });
    } catch {
      /* the storage failure is reported where it is written */
    }
  };

  // EZD-1402: one checkpoint per project whose offline changes are now all saved; a failure is reported, not retried.
  const checkpointOffline = async () => {
    for (const projectId of [...offlineSaved]) {
      offlineSaved.delete(projectId);
      try {
        await checkpoint(projectId);
      } catch (error) {
        await reportAt(error, 'outbox.offline_checkpoint');
      }
    }
  };

  const send = async (
    batch: Batch,
    resolves: string[],
    extra?: { assistant: true },
  ): Promise<SaveOutcome> => {
    try {
      const res = await fetchImpl(`/api/projects/${encodeURIComponent(batch.projectId)}/objects`, {
        method: 'POST',
        // EZD-299a Build step 14 (Q-0626): every save names the app build it came from.
        headers: {
          'Content-Type': 'application/json',
          [MEMBERSHIP_HEADER]: o.actor.membershipId,
          [APP_BUILD_HEADER]: String(appBuild()),
        },
        // EZD-299b Decided D-Resolves: `resolves` only when a sent change settles a listed conflict.
        body: JSON.stringify({
          lockEpoch: epochOf(batch),
          changes: batch.send.map(toRequestChange),
          ...(resolves.length > 0 && { resolves }),
          ...extra,
        }),
      });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      return classifySave(res.status, body);
    } catch {
      return { kind: 'failed' };
    }
  };

  // EZD-299b Decided D-Settle: the changes a refusal for good moves to the conflict list; none blocks as before.
  const settle = async (
    batch: Batch,
    outcome: Extract<SaveOutcome, { kind: 'refused' }>,
  ): Promise<ConflictMove[]> => {
    if (outcome.code === 'save_conflict' && outcome.conflicts) {
      const listed = outcome.conflicts;
      const moves: ConflictMove[] = [];
      for (const entry of batch.send) {
        const hit = listed.find((c) => c.id === entry.id);
        if (hit) moves.push({ entry, reason: 'conflict', serverSeq: hit.serverSeq });
      }
      return moves;
    }
    if (outcome.code === 'invalid_object' && outcome.invalid) {
      const listed = outcome.invalid;
      return batch.send
        .filter((entry) => listed.some((c) => c.id === entry.id))
        .map((entry) => ({ entry, reason: 'invalid' as const, serverSeq: null }));
    }
    let reason: DeviceConflictReason;
    if (outcome.code === 'permission_denied') reason = 'not_editable';
    else if (outcome.code === 'project_not_found') reason = 'not_open';
    else return [];
    const ofProject = (await storage.list()).filter((e) => e.projectId === batch.projectId);
    const unsent = ofProject.filter((e) => e.value === null && e.baseSeq === 0);
    if (unsent.length > 0) await storage.drop(unsent);
    return ofProject
      .filter((e) => !(e.value === null && e.baseSeq === 0))
      .map((entry) => ({ entry, reason, serverSeq: null }));
  };

  // EZD-299b Decided D-Record: the listed rows not yet on the server, one record call per project and chunk.
  const recordPending = async (): Promise<void> => {
    if (disposed || !isOnline()) return;
    try {
      let rows: DeviceConflict[];
      try {
        rows = await storage.listConflicts();
      } catch (error) {
        await storageFailed(error);
        return;
      }
      // Only rows waiting for the server load the record code (EZD-1403: kept out of the first download).
      if (!rows.some((r) => r.state === 'listed' && r.server === 'pending')) return;
      const { recordRows } = await import('./record-pending');
      await recordRows(
        {
          fetchImpl,
          membershipId: o.actor.membershipId,
          storage,
          storageFailed,
          lockConflicts,
          report: reportAt,
          bump: bumpConflicts,
        },
        rows,
      );
    } catch (error) {
      await reportAt(error, 'outbox.record');
    }
  };

  // One fetch at a time until the outbox is empty, a save is refused or fails, or the debounce timer is pending.
  const loop = async (): Promise<void> => {
    for (let first = true; ; first = false) {
      if (disposed) return;
      if (unstored.length > 0) {
        set({ status: 'error', problem: 'storage_failed' });
        return;
      }
      if (!first && timer !== null) {
        set({ status: restingStatus() });
        return;
      }
      if (!isOnline()) {
        set({ status: 'offline' });
        return;
      }
      rerun = false;
      let batch: Batch | null;
      const resolves: string[] = [];
      try {
        batch = pickBatch(await storage.list());
        if (batch !== null && batch.drop.length > 0) await storage.drop(batch.drop);
        if (batch !== null && batch.send.length > 0) {
          const rows = await storage.listConflicts();
          for (const e of batch.send) {
            const row = rows.find(
              (r) => r.projectId === e.projectId && r.objectId === e.id && r.state === 'requeued',
            );
            if (row?.serverId) resolves.push(row.serverId);
          }
        }
      } catch (error) {
        await storageFailed(error);
        return;
      }
      // A put that failed while the list was read: the unstored write goes first, nothing is sent.
      if (unstored.length > 0) {
        set({ status: 'error', problem: 'storage_failed' });
        return;
      }
      if (batch === null) {
        set({ status: 'saved', lastSavedAt: Date.now() });
        await checkpointOffline();
        if (markupsWaiting) await sendMarkups();
        return;
      }
      if (batch.send.length === 0) continue;

      set({ status: 'saving' });
      let outcome: SaveOutcome = await send(batch, resolves);
      // EZD-1403: changes queued offline refused for an old epoch: take the lock back, then go on or stop. An
      // answer no newer than the epoch just refused cannot save, so it blocks as before (no loop); no answer is
      // retried as a failed save.
      if (
        outcome.kind === 'refused' &&
        outcome.code === 'stale_lock_epoch' &&
        batch.send.some((e) => e.offline)
      ) {
        const next = await import('./relock').then(
          (m) =>
            m.retake(
              o,
              fetchImpl,
              { relocked, lockConflicts, set },
              batch.projectId,
              epochOf(batch),
            ),
          () => 'failed' as const,
        );
        if (disposed) return;
        if (next === 'continue') continue;
        if (next === 'stop') return;
        if (next === 'failed') outcome = FAILED;
      }
      if (outcome.kind === 'refused') {
        let moves: ConflictMove[];
        try {
          moves = await settle(batch, outcome);
        } catch (error) {
          await storageFailed(error);
          return;
        }
        if (moves.length === 0) {
          // An unstored write keeps problem storage_failed: retry() must run it first.
          set({ status: 'error', problem: unstored.length > 0 ? 'storage_failed' : outcome.code });
          return;
        }
        try {
          await storage.moveToConflicts(moves, Date.now());
        } catch (error) {
          await storageFailed(error);
          return;
        }
        if (outcome.code === 'invalid_object') {
          await reportAt(new Error('invalid_object'), 'outbox.invalid_object');
        }
        set({ failures: 0, conflictRev: store.getState().conflictRev + 1 });
        continue;
      }
      if (outcome.kind === 'failed') {
        const failures = store.getState().failures + 1;
        set({ failures });
        set({ status: restingStatus() });
        schedule(RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length) - 1]);
        return;
      }
      o.onSaved?.(batch.projectId, outcome.objects);
      try {
        await storage.commit(batch.projectId, batch.send, outcome.objects);
      } catch (error) {
        unstored.unshift({ projectId: batch.projectId, sent: batch.send, saved: outcome.objects });
        set({ failures: 0 });
        await storageFailed(error);
        return;
      }
      if (batch.send.some((e) => e.offline === true)) offlineSaved.add(batch.projectId);
      set({ failures: 0 });
    }
  };

  // EZD-2185: the queued markup, after the model's saves. A failure is retried as a failed save; a lock someone else
  // holds stops as the model's offline saves do (retake sets heldBy); a stale epoch with no retake blocks.
  const sendMarkups = async (): Promise<void> => {
    markupsWaiting = false;
    let result: import('./markup-drain').MarkupDrainResult;
    try {
      const drainImpl = o.drainMarkups ?? (await import('./markup-drain')).drainMarkups;
      result = await drainImpl({
        owner: { appUserId: o.actor.appUserId, membershipId: o.actor.membershipId },
        fetchImpl,
        relocked,
        retake: (projectId, sent) =>
          import('./relock').then(
            (m) => m.retake(o, fetchImpl, { relocked, lockConflicts, set }, projectId, sent),
            () => 'failed' as const,
          ),
        stopped: () => disposed || !isOnline(),
      });
    } catch (error) {
      // The device database or the module could not be read: tried again on the next drain.
      markupsWaiting = true;
      await reportAt(error, 'outbox.markup');
      return;
    }
    if (disposed) return;
    if (result === 'done') {
      if (store.getState().failures !== 0) set({ failures: 0 });
      return;
    }
    markupsWaiting = true;
    if (result === 'refused') set({ status: 'error', problem: 'stale_lock_epoch' });
    else if (result === 'failed') {
      const failures = store.getState().failures + 1;
      set({ failures });
      set({ status: restingStatus() });
      schedule(RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length) - 1]);
    }
  };

  // Decided "Refused": a refusal (or a storage failure) stops the drains until retry().
  const blocked = () => unstored.length > 0 || store.getState().problem !== null;

  function drain(): Promise<void> {
    if (disposed || blocked()) return Promise.resolve();
    if (running !== null) {
      rerun = true;
      return running;
    }
    if (!isOnline()) {
      set({ status: 'offline' });
      return Promise.resolve();
    }
    const run = (async () => {
      try {
        const result = await lock.tryRun(lockName, async () => {
          try {
            await loop();
          } finally {
            await recordPending();
          }
        });
        if (!result.ran) schedule(LOCK_BUSY_RETRY_MS);
      } finally {
        running = null;
      }
      if (rerun && !disposed) {
        rerun = false;
        await drain();
      }
    })();
    running = run;
    return run;
  }

  // Decided "Refused": retry() clears the problem and drains now, as flush().
  const resume = () => {
    if (disposed) return;
    set({ problem: null, heldBy: null });
    set({ status: restingStatus() });
    clearTimer();
    void drain();
  };

  const ctx: SendNowContext = {
    storage,
    async drainNow() {
      try {
        await loop();
      } finally {
        await recordPending();
      }
    },
    stopped: () => disposed || blocked() || !isOnline(),
    store,
    storageFailed,
    send,
    onSaved: o.onSaved,
    unstored,
    async settle() {
      clearTimer();
      await running;
    },
    async exclusive(fn) {
      const run = lock.tryRun(lockName, fn);
      running = run.then(
        () => {},
        () => {},
      );
      try {
        return await run;
      } finally {
        running = null;
        // Anything enqueued meanwhile is saved now; with an empty outbox the drain only reads it.
        void drain();
      }
    },
  };

  void recount();

  const unsubscribe = online.subscribe(() => {
    if (disposed) return;
    if (!isOnline()) {
      if (store.getState().status !== 'idle') set({ status: restingStatus() });
      void recount();
      return;
    }
    if (store.getState().status === 'offline') {
      set({ status: restingStatus() });
      clearTimer();
      void drain();
    } else if (markupsWaiting && timer === null) void drain();
  });
  // EZD-2185: the markup store queued a write; sent now when online (else on reconnect, above).
  const offMarkup = onMarkupQueued(() => {
    if (disposed) return;
    markupsWaiting = true;
    if (isOnline() && timer === null) void drain();
  });

  return {
    ...store,
    enqueue(projectId, lockEpoch, changes) {
      const write = writes.then(async () => {
        const now = Date.now();
        const offline = !isOnline();
        // Behind an unstored write: kept in order after it, never written ahead of it.
        if (unstored.length > 0) {
          unstored.push({ projectId, lockEpoch, changes, now, offline });
          set({ status: 'error', problem: 'storage_failed' });
          return;
        }
        try {
          await storage.put(projectId, lockEpoch, changes, now, offline);
        } catch (error) {
          unstored.push({ projectId, lockEpoch, changes, now, offline });
          await storageFailed(error);
          return;
        }
        if (disposed) return;
        await recount();
        if (store.getState().status !== 'saving') set({ status: restingStatus() });
        if (!blocked()) schedule(debounceMs);
      });
      writes = write;
      return write;
    },
    async flush() {
      await writes;
      clearTimer();
      if (running !== null) await running;
      await drain();
    },
    retry() {
      if (disposed) return;
      if (unstored.length === 0) {
        resume();
        return;
      }
      // Decided "Storage failure": the unstored writes first, in order, each removed once stored; a throw
      // stops the run with the rest kept and no fetch.
      writes = writes.then(async () => {
        while (unstored.length > 0) {
          if (disposed) return;
          const op = unstored[0];
          try {
            if ('sent' in op) await storage.commit(op.projectId, op.sent, op.saved);
            else await storage.put(op.projectId, op.lockEpoch, op.changes, op.now, op.offline);
          } catch (error) {
            await storageFailed(error);
            return;
          }
          unstored.splice(unstored.indexOf(op), 1);
        }
        resume();
      });
    },
    keepMine(row, baseSeq) {
      const p = writes.then(async () => {
        let result: { kept: boolean };
        try {
          result = await storage.requeue(row, baseSeq, Date.now());
        } catch (error) {
          await storageFailed(error);
          throw error;
        }
        // Q-0648 (b): a newer refusal at the key kept the row; nothing changed, nothing to send.
        if (result.kept) return { kept: true };
        bumpConflicts();
        clearTimer();
        void drain();
        return { kept: false };
      });
      writes = p.then(
        () => {},
        () => {},
      );
      return p;
    },
    // EZD-5605 D-SendNow: chained on the writes; the rest loads on first use (11 Budgets), a failed load is unsaved.
    sendNow(...args) {
      const p = writes
        .then(async () => (await import('./send-now')).sendNow(ctx, ...args))
        .catch(() => UNSAVED);
      writes = p.then(() => {});
      return p;
    },
    dispose() {
      disposed = true;
      clearTimer();
      unsubscribe();
      offMarkup();
    },
  };
}
