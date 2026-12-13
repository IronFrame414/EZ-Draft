// EZD-2149 AC-EZD-2149-2: the audit reads the repository files (app test files, migrations) once per
// repoRoot and still answers the two questions it asked of them on every call: is there a
// describeTenantIsolation('<table>' call (EZD-006 Step 6, no_isolation_test), and which roles does a grant
// statement name for the table (Step 5, grants_not_explicit). Expected values come from those two rules,
// written out on the throwaway files below.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { isolationTestedTables, repoScan, repoScanStats } from './audit';

const CALL = 'describeTenantIsolation';

describe('EZD-2149 audit repository scan', () => {
  const roots: string[] = [];
  const makeRepo = (tests: Record<string, string>, migrations: Record<string, string>) => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'ezd2149-'));
    roots.push(root);
    for (const [rel, text] of Object.entries(tests)) {
      const file = path.join(root, 'app', 'src', rel);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    mkdirSync(path.join(root, 'supabase', 'migrations'), { recursive: true });
    for (const [name, text] of Object.entries(migrations)) {
      writeFileSync(path.join(root, 'supabase', 'migrations', name), text);
    }
    return root;
  };

  afterAll(() => {
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  });

  it('a table is isolation-tested only when a call names it exactly, in single or double quotes', () => {
    const text = [
      `${CALL}('alpha', { makeRow });`,
      `${CALL}("beta", { makeRow });`,
      `${CALL}('gamma_long', { makeRow });`,
      `${CALL}(tableName, { makeRow });`,
      `// delta is only mentioned, never passed to the helper`,
      `otherHelper('epsilon');`,
    ].join('\n');
    const tables = isolationTestedTables(text);
    expect([...tables].sort()).toEqual(['alpha', 'beta', 'gamma_long']);
    // A longer name does not cover its prefix, and a prefix does not cover the longer name.
    expect(tables.has('gamma')).toBe(false);
    expect(tables.has('gamma_long_er')).toBe(false);
    expect(tables.has('delta')).toBe(false);
    expect(tables.has('epsilon')).toBe(false);
  });

  it('reads app test files only (.test.ts and .test.tsx under app/src) and the .sql migrations', () => {
    const root = makeRepo(
      {
        'a/one.test.ts': `${CALL}('one', {});`,
        'b/c/two.test.tsx': `${CALL}("two", {});`,
        'a/not-a-test.ts': `${CALL}('three', {});`,
      },
      {
        '0001_a.sql':
          'grant select, insert on public.one to authenticated;\ngrant all on public.one to service_role;',
        '0002_b.sql': 'grant select on public.two to service_role;',
        'notes.txt': 'grant select on public.two to authenticated;',
      },
    );
    const scan = repoScan(root);
    expect([...scan.isolationTested].sort()).toEqual(['one', 'two']);
    expect([...scan.grantRoles('one')].sort()).toEqual(['authenticated', 'service_role']);
    expect([...scan.grantRoles('two')]).toEqual(['service_role']);
    expect([...scan.grantRoles('three')]).toEqual([]);
  });

  it('reads the files once per repoRoot, however many times it is asked', () => {
    const rootA = makeRepo({ 'x.test.ts': `${CALL}('xa', {});` }, {});
    const rootB = makeRepo({ 'x.test.ts': `${CALL}('xb', {});` }, {});
    const before = repoScanStats.reads;
    const first = repoScan(rootA);
    for (let i = 0; i < 9; i++) expect(repoScan(rootA)).toBe(first);
    // The same folder written another way is the same repoRoot.
    expect(repoScan(path.join(rootA, 'app', '..'))).toBe(first);
    expect(repoScanStats.reads).toBe(before + 1);
    // Another repoRoot has its own answer.
    expect([...repoScan(rootB).isolationTested]).toEqual(['xb']);
    expect([...first.isolationTested]).toEqual(['xa']);
    expect(repoScanStats.reads).toBe(before + 2);
  });
});
