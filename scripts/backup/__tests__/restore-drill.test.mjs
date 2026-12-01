// EZD-025 T1 (Done when) and T12 (vault/plans/EZD-025.md Tests; Steps 4, 5, 6): the nightly files copy, the weekly
// dump and the restore run as child processes against the stub bucket and the local stack; a deleted test project
// comes back in the scratch stack (second Supabase stack, project_id ezdraft-restore, ports 25321/25322).
// Logs carry counts only (T12). The stub secret is `stub-secret-EZD025`. Expected values: plan T1 and T12, and for
// EZD-1704 D-1 and D-2 vault/plans/EZD-1704.md section 4. EZD-2055 (AC-EZD-2055-2, AC-EZD-2055-4): both drills share one
// drill run (one scratch stack start), so the file passes in the gate within its 300 s limit.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { startStubS3 } from './stub-s3.mjs';
import {
  REPO_ROOT,
  SCRATCH_DB_CONTAINER,
  SUPABASE_BIN,
  childEnv,
  cleanup,
  createDrillData,
  exec,
  inScope,
  query,
  runCli,
  stackStatus,
  storageApi,
  stubEnv,
} from './local-fixture.mjs';
import { holdRootDbShared } from '../../test-harness/db-lock.mjs';

const STUB_SECRET = 'stub-secret-EZD025';
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const newestMigration = () =>
  readdirSync(path.join(REPO_ROOT, 'supabase', 'migrations'))
    .map((f) => /^(\d{14})_/.exec(f)?.[1])
    .filter(Boolean)
    .sort()
    .at(-1);

// EZD-2055: the EZD-025 drill and the EZD-1704 phase re-run share ONE drill run. Most of the file's time went to the
// scratch stack's `supabase start` (53-56 s each, measured 2026-12-01 at load 10-27). Each drill started its own
// scratch stack, and the two together came close to the file's 300 s limit on a busy Mac. The shared run is the
// EZD-1704 flow, a superset of EZD-025's: upload, nightly files copy, weekly dump, backup check, delete, restore of
// the fresh dump (`--dump <prefix>`, as EZD-1704 D-1 runs it) with --keep, then the scratch reads. Each test asserts what it asserted before, on the
// recorded results. The restore's own pick of the newest dump (EZD-025 without --dump) stays covered by
// restore.test.mjs T6. One stub secret serves both log scans.
async function runDrill({ d, stub, env }) {
  const r = { outputs: {} };
  const A = randomBytes(1_048_576);
  const B = Buffer.from('ezd-025');
  const aName = `${d.tenantId}/${d.projectId}/a.bin`;
  const bName = `${d.tenantId}/${d.projectId}/b.txt`;
  Object.assign(r, { A, B, aName, bName });
  r.uploadA = (await d.api.upload(d.bucket, aName, A)).status;
  r.uploadB = (await d.api.upload(d.bucket, bName, B)).status;

  // (1) nightly copy
  r.outputs.files = await runCli('scripts/backup/files.mjs', ['--local', '--only-bucket', d.bucket], env);
  r.stubA = stub.current(`files/${d.bucket}/${aName}`)?.body ?? Buffer.alloc(0);
  r.stubB = stub.current(`files/${d.bucket}/${bName}`)?.body ?? Buffer.alloc(0);

  // (2) weekly dump
  const known = new Set(stub.currentKeys('db/').map((k) => k.split('/').slice(0, 2).join('/')));
  r.outputs.db = await runCli('scripts/backup/db.mjs', ['--local'], env);
  const now = new Set(stub.currentKeys('db/').map((k) => k.split('/').slice(0, 2).join('/')));
  r.added = [...now].filter((p) => !known.has(p));
  assert.equal(r.added.length, 1, 'exactly one new db/<ts>/ prefix');
  r.prefix = `${r.added[0]}/`;
  r.prefixKeys = stub.currentKeys(r.prefix).map((k) => k.slice(r.prefix.length)).sort();
  r.manifest = JSON.parse(stub.current(`${r.prefix}manifest.json`).body.toString('utf8'));

  // the backup check, between the dump and the delete (EZD-1704)
  r.outputs.check = await runCli('scripts/backup/check.mjs', ['--local', '--only-bucket', d.bucket], env);

  // delete the project and both objects at the source
  exec(`delete from public.project where id = '${d.projectId}';`);
  await d.api.remove(d.bucket, [aName, bName]);
  r.sourceRowsAfterDelete = query(`select count(*)::int as n from public.project where id = '${d.projectId}'`)[0].n;

  // (3) restore
  const restore = await runCli(
    'scripts/backup/restore.mjs',
    ['--local', '--project', d.projectId, '--dump', r.prefix, '--keep'],
    env,
    { timeoutMs: 850_000 },
  );
  r.outputs.restore = restore;
  r.scratchWorkdir = restore.last?.scratch?.workdir;
  if (restore.code !== 0 || !r.scratchWorkdir) return r;

  // the scratch stack
  const q = (sql) => query(sql, SCRATCH_DB_CONTAINER);
  r.scratchProject = q(`select name from public.project where id = '${d.projectId}'`);
  r.scratchTenants = q(`select count(*)::int as n from public.tenant where id = '${d.tenantId}'`)[0].n;
  r.scratchAuthUsers = q(`select count(*)::int as n from auth.users where email = '${d.email}'`)[0].n;
  r.scratchMaxVersion = q('select max(version)::text as v from supabase_migrations.schema_migrations')[0].v;
  r.scratchTrigger = q("select tgenabled::text as e from pg_trigger where tgname = 'sent_files_soft_delete'")[0]?.e;
  const scratchApi = storageApi({
    apiUrl: restore.last.scratch.apiUrl,
    secretKey: stackStatus(r.scratchWorkdir).secretKey,
  });
  r.gotA = await scratchApi.download(d.bucket, aName);
  r.gotB = await scratchApi.download(d.bucket, bName);
  r.sourceRowsAfterRestore = query(`select count(*)::int as n from public.project where id = '${d.projectId}'`)[0].n;
  return r;
}

// The restore's last JSON line with the two fields that may carry P's id blanked (plan Interface contract, T1/T12).
function scannable(outputs, k) {
  const { stdout, stderr, last } = outputs[k];
  if (k !== 'restore') return `${stdout}\n${stderr}`;
  const lines = stdout.split('\n');
  const at = lines.findLastIndex((l) => {
    try {
      return JSON.stringify(JSON.parse(l.trim())) === JSON.stringify(last);
    } catch {
      return false;
    }
  });
  assert.ok(at >= 0, 'the restore last JSON line was found');
  lines[at] = JSON.stringify({
    ...last,
    projects_found: [],
    problems: (last.problems ?? []).map((p) => ({ ...p, ref: '' })),
  });
  return `${lines.join('\n')}\n${stderr}`;
}

describe(
  'EZD-025 and EZD-1704 restore drill (one shared run, EZD-2055)',
  { skip: !inScope('EZD-025') && !inScope('EZD-1704') },
  () => {
    let releaseRootDb;
    let stub;
    let d;
    let env;
    let localSecretKey;
    let run;
    // The first test that needs the run starts it; the others wait for the same promise.
    const drill = () => (run ??= runDrill({ d, stub, env }));

    before(async () => {
      releaseRootDb = await holdRootDbShared();
      stub = await startStubS3({ bucket: 'ezd025-offsite', versioning: 'Enabled' });
      env = stubEnv(stub, { secret: STUB_SECRET });
      d = await createDrillData();
      localSecretKey = d.local.secretKey;
    });

    after(async () => {
      try {
        const scratchWorkdir = run ? (await run.catch(() => null))?.scratchWorkdir : undefined;
        if (scratchWorkdir) {
          spawnSync(SUPABASE_BIN, ['stop', '--workdir', scratchWorkdir, '--no-backup'], {
            cwd: REPO_ROOT,
            env: childEnv(),
          });
        }
        await stub?.stop();
        await cleanup();
      } finally {
        await releaseRootDb?.();
      }
    });

    // EZD-025 T1 (Done when) and T12 (vault/plans/EZD-025.md Tests; Steps 4, 5, 6).
    describe('EZD-025 restore drill', { skip: !inScope('EZD-025') }, () => {
      test(
        'EZD-025 done when: the restore script brings back a deleted test project from the stub bucket',
        { timeout: 900_000 },
        async () => {
          const r = await drill();
          assert.equal(r.uploadA, 200, 'upload a.bin');
          assert.equal(r.uploadB, 200, 'upload b.txt');

          // (1) nightly copy
          assert.equal(r.outputs.files.code, 0, '(1) exit 0');
          assert.equal(Buffer.compare(r.stubA, r.A), 0, '(1) a.bin byte-identical');
          assert.equal(Buffer.compare(r.stubB, r.B), 0, '(1) b.txt byte-identical');

          // (2) weekly dump
          assert.equal(r.outputs.db.code, 0, '(2) exit 0');
          assert.equal(r.added.length, 1, '(2) exactly one new db/<ts>/ prefix');
          assert.deepEqual(
            r.prefixKeys,
            ['data.sql', 'manifest.json', 'roles.sql', 'schema.sql'],
            '(2) the prefix holds the three dump files and the manifest',
          );
          assert.equal(r.manifest.newest_migration, newestMigration(), '(2) manifest newest_migration');
          assert.equal(r.sourceRowsAfterDelete, 0, '(2) the source has 0 rows for P');

          // (3) restore
          const restore = r.outputs.restore;
          assert.equal(restore.code, 0, '(3) exit 0');
          assert.equal(restore.last?.ok, true, '(3) ok true');
          assert.deepEqual(restore.last?.projects_found, [d.projectId], '(3) projects_found');
          assert.deepEqual(restore.last?.problems, [], '(3) no problems');

          // the scratch stack
          assert.deepEqual(r.scratchProject, [{ name: `EZD-025 drill ${d.suffix}` }], 'scratch project row');
          assert.equal(r.scratchTenants, 1, 'scratch tenant row');
          assert.equal(r.scratchAuthUsers, 1, 'scratch auth user');
          assert.equal(r.scratchMaxVersion, newestMigration(), 'scratch max(version)');
          assert.equal(r.scratchTrigger, 'O', 'sent_files_soft_delete is enabled');
          assert.ok(r.gotA && r.gotB, 'both files download from scratch Storage');
          assert.equal(sha256(r.gotA), sha256(r.A), 'a.bin SHA-256');
          assert.equal(sha256(r.gotB), sha256(r.B), 'b.txt SHA-256');
          assert.equal(r.sourceRowsAfterRestore, 0, 'the source still has 0 rows for P');
        },
      );

      test('EZD-025 T12 logs carry counts only', { timeout: 900_000 }, async () => {
        const { outputs } = await drill();
        const children = ['files', 'db', 'restore'];
        const uninspected = children.filter(
          (k) => !outputs[k] || typeof outputs[k].stdout !== 'string' || outputs[k].code === null,
        );
        assert.equal(uninspected.length, 0, 'every child output was captured');

        const forbidden = {
          'stub secret': STUB_SECRET,
          'local secret key': localSecretKey,
          'a.bin': 'a.bin',
          'b.txt': 'b.txt',
          'tenant id': d.tenantId,
          'project id': d.projectId,
        };
        for (const k of children) {
          const text = scannable(outputs, k);
          for (const [label, value] of Object.entries(forbidden)) {
            assert.equal(text.includes(value), false, `${k} output does not contain the ${label}`);
          }
        }

        const lines = outputs.files.stdout.split('\n').filter((l) => l.trim() !== '');
        const lastLine = JSON.parse(lines.at(-1));
        assert.deepEqual(
          Object.keys(lastLine).sort(),
          ['bytes', 'copied', 'hidden', 'kind', 'ok', 'skipped'],
          'files CLI last line keys',
        );
      });
    });

    // EZD-1704 D-1 and D-2 (vault/plans/EZD-1704.md section 4; D13): the phase re-run of the drill on a fresh dump,
    // with the backup check run between the dump and the delete. No --record (D13).
    describe('EZD-1704 phase restore drill', { skip: !inScope('EZD-1704') }, () => {
      test(
        'EZD-1704 done when: the drill passes on a fresh dump and the backup check is current',
        { timeout: 900_000 },
        async () => {
          const r = await drill();
          assert.equal(r.uploadA, 200, 'upload a.bin');
          assert.equal(r.uploadB, 200, 'upload b.txt');
          assert.equal(r.outputs.files.code, 0, 'files exit 0');
          assert.equal(r.outputs.db.code, 0, 'db exit 0');
          assert.equal(r.added.length, 1, 'exactly one new db/<ts>/ prefix');
          assert.equal(r.manifest.newest_migration, newestMigration(), 'manifest newest_migration');

          const check = r.outputs.check;
          assert.equal(check.code, 0, 'check exit 0');
          assert.equal(check.last?.ok, true, 'check ok');
          assert.deepEqual(check.last?.stale, [], 'check stale empty');

          const restore = r.outputs.restore;
          assert.equal(restore.code, 0, 'restore exit 0');
          assert.equal(restore.last?.ok, true, 'restore ok');
          assert.equal(restore.last?.dump, r.prefix, 'restore dump');
          assert.equal(restore.last?.newest_migration, newestMigration(), 'restore newest_migration');
          assert.deepEqual(restore.last?.projects_found, [d.projectId], 'projects_found');
          assert.deepEqual(restore.last?.problems, [], 'no problems');
          assert.equal(restore.last?.files_restored, 2, 'files_restored');
          assert.equal(restore.last?.files_checked, 2, 'files_checked');
          assert.equal(restore.last?.orphan_rows, 0, 'orphan_rows');

          assert.deepEqual(r.scratchProject, [{ name: `EZD-025 drill ${d.suffix}` }], 'scratch project row');
          assert.ok(r.gotA && r.gotB, 'both files download from scratch Storage');
          assert.equal(sha256(r.gotA), sha256(r.A), 'a.bin SHA-256');
          assert.equal(sha256(r.gotB), sha256(r.B), 'b.txt SHA-256');
          assert.equal(r.sourceRowsAfterRestore, 0, 'the source still has 0 rows for P');
        },
      );

      test('EZD-1704 D-2 logs carry counts and codes only', { timeout: 900_000 }, async () => {
        const { outputs } = await drill();
        const children = ['files', 'db', 'check', 'restore'];
        for (const k of children) {
          assert.ok(outputs[k] && typeof outputs[k].stdout === 'string', `${k} output captured`);
        }
        const forbidden = {
          'stub secret': STUB_SECRET,
          'local secret key': localSecretKey,
          'a.bin': 'a.bin',
          'b.txt': 'b.txt',
          'tenant id': d.tenantId,
          'project id': d.projectId,
        };
        for (const k of children) {
          const text = scannable(outputs, k);
          for (const [label, value] of Object.entries(forbidden)) {
            assert.equal(text.includes(value), false, `${k} output does not contain the ${label}`);
          }
        }
        assert.deepEqual(
          Object.keys(outputs.check.last).sort(),
          ['db_dump_succeeded_at', 'files_succeeded_at', 'kind', 'ok', 'stale'],
          'check last line keys',
        );
      });
    });
  },
);
