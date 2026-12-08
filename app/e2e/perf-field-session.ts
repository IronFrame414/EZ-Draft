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

export type FieldPerfSession = { projectId: string; args: string[] };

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
    const office = await officeSession(browser, baseURL, tenant, projectId);
    return {
      projectId,
      args: ['--project', projectId, '--storage-state', file, '--office-storage-state', office],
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

// EZD-2000: the office member's saved session (every right, every project); Projects and the editor open first.
async function officeSession(
  browser: BrowserLike,
  baseURL: string,
  tenant: string,
  projectId: string,
): Promise<string> {
  const member = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, member.membershipId, [...PERMISSION_KEYS]);
  const context = await browser.newContext({ baseURL });
  try {
    const page = await context.newPage();
    await signInAs(page, member.email);
    for (const p of ['/', `/projects/${projectId}`, `/projects/${projectId}/renders/${projectId}`]) {
      const resp = await page.goto(p);
      if (resp?.status() !== 200 || new URL(page.url()).pathname !== p) {
        throw new Error(`perf office session: ${p} answered ${resp?.status()} at ${page.url()}`);
      }
    }
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'ezd-perf-session-')), 'office.json');
    await context.storageState({ path: file });
    return file;
  } finally {
    await context.close();
  }
}
