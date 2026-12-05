// EZD-299b Decided D-Record (moved here unchanged by EZD-1403, 11 Budgets: loaded by outbox-sync.ts only when a
// conflict row waits for the server): the listed rows not yet on the server, one record call per project and chunk.
// EZD-1403: a project whose lock the drain took back after an offline auto release marks its record `lockConflict`.
import { postConflicts, removeServerConflict } from '../conflicts/conflict-api';
import {
  MAX_RECORD_CHANGES,
  MAX_RECORD_DATA_BYTES,
  type RecordedChange,
  type SyncConflictReason,
} from '../conflicts/conflicts';
import type { ConflictServerUpdate, DeviceConflict, OutboxStorage } from './outbox';

// EZD-299b Decided D-Record: the change a conflict row records on the server.
function toRecordedChange(r: DeviceConflict): RecordedChange {
  const reason = r.reason as SyncConflictReason;
  return r.value === null
    ? { id: r.objectId, baseSeq: r.baseSeq, reason, deleted: true }
    : {
        id: r.objectId,
        baseSeq: r.baseSeq,
        reason,
        deleted: false,
        type: r.value.type,
        schemaVersion: r.value.schemaVersion,
        data: r.value.data,
      };
}

const dataBytes = (r: DeviceConflict): number =>
  r.value === null ? 0 : new TextEncoder().encode(JSON.stringify(r.value.data)).length;

export type RecordContext = {
  fetchImpl: typeof fetch;
  membershipId: string;
  storage: OutboxStorage;
  storageFailed(error: unknown): Promise<void>;
  lockConflicts: Set<string>;
  report(error: unknown, location: string): Promise<void>;
  bump(): void;
};

export async function recordRows(c: RecordContext, rows: DeviceConflict[]): Promise<void> {
  const updates: ConflictServerUpdate[] = [];
  const groups = new Map<string, DeviceConflict[]>();
  for (const r of rows) {
    if (r.state !== 'listed' || r.server !== 'pending') continue;
    if (dataBytes(r) > MAX_RECORD_DATA_BYTES) {
      updates.push({
        projectId: r.projectId,
        objectId: r.objectId,
        refusedAt: r.refusedAt,
        server: 'device',
        serverId: null,
      });
      continue;
    }
    const group = groups.get(r.projectId);
    if (group) group.push(r);
    else groups.set(r.projectId, [r]);
  }
  send: for (const [projectId, group] of groups) {
    for (let i = 0; i < group.length; i += MAX_RECORD_CHANGES) {
      const chunk = group.slice(i, i + MAX_RECORD_CHANGES);
      const answer = await postConflicts(
        c.fetchImpl,
        c.membershipId,
        projectId,
        chunk.map(toRecordedChange),
        c.lockConflicts.has(projectId),
      );
      if (answer.kind === 'failed') break send;
      if (answer.kind === 'recorded') {
        chunk.forEach((r, n) =>
          updates.push({
            projectId: r.projectId,
            objectId: r.objectId,
            refusedAt: r.refusedAt,
            server: 'recorded',
            serverId: answer.ids[n],
          }),
        );
      } else if (answer.status === 404) {
        for (const r of chunk) {
          updates.push({
            projectId: r.projectId,
            objectId: r.objectId,
            refusedAt: r.refusedAt,
            server: 'device',
            serverId: null,
            reason: 'not_open',
          });
        }
      } else if (answer.status === 400) {
        for (const r of chunk) {
          updates.push({
            projectId: r.projectId,
            objectId: r.objectId,
            refusedAt: r.refusedAt,
            server: 'device',
            serverId: null,
          });
        }
        await c.report(new Error('sync_conflict_record_refused'), 'outbox.record');
      }
    }
    c.lockConflicts.delete(projectId);
  }
  if (updates.length === 0) return;
  let orphans: Awaited<ReturnType<OutboxStorage['setConflictServer']>>;
  try {
    orphans = await c.storage.setConflictServer(updates);
  } catch (error) {
    await c.storageFailed(error);
    return;
  }
  for (const orphan of orphans) {
    if (orphan.serverId !== null) await removeServerConflict(c.fetchImpl, orphan.serverId);
  }
  c.bump();
}
