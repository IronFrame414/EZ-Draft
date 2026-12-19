// EZD-120d Build step 1 (vault/plans/EZD-120d.md section 3 device-db row; Decided "countQueued"; Q-0503): the
// device database's name, store and key range, shared by the outbox storage and the sign-out check, and a count
// of one person's queued edits that never creates the database. No idb: plain IndexedDB, one short connection.
export const DEVICE_DB = 'ezdraft-device';
export const DEVICE_DB_VERSION = 1;
export const OUTBOX_STORE = 'outbox';
export const WORKING_COPY_STORE = 'working_copy';

// Outbox keys are user, company, project, object (EZD-120b); this range holds one actor's entries.
export function actorRange(appUserId: string, tenantId: string): IDBKeyRange {
  return IDBKeyRange.bound([appUserId, tenantId], [appUserId, tenantId, []]);
}

// EZD-299b Build step 1 (vault/plans/EZD-299b.md Decided D-Key): conflict rows live in the outbox store under
// keys that start with this part, so they sit outside every actor's range.
export const CONFLICT_KEY_PART = 'conflict';

// One actor's conflict rows: keys conflict, user, company, project, object.
export function conflictRange(appUserId: string, tenantId: string): IDBKeyRange {
  return IDBKeyRange.bound(
    [CONFLICT_KEY_PART, appUserId, tenantId],
    [CONFLICT_KEY_PART, appUserId, tenantId, []],
  );
}

// EZD-1402 (03b Architecture rule 9 "One outbox"): queued field actions live in the outbox store under keys that
// start with this part (field, user, company, project, action), outside every actor's model range and the conflict
// rows, so the model drain never reads them and no database upgrade is needed.
export const FIELD_KEY_PART = 'field';

export function fieldRange(appUserId: string, tenantId: string): IDBKeyRange {
  return IDBKeyRange.bound(
    [FIELD_KEY_PART, appUserId, tenantId],
    [FIELD_KEY_PART, appUserId, tenantId, []],
  );
}

// EZD-2185: queued reference markup writes live in the outbox store under keys that start with this part (markup,
// user, membership, project, write; markup-queue.ts), outside the model, conflict and field ranges.
export const MARKUP_KEY_PART = 'markup';

// Every queued markup write of one user, in any of their companies (the count below; a drain reads its own).
export function userMarkupRange(appUserId: string): IDBKeyRange {
  return IDBKeyRange.bound([MARKUP_KEY_PART, appUserId], [MARKUP_KEY_PART, appUserId, []]);
}

// EZD-1402: the count covers queued model edits and queued field actions (the sign-out check and the drain start
// see both; Q-0503).
// null when the count cannot be read (an error or a blocked open); 0 when there is no database or no store.
export function countQueued(
  appUserId: string,
  tenantId: string,
  factory?: IDBFactory,
): Promise<number | null> {
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = (factory ?? indexedDB).open(DEVICE_DB);
    } catch {
      resolve(null);
      return;
    }
    let missing = false;
    request.onupgradeneeded = () => {
      // The database did not exist: abort so it is not created.
      missing = true;
      request.transaction?.abort();
    };
    request.onblocked = () => resolve(null);
    request.onerror = (event) => {
      event.preventDefault();
      resolve(missing ? 0 : null);
    };
    request.onsuccess = () => {
      const db = request.result;
      try {
        if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
          db.close();
          resolve(0);
          return;
        }
        const store = db.transaction(OUTBOX_STORE, 'readonly').objectStore(OUTBOX_STORE);
        const edits = store.count(actorRange(appUserId, tenantId));
        const actions = store.count(fieldRange(appUserId, tenantId));
        // EZD-2185: and the user's queued markup writes.
        const markups = store.count(userMarkupRange(appUserId));
        markups.onsuccess = () => {
          db.close();
          resolve(edits.result + actions.result + markups.result);
        };
        const failed = () => {
          db.close();
          resolve(null);
        };
        edits.onerror = failed;
        actions.onerror = failed;
        markups.onerror = failed;
      } catch {
        db.close();
        resolve(null);
      }
    };
  });
}
