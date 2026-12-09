// EZD-1115 (S08b Controls "Model changed choice (not in mockup) | Inspector banner, when the badge is set | Keep as-is /
// Mark outdated / Hide from client until re-rendered, for this render. | Mark client-ready."; S08b Controls Mark
// client-ready "Disabled while a 'Model changed' choice is pending"; vault/build/assumptions/EZD-1115.md Settled
// "Choice per render"). Untagged, so desktop 1600 x 1000 in Chromium. Each test's company has fixture S (P1) and two
// finished renders written straight to the database and storage with the Model changed badge set (the render_check job
// is driven in app/src/server/renders/model-change.db.test.ts; no provider, CLAUDE.md rule 5).
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';

const tid = (page: Page, id: string) => page.getByTestId(id);

async function upload(path: string, body: Buffer, contentType: string) {
  const r = await adminDb().storage.from('renders').upload(path, body, { contentType, upsert: true });
  if (r.error) throw r.error;
}

async function company() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const projectId = ids.P1;
  const sql = harnessSql();
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version)
    values (${projectId}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
  const png = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#2c3e66' } })
    .png()
    .toBuffer();
  const jpg = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#2c3e66' } })
    .jpeg()
    .toBuffer();

  async function render(no: number, status: string): Promise<string> {
    const id = randomUUID();
    const dir = `${tenant}/${projectId}/${id}`;
    await sql`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, status, code,
        output_path, preview_path, thumb_path, model_changed)
      values (${id}::uuid, ${tenant}::uuid, ${projectId}::uuid, ${v!.id}::uuid, 'photoreal', ${no}, ${status},
        ${`K0${no}`}, ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, true)`;
    await upload(`${dir}/full.png`, png, 'image/png');
    await upload(`${dir}/1600.jpg`, jpg, 'image/jpeg');
    await upload(`${dir}/400.jpg`, jpg, 'image/jpeg');
    return id;
  }

  const approved = await render(1, 'approved');
  const ready = await render(2, 'client_ready');
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, ['view_projects', 'approve_renders', 'mark_client_ready'] as never);
  return { projectId, email: m.email, approved, ready };
}

test.describe('EZD-1115 Model changed choice', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('Keep as-is clears the badge and frees Mark client-ready; Hide keeps the render hidden', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const c = await company();
    await signInAs(c.email);

    await page.goto(`/projects/${c.projectId}/renders/${c.approved}`);
    await expect(tid(page, 'render-model-changed')).toHaveText('Model changed', { timeout: 30_000 });
    await expect(tid(page, 'render-model-change')).toContainText(
      'An object or finish in this view changed since this render was made.',
    );
    await expect(tid(page, 'render-model-change-keep')).toHaveText('Keep as-is');
    await expect(tid(page, 'render-model-change-outdated')).toHaveText('Mark outdated');
    await expect(tid(page, 'render-model-change-hide')).toHaveText('Hide from client until re-rendered');
    await expect(tid(page, 'render-mark-ready')).toBeDisabled();
    // The server HTML draws the choice enabled; press until the page is interactive and the banner goes.
    await expect(async () => {
      await tid(page, 'render-model-change-keep').click();
      await expect(tid(page, 'render-model-change')).toHaveCount(0, { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(tid(page, 'render-model-changed')).toHaveCount(0);
    await expect(tid(page, 'render-status')).toHaveText('Approved');
    await expect(tid(page, 'render-mark-ready')).toBeEnabled();
    await page.reload();
    await expect(tid(page, 'render-status')).toHaveText('Approved', { timeout: 30_000 });
    await expect(tid(page, 'render-model-changed')).toHaveCount(0);

    await page.goto(`/projects/${c.projectId}/renders/${c.ready}`);
    await expect(tid(page, 'render-status')).toHaveText('Client-ready', { timeout: 30_000 });
    await expect(async () => {
      await tid(page, 'render-model-change-hide').click();
      await expect(tid(page, 'render-status')).toHaveText('Hidden', { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(tid(page, 'render-model-change')).toHaveCount(0);
    await expect(tid(page, 'render-model-changed')).toHaveText('Model changed');
    await expect(tid(page, 'render-mark-ready')).toBeDisabled();
  });
});
