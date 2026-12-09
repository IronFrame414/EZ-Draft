// EZD-1998 (AC-EZD-1998-1 "scripts/perf measures the real field pack and field measure pages (seeded project)"): the
// seeded project and signed-in session the perf CLI's field rows measure. A fresh company (never tenant 1) with one
// project holding an issued field pack (fixtures/field-pack.ts) and a crew member listed on it who may also send
// field measurements (S17 Decision 5 Crew preset plus Send field measurement, as field-measure-entry.spec.ts), so
// both /projects/<id>/field and /projects/<id>/field-measure open. The session is saved as a Playwright storage
// state for run.mjs --storage-state; the arguments returned go to every run.mjs call that measures a field row.
// EZD-2000 (AC-EZD-2000-1 (1); Q-0814 "every route measured at its real page"): the same company also gets an office
// member with every right and every project (as money-pages.spec.ts), signed in and saved for run.mjs
// --office-storage-state, so Projects, every Settings page and the seeded project's editor are measured as Josh sees
// them.
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { signInAs } from '../test-harness/e2e/sign-in-as';
import {
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  PERMISSION_KEYS,
  setPermissions,
} from '../test-harness/e2e/test';
import { seedFieldPack } from './fixtures/field-pack';

const MEASURER = [
  'view_projects',
  'check_off_tasks',
  'photo_notes',
  'flag_conflict',
  'send_field_measurement',
] as const;

// EZD-1701: `benchmarkId` is set, and --benchmark-project passed, only when the caller asks for the benchmark project.
export type FieldPerfSession = { projectId: string; benchmarkId: string | null; args: string[] };

// The browser fixture's shape this helper uses (conventions C7: only specs import @playwright/test).
type SessionPage = Parameters<typeof signInAs>[0];
type BrowserLike = {
  newContext(o: { baseURL: string }): Promise<{
    newPage(): Promise<SessionPage>;
    storageState(o: { path: string }): Promise<unknown>;
    close(): Promise<void>;
  }>;
};

export async function fieldPerfSession(
  browser: BrowserLike,
  baseURL: string,
  opts: { benchmark?: boolean } = {},
): Promise<FieldPerfSession> {
  const tenant = await createTenant();
  const [projectId] = (await createProjects(tenant, 1)) as [string];
  await seedFieldPack(harnessSql(), {
    tenantId: tenant,
    projectId,
    rooms: ['Kitchen', 'Pantry'],
    taskCount: 3,
  });
  await seedPerfRender(tenant, projectId);
  const member = await createMember({ tenantId: tenant, scope: 'listed', listed: [projectId] });
  await setPermissions(tenant, member.membershipId, [...MEASURER] as never);
  const context = await browser.newContext({ baseURL });
  try {
    const page = await context.newPage();
    await signInAs(page, member.email);
    // The pages open signed in before the CLI measures them, so a lost session fails here and not as a size.
    for (const p of ['field', 'field-measure']) {
      const resp = await page.goto(`/projects/${projectId}/${p}`);
      if (
        resp?.status() !== 200 ||
        new URL(page.url()).pathname !== `/projects/${projectId}/${p}`
      ) {
        throw new Error(
          `perf field session: /projects/${projectId}/${p} answered ${resp?.status()} at ${page.url()}`,
        );
      }
    }
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'ezd-perf-session-')), 'state.json');
    await context.storageState({ path: file });
    const office = await officeSession(
      browser,
      baseURL,
      tenant,
      projectId,
      opts.benchmark === true,
    );
    return {
      projectId,
      benchmarkId: office.benchmarkId,
      args: [
        '--project',
        projectId,
        '--storage-state',
        file,
        '--office-storage-state',
        office.file,
        ...(office.benchmarkId === null ? [] : ['--benchmark-project', office.benchmarkId]),
      ],
    };
  } finally {
    await context.close();
  }
}

// EZD-1111 (Q-0814 "every route measured at its real page"): one finished render in the seeded project, so the Render
// view (/projects/<id>/renders/<id>) opens as Josh sees it. Its id is the project's own id (a fresh id each run that
// perf.config.mjs can name as {project}); its files are not uploaded, so the page draws its frame with no image.
async function seedPerfRender(tenant: string, projectId: string): Promise<void> {
  const sql = harnessSql();
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version)
    values (${projectId}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
  const dir = `${tenant}/${projectId}/${projectId}`;
  await sql`
    insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status, name,
      output_path, preview_path, thumb_path, cost_usd)
    values (${projectId}::uuid, ${tenant}::uuid, ${projectId}::uuid, ${v!.id}::uuid, 'standard', 'Daylight', 1,
      'needs_review', 'Kitchen from family room', ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, 0.06)`;
}

// EZD-1701 (AC-EZD-1701-1; vault/build/assumptions/EZD-1701.md Settled "Benchmark project contents"; 11 Budgets "40
// renders"; rule 12): the benchmark project's 40 finished renders, each with its full image and its 1600 px and 400 px
// copies named (stub paths; no provider is called and no file is uploaded, as seedPerfRender).
export const BENCHMARK_RENDERS = 40;

async function seedBenchmarkRenders(tenant: string, projectId: string): Promise<void> {
  const sql = harnessSql();
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version)
    values (${projectId}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
  const base = `${tenant}/${projectId}`;
  await sql`
    insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status, name,
      output_path, preview_path, thumb_path, cost_usd)
    select r.id, ${tenant}::uuid, ${projectId}::uuid, ${v!.id}::uuid, 'standard', 'Daylight', r.n, 'needs_review',
      'Benchmark render ' || r.n, ${base} || '/' || r.id || '/full.png', ${base} || '/' || r.id || '/1600.jpg',
      ${base} || '/' || r.id || '/400.jpg', 0.06
    from (select gen_random_uuid() as id, n from generate_series(1, ${BENCHMARK_RENDERS}::int) as n) as r`;
}

// EZD-2000: the office member's saved session (every right, every project); Projects and the editor open first.
// EZD-1701: the member also makes its company's benchmark project (POST /api/benchmark/project: 3,000 objects and
// the 150,000-entity reference) and the 40 renders are added to it; the editor rows open it.
async function officeSession(
  browser: BrowserLike,
  baseURL: string,
  tenant: string,
  projectId: string,
  benchmark: boolean,
): Promise<{ file: string; benchmarkId: string | null }> {
  const member = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, member.membershipId, [...PERMISSION_KEYS]);
  const context = await browser.newContext({ baseURL });
  try {
    const page = await context.newPage();
    await signInAs(page, member.email);
    for (const p of [
      '/',
      `/projects/${projectId}`,
      `/projects/${projectId}/renders/${projectId}`,
    ]) {
      const resp = await page.goto(p);
      if (resp?.status() !== 200 || new URL(page.url()).pathname !== p) {
        throw new Error(`perf office session: ${p} answered ${resp?.status()} at ${page.url()}`);
      }
    }
    let benchmarkId: string | null = null;
    if (benchmark) {
      const made = await page.request.post('/api/benchmark/project', {
        // Next reads loopback hosts as localhost and compares the Origin exactly (test-harness/e2e/same-origin.ts).
        headers: { origin: new NextRequest(baseURL).nextUrl.origin },
        timeout: 180_000,
      });
      if (made.status() !== 200 && made.status() !== 201) {
        throw new Error(
          `perf office session: POST /api/benchmark/project answered ${made.status()} ${await made.text()}`,
        );
      }
      benchmarkId = ((await made.json()) as { project: { id: string } }).project.id;
      await seedBenchmarkRenders(tenant, benchmarkId);
    }
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'ezd-perf-session-')), 'office.json');
    await context.storageState({ path: file });
    return { file, benchmarkId };
  } finally {
    await context.close();
  }
}
