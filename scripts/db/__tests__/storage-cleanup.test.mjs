// EZD-2081 (AC-EZD-2081-1, AC-EZD-2081-2, AC-EZD-2081-3): after a lane's database reset, the files in that lane's storage volume that no
// storage.objects row points to are deleted. node:test, Node 22 built-ins only. Every docker call is a fake: nothing
// here reaches Docker or a database.
// AC-EZD-2081-4 (the gate passes): the gate's database step runs `node scripts/db/local.mjs up` with this cleanup in
// it on the lane's real stack, and its test step runs this file.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const load = () => import('../storage-cleanup.mjs');

const ROOT = '/mnt/stub/stub';
const res = (stdout = '', status = 0, stderr = '') => ({ ok: status === 0, status, out: stdout + stderr, stdout, stderr });
const nul = (items) => items.map((i) => `${i}\0`).join('');

// A fake docker that holds one storage volume per container. `rows` is what storage.objects holds after the reset
// (bucket_id/name/version); `files` is the volume content.
function fakeDocker({ files = [], rows = [], sql, list, rm, prune } = {}) {
  const calls = [];
  const state = { files: [...files], pruned: 0 };
  const fn = (args, opts = {}) => {
    calls.push({ args, input: opts.input });
    const [verb, ...rest] = args;
    if (verb !== 'exec') return res('', 1, 'unexpected docker call');
    const tool = rest.find((a) => a === 'psql' || a === 'find' || a === 'xargs');
    if (tool === 'psql') return sql ?? res(nul(rows));
    if (tool === 'find' && rest.includes('-print0')) return list ?? res(nul(state.files));
    if (tool === 'xargs') {
      if (rm) return rm;
      const gone = new Set(String(opts.input ?? '').split('\0').filter(Boolean));
      state.files = state.files.filter((f) => !gone.has(f));
      return res();
    }
    if (tool === 'find' && rest.includes('-delete')) {
      state.pruned += 1;
      return prune ?? res();
    }
    return res('', 1, 'unexpected docker call');
  };
  fn.calls = calls;
  fn.state = state;
  return fn;
}

// The container a docker call names: the first argument after `exec` that is not a flag.
const containerOf = (call) => call.args.slice(1).find((a) => !a.startsWith('-'));

const KEPT_A = 'media/t1/p1/field-photos/a.jpg/11111111-1111-4111-8111-111111111111';
const KEPT_B = 'jobs/j1/out/reference.pdf/22222222-2222-4222-8222-222222222222';
const GONE_A = 'media/t1/p1/field-photos/a.jpg/33333333-3333-4333-8333-333333333333'; // an older version of a kept name
const GONE_B = 'media/t9/p9/option-snapshots/s1/B-400.jpg/44444444-4444-4444-8444-444444444444';
const GONE_C = 'ezd025-240697bd-s/b/55555555-5555-4555-8555-555555555555';

describe('EZD-2081 lane storage cleanup', () => {
  test('AC-EZD-2081-2 the right container is chosen per lane', async () => {
    const { storageContainers } = await load();
    assert.deepEqual(storageContainers('ezdraft', 0), { storage: 'supabase_storage_ezdraft', db: 'supabase_db_ezdraft' });
    for (const lane of [1, 2, 3, 4]) {
      assert.deepEqual(storageContainers('ezdraft', lane), {
        storage: `supabase_storage_ezdraft-lane${lane}`,
        db: `supabase_db_ezdraft-lane${lane}`,
      });
    }
  });

  test('AC-EZD-2081-1 referenced files are kept, unreferenced files are deleted, empty folders are removed', async () => {
    const { clearUnreferencedFiles } = await load();
    const all = [KEPT_A, GONE_A, GONE_B, KEPT_B, GONE_C].map((p) => `${ROOT}/${p}`);
    const docker = fakeDocker({ files: all, rows: [KEPT_A, KEPT_B] });
    const r = clearUnreferencedFiles({ docker, projectId: 'ezdraft', lane: 2 });
    assert.deepEqual(r, { ok: true, container: 'supabase_storage_ezdraft-lane2', deleted: 3, kept: 2 });
    assert.deepEqual(docker.state.files, [`${ROOT}/${KEPT_A}`, `${ROOT}/${KEPT_B}`]);
    const rmCall = docker.calls.find((c) => c.args.includes('xargs'));
    assert.deepEqual(String(rmCall.input).split('\0').filter(Boolean).sort(), [GONE_A, GONE_B, GONE_C].map((p) => `${ROOT}/${p}`).sort());
    // The empty folders left behind are removed, below the volume root only.
    const pruneCall = docker.calls.find((c) => c.args.includes('-delete'));
    assert.ok(pruneCall, 'empty folders are removed');
    assert.ok(pruneCall.args.includes(ROOT) && pruneCall.args.includes('-empty') && pruneCall.args.includes('d'));
    assert.equal(pruneCall.args[pruneCall.args.indexOf('-mindepth') + 1], '1');
    assert.equal(docker.state.pruned, 1);
  });

  test('AC-EZD-2081-1 the file list is read under /mnt/stub/stub and nothing outside it is ever deleted', async () => {
    const { clearUnreferencedFiles, STORAGE_ROOT } = await load();
    assert.equal(STORAGE_ROOT, ROOT);
    const docker = fakeDocker({ files: [`${ROOT}/${GONE_A}`, '/etc/passwd', `${ROOT}/../etc/shadow`, `${ROOT}x/y`], rows: [] });
    const r = clearUnreferencedFiles({ docker, projectId: 'ezdraft', lane: 0 });
    assert.equal(r.ok, true);
    assert.equal(r.deleted, 1);
    const rmCall = docker.calls.find((c) => c.args.includes('xargs'));
    assert.deepEqual(String(rmCall.input).split('\0').filter(Boolean), [`${ROOT}/${GONE_A}`]);
    const listCall = docker.calls.find((c) => c.args.includes('-print0'));
    assert.ok(listCall.args.includes(ROOT));
  });

  test('AC-EZD-2081-1 a volume with nothing to delete runs no delete', async () => {
    const { clearUnreferencedFiles } = await load();
    const docker = fakeDocker({ files: [`${ROOT}/${KEPT_A}`], rows: [KEPT_A] });
    const r = clearUnreferencedFiles({ docker, projectId: 'ezdraft', lane: 1 });
    assert.deepEqual(r, { ok: true, container: 'supabase_storage_ezdraft-lane1', deleted: 0, kept: 1 });
    assert.equal(docker.calls.some((c) => c.args.includes('xargs')), false);
  });

  test('AC-EZD-2081-2 another lane is never touched: every docker call names only the reset lane\'s containers', async () => {
    const { clearUnreferencedFiles } = await load();
    for (const lane of [0, 1, 2, 3, 4]) {
      const suffix = lane === 0 ? '' : `-lane${lane}`;
      const docker = fakeDocker({ files: [`${ROOT}/${GONE_A}`, `${ROOT}/${KEPT_B}`], rows: [KEPT_B] });
      // The caller's shell names another lane; the lane passed in still decides.
      const before = process.env.EZD_LANE;
      process.env.EZD_LANE = String((lane + 1) % 5);
      try {
        clearUnreferencedFiles({ docker, projectId: 'ezdraft', lane });
      } finally {
        if (before === undefined) delete process.env.EZD_LANE;
        else process.env.EZD_LANE = before;
      }
      assert.ok(docker.calls.length >= 4, 'query, list, delete, prune');
      for (const call of docker.calls) {
        assert.equal(call.args[0], 'exec');
        const isSql = call.args.includes('psql');
        assert.equal(containerOf(call), isSql ? `supabase_db_ezdraft${suffix}` : `supabase_storage_ezdraft${suffix}`);
        const named = call.args.filter((a) => /^supabase_/.test(a));
        assert.deepEqual(named, [containerOf(call)], 'one container per call');
      }
    }
  });

  test('AC-EZD-2081-2 a failed row query deletes nothing', async () => {
    const { clearUnreferencedFiles } = await load();
    const docker = fakeDocker({ files: [`${ROOT}/${GONE_A}`], sql: res('', 2, 'psql: error: connection refused\n') });
    const r = clearUnreferencedFiles({ docker, projectId: 'ezdraft', lane: 3 });
    assert.equal(r.ok, false);
    assert.equal(r.step, 'rows');
    assert.match(r.detail, /connection refused/);
    assert.equal(docker.calls.some((c) => c.args.includes('xargs') || c.args.includes('-delete')), false);
    assert.deepEqual(docker.state.files, [`${ROOT}/${GONE_A}`]);
  });

  test('AC-EZD-2081-2 a failed file list, delete or folder cleanup is reported with its step', async () => {
    const { clearUnreferencedFiles } = await load();
    const bad = res('', 1, 'No such container\n');
    const files = [`${ROOT}/${GONE_A}`];
    const listed = clearUnreferencedFiles({ docker: fakeDocker({ files, list: bad }), projectId: 'ezdraft', lane: 3 });
    assert.deepEqual([listed.ok, listed.step], [false, 'list']);
    const removed = clearUnreferencedFiles({ docker: fakeDocker({ files, rm: bad }), projectId: 'ezdraft', lane: 3 });
    assert.deepEqual([removed.ok, removed.step], [false, 'delete']);
    const pruned = clearUnreferencedFiles({ docker: fakeDocker({ files, prune: bad }), projectId: 'ezdraft', lane: 3 });
    assert.deepEqual([pruned.ok, pruned.step], [false, 'folders']);
    assert.match(pruned.detail, /No such container/);
  });

  test('AC-EZD-2081-2 and AC-EZD-2081-3 a cleanup error leaves db:up passing with a warning', async () => {
    const { clearLaneStorageAfterReset } = await load();
    const cases = [
      fakeDocker({ files: [`${ROOT}/${GONE_A}`], sql: res('', 2, 'psql: error\n') }),
      fakeDocker({ files: [`${ROOT}/${GONE_A}`], rm: res('', 1, 'rm: Read-only file system\n') }),
      () => {
        throw new Error('spawn docker ENOENT');
      },
    ];
    for (const docker of cases) {
      let out = '';
      let err = '';
      const r = clearLaneStorageAfterReset({ docker, projectId: 'ezdraft', lane: 2, out: (s) => (out += s), err: (s) => (err += s) });
      assert.equal(r.ok, false); // returned, not thrown, and the process is still running
      assert.equal(out, '');
      assert.match(err, /^Warning: stored test files of supabase_storage_ezdraft-lane2 were not cleared \(.+\)\n$/);
    }
    // A clean run prints one line and no warning.
    let out = '';
    let err = '';
    const docker = fakeDocker({ files: [`${ROOT}/${GONE_A}`, `${ROOT}/${KEPT_B}`], rows: [KEPT_B] });
    const r = clearLaneStorageAfterReset({ docker, projectId: 'ezdraft', lane: 2, out: (s) => (out += s), err: (s) => (err += s) });
    assert.equal(r.ok, true);
    assert.equal(err, '');
    assert.equal(out, 'Stored test files cleared in supabase_storage_ezdraft-lane2: 1 deleted, 1 kept\n');
  });

  test('AC-EZD-2081-2 local.mjs up runs the cleanup right after the reset, for its own lane, and never exits on it', () => {
    const src = readFileSync(path.join(repo, 'scripts', 'db', 'local.mjs'), 'utf8');
    const start = src.indexOf('async function up(lane)');
    const body = src.slice(start, src.indexOf('\n}', start));
    const reset = body.indexOf("cli(['db', 'reset', '--local']");
    const failReset = body.indexOf("fail('db reset --local', reset)");
    const cleanup = body.indexOf('clearLaneStorageAfterReset({');
    const secret = body.indexOf('storeLocalGateSecret()');
    assert.ok(reset >= 0 && failReset > reset && cleanup > failReset && secret > cleanup, 'reset, then cleanup, then the rest of up');
    const call = body.slice(cleanup, body.indexOf(');', cleanup));
    assert.match(call, /\blane\b/); // up's own lane argument, not a lane read again from the environment
    assert.doesNotMatch(call, /readLane|EZD_LANE/);
    // Nothing between the cleanup call and the next step looks at its result or exits.
    assert.doesNotMatch(body.slice(cleanup, secret), /process\.exit|fail\(/);
    assert.equal(src.split('clearLaneStorageAfterReset(').length - 1, 1, 'one call site');
  });

  test('AC-EZD-2081-3 docs/architecture.md notes the cleanup where the local database is described', () => {
    const doc = readFileSync(path.join(repo, 'docs', 'architecture.md'), 'utf8');
    const start = doc.indexOf('\n### Local database\n');
    assert.ok(start >= 0);
    const section = doc.slice(start, doc.indexOf('\n### ', start + 5));
    assert.match(section, /EZD-2081/);
    assert.match(section, /scripts\/db\/storage-cleanup\.mjs/);
    assert.match(section, /supabase_storage_<project_id>/);
    assert.match(section, /\/mnt\/stub\/stub\/<bucket_id>\/<name>\/<version>/);
  });
});
