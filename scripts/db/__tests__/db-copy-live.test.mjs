// EZD-2206 AC-1, AC-3, AC-4, AC-5 against real Postgres: a restored database is exactly what `supabase db reset --local`
// produces. The test runs on a private db-only stack of this lane (project `ezdraft-dbcopy`, lane n:
// `ezdraft-dbcopy-lane<n>`, its own ports and volumes) built from this checkout's migrations, seed and config.toml,
// so it never resets or restarts the lane database other tests are reading at the same time. Only local Docker is
// used; the stack and its copies are removed at the end.
// It costs three migration replays (db start, two resets), so it runs once per copy key: after every test here passed,
// the marker ezd-dbcopy-verified-<key> is written to the main checkout's supabase/.temp (shared by every worktree and
// lane), and a later run with the same key skips it, naming the key and the marker. A new migration, seed, config.toml,
// db image or CLI makes a new key, so it runs again exactly when the lanes pay for a full reset anyway. A GitHub
// runner has no marker, so it always runs there.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { laneProjectId, readLane } from '../lane.mjs';
import { COPY_LABEL, cliVersion, copyKey, copyVolume, dockerRunner, laneCopies, laneDb, migrationVersions, restoreCopy, saveCopy } from '../db-copy.mjs';
import { sharedTempDir } from '../stack-config.mjs';
import { childEnv, inScope } from '../../backup/__tests__/local-fixture.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SUPABASE_BIN = path.join(ROOT, 'node_modules', '.bin', 'supabase');
const LANE = readLane(process.env);
const BASE_ID = 'ezdraft-dbcopy';
const LANE_ID = laneProjectId(BASE_ID, LANE);
const docker = dockerRunner();
let workdir = '';

// The checkout's config with this test's project id and ports: 543xx -> 273xx (+ 100 x lane), others + 1000 + 100 x lane.
// Not 263xx: those are the migration check's scratch stack (scripts/release/scratch, 26320-26329 + 100 x lane), which
// scratch-check-local.test.mjs starts in the same scripts run (EZD-3124).
function privateConfig(toml) {
  return toml.split('\n').map((line) => {
    if (/^project_id\s*=/.test(line)) return `project_id = "${LANE_ID}"`;
    const p = /^(\s*)([a-z_]*port)(\s*=\s*)(\d+)\s*$/.exec(line);
    if (!p) return line;
    const n = Number(p[4]);
    return `${p[1]}${p[2]}${p[3]}${(n >= 54000 ? n - 27000 : n + 1000) + 100 * LANE}`;
  }).join('\n');
}

function cli(args, limitMs = 10 * 60000) {
  const r = spawnSync(SUPABASE_BIN, [...args, '--workdir', workdir], { cwd: workdir, env: childEnv(), encoding: 'utf8', timeout: limitMs, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}` };
}

const db = () => laneDb(docker, BASE_ID, LANE);
const container = () => `supabase_db_${LANE_ID}`;

function psql(sql, user = 'supabase_admin') {
  const r = spawnSync('docker', ['exec', '-i', container(), 'psql', '-U', user, '-d', 'postgres', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'], {
    input: sql, encoding: 'utf8', timeout: 5 * 60000, killSignal: 'SIGKILL', maxBuffer: 256 * 1024 * 1024,
  });
  assert.equal(r.status, 0, `psql failed: ${r.stderr}`);
  return r.stdout;
}

// Everything AC-1 compares: the schema dump (policies and functions included), the row count of every table, the
// migration history rows, roles and database settings.
function snapshot() {
  const dump = spawnSync('docker', ['exec', container(), 'pg_dump', '-U', 'supabase_admin', '-d', 'postgres', '--schema-only'], {
    encoding: 'utf8', timeout: 5 * 60000, killSignal: 'SIGKILL', maxBuffer: 256 * 1024 * 1024,
  });
  assert.equal(dump.status, 0, dump.stderr);
  // pg_dump 17 writes a random \restrict token per run; it is not part of the database.
  const schema = dump.stdout.split('\n').filter((l) => !/^\\(un)?restrict /.test(l)).join('\n');
  const counts = psql(`select format('select %L || '' '' || count(*) from %I.%I;', n.nspname || '.' || c.relname, n.nspname, c.relname)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg_toast%'
    order by 1
\\gexec
`).trim().split('\n');
  const migrations = psql('select version || \' \' || md5(t::text) from supabase_migrations.schema_migrations t order by version;').trim().split('\n');
  const roles = psql("select rolname || ' ' || rolsuper || rolinherit || rolcreaterole || rolcreatedb || rolcanlogin || rolbypassrls from pg_roles order by 1;");
  const settings = psql("select coalesce(d.datname, '*') || ' ' || coalesce(r.rolname, '*') || ' ' || s.setconfig::text from pg_db_role_setting s left join pg_database d on d.oid = s.setdatabase left join pg_roles r on r.oid = s.setrole order by 1;");
  return { schema, counts, migrations, roles, settings };
}

const versions = () => migrationVersions(path.join(workdir, 'supabase', 'migrations'));
const keyNow = () => copyKey({ supabaseDir: path.join(workdir, 'supabase'), image: db().image, cli: cliVersion(ROOT) });
const removeCopies = () => { for (const v of laneCopies(docker, LANE_ID).names) docker(['volume', 'rm', '-f', v]); };
// The key of this checkout with the lane's db image (the private stack runs the same image); '' when unknown.
const laneImage = laneDb(docker, 'ezdraft', LANE)?.image ?? '';
const CHECKOUT_KEY = laneImage ? copyKey({ supabaseDir: path.join(ROOT, 'supabase'), image: laneImage, cli: cliVersion(ROOT) }) : '';
const MARKER = CHECKOUT_KEY ? path.join(sharedTempDir(ROOT), `ezd-dbcopy-verified-${CHECKOUT_KEY.slice(0, 32)}`) : '';
const verified = MARKER !== '' && existsSync(MARKER);
const SKIP = !inScope('EZD-2206')
  ? true
  : verified
    ? `already verified against a full reset for copy key ${CHECKOUT_KEY.slice(0, 32)} (${MARKER}); runs again when the migrations, seed, config.toml, db image or CLI change`
    : false;
const TESTS = 5;
let passed = 0;

const hasTable = (name) => psql(`select count(*) from pg_class where relname = '${name}';`).trim() === '1';

describe('EZD-2206 saved copy on a private db-only stack', { skip: SKIP }, () => {
  before(() => {
    workdir = mkdtempSync(path.join(os.tmpdir(), 'ezd-2206-live-'));
    const sup = path.join(workdir, 'supabase');
    mkdirSync(path.join(sup, 'migrations'), { recursive: true });
    for (const f of readdirSync(path.join(ROOT, 'supabase', 'migrations')).filter((n) => n.endsWith('.sql'))) {
      cpSync(path.join(ROOT, 'supabase', 'migrations', f), path.join(sup, 'migrations', f));
    }
    cpSync(path.join(ROOT, 'supabase', 'seed.sql'), path.join(sup, 'seed.sql'));
    cpSync(path.join(ROOT, 'supabase', 'templates'), path.join(sup, 'templates'), { recursive: true });
    writeFileSync(path.join(sup, 'config.toml'), privateConfig(readFileSync(path.join(ROOT, 'supabase', 'config.toml'), 'utf8')));
    cli(['stop', '--no-backup']);
    removeCopies();
  });

  after(() => {
    if (workdir) cli(['stop', '--no-backup']);
    removeCopies();
    if (workdir) rmSync(workdir, { recursive: true, force: true });
    if (passed === TESTS && MARKER) {
      mkdirSync(path.dirname(MARKER), { recursive: true });
      writeFileSync(MARKER, `${new Date().toISOString()} lane ${LANE}\n`);
    }
  });

  test('the private stack starts', { timeout: 10 * 60000 }, () => {
    const r = cli(['db', 'start']);
    assert.ok(r.ok, r.out);
    assert.ok(db(), 'its db container is found');
    passed += 1;
  });

  test('AC-EZD-2206-1 a database restored from the copy is exactly what a full reset produces', { timeout: 15 * 60000 }, () => {
    const reset1 = cli(['db', 'reset', '--local']);
    assert.ok(reset1.ok, reset1.out);
    const key = keyNow();
    const saved = saveCopy({ docker, db: db(), key });
    assert.equal(saved.ok, true, saved.detail);
    assert.deepEqual(laneCopies(docker, LANE_ID).names, [copyVolume(LANE_ID, key)]);
    // What the tests of a check would leave behind.
    psql('create table public.ezd_2206_left_by_tests (id int); delete from supabase_migrations.schema_migrations where version = (select max(version) from supabase_migrations.schema_migrations); create role ezd_2206_left_by_tests;');
    const restored = restoreCopy({ docker, db: db(), key, versions: versions() });
    assert.deepEqual(restored, { restored: true, volume: copyVolume(LANE_ID, key) });
    assert.equal(hasTable('ezd_2206_left_by_tests'), false, 'the table the tests made is gone');
    const fromCopy = snapshot();
    // A second, independent full reset of the same inputs.
    const reset2 = cli(['db', 'reset', '--local']);
    assert.ok(reset2.ok, reset2.out);
    const fromReset = snapshot();
    assert.ok(fromReset.schema.includes('CREATE POLICY'), 'the dump holds the policies');
    assert.ok(fromReset.schema.includes('CREATE FUNCTION'), 'the dump holds the functions');
    assert.equal(fromReset.migrations.length, versions().length, 'one history row per migration file');
    assert.ok(fromReset.counts.some((l) => /^public\.\S+ [1-9]/.test(l)), 'the seed rows are counted');
    assert.equal(fromCopy.schema, fromReset.schema, 'identical schema dump');
    assert.deepEqual(fromCopy.counts, fromReset.counts, 'every table has the same row count');
    assert.deepEqual(fromCopy.migrations, fromReset.migrations, 'the same migration history rows');
    assert.equal(fromCopy.roles, fromReset.roles, 'the same roles');
    assert.equal(fromCopy.settings, fromReset.settings, 'the same database and role settings');
    passed += 1;
  });

  test('AC-EZD-2206-4 a damaged copy is not restored and leaves the live database as it was', { timeout: 10 * 60000 }, () => {
    const key = keyNow();
    const vol = copyVolume(LANE_ID, key);
    assert.ok(laneCopies(docker, LANE_ID).names.includes(vol), 'the copy from the test before');
    const corrupt = docker(['run', '--rm', '--network', 'none', '--entrypoint', 'sh', '-v', `${vol}:/c`, db().image, '-c', 'echo garbage >> /c/data/PG_VERSION']);
    assert.ok(corrupt.ok, corrupt.out);
    psql('create table public.ezd_2206_live_marker (id int);');
    const r = restoreCopy({ docker, db: db(), key, versions: versions() });
    assert.deepEqual(r, { restored: false, reason: 'the saved copy was damaged', live: 'restarted' });
    assert.equal(hasTable('ezd_2206_live_marker'), true, 'the live database was not overwritten');
    assert.deepEqual(laneCopies(docker, LANE_ID).names, [], 'the damaged copy is removed');
    passed += 1;
  });

  test('AC-EZD-2206-4 a missing copy is not restored', () => {
    const r = restoreCopy({ docker, db: db(), key: keyNow(), versions: versions() });
    assert.deepEqual(r, { restored: false, reason: 'no saved copy for these migrations', live: 'untouched' });
    assert.equal(hasTable('ezd_2206_live_marker'), true);
    passed += 1;
  });

  test('AC-EZD-2206-3 and AC-EZD-2206-5 a changed seed: the stale copy is not used, the new save removes it', { timeout: 10 * 60000 }, () => {
    // The copy's contents do not matter here, only which key it was saved under.
    const oldKey = keyNow();
    assert.equal(saveCopy({ docker, db: db(), key: oldKey }).ok, true);
    appendFileSync(path.join(workdir, 'supabase', 'seed.sql'), '\n-- EZD-2206 live test: a changed seed\n');
    const newKey = keyNow();
    assert.notEqual(newKey, oldKey);
    const r = restoreCopy({ docker, db: db(), key: newKey, versions: versions() });
    assert.deepEqual(r, { restored: false, reason: 'no saved copy for these migrations', live: 'untouched' });
    assert.equal(hasTable('ezd_2206_live_marker'), true, 'the stale copy was not restored');
    // (db:up runs the full reset here.)
    const s = saveCopy({ docker, db: db(), key: newKey });
    assert.equal(s.ok, true, s.detail);
    assert.deepEqual(s.removed, [copyVolume(LANE_ID, oldKey)]);
    const left = docker(['volume', 'ls', '-q', '--filter', `label=${COPY_LABEL}=${LANE_ID}`]).stdout.trim().split('\n');
    assert.deepEqual(left, [copyVolume(LANE_ID, newKey)], 'one copy for this lane');
    passed += 1;
  });
});
