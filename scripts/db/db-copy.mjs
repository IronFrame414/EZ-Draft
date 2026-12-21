// EZD-2206: a lane's database is restored from a saved copy instead of replaying every migration on each `db:up`.
// Node 22 built-ins only.
//
// The copy is the whole data volume of the lane's db container (supabase_db_<project id of the lane>), taken right
// after a full `supabase db reset --local`: schema, policies, functions, seed rows, the migration history table, roles
// and database settings come back byte for byte. It lives in one Docker volume per lane,
// `ezd-dbcopy-<project id of the lane>-<key>`, labelled ezd.dbcopy.project=<project id of the lane>, so a lane's save,
// restore and clean-up name only its own containers and volumes.
//
// The key is a hash of the exact bytes of every file in supabase/migrations, supabase/seed.sql and
// supabase/config.toml, plus the db image and the pinned CLI version (a copy made by another Postgres image or CLI is
// not used). A copy whose key file or file checksums do not match is damaged; a restored database whose migration
// history differs from the migration files does not match its key. Both fall back to the full reset in the same run.
//
// Disk bound: at most one copy per lane. A save removes the lane's older copies before it writes the new one.
//
// Every docker call has a time limit (EZD_DB_COPY_LIMIT_MS, default 5 min) and is killed with SIGKILL past it; the
// copy job runs in a named container that is removed when its call is killed. The calls run in db:up's process, so
// the check step's process-group stop (EZD-1965) stops them too.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { laneProjectId, stackContainer } from './lane.mjs';

export const COPY_FORMAT = 'ezd-dbcopy-1';
export const COPY_LABEL = 'ezd.dbcopy.project';
export const COPY_PREFIX = 'ezd-dbcopy-';
/** The line `db:up` prints for the database part of its run; scripts/check.mjs shows it per database step. */
export const MODE_PREFIX = 'Lane database: ';
export const DATA_DIR = '/var/lib/postgresql/data';
/** The containers `supabase db reset --local` restarts after it (pinned CLI 2.121.0 "Restarting containers..."). */
export const RESTART_AFTER = Object.freeze(['auth', 'storage', 'realtime']);
const KEY_CHARS = 32;
const LIMIT_MS = 5 * 60000;
const READY_MS = 2 * 60000;
const DAMAGED = 3;

const num = (v, d) => (Number(v) > 0 ? Number(v) : d);

/**
 * docker with a time limit; past it the call is killed with SIGKILL and `timedOut` is set.
 * @returns {(args: string[]) => { ok: boolean, status: number | null, out: string, stdout: string, stderr: string, timedOut: boolean }}
 */
export function dockerRunner({ bin = 'docker', limitMs = num(process.env.EZD_DB_COPY_LIMIT_MS, LIMIT_MS) } = {}) {
  return (args) => {
    const r = spawnSync(bin, args, {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: limitMs,
      killSignal: 'SIGKILL',
    });
    const timedOut = r.signal === 'SIGKILL' || r.error?.code === 'ETIMEDOUT';
    const out = (r.stdout || '') + (r.stderr || '') + (r.error ? String(r.error.message) : '');
    return { ok: r.status === 0 && !r.error, status: r.status, out, stdout: r.stdout || '', stderr: r.stderr || '', timedOut };
  };
}

/** The pinned CLI version from the root package.json ('' when it is not there). */
export function cliVersion(repoRoot) {
  try {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    return String(pkg.devDependencies?.supabase ?? pkg.dependencies?.supabase ?? '');
  } catch {
    return '';
  }
}

/** The copy key: sha-256 hex over the exact bytes of the migrations, the seed and config.toml, the image and the CLI. */
export function copyKey({ supabaseDir, image, cli }) {
  const h = createHash('sha256');
  const add = (label, bytes) => {
    const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(String(bytes));
    h.update(`${label}\0${b.length}\0`);
    h.update(b);
    h.update('\0');
  };
  add('format', COPY_FORMAT);
  add('image', image);
  add('cli', cli);
  for (const f of ['config.toml', 'seed.sql']) {
    const p = path.join(supabaseDir, f);
    add(f, existsSync(p) ? readFileSync(p) : '(missing)');
  }
  const dir = path.join(supabaseDir, 'migrations');
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => statSync(path.join(dir, f)).isFile()).sort() : [];
  for (const f of files) add(`migrations/${f}`, readFileSync(path.join(dir, f)));
  return h.digest('hex');
}

/** The migration versions `supabase db reset` records: the part of each .sql file name before the first `_`. */
export function migrationVersions(migrationsDir) {
  return readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql') && /^\d+_/.test(f))
    .map((f) => f.slice(0, f.indexOf('_')))
    .sort();
}

export function copyVolume(laneId, key) {
  return `${COPY_PREFIX}${laneId}-${key.slice(0, KEY_CHARS)}`;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** This lane's copy volumes only: the label filter, then the exact name (lane 0's `ezdraft` never matches `ezdraft-lane1`). */
export function laneCopies(docker, laneId) {
  const r = docker(['volume', 'ls', '-q', '--filter', `label=${COPY_LABEL}=${laneId}`]);
  if (!r.ok) return { ok: false, names: [], detail: detailOf(r) };
  const re = new RegExp(`^${escapeRe(COPY_PREFIX + laneId)}-[0-9a-f]{${KEY_CHARS}}$`);
  return { ok: true, names: r.stdout.split('\n').map((s) => s.trim()).filter((s) => re.test(s)) };
}

const detailOf = (r) => (r.timedOut ? 'did not finish in its time limit: killed it (SIGKILL)' : (r.out.trim().split('\n').pop() || `exit ${r.status ?? 'error'}`).slice(0, 300));

/** The lane's db container, image and data volume, or null. */
export function laneDb(docker, projectId, lane) {
  const container = stackContainer('db', projectId, lane);
  const r = docker(['inspect', '-f', '{{json .Config.Image}}\t{{json .Mounts}}', container]);
  if (!r.ok) return null;
  try {
    const [img, mounts] = r.stdout.trim().split('\t');
    const image = JSON.parse(img);
    const data = JSON.parse(mounts).find((m) => m.Type === 'volume' && m.Destination === DATA_DIR);
    if (!image || !data?.Name) return null;
    return { container, image, volume: data.Name, laneId: laneProjectId(projectId, lane), projectId, lane };
  } catch {
    return null;
  }
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Waits until Postgres in the container accepts connections and Docker reports the container healthy: `supabase
 * status` refuses a db container whose health is still `starting`, and Docker's first probe comes one health interval
 * (10 s in the CLI's container) after a start. Limit: EZD_DB_COPY_READY_MS, default 2 min.
 */
export function waitReady(docker, container, { healthy = true, readyMs = num(process.env.EZD_DB_COPY_READY_MS, READY_MS), pollMs = 250 } = {}) {
  const until = Date.now() + readyMs;
  let accepting = false;
  for (;;) {
    if (!accepting) accepting = docker(['exec', container, 'pg_isready', '-U', 'postgres', '-h', '127.0.0.1', '-p', '5432', '-q']).ok;
    if (accepting && !healthy) return true;
    if (accepting) {
      const h = docker(['inspect', '-f', '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}', container]);
      const status = h.ok ? h.stdout.trim() : '';
      if (status === 'healthy' || status === 'none') return true;
    }
    if (Date.now() >= until) return false;
    sleep(pollMs);
  }
}

/** Restarts the lane containers the CLI restarts after a reset, the ones that exist. */
export function restartServices(docker, projectId, lane) {
  const names = RESTART_AFTER.map((s) => stackContainer(s, projectId, lane)).filter((n) => docker(['inspect', '-f', '{{.Name}}', n]).ok);
  if (!names.length) return { ok: true, names };
  const r = docker(['restart', ...names]);
  return r.ok ? { ok: true, names } : { ok: false, names, detail: detailOf(r) };
}

const SAVE_SCRIPT = [
  'set -e',
  'rm -rf /to/data /to/manifest /to/key /to/key.tmp',
  'mkdir /to/data',
  'cp -a /from/. /to/data/',
  'cd /to/data',
  'find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r md5sum > /to/manifest',
  'printf %s "$KEY" > /to/key.tmp',
  'mv /to/key.tmp /to/key',
  'sync',
].join('\n');

// Exit 3: the copy is damaged and the live volume was not touched. Any other failure may have half-written it.
const RESTORE_SCRIPT = [
  `[ -f /from/key ] && [ "$(cat /from/key)" = "$KEY" ] && [ -s /from/manifest ] || exit ${DAMAGED}`,
  `cd /from/data || exit ${DAMAGED}`,
  `md5sum -c -s /from/manifest || exit ${DAMAGED}`,
  `[ "$(find . -type f | wc -l)" = "$(wc -l < /from/manifest)" ] || exit ${DAMAGED}`,
  'find /to -mindepth 1 -delete',
  'cp -a /from/data/. /to/',
  'sync',
].join('\n');

/** One copy job in the db image, in a named container that is removed if the call is killed. */
function copyJob(docker, db, { from, to, script, key }) {
  const name = `${COPY_PREFIX}job-${db.laneId}`;
  docker(['rm', '-f', name]);
  const r = docker([
    'run', '--rm', '--name', name, '--network', 'none', '--user', '0', '--entrypoint', 'sh',
    '-e', `KEY=${key}`, '-v', `${from}:/from:ro`, '-v', `${to}:/to`, db.image, '-c', script,
  ]);
  if (r.timedOut) docker(['rm', '-f', name]);
  return r;
}

/** The migration history of the database in the container, or null when it cannot be read. */
export function appliedVersions(docker, container) {
  const r = docker(['exec', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1',
    '-c', 'select version from supabase_migrations.schema_migrations order by version;']);
  if (!r.ok) return null;
  return r.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
}

/**
 * Restores the lane database from its copy when one exists for `key`.
 * @returns {{ restored: true, volume: string } | { restored: false, reason: string, live: 'untouched' | 'restarted' | 'down' }}
 */
export function restoreCopy({ docker, db, key, versions }) {
  if (!db) return { restored: false, reason: 'the lane db container was not found', live: 'untouched' };
  const volume = copyVolume(db.laneId, key);
  const copies = laneCopies(docker, db.laneId);
  if (!copies.ok) return { restored: false, reason: `the saved copies could not be listed (${copies.detail})`, live: 'untouched' };
  if (!copies.names.includes(volume)) return { restored: false, reason: 'no saved copy for these migrations', live: 'untouched' };
  const kill = docker(['kill', db.container]);
  if (!kill.ok) return { restored: false, reason: `the lane db container could not be stopped (${detailOf(kill)})`, live: 'untouched' };
  const job = copyJob(docker, db, { from: volume, to: db.volume, script: RESTORE_SCRIPT, key });
  const start = docker(['start', db.container]);
  const ready = start.ok && waitReady(docker, db.container, { healthy: false });
  if (job.status === DAMAGED) {
    docker(['volume', 'rm', '-f', volume]);
    return { restored: false, reason: 'the saved copy was damaged', live: ready ? 'restarted' : 'down' };
  }
  if (!job.ok) return { restored: false, reason: `the restore failed (${detailOf(job)})`, live: ready ? 'restarted' : 'down' };
  if (!ready) return { restored: false, reason: 'the restored database did not start', live: 'down' };
  const applied = appliedVersions(docker, db.container);
  if (!applied || applied.join(',') !== versions.join(',')) {
    docker(['volume', 'rm', '-f', volume]);
    return { restored: false, reason: 'the restored database did not match the migrations', live: 'restarted' };
  }
  const services = restartServices(docker, db.projectId, db.lane);
  if (!services.ok) return { restored: false, reason: `restarting ${services.names.join(', ')} failed (${services.detail})`, live: 'restarted' };
  if (!waitReady(docker, db.container)) return { restored: false, reason: 'the restored database did not report healthy', live: 'down' };
  return { restored: true, volume };
}

/**
 * Saves the freshly reset lane database as the copy for `key`, after removing the lane's older copies.
 * The db container is started again whatever happens; `ok: false` with `down` means it did not come back.
 * @returns {{ ok: boolean, volume?: string, removed: string[], detail?: string, down?: boolean }}
 */
export function saveCopy({ docker, db, key }) {
  if (!db) return { ok: false, removed: [], detail: 'the lane db container was not found' };
  const volume = copyVolume(db.laneId, key);
  const copies = laneCopies(docker, db.laneId);
  if (!copies.ok) return { ok: false, removed: [], detail: `the saved copies could not be listed (${copies.detail})` };
  const removed = [];
  for (const old of copies.names) {
    if (docker(['volume', 'rm', '-f', old]).ok) removed.push(old);
  }
  const create = docker(['volume', 'create', '--label', `${COPY_LABEL}=${db.laneId}`, '--label', `ezd.dbcopy.key=${key}`, volume]);
  if (!create.ok) return { ok: false, removed, detail: `docker volume create failed (${detailOf(create)})` };
  const stop = docker(['stop', '-t', '30', db.container]);
  const job = stop.ok ? copyJob(docker, db, { from: db.volume, to: volume, script: SAVE_SCRIPT, key }) : stop;
  const start = docker(['start', db.container]);
  const accepting = start.ok && waitReady(docker, db.container, { healthy: false });
  const services = accepting ? restartServices(docker, db.projectId, db.lane) : { ok: false, names: [] };
  const ready = accepting && waitReady(docker, db.container);
  if (!job.ok) {
    docker(['volume', 'rm', '-f', volume]);
    return { ok: false, removed, detail: `copying the database failed (${detailOf(job)})`, down: !ready };
  }
  if (!ready) return { ok: false, removed, volume, detail: 'the lane db container did not start again', down: true };
  if (!services.ok) return { ok: false, removed, volume, detail: `restarting ${services.names.join(', ')} failed (${services.detail})` };
  return { ok: true, removed, volume };
}

/** The `Lane database:` line of a db:up run. */
export function modeLine({ restored, secs, reason, saved }) {
  if (restored) return `${MODE_PREFIX}restored from the saved copy in ${secs}s`;
  const save = saved?.ok ? 'copy saved' : `saving the copy failed (${saved?.detail ?? 'not run'})`;
  return `${MODE_PREFIX}full reset in ${secs}s (${reason}); ${save}`;
}
