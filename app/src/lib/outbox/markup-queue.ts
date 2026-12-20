// EZD-2185 (AC-EZD-2185-1; S11 States "Offline: edits saved on device and synced"; 11 Offline "The lock holder can
// keep editing offline; changes queue on the device"; 03b Architecture rule 9 "One outbox"; audit 2026-12-17 N14):
// the reference markup writes (add and delete of clouds, arrows, text and dimensions) the lock holder makes offline.
// They live in the device database's outbox store under keys that start with MARKUP_KEY_PART (markup, user,
// membership, project, write), outside every actor's model range, the conflict rows and the field actions, so the
// model and field drains never read them and no database upgrade is needed. The autosave (outbox-sync.ts) sends them
// after the model's queued saves, oldest first (markup-drain.ts). One connection, opened on first use.
import { openDB, type IDBPDatabase } from 'idb';
import {
  DEVICE_DB,
  DEVICE_DB_VERSION,
  MARKUP_KEY_PART,
  OUTBOX_STORE,
  WORKING_COPY_STORE,
} from './device-db';

export { MARKUP_KEY_PART };

// Whose writes: the signed-in user in one company (the membership names the company).
export type MarkupOwner = { appUserId: string; membershipId: string };

// The markup route's bodies, as the markup store sends them online (geometry in the DXF's own units).
export type MarkupWrite =
  | {
      op: 'add';
      referenceId: string;
      kind: string;
      geometry: Record<string, unknown>;
      text: string | null;
      lockEpoch: number;
    }
  | { op: 'delete'; markupId: string; lockEpoch: number };

export type QueuedMarkup = MarkupWrite & { projectId: string; id: string; queuedAt: number };

export type MarkupQueue = {
  add(projectId: string, write: MarkupWrite, now?: number): Promise<QueuedMarkup>;
  // Oldest first.
  list(): Promise<QueuedMarkup[]>;
  remove(row: Pick<QueuedMarkup, 'projectId' | 'id'>): Promise<void>;
  close(): void;
};

/** One owner's queued markup writes: keys markup, user, membership, project, write. */
export function markupRange(appUserId: string, membershipId: string): IDBKeyRange {
  return IDBKeyRange.bound(
    [MARKUP_KEY_PART, appUserId, membershipId],
    [MARKUP_KEY_PART, appUserId, membershipId, []],
  );
}

/** Queue order: queuedAt, then the write id. */
export const byQueue = (a: QueuedMarkup, b: QueuedMarkup): number =>
  a.queuedAt - b.queuedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Writes made in the same millisecond keep the order they were made in: each is stamped after the last.
let lastQueuedAt = 0;
export function nextQueuedAt(now: number): number {
  lastQueuedAt = now > lastQueuedAt ? now : lastQueuedAt + 1;
  return lastQueuedAt;
}

export function createMarkupQueue(
  owner: MarkupOwner,
  newId: () => string = () => crypto.randomUUID(),
): MarkupQueue {
  const key = (projectId: string, id: string) => [
    MARKUP_KEY_PART,
    owner.appUserId,
    owner.membershipId,
    projectId,
    id,
  ];
  let connection: Promise<IDBPDatabase> | null = null;
  const db = (): Promise<IDBPDatabase> => {
    if (connection === null) {
      const opening = openDB(DEVICE_DB, DEVICE_DB_VERSION, {
        // The same stores as outbox-idb.ts, whichever opens the database first.
        upgrade(d) {
          d.createObjectStore(OUTBOX_STORE);
          d.createObjectStore(WORKING_COPY_STORE);
        },
        blocking() {
          void opening.then((d) => d.close());
          if (connection === opening) connection = null;
        },
      });
      connection = opening;
      opening.catch(() => {
        if (connection === opening) connection = null;
      });
    }
    return connection;
  };

  return {
    async add(projectId, write, now = Date.now()) {
      const row: QueuedMarkup = { ...write, projectId, id: newId(), queuedAt: nextQueuedAt(now) };
      await (await db()).put(OUTBOX_STORE, row, key(projectId, row.id));
      return row;
    },
    async list() {
      const rows = (await (
        await db()
      ).getAll(OUTBOX_STORE, markupRange(owner.appUserId, owner.membershipId))) as QueuedMarkup[];
      return rows.sort(byQueue);
    },
    async remove(row) {
      await (await db()).delete(OUTBOX_STORE, key(row.projectId, row.id));
    },
    close() {
      void connection?.then(
        (d) => d.close(),
        () => {},
      );
      connection = null;
    },
  };
}
