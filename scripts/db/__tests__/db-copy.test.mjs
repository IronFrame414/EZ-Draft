// EZD-2206: the saved copy of a lane database (scripts/db/db-copy.mjs), with a stateful fake docker: no Docker,
// database or other lane is touched. The live comparison against a real full reset is db-copy-live.test.mjs.
// Expected values come from the acceptance criteria AC-EZD-2206-2 to -8 (vault/spec/acceptance-criteria.md) and the
// container names of scripts/db/lane.mjs (supabase_<service>_<project id of the lane>).
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COPY_LABEL,
  MODE_PREFIX,
  copyKey,
  copyVolume,
  dockerRunner,
  laneCopies,
  laneDb,
  migrationVersions,
  modeLine,
  restoreCopy,
  saveCopy,
} from '../db-copy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (...p) => readFileSync(path.join(ROOT, ...p), 'utf8');
const VERSIONS = ['20260101000000', '20260102000000'];
const KEY_A = 'a'.repeat(64);
const KEY_B = 'b'.repeat(64);
const IMAGE = 'public.ecr.aws/supabase/postgres:17.11.0.004';

// ---------- the fake docker ----------
// Volumes hold a `content` (what a database volume would hold: its migration history and a tag) and, for copies, the
// key file the save job writes last. Every call is recorded.
function fakeDocker({ lanes = [1], versions = VERSIONS, fail = {} } = {}) {
  const volumes = new Map();
  const containers = new Map();
  const calls = [];
  for (const lane of lanes) {
    const id = lane === 0 ? 'ezdraft' : `ezdraft-lane${lane}`;
    volumes.set(`supabase_db_${id}`, { labels: {}, content: { versions: [...versions], tag: `reset of ${id}` } });
    containers.set(`supabase_db_${id}`, { running: true, volume: `supabase_db_${id}` });
    for (const s of ['auth', 'storage', 'realtime', 'rest']) containers.set(`supabase_${s}_${id}`, { running: true });
  }
  const res = (ok, stdout = '', extra = {}) => ({ ok, status: ok ? 0 : 1, out: stdout, stdout, stderr: '', timedOut: false, ...extra });
  const docker = (args) => {
    calls.push(args);
    const [cmd, ...rest] = args;
    if (fail[cmd]) return fail[cmd](args);
    if (cmd === 'inspect') {
      const name = rest[rest.length - 1];
      const c = containers.get(name);
      if (!c) return res(false, 'No such object');
      const fmt = rest[1];
      if (fmt.includes('.Config.Image')) {
        return res(true, `${JSON.stringify(IMAGE)}\t${JSON.stringify([{ Type: 'volume', Name: c.volume, Destination: '/var/lib/postgresql/data' }])}\n`);
      }
      if (fmt.includes('Health')) return res(true, c.running ? 'healthy\n' : 'unhealthy\n');
      return res(true, `/${name}\n`);
    }
    if (cmd === 'volume') {
      const sub = rest[0];
      if (sub === 'ls') {
        const [k, v] = rest[rest.indexOf('--filter') + 1].replace(/^label=/, '').split('=');
        return res(true, [...volumes].filter(([, vol]) => vol.labels[k] === v).map(([n]) => n).join('\n') + '\n');
      }
      if (sub === 'rm') { volumes.delete(rest[rest.length - 1]); return res(true); }
      if (sub === 'create') {
        const labels = {};
        for (let i = 0; i < rest.length; i++) if (rest[i] === '--label') { const [k, v] = rest[++i].split('='); labels[k] = v; }
        volumes.set(rest[rest.length - 1], { labels, content: null });
        return res(true);
      }
    }
    if (cmd === 'kill' || cmd === 'stop') { containers.get(rest[rest.length - 1]).running = false; return res(true); }
    if (cmd === 'start') { containers.get(rest[0]).running = true; return res(true); }
    if (cmd === 'restart' || cmd === 'rm') return res(true);
    if (cmd === 'exec') {
      const c = containers.get(rest[0]);
      if (!c?.running) return res(false, 'not running');
      if (rest[1] === 'pg_isready') return res(true);
      if (rest[1] === 'psql') return res(true, `${volumes.get(c.volume).content.versions.join('\n')}\n`);
    }
    if (cmd === 'run') {
      const key = rest[rest.indexOf('-e') + 1].replace(/^KEY=/, '');
      const mounts = rest.filter((_, i) => rest[i - 1] === '-v');
      const from = volumes.get(mounts[0].split(':')[0]);
      const to = volumes.get(mounts[1].split(':')[0]);
      const script = rest[rest.length - 1];
      if (script.includes('md5sum -c')) {
        if (from.key !== key || from.damaged) return res(false, '', { status: 3 });
        to.content = structuredClone(from.content);
        return res(true);
      }
      to.content = structuredClone(from.content);
      to.key = key;
      return res(true);
    }
    return res(false, `fake docker: unhandled ${args.join(' ')}`);
  };
  return { docker, volumes, containers, calls };
}

const dbOf = (f, lane = 1) => laneDb(f.docker, 'ezdraft', lane);
const live = (f, lane = 1) => f.volumes.get(`supabase_db_${lane === 0 ? 'ezdraft' : `ezdraft-lane${lane}`}`).content;
const ranJob = (f, volume) => f.calls.some((a) => a[0] === 'run' && a.some((x) => x.startsWith(`${volume}:`)));

// ---------- AC-EZD-2206-3: the key ----------
function supabaseFixture() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ezd-2206-key-'));
  mkdirSync(path.join(dir, 'migrations'));
  writeFileSync(path.join(dir, 'config.toml'), 'project_id = "ezdraft"\n');
  writeFileSync(path.join(dir, 'seed.sql'), 'insert into t values (1);\n');
  writeFileSync(path.join(dir, 'migrations', '20260101000000_one.sql'), 'create table t (id int);\n');
  return dir;
}

describe('AC-EZD-2206-3 the copy is keyed by the exact contents of the migrations, the seed and config.toml', () => {
  const key = (dir, over = {}) => copyKey({ supabaseDir: dir, image: IMAGE, cli: '2.121.0', ...over });

  test('unchanged inputs give the same key; each change gives another', () => {
    const dir = supabaseFixture();
    try {
      const k0 = key(dir);
      assert.match(k0, /^[0-9a-f]{64}$/);
      assert.equal(key(dir), k0, 'unchanged inputs: same key');
      const seen = new Set([k0]);
      const change = (label, fn) => {
        fn();
        const k = key(dir);
        assert.ok(!seen.has(k), `${label} changes the key`);
        seen.add(k);
      };
      change('a new migration', () => writeFileSync(path.join(dir, 'migrations', '20260102000000_two.sql'), 'alter table t add c int;\n'));
      change('an edited migration', () => writeFileSync(path.join(dir, 'migrations', '20260101000000_one.sql'), 'create table t (id bigint);\n'));
      change('a changed seed', () => writeFileSync(path.join(dir, 'seed.sql'), 'insert into t values (2);\n'));
      change('a changed config.toml', () => writeFileSync(path.join(dir, 'config.toml'), 'project_id = "ezdraft"\n[db]\nport = 54322\n'));
      change('a renamed migration', () => {
        writeFileSync(path.join(dir, 'migrations', '20260103000000_two.sql'), 'alter table t add c int;\n');
        rmSync(path.join(dir, 'migrations', '20260102000000_two.sql'));
      });
      assert.ok(!seen.has(key(dir, { image: 'other:1' })), 'another db image');
      assert.ok(!seen.has(key(dir, { cli: '2.122.0' })), 'another CLI version');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('the key of the real supabase folder covers its 14-digit migration versions', () => {
    const versions = migrationVersions(path.join(ROOT, 'supabase', 'migrations'));
    assert.ok(versions.length > 0);
    for (const v of versions) assert.match(v, /^\d{14}$/);
  });

  test('changed inputs: no restore (live untouched, the stale copy never used), then the full reset saves a new copy and removes the old', () => {
    const f = fakeDocker();
    assert.equal(saveCopy({ docker: f.docker, db: dbOf(f), key: KEY_A }).ok, true);
    const oldCopy = copyVolume('ezdraft-lane1', KEY_A);
    assert.ok(f.volumes.has(oldCopy));
    f.calls.length = 0;
    const r = restoreCopy({ docker: f.docker, db: dbOf(f), key: KEY_B, versions: VERSIONS });
    assert.deepEqual(r, { restored: false, reason: 'no saved copy for these migrations', live: 'untouched' });
    assert.ok(!f.calls.some((a) => a[0] === 'kill' || a[0] === 'stop'), 'the live database is not stopped');
    assert.equal(ranJob(f, oldCopy), false, 'the stale copy is never used');
    // the full reset runs here (local.mjs), then:
    live(f).tag = 'reset with the new migrations';
    const s = saveCopy({ docker: f.docker, db: dbOf(f), key: KEY_B });
    assert.equal(s.ok, true);
    assert.deepEqual(s.removed, [oldCopy]);
    assert.equal(f.volumes.has(oldCopy), false, 'the old copy is removed');
    assert.equal(f.volumes.get(copyVolume('ezdraft-lane1', KEY_B)).content.tag, 'reset with the new migrations');
    live(f).tag = 'changed by tests';
    assert.equal(restoreCopy({ docker: f.docker, db: dbOf(f), key: KEY_B, versions: VERSIONS }).restored, true);
    assert.equal(live(f).tag, 'reset with the new migrations', 'unchanged inputs now restore the new copy');
  });
});

// ---------- AC-EZD-2206-4: missing, damaged, failed and mismatched restores fall back ----------
describe('AC-EZD-2206-4 a missing, damaged or failed copy falls back to the full reset', () => {
  test('a missing copy: no restore, the live database untouched', () => {
    const f = fakeDocker();
    const r = restoreCopy({ docker: f.docker, db: dbOf(f), key: KEY_A, versions: VERSIONS });
    assert.deepEqual(r, { restored: false, reason: 'no saved copy for these migrations', live: 'untouched' });
    assert.deepEqual(f.calls.map((a) => a[0]), ['inspect', 'volume']);
  });

  test('a damaged copy: no restore, the live data kept, the container started again and the copy removed', () => {
    const f = fakeDocker();
    saveCopy({ docker: f.docker, db: dbOf(f), key: KEY_A });
    const vol = copyVolume('ezdraft-lane1', KEY_A);
    f.volumes.get(vol).damaged = true;
    live(f).tag = 'live data';
    const r = restoreCopy({ docker: f.docker, db: dbOf(f), key: KEY_A, versions: VERSIONS });
    assert.deepEqual(r, { restored: false, reason: 'the saved copy was damaged', live: 'restarted' });
    assert.equal(live(f).tag, 'live data');
    assert.equal(f.containers.get('supabase_db_ezdraft-lane1').running, true);
    assert.equal(f.volumes.has(vol), false);
  });

  test('a copy whose key file is not the key (a save that never finished) is damaged', () => {
    const f = fakeDocker();
    saveCopy({ docker: f.docker, db: dbOf(f), key: KEY_A });
    delete f.volumes.get(copyVolume('ezdraft-lane1', KEY_A)).key;
    assert.equal(restoreCopy({ docker: f.docker, db: dbOf(f), key: KEY_A, versions: VERSIONS }).reason, 'the saved copy was damaged');
  });

  test('a restore whose database differs from the migration files is not used', () => {
    const f = fakeDocker();
    saveCopy({ docker: f.docker, db: dbOf(f), key: KEY_A });
    const r = restoreCopy({ docker: f.docker, db: dbOf(f), key: KEY_A, versions: [...VERSIONS, '20260103000000'] });
    assert.deepEqual(r, { restored: false, reason: 'the restored database did not match the migrations', live: 'restarted' });
    assert.equal(f.volumes.has(copyVolume('ezdraft-lane1', KEY_A)), false);
  });

  test('a copy job that fails is not a restore', () => {
    const f = fakeDocker();
    saveCopy({ docker: f.docker, db: dbOf(f), key: KEY_A });
    f.calls.length = 0;
    const g = { ...f, docker: (a) => (a[0] === 'run' ? { ok: false, status: 1, out: 'cp: write error: No space left on device', stdout: '', stderr: '', timedOut: false } : f.docker(a)) };
    const r = restoreCopy({ docker: g.docker, db: dbOf(f), key: KEY_A, versions: VERSIONS });
    assert.equal(r.restored, false);
    assert.equal(r.reason, 'the restore failed (cp: write error: No space left on device)');
  });

  test('a database that does not come back after the restore is reported down', () => {
    const f = fakeDocker();
    saveCopy({ docker: f.docker, db: dbOf(f), key: KEY_A });
    const g = (a) => (a[0] === 'start' ? { ok: false, status: 1, out: 'failed', stdout: '', stderr: '', timedOut: false } : f.docker(a));
    const r = restoreCopy({ docker: g, db: dbOf(f), key: KEY_A, versions: VERSIONS });
    assert.equal(r.restored, false);
    assert.equal(r.live, 'down');
  });

  test('no db container: no restore', () => {
    const f = fakeDocker({ lanes: [2] });
    assert.equal(dbOf(f, 1), null);
    assert.equal(restoreCopy({ docker: f.docker, db: null, key: KEY_A, versions: VERSIONS }).restored, false);
  });
});

// ---------- AC-EZD-2206-5: lanes never touch each other; one copy per lane ----------
describe('AC-EZD-2206-5 one lane never reads, writes or drops another lane\'s database or copy', () => {
  const touched = (calls) => calls.flat().join(' ');

  test('two lanes save and restore at the same time: each names only its own containers and volumes', () => {
    const f = fakeDocker({ lanes: [1, 2] });
    const calls = { 1: [], 2: [] };
    const per = (lane) => (a) => { calls[lane].push(a); return f.docker(a); };
    // Interleaved, as two lanes running db:up together would be.
    const db1 = laneDb(per(1), 'ezdraft', 1);
    const db2 = laneDb(per(2), 'ezdraft', 2);
    live(f, 1).tag = 'lane 1 reset';
    live(f, 2).tag = 'lane 2 reset';
    assert.equal(saveCopy({ docker: per(1), db: db1, key: KEY_A }).ok, true);
    assert.equal(saveCopy({ docker: per(2), db: db2, key: KEY_A }).ok, true);
    live(f, 1).tag = 'lane 1 used';
    live(f, 2).tag = 'lane 2 used';
    assert.equal(restoreCopy({ docker: per(2), db: db2, key: KEY_A, versions: VERSIONS }).restored, true);
    assert.equal(restoreCopy({ docker: per(1), db: db1, key: KEY_A, versions: VERSIONS }).restored, true);
    assert.equal(live(f, 1).tag, 'lane 1 reset');
    assert.equal(live(f, 2).tag, 'lane 2 reset');
    assert.notEqual(copyVolume('ezdraft-lane1', KEY_A), copyVolume('ezdraft-lane2', KEY_A), 'same key, separate copies');
    assert.doesNotMatch(touched(calls[1]), /lane2/);
    assert.doesNotMatch(touched(calls[2]), /lane1/);
    assert.match(touched(calls[1]), /supabase_db_ezdraft-lane1/);
    assert.match(touched(calls[2]), /supabase_db_ezdraft-lane2/);
  });

  test("lane 0's copies are told apart from lane n's by the label and the exact name", () => {
    const f = fakeDocker({ lanes: [0, 1] });
    saveCopy({ docker: f.docker, db: dbOf(f, 1), key: KEY_A });
    // A lane 1 copy wrongly labelled with lane 0's project id is still not lane 0's.
    f.volumes.set(copyVolume('ezdraft-lane1', KEY_B), { labels: { [COPY_LABEL]: 'ezdraft' }, content: null });
    assert.deepEqual(laneCopies(f.docker, 'ezdraft').names, []);
    const s = saveCopy({ docker: f.docker, db: dbOf(f, 0), key: KEY_A });
    assert.deepEqual(s.removed, []);
    assert.ok(f.volumes.has(copyVolume('ezdraft-lane1', KEY_A)), "lane 1's copy is still there");
    assert.deepEqual(laneCopies(f.docker, 'ezdraft').names, [copyVolume('ezdraft', KEY_A)]);
  });

  test('an old copy is removed before the new one is written: at most one copy per lane', () => {
    const f = fakeDocker();
    saveCopy({ docker: f.docker, db: dbOf(f), key: KEY_A });
    f.calls.length = 0;
    const s = saveCopy({ docker: f.docker, db: dbOf(f), key: KEY_B });
    assert.deepEqual(s.removed, [copyVolume('ezdraft-lane1', KEY_A)]);
    const rm = f.calls.findIndex((a) => a[0] === 'volume' && a[1] === 'rm');
    const create = f.calls.findIndex((a) => a[0] === 'volume' && a[1] === 'create');
    assert.ok(rm >= 0 && rm < create, 'removed before the new copy is created');
    assert.deepEqual(laneCopies(f.docker, 'ezdraft-lane1').names, [copyVolume('ezdraft-lane1', KEY_B)]);
  });

  test('the new copy is labelled with its lane and key', () => {
    const f = fakeDocker();
    saveCopy({ docker: f.docker, db: dbOf(f), key: KEY_A });
    assert.deepEqual(f.volumes.get(copyVolume('ezdraft-lane1', KEY_A)).labels, { [COPY_LABEL]: 'ezdraft-lane1', 'ezd.dbcopy.key': KEY_A });
    assert.equal(copyVolume('ezdraft-lane1', KEY_A), `ezd-dbcopy-ezdraft-lane1-${'a'.repeat(32)}`);
  });

  test('a save is taken from a stopped db container, which is started again with its services restarted', () => {
    const f = fakeDocker();
    saveCopy({ docker: f.docker, db: dbOf(f), key: KEY_A });
    const names = f.calls.map((a) => a.slice(0, 2).join(' '));
    const stop = names.indexOf('stop -t');
    const job = names.indexOf('run --rm');
    const start = names.indexOf('start supabase_db_ezdraft-lane1');
    assert.ok(stop >= 0 && stop < job && job < start, names.join('\n'));
    const restart = f.calls.find((a) => a[0] === 'restart');
    assert.deepEqual(restart, ['restart', 'supabase_auth_ezdraft-lane1', 'supabase_storage_ezdraft-lane1', 'supabase_realtime_ezdraft-lane1']);
    assert.equal(f.containers.get('supabase_db_ezdraft-lane1').running, true);
  });
});

// ---------- AC-EZD-2206-6: time limits ----------
describe('AC-EZD-2206-6 every new docker call has a time limit and is killed past it', () => {
  test('a docker call that never ends is killed with SIGKILL at the limit', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ezd-2206-hang-'));
    try {
      const pidFile = path.join(dir, 'pid');
      const bin = path.join(dir, 'docker');
      writeFileSync(bin, `#!/bin/sh\necho $$ > "${pidFile}"\ntrap '' TERM\nexec sleep 60\n`);
      chmodSync(bin, 0o755);
      const t0 = Date.now();
      const r = dockerRunner({ bin, limitMs: 800 })(['run', 'x']);
      const secs = (Date.now() - t0) / 1000;
      assert.equal(r.ok, false);
      assert.equal(r.timedOut, true);
      assert.ok(secs < 10, `ended at the limit (${secs} s)`);
      const pid = Number(readFileSync(pidFile, 'utf8'));
      let alive = true;
      try { process.kill(pid, 0); } catch { alive = false; }
      assert.equal(alive, false, 'the hung process is gone');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('a copy job killed at its limit has its named container removed', () => {
    const f = fakeDocker();
    saveCopy({ docker: f.docker, db: dbOf(f), key: KEY_A });
    f.calls.length = 0;
    const g = (a) => (a[0] === 'run' ? { ok: false, status: null, out: '', stdout: '', stderr: '', timedOut: true } : f.docker(a));
    const r = restoreCopy({ docker: g, db: dbOf(f), key: KEY_A, versions: VERSIONS });
    assert.equal(r.restored, false);
    assert.match(r.reason, /did not finish in its time limit: killed it \(SIGKILL\)/);
    const job = 'ezd-dbcopy-job-ezdraft-lane1';
    assert.ok(f.calls.filter((a) => a[0] === 'rm' && a[2] === job).length >= 2, 'removed before the job and after the kill');
  });

  test('the defaults are 5 min per docker call and 2 min for the database to come back', () => {
    const src = read('scripts', 'db', 'db-copy.mjs');
    assert.match(src, /const LIMIT_MS = 5 \* 60000;/);
    assert.match(src, /const READY_MS = 2 \* 60000;/);
    assert.match(src, /killSignal: 'SIGKILL'/);
    assert.equal((src.match(/spawnSync\(/g) || []).length, 1, 'every docker call goes through dockerRunner');
  });
});

// ---------- AC-EZD-2206-2: the steps after the reset run after a restore, in the same order ----------
describe('AC-EZD-2206-2 db:up runs every step after a restore that it runs after a reset', () => {
  const local = read('scripts', 'db', 'local.mjs');
  const start = local.indexOf('async function up(lane)');
  const body = local.slice(start, local.indexOf('\n}', start));

  test('the restore is tried first; the reset and the save run only without it; the four steps follow either path in order', () => {
    const restore = body.indexOf('const copy = restoreLaneCopy(lane, workdir ?? repo);');
    const branch = body.indexOf('if (!copy.restored) {');
    const reset = body.indexOf("cli(['db', 'reset', '--local']");
    const save = body.indexOf('saveLaneCopy(copy);');
    const close = body.indexOf('\n  }\n', save);
    const steps = ['clearLaneStorageAfterReset({', 'await storeLocalGateSecret(', 'ensureApiGateInForce(', 'ensureRealtimeBroadcastStream('].map((s) => body.indexOf(s));
    assert.ok(body.indexOf('ensureStackCurrent(') < restore, 'the stack is current before the restore');
    assert.ok(restore > 0 && restore < branch && branch < reset && reset < save && save < close, 'restore, then the reset and save inside the branch');
    assert.ok(steps.every((i) => i > close), 'the four steps sit after the branch, on both paths');
    for (let i = 1; i < steps.length; i++) assert.ok(steps[i] > steps[i - 1], 'same order as after a reset');
    // The branch holds nothing but the reset and the save.
    const inside = body.slice(branch, close);
    assert.equal(inside.split('\n').length, 4, inside);
  });

  test('the restore attempt never exits: its problems are reasons for the full reset', () => {
    const fn = local.slice(local.indexOf('function restoreLaneCopy('), local.indexOf('\n}', local.indexOf('function restoreLaneCopy(')));
    assert.ok(fn.length > 0);
    assert.doesNotMatch(fn, /process\.exit|fail\(/);
    assert.doesNotMatch(read('scripts', 'db', 'db-copy.mjs'), /process\.exit|throw /);
  });
});

// ---------- AC-EZD-2206-7: the check shows which path each database step took ----------
function checkScratch() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ezd-2206-check-'));
  mkdirSync(path.join(dir, 'bin'));
  writeFileSync(path.join(dir, 'package.json'), '{"name":"scratch","private":true}\n');
  const sh = (name, body) => { const f = path.join(dir, name); writeFileSync(f, `#!/bin/sh\n${body}\n`); chmodSync(f, 0o755); return f; };
  sh('bin/pnpm', [
    'case "$*" in',
    `  *db:up*) echo x >> "${dir}/dbup-calls"; n=$(wc -l < "${dir}/dbup-calls" | tr -d ' ')`,
    `    if [ "$n" -eq 1 ]; then echo "${MODE_PREFIX}full reset in 31s (no saved copy for these migrations); copy saved"; else echo "${MODE_PREFIX}restored from the saved copy in 12s"; fi;;`,
    'esac',
    'exit 0',
  ].join('\n'));
  return { dir, bin: path.join(dir, 'bin'), docker: sh('docker-stub', 'exit 0'), lsof: sh('lsof-stub', 'exit 1') };
}

function runCheck(s, flag) {
  return new Promise((resolve) => {
    const env = {
      ...process.env, PATH: `${s.bin}:${process.env.PATH}`, EZD_LANE: '0', EZD_HEAVY_LOCK: '0', EZD_DOCKER_CMD: s.docker,
      EZD_PORT_LSOF_CMD: s.lsof, EZD_CHECK_WEB_PORT: '1',
    };
    delete env.NODE_TEST_CONTEXT;
    delete env.SUPABASE_WORKDIR;
    const p = spawn(process.execPath, [path.join(ROOT, 'scripts/check.mjs'), s.dir, flag], { cwd: s.dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => resolve({ code, out }));
  });
}

describe('AC-EZD-2206-7 check output and check.log say how each database step got its database, with the seconds', () => {
  test('database (full reset) and database again (restored) each get their line, before their ok line', async () => {
    const s = checkScratch();
    try {
      const r = await runCheck(s, '--part=e2e');
      assert.equal(r.code, 0, r.out);
      const lines = r.out.split('\n');
      const first = lines.indexOf('database: full reset in 31s (no saved copy for these migrations); copy saved');
      const again = lines.indexOf('database again: restored from the saved copy in 12s');
      assert.ok(first >= 0 && again > first, r.out);
      assert.match(lines[first + 1], /^ok {3}database \(\d+s\)$/);
      assert.match(lines[again + 1], /^ok {3}database again \(\d+s\)$/);
      const log = readFileSync(path.join(s.dir, 'check.log'), 'utf8');
      assert.ok(log.includes('\ndatabase: full reset in 31s (no saved copy for these migrations); copy saved\n'));
      assert.ok(log.includes('\ndatabase again: restored from the saved copy in 12s\n'));
    } finally { rmSync(s.dir, { recursive: true, force: true }); }
  });

  test('the lines db:up prints', () => {
    assert.equal(modeLine({ restored: true, secs: 12 }), 'Lane database: restored from the saved copy in 12s');
    assert.equal(modeLine({ restored: false, secs: 31, reason: 'the saved copy was damaged', saved: { ok: true } }),
      'Lane database: full reset in 31s (the saved copy was damaged); copy saved');
    assert.equal(modeLine({ restored: false, secs: 31, reason: 'no saved copy for these migrations', saved: { ok: false, detail: 'disk full' } }),
      'Lane database: full reset in 31s (no saved copy for these migrations); saving the copy failed (disk full)');
  });
});

// ---------- AC-EZD-2206-6 and -8: checks kept, docs, no dependency ----------
describe('AC-EZD-2206-6 and AC-EZD-2206-8 nothing weakened, documented, no new dependency', () => {
  test('both database steps of check.mjs still run db:up before the steps that follow', () => {
    const check = read('scripts', 'check.mjs');
    assert.match(check, /\['database', 'pnpm', \['run', 'db:up'\]\]/);
    assert.match(check, /\['database again', 'pnpm', \['run', 'db:up'\]\]/);
  });

  test('docs/architecture.md states the mechanism, the disk bound and what the GitHub run does', () => {
    const doc = read('docs', 'architecture.md');
    const start = doc.indexOf('\n### Local database\n');
    const section = doc.slice(start, doc.indexOf('\n### ', start + 5));
    assert.match(section, /EZD-2206/);
    assert.match(section, /scripts\/db\/db-copy\.mjs/);
    assert.match(section, /Disk bound: at most one copy per lane/);
    assert.match(section, /The GitHub runner starts each job from a new stack with no copy/);
    assert.match(section, /No new dependency\./);
  });

  test('db-copy.mjs uses Node built-ins and the lane helpers only', () => {
    const src = read('scripts', 'db', 'db-copy.mjs');
    const imports = [...src.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
    assert.deepEqual(imports.filter((i) => !i.startsWith('node:')), ['./lane.mjs']);
  });
});
