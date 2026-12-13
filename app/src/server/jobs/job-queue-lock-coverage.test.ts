// EZD-2095 (AC-EZD-2095-2): a static check, no database. The unscoped sweep tests (sweep.db.test.ts) hold the
// exclusive job-queue lock and expect to see only their own due jobs, so every database test file that makes a
// job row must hold the lock (test-harness/jobs/README.md). This test reads the migrations and the app code,
// lists every database test file that makes a job, and fails unless each holds the lock. A database test file
// is a *.db.test.ts file or any other test file that uses the database harness (isDatabaseTest below).
//
// A file "makes a job" when, in its own code or in app code it imports (followed through relative imports):
//   1. it inserts into public.job directly;
//   2. it calls a database function known to queue a job: one whose body inserts into public.job, or one that
//      calls such a function (both read from supabase/migrations, the newest definition of each function);
//   3. it calls enqueueJob();
//   4. it writes a table whose trigger queues a job (read from the migrations). Two of those triggers queue only
//      for some rows, and the fixtures write their tables for every file, so they have a narrower mark:
//      CONDITIONAL_TRIGGER_TABLES below.
// The rules lean wide on purpose: a shared lock a file does not need costs nothing, a missing one makes T2 (c)
// fail at random.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  heldBySetup,
  isLockedTestPath,
  LOCKED_FILES_HELD_BY_SETUP,
} from '../../../test-harness/jobs/locked-files';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..', '..', '..');
const repoDir = path.resolve(appDir, '..');
const migrationsDir = path.join(repoDir, 'supabase', 'migrations');

// Tables written for every test company by the fixtures, whose trigger queues a job only for some rows. The
// mark is the text a file must also contain for the trigger to queue one.
//   membership, user_permission: the seat-sync triggers queue billing_seat_sync only for a billed company
//     (private.billing_applies: the company has a billing_account row).
const CONDITIONAL_TRIGGER_TABLES: Record<string, RegExp> = {
  'public.membership': /\bbilling_account\b/,
  'public.user_permission': /\bbilling_account\b/,
};

// Jobs that this ticket's check run saw made by files no rule above names would be listed here by file with the
// reason; none were.
const ALSO_MAKES_A_JOB: Record<string, string> = {};

const LOCK = /\bholdJobQueue(?:Shared|SharedForFile|Exclusive)\s*\(/;

type SqlFacts = { jobFunctions: Map<string, string>; triggerTables: Map<string, string> };

function stripSqlComments(sql: string): string {
  return sql.replace(/--.*$/gm, '');
}

function stripTsComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function readSqlFacts(files: { name: string; sql: string }[]): SqlFacts {
  const bodies = new Map<string, string>();
  const triggers = new Map<string, { table: string; fn: string }>();
  for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    const sql = stripSqlComments(file.sql);
    const fnRe =
      /create\s+(?:or\s+replace\s+)?function\s+([a-z_]+\.[a-z_0-9]+)\s*\(([\s\S]*?)\bas\s+(\$[a-z_]*\$)([\s\S]*?)\3/gi;
    for (let m = fnRe.exec(sql); m; m = fnRe.exec(sql)) bodies.set(m[1]!.toLowerCase(), m[4]!);
    const dropRe =
      /drop\s+trigger\s+(?:if\s+exists\s+)?([a-z_0-9]+)\s+on\s+([a-z_]+\.[a-z_0-9]+)/gi;
    for (let m = dropRe.exec(sql); m; m = dropRe.exec(sql))
      triggers.delete(`${m[2]!.toLowerCase()}.${m[1]!.toLowerCase()}`);
    const trigRe =
      /create\s+(?:or\s+replace\s+)?(?:constraint\s+)?trigger\s+([a-z_0-9]+)\s+[\s\S]*?\bon\s+([a-z_]+\.[a-z_0-9]+)[\s\S]*?execute\s+(?:function|procedure)\s+([a-z_]+\.[a-z_0-9]+)/gi;
    for (let m = trigRe.exec(sql); m; m = trigRe.exec(sql)) {
      const table = m[2]!.toLowerCase();
      triggers.set(`${table}.${m[1]!.toLowerCase()}`, { table, fn: m[3]!.toLowerCase() });
    }
  }
  const jobFunctions = new Map<string, string>();
  for (const [name, body] of bodies)
    if (/insert\s+into\s+public\.job\b(?!_)/i.test(body))
      jobFunctions.set(name, 'inserts into public.job');
  for (let changed = true; changed;) {
    changed = false;
    for (const [name, body] of bodies) {
      if (jobFunctions.has(name)) continue;
      for (const known of jobFunctions.keys()) {
        if (new RegExp(`\\b${escapeRegExp(known)}\\s*\\(`, 'i').test(body)) {
          jobFunctions.set(name, `calls ${known}`);
          changed = true;
          break;
        }
      }
    }
  }
  const triggerTables = new Map<string, string>();
  for (const { table, fn } of triggers.values())
    if (jobFunctions.has(fn) && !triggerTables.has(table)) triggerTables.set(table, fn);
  return { jobFunctions, triggerTables };
}

// Why this code makes a job, or null. `code` is one file's text with comments removed.
export function jobReason(code: string, facts: SqlFacts): string | null {
  if (/insert\s+into\s+(?:public\.)?job\b(?![_.])/i.test(code)) return 'inserts into public.job';
  if (/\.from\(\s*['"`]job['"`]\s*\)\s*\.(?:insert|upsert)\s*\(/.test(code))
    return "inserts into public.job (from('job').insert)";
  if (/\benqueueJob\s*\(/.test(code)) return 'calls enqueueJob()';
  for (const [name, why] of facts.jobFunctions) {
    const bare = escapeRegExp(name.split('.')[1]!);
    if (new RegExp(`['"\`]${bare}['"\`]|\\b${bare}\\s*\\(`).test(code))
      return `calls ${name} (${why})`;
  }
  for (const [table, fn] of facts.triggerTables) {
    const bare = escapeRegExp(table.split('.')[1]!);
    const writes =
      new RegExp(
        `(?:insert\\s+into|update|delete\\s+from)\\s+(?:public\\.)?${bare}\\b(?![_.])`,
        'i',
      ).test(code) ||
      new RegExp(
        `\\.from\\(\\s*['"\`]${bare}['"\`]\\s*\\)\\s*\\.(?:insert|upsert|update|delete)\\s*\\(`,
      ).test(code);
    if (!writes) continue;
    const mark = CONDITIONAL_TRIGGER_TABLES[table];
    if (mark && !mark.test(code)) continue;
    return `writes ${table} (trigger function ${fn} queues a job)`;
  }
  return null;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const codeCache = new Map<string, string>();
function readCode(file: string): string {
  let code = codeCache.get(file);
  if (code === undefined) {
    code = stripTsComments(fs.readFileSync(file, 'utf8'));
    codeCache.set(file, code);
  }
  return code;
}

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
  else if (spec.startsWith('@/')) base = path.join(appDir, 'src', spec.slice(2));
  else return null;
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function importsOf(file: string): string[] {
  const code = readCode(file);
  const found: string[] = [];
  // `import type` and `export type` lines bring in no code; the generated database types name every database
  // function and call none.
  const re =
    /(\b(?:import|export)\s+type\s[^;]*?)?(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;
  for (let m = re.exec(code); m; m = re.exec(code)) {
    if (m[1]) continue;
    const resolved = resolveImport(file, m[2]!);
    if (resolved && /\.tsx?$/.test(resolved) && !resolved.endsWith('database.types.ts'))
      found.push(resolved);
  }
  return found;
}

// The first reason found in the file itself, then in the code it imports (nearest first).
function fileJobReason(file: string, facts: SqlFacts): string | null {
  const own = jobReason(readCode(file), facts);
  if (own) return own;
  const seen = new Set([file]);
  let frontier = [file];
  while (frontier.length > 0) {
    const next: string[] = [];
    for (const current of frontier) {
      for (const dep of importsOf(current)) {
        if (seen.has(dep)) continue;
        seen.add(dep);
        const why = jobReason(readCode(dep), facts);
        if (why) return `imports ${path.relative(appDir, dep)}, which ${why}`;
        next.push(dep);
      }
    }
    frontier = next;
  }
  return null;
}

// A database test file: named *.db.test.ts, or any other test file that reaches the database harness
// (test-harness/rls/db.ts, the direct connection, or fixtures.ts, the secret-key client) through its imports.
// Route tests named route.test.ts run against the local stack too, and their jobs are as real.
const HARNESS = [
  path.join(appDir, 'test-harness', 'rls', 'db.ts'),
  path.join(appDir, 'test-harness', 'rls', 'fixtures.ts'),
];
function isDatabaseTest(file: string): boolean {
  if (file.endsWith('.db.test.ts')) return true;
  if (!/\.test\.tsx?$/.test(file)) return false;
  const seen = new Set([file]);
  const queue = [file];
  for (let current = queue.shift(); current; current = queue.shift()) {
    for (const dep of importsOf(current)) {
      if (HARNESS.includes(dep)) return true;
      if (seen.has(dep)) continue;
      seen.add(dep);
      queue.push(dep);
    }
  }
  return false;
}

function migrationFiles(): { name: string; sql: string }[] {
  return fs
    .readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .map((name) => ({ name, sql: fs.readFileSync(path.join(migrationsDir, name), 'utf8') }));
}

describe('EZD-2095 every database test file that makes a job holds the job-queue lock', () => {
  const facts = readSqlFacts(migrationFiles());
  const dbTests = [...walk(path.join(appDir, 'src')), ...walk(path.join(appDir, 'test-harness'))]
    .filter((file) => file !== fileURLToPath(import.meta.url) && isDatabaseTest(file))
    .sort();

  it('reads the job-queuing functions and triggers from the migrations', () => {
    // 03 job queue: enqueue_job is the one way a session adds a job; create_notification queues the email job
    // (07 notifications); the membership trigger queues the seat sync (EZD-1502).
    expect(facts.jobFunctions.get('public.enqueue_job')).toBe('inserts into public.job');
    expect(facts.jobFunctions.get('private.create_notification')).toBe('inserts into public.job');
    expect(facts.jobFunctions.get('private.membership_seat_sync')).toBe(
      'calls private.queue_billing_seat_sync',
    );
    expect(facts.triggerTables.get('public.membership')).toBe('private.membership_seat_sync');
    // The queue's own functions move a job along; they do not make one.
    expect(facts.jobFunctions.has('public.job_claim')).toBe(false);
    expect(facts.jobFunctions.has('public.job_complete')).toBe(false);
  });

  it('finds the database test files', () => {
    expect(dbTests.filter((file) => file.endsWith('.db.test.ts')).length).toBeGreaterThan(200);
    // Route and other tests that use the database harness without the .db name.
    expect(dbTests.map((file) => path.relative(appDir, file))).toContain(
      'src/app/api/catalog/create.test.ts',
    );
    expect(dbTests.map((file) => path.relative(appDir, file))).toContain(
      'src/server/jobs/sweep.db.test.ts',
    );
  });

  it('AC-EZD-2095-2: every database test file that makes a job holds the job-queue lock', () => {
    const makers: string[] = [];
    const missing: string[] = [];
    for (const file of dbTests) {
      const relative = path.relative(appDir, file);
      const why = ALSO_MAKES_A_JOB[relative] ?? fileJobReason(file, facts);
      if (!why) continue;
      makers.push(`${relative}: ${why}`);
      // A locked test file (CLAUDE.md rule 3) cannot be edited: the setup file holds the lock for it.
      const held = LOCK.test(readCode(file)) || LOCKED_FILES_HELD_BY_SETUP.includes(relative);
      if (!held) missing.push(`${relative}: ${why}`);
    }
    // The list of every file that makes a job, with the reason, for a reader of a verbose run.
    console.info(
      `EZD-2095 database test files that make a job (${makers.length}):\n${makers.join('\n')}`,
    );
    expect(makers.length).toBeGreaterThan(100);
    expect(
      missing,
      'These database test files make a job and do not hold the job-queue lock. Add ' +
        '`holdJobQueueSharedForFile();` (test-harness/jobs/queue-lock.ts) at the top of each, or, in a file ' +
        'that holds the error-alert lock, `holdJobQueueShared()` right after it in beforeAll:\n' +
        missing.join('\n'),
    ).toEqual([]);
  });
});

// AC-EZD-2095-4: the gate (node scripts/check.mjs) passes with this ticket's tests in it. Its unit and database
// step runs the app Vitest project, which takes every src/**/*.test.ts file: this file, the helper's test and
// the sweep test are in it by name, so a file that makes a job without the lock fails the gate.
describe('EZD-2095 locked test files get the lock from the Vitest setup file', () => {
  const facts = readSqlFacts(migrationFiles());

  it('the setup file is in the app Vitest project and holds the lock by the list', () => {
    const config = fs.readFileSync(path.join(appDir, 'vitest.config.mts'), 'utf8');
    expect(config).toContain("'test-harness/jobs/vitest.setup.ts',");
    const setup = readCode(path.join(appDir, 'test-harness', 'jobs', 'vitest.setup.ts'));
    expect(setup).toContain(
      'if (heldBySetup(expect.getState().testPath)) release = await holdJobQueueShared();',
    );
    expect(setup).toContain('await release?.();');
  });

  it('every listed file exists, is a locked test, makes a job, and is matched by its full path', () => {
    expect(LOCKED_FILES_HELD_BY_SETUP.length).toBeGreaterThan(0);
    for (const relative of LOCKED_FILES_HELD_BY_SETUP) {
      const file = path.join(appDir, relative);
      expect(fs.existsSync(file), relative).toBe(true);
      expect(
        isLockedTestPath(relative),
        `${relative} is not a locked test: add the lock in the file`,
      ).toBe(true);
      expect(
        fileJobReason(file, facts),
        `${relative} makes no job: take it off the list`,
      ).not.toBeNull();
      // The file itself is untouched: it does not name the lock.
      expect(LOCK.test(readCode(file)), relative).toBe(false);
      expect(heldBySetup(file), relative).toBe(true);
    }
  });

  it('only locked tests are on the list; other files are not held by the setup file', () => {
    expect(isLockedTestPath('src/server/db/rls.audit.test.ts')).toBe(true);
    expect(isLockedTestPath('src/lib/x/shape.golden.test.ts')).toBe(true);
    expect(isLockedTestPath('src/server/storage/export-files-rls.db.test.ts')).toBe(false);
    expect(isLockedTestPath('src/server/jobs/sweep.db.test.ts')).toBe(false);
    expect(heldBySetup(path.join(appDir, 'src', 'server', 'jobs', 'sweep.db.test.ts'))).toBe(false);
    expect(heldBySetup(undefined)).toBe(false);
  });
});

describe('EZD-2095 the gate runs the tests of this ticket', () => {
  it('AC-EZD-2095-4: the app Vitest project includes this file, the lock helper test and the sweep test', () => {
    const config = fs.readFileSync(path.join(appDir, 'vitest.config.mts'), 'utf8');
    expect(config).toContain("include: ['src/**/*.test.{ts,tsx}', 'test-harness/**/*.test.ts']");
    for (const name of [
      'job-queue-lock-coverage.test.ts',
      'job-queue-lock-file.db.test.ts',
      'sweep.db.test.ts',
    ]) {
      expect(fs.existsSync(path.join(here, name)), name).toBe(true);
    }
    expect(path.relative(appDir, here)).toBe(path.join('src', 'server', 'jobs'));
  });
});

describe('EZD-2095 jobReason, on small examples', () => {
  const facts = readSqlFacts([
    {
      name: '1_a.sql',
      sql: `
        create function public.enqueue_job(p_kind text) returns uuid language plpgsql as $$
        begin
          insert into public.job (tenant_id, kind) values (null, p_kind);
        end $$;
        create function private.notify(p uuid) returns void language plpgsql as $fn$
        begin
          perform public.enqueue_job('notification_email');
        end $fn$;
        create function public.say_hello(p uuid) returns void language sql as $$ select private.notify(p) $$;
        create function public.job_claim() returns void language sql as $$ update public.job set status = 'running' $$;
        create function private.on_issue() returns trigger language plpgsql as $$
        begin perform private.notify(new.id); return null; end $$;
        create trigger issue_queue after insert on public.issue for each row execute function private.on_issue();
        create trigger old_queue after insert on public.old_table for each row execute function private.on_issue();
        create function private.on_member() returns trigger language plpgsql as $$
        begin perform private.notify(new.id); return null; end $$;
        create trigger member_queue after insert on public.membership for each row execute function private.on_member();
        -- insert into public.job in a comment is not a job
        create function public.quiet() returns void language sql as $$ select 1 $$;
        create function public.job_log_add() returns void language sql as $$ insert into public.job_log default values $$;`,
    },
    { name: '2_b.sql', sql: 'drop trigger old_queue on public.old_table;' },
  ]);

  it('reads functions, callers and triggers; a dropped trigger and a comment do not count', () => {
    expect([...facts.jobFunctions.keys()].sort()).toEqual([
      'private.notify',
      'private.on_issue',
      'private.on_member',
      'public.enqueue_job',
      'public.say_hello',
    ]);
    expect([...facts.triggerTables.keys()].sort()).toEqual(['public.issue', 'public.membership']);
  });

  it.each([
    ['await sql`insert into public.job (tenant_id) values (${t})`;', 'inserts into public.job'],
    [
      "await adminDb().from('job').insert({ kind: 'test' });",
      "inserts into public.job (from('job').insert)",
    ],
    ['await enqueueJob(db, { kind });', 'calls enqueueJob()'],
    ["await db.rpc('say_hello', { p });", 'calls public.say_hello (calls private.notify)'],
    ['await sql`select private.notify(${id})`;', 'calls private.notify (calls public.enqueue_job)'],
    [
      'await sql`insert into public.issue (id) values (${id})`;',
      'writes public.issue (trigger function private.on_issue queues a job)',
    ],
    [
      "await db.from('issue').update({ a: 1 }).eq('id', id);",
      'writes public.issue (trigger function private.on_issue queues a job)',
    ],
    [
      "await sql`insert into public.billing_account (tenant_id) values (${t})`; await db.from('membership').insert(row);",
      'writes public.membership (trigger function private.on_member queues a job)',
    ],
  ])('%s makes a job', (code, why) => {
    expect(jobReason(code, facts)).toBe(why);
  });

  it.each([
    ["await db.from('job').select('*').eq('id', id);"],
    ['await sql`delete from public.job where tenant_id = ${t}`;'],
    ['await sql`insert into public.job_log default values`;'],
    ["await db.rpc('job_claim', {});"],
    ["await db.rpc('quiet');"],
    ["await db.from('issue').select('id');"],
    // membership without a billed company: the seat-sync trigger queues nothing
    ["await db.from('membership').insert(row);"],
  ])('%s makes no job', (code) => {
    expect(jobReason(code, facts)).toBeNull();
  });
});
