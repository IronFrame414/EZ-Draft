// EZD-299b Build step 7 (vault/plans/EZD-299b.md section 3 conflict-list row; Decided D-Guard, D-KeepMine (list),
// D-KeepTheirs, D-Remove, D-Requeue; Q-0648 (b)): the conflict list's three actions, moved unchanged out of
// lib/conflicts/conflict-list.ts by EZD-2227 (CLAUDE.md rule 11; AC-EZD-2227-2) so they load with the conflict panel
// (lazy/conflict-panel), their only caller, and not with the editor's first download. The list passes what they read
// and change (ConflictResolveContext).
import type {
  ConflictResolveContext,
  ConflictRow,
  ResolveResult,
} from '../../lib/conflicts/conflict-list';
import { removeServerConflict } from '../../lib/conflicts/conflict-api';
import type { MineChange } from '../../lib/conflicts/conflicts';
import { fetchModel, type ObjectValue } from '../../lib/outbox/model-api';
import type { DeviceConflict, OutboxEntry } from '../../lib/outbox/outbox';

const NOT_FOUND: ResolveResult = { ok: false, reason: 'not_found' };
const NOT_ALLOWED: ResolveResult = { ok: false, reason: 'not_allowed' };
const FAILED: ResolveResult = { ok: false, reason: 'failed' };

const mineValue = (mine: MineChange | null): ObjectValue | null =>
  mine === null || mine.deleted
    ? null
    : { type: mine.type, schemaVersion: mine.schemaVersion, data: mine.data };

// Decided D-Guard: the device row at the key now (and, for Keep mine, the queued entry); a newer refusal,
// or a device row at a server-only row, since the list was read → refresh and null (failed).
async function guard(
  c: ConflictResolveContext,
  row: ConflictRow,
  readQueue: boolean,
): Promise<{ device: DeviceConflict | undefined; queued: OutboxEntry | undefined } | null> {
  let device: DeviceConflict | undefined;
  let queued: OutboxEntry | undefined;
  try {
    device = (await c.storage.listConflicts()).find(
      (d) => d.projectId === row.projectId && d.objectId === row.objectId,
    );
    if (readQueue) {
      queued = (await c.storage.list()).find(
        (e) => e.projectId === row.projectId && e.id === row.objectId,
      );
    }
  } catch (error) {
    await c.reportStorage(error);
    return null;
  }
  if ((device?.refusedAt ?? null) !== row.refusedAt) {
    void c.refresh();
    return null;
  }
  return { device, queued };
}

// Decided D-Guard: the device row is deleted only at the refusal the list showed; a newer refusal stored
// during the network call is kept → refresh and false. Storage errors are thrown to the caller.
async function deleteAtRefusal(c: ConflictResolveContext, row: ConflictRow): Promise<boolean> {
  const kept = await c.storage.deleteConflicts([
    { projectId: row.projectId, objectId: row.objectId, refusedAt: row.refusedAt },
  ]);
  if (kept.length === 0) return true;
  void c.refresh();
  return false;
}

// Decided D-KeepMine (list).
export async function keepMine(c: ConflictResolveContext, key: string): Promise<ResolveResult> {
  const { sync, editor } = c;
  const row = c.find(key);
  if (row === undefined) return NOT_FOUND;
  if (row.reason !== 'conflict' || sync === null) return NOT_ALLOWED;
  const now = await guard(c, row, true);
  if (now === null) return FAILED;
  const { device, queued } = now;
  const lockEpoch = c.isOpen(row.projectId) ? (editor?.lockEpoch ?? 0) : (device?.lockEpoch ?? 0);
  const passed: DeviceConflict =
    device !== undefined
      ? { ...device, lockEpoch }
      : {
          projectId: row.projectId,
          objectId: row.objectId,
          reason: 'conflict',
          baseSeq: row.baseSeq,
          serverSeq: row.saved?.updatedSeq ?? null,
          lockEpoch,
          value: mineValue(row.mine),
          refusedAt: row.at,
          state: 'listed',
          server: 'recorded',
          serverId: row.serverId,
        };
  const baseSeq = row.saved?.updatedSeq ?? row.serverSeq ?? 0;
  let result: { kept: boolean };
  try {
    result = await sync.keepMine(passed, baseSeq);
  } catch {
    return FAILED;
  }
  // Q-0648 (b): a newer refusal at the key kept the row.
  if (result.kept) {
    void c.refresh();
    return FAILED;
  }
  // D-Requeue: the value Keep mine sends, a later queued edit's when there is one.
  const value = queued !== undefined ? queued.value : passed.value;
  if (c.isOpen(row.projectId)) editor?.applyRemote([{ id: row.objectId, value }]);
  c.changed();
  return { ok: true };
}

// Decided D-KeepTheirs.
export async function keepTheirs(c: ConflictResolveContext, key: string): Promise<ResolveResult> {
  const row = c.find(key);
  if (row === undefined) return NOT_FOUND;
  const now = await guard(c, row, false);
  if (now === null) return FAILED;
  const serverId = now.device?.serverId ?? row.serverId;
  let value: ObjectValue | null;
  let updatedSeq: number;
  if (row.saved !== null) {
    const saved = row.saved;
    value = saved.deleted
      ? null
      : { type: saved.type, schemaVersion: saved.schemaVersion, data: saved.data };
    updatedSeq = saved.updatedSeq;
  } else {
    const loaded = await fetchModel(row.projectId, { fetchImpl: c.fetchImpl });
    if (!loaded.ok) return FAILED;
    const found = loaded.model.objects.find((x) => x.id === row.objectId);
    value =
      found === undefined
        ? null
        : { type: found.type, schemaVersion: found.schemaVersion, data: found.data };
    updatedSeq = found?.updatedSeq ?? 0;
  }
  if (serverId !== null) {
    if ((await removeServerConflict(c.fetchImpl, serverId)) !== 'removed') return FAILED;
  }
  try {
    if (!(await deleteAtRefusal(c, row))) return FAILED;
    await c.storage.setMirror(row.projectId, row.objectId, value, updatedSeq);
  } catch (error) {
    await c.reportStorage(error);
    return FAILED;
  }
  if (c.isOpen(row.projectId)) c.editor?.applyRemote([{ id: row.objectId, value }]);
  c.dropRow(key);
  return { ok: true };
}

// Decided D-Remove.
export async function removeConflict(c: ConflictResolveContext, key: string): Promise<ResolveResult> {
  const row = c.find(key);
  if (row === undefined) return NOT_FOUND;
  const now = await guard(c, row, false);
  if (now === null) return FAILED;
  const serverId = now.device?.serverId ?? row.serverId;
  if (serverId !== null) {
    if ((await removeServerConflict(c.fetchImpl, serverId)) !== 'removed') return FAILED;
  }
  try {
    if (!(await deleteAtRefusal(c, row))) return FAILED;
  } catch (error) {
    await c.reportStorage(error);
    return FAILED;
  }
  c.dropRow(key);
  return { ok: true };
}
