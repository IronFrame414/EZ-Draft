// EZD-3081 (CLAUDE.md rule 11; the editor first load at EZD-2080 R1's 480,000-byte limit): the Versions feature's
// Revert, Name snapshot and cleanup save calls, moved unchanged out of features/versions.tsx. They run only from the
// version inspector and the cleanup sheet, which load with lazy/versions, so they load with it too (re-exported there).
import type { MessageKey } from '../../server/messages/catalog';
import type { MessageParams } from '../../lib/messages/types';
import { postRevert, postSnapshot, type VersionRow } from '../../lib/versions/versions';
import { postCleanup } from './cleanup-api';
import { versionTitle } from './version-title';

export function versionErrorKey(code: string): MessageKey {
  switch (code) {
    case 'stale_lock_epoch':
      return 'error.stale_lock_epoch';
    case 'permission_denied':
      return 'error.not_authorized';
    case 'version_not_found':
      return 'error.version_not_found';
    case 'version_not_working':
      return 'error.version_not_working';
    case 'invalid_input':
    case 'invalid_object':
      return 'error.invalid_input';
    default:
      return 'office.versions.action_failed';
  }
}

export type VersionActionResult = { ok: true; id: string } | { ok: false; code: string; key: MessageKey };

/** EZD-122 (Q-0700 03 "Revert"): reverts to `row` (the row as the list has it now), labelled as the list shows it. */
export async function revertVersion(
  projectId: string,
  row: VersionRow,
  lockEpoch: number,
  t: (key: MessageKey, params?: MessageParams) => string,
): Promise<VersionActionResult> {
  const title = versionTitle(row);
  const label = 'text' in title ? title.text : t(title.key, title.params);
  const r = await postRevert(projectId, row.id, { lockEpoch, label });
  return r.ok ? { ok: true, id: r.body.id } : { ok: false, code: r.code, key: versionErrorKey(r.code) };
}

/** EZD-122: names a snapshot of the version `versionId`. */
export async function snapshotVersion(
  projectId: string,
  versionId: string,
  name: string,
): Promise<VersionActionResult> {
  const r = await postSnapshot(projectId, versionId, name);
  return r.ok ? { ok: true, id: r.body.id } : { ok: false, code: r.code, key: versionErrorKey(r.code) };
}

/** EZD-123: saves the cleanup sheet's choices; null when saved, else the refusal's text key. */
export async function saveCleanupChoices(
  projectId: string,
  body: Parameters<typeof postCleanup>[1],
): Promise<MessageKey | null> {
  const r = await postCleanup(projectId, body);
  return r.ok ? null : versionErrorKey(r.code);
}
