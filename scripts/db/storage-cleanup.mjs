// EZD-2081: after `supabase db reset --local`, delete the stored test files no storage.objects row points to.
// Node 22 built-ins only.
//
// The reset drops the storage.objects rows but leaves every uploaded file in the lane's storage volume, at
// /mnt/stub/stub/<bucket_id>/<name>/<version> (file backend, tenant `stub`, bucket `stub`). About 2 GB a day per
// busy lane filled Docker's 250 GB disk (2026-12-06: 373 test files failed with "No space left on device").
//
// Only the containers of the lane passed in are named (lane.mjs stackContainer): the lane's database container for
// the rows and its storage container for the files. A failure is returned, never thrown: `up` goes on.

import { spawnSync } from 'node:child_process';
import { stackContainer } from './lane.mjs';

export const STORAGE_ROOT = '/mnt/stub/stub';
const PREFIX = `${STORAGE_ROOT}/`;
const LIMIT_MS = 5 * 60000;

// Paths are NUL-separated both ways, so a name with a space or a line break cannot split or join entries.
const ROWS_SQL = "select bucket_id || '/' || name || '/' || version from storage.objects where version is not null;";

/**
 * @typedef {{ ok: boolean, status: number | null, out: string, stdout: string, stderr: string }} CliResult
 * @typedef {{ ok: true, container: string, deleted: number, kept: number }
 *   | { ok: false, container: string, step: 'rows' | 'list' | 'delete' | 'folders' | 'error', detail: string }} CleanupResult
 */

/** docker with optional stdin text and a 5 minute limit. @returns {CliResult} */
export function dockerRun(args, { input } = {}) {
  const r = spawnSync('docker', args, {
    encoding: 'utf8',
    input,
    maxBuffer: 1024 * 1024 * 1024,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    timeout: LIMIT_MS,
    killSignal: 'SIGKILL',
  });
  const out = (r.stdout || '') + (r.stderr || '') + (r.error ? String(r.error.message) : '');
  return { ok: r.status === 0 && !r.error, status: r.status, out, stdout: r.stdout || '', stderr: r.stderr || '' };
}

/** The two containers the cleanup may name for a lane (lane 0: the base stack). */
export function storageContainers(projectId, lane) {
  return { storage: stackContainer('storage', projectId, lane), db: stackContainer('db', projectId, lane) };
}

const split = (text) => text.split('\0').filter((s) => s !== '');
const detailOf = (result) => (result.out.trim().split('\n').pop() || `exit ${result.status ?? 'error'}`).slice(0, 300);

/**
 * @param {{ docker?: (args: string[], opts?: { input?: string }) => CliResult, projectId: string, lane: number }} opts
 * @returns {CleanupResult}
 */
export function clearUnreferencedFiles({ docker = dockerRun, projectId, lane }) {
  const { storage, db } = storageContainers(projectId, lane);
  const failed = (step, result) => ({ ok: false, container: storage, step, detail: detailOf(result) });

  // 1. The files a row still points to. When this fails nothing is deleted.
  const rows = docker(['exec', db, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-X', '-q', '-t', '-A', '-0', '-c', ROWS_SQL]);
  if (!rows.ok) return failed('rows', rows);
  const keep = new Set(split(rows.stdout).map((p) => PREFIX + p));

  // 2. The files in the volume.
  const list = docker(['exec', storage, 'find', STORAGE_ROOT, '-type', 'f', '-print0']);
  if (!list.ok) return failed('list', list);
  const files = split(list.stdout).filter((f) => f.startsWith(PREFIX) && !f.split('/').includes('..'));
  const gone = files.filter((f) => !keep.has(f));

  // 3. Delete the rest, then the empty folders left behind (never the root itself).
  if (gone.length > 0) {
    const rm = docker(['exec', '-i', storage, 'xargs', '-0', 'rm', '-f', '--'], { input: gone.map((f) => `${f}\0`).join('') });
    if (!rm.ok) return failed('delete', rm);
  }
  const prune = docker(['exec', storage, 'find', STORAGE_ROOT, '-mindepth', '1', '-type', 'd', '-empty', '-delete']);
  if (!prune.ok) return failed('folders', prune);
  return { ok: true, container: storage, deleted: gone.length, kept: files.length - gone.length };
}

/**
 * The call `up` makes after the reset: one line on stdout, or a warning on stderr. It never throws and never exits.
 * @returns {CleanupResult}
 */
export function clearLaneStorageAfterReset({
  docker = dockerRun,
  projectId,
  lane,
  out = (s) => process.stdout.write(s),
  err = (s) => process.stderr.write(s),
}) {
  const container = storageContainers(projectId, lane).storage;
  let result;
  try {
    result = clearUnreferencedFiles({ docker, projectId, lane });
  } catch (error) {
    result = { ok: false, container, step: 'error', detail: String(error?.message ?? error).slice(0, 300) };
  }
  try {
    if (result.ok) out(`Stored test files cleared in ${container}: ${result.deleted} deleted, ${result.kept} kept\n`);
    else err(`Warning: stored test files of ${container} were not cleared (${result.step}: ${result.detail})\n`);
  } catch {
    // a closed stdout or stderr must not fail db:up either
  }
  return result;
}
