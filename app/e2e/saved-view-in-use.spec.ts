// EZD-2120 (S07 Controls "Saved view rename / delete / update (not in mockup)": "Warn if a render or client gallery
// uses the view"; AC-EZD-2120-1, -2, -3). Untagged, so desktop 1600 x 1000. The benchmark project (EZD-237) in its own
// company, a member with View projects, Edit model and System status. Two saved views; one render (client-ready, the
// kind a client gallery shows) made from the first. Delete on the used view asks as before, then warns that 1 render
// uses it; Cancel keeps it, and only the second Delete removes it. The render keeps its camera. The unused view goes
// after the one question, as before.
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { appOriginHeaders } from '../test-harness/e2e/same-origin';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';
import { open3dTab } from './helpers/scene-3d';

const tid = (page: Page, id: string) => page.getByTestId(id);
const row = (page: Page, name: string) =>
  tid(page, 'scene-3d-views').getByRole('listitem').filter({ hasText: name });
const CAMERA = {
  mode: 'orbit',
  position: [-200.5, -300.25, 250.125],
  target: [100, 80, 40],
  up: [0, 0, 1],
  fov: 50,
  halfHeight: null,
  eyeHeight: null,
};

async function pressDelete(page: Page, name: string) {
  await row(page, name).getByRole('button', { name: `Options for ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
}

test.describe('EZD-2120 deleting a saved view that a render uses', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2120-1..3 a used view warns with the render count and needs a second press; an unused view goes at once', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [
      'view_projects',
      'edit_model',
      'settings_system_status',
    ]);
    await signInAs(m.email);
    const made = await page.request.post('/api/benchmark/project', { headers: appOriginHeaders() });
    expect([200, 201]).toContain(made.status());
    const projectId = ((await made.json()) as { project: { id: string } }).project.id;
    const ids: string[] = [];
    for (const name of ['Kitchen, island', 'Hall, straight']) {
      const saved = await page.request.post(`/api/projects/${projectId}/camera-views`, {
        headers: appOriginHeaders(),
        data: { name, camera: CAMERA, thumbnail: null },
      });
      expect(saved.status()).toBe(201);
      ids.push(((await saved.json()) as { view: { id: string } }).view.id);
    }
    const sql = harnessSql();
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${projectId}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    const renderId = randomUUID();
    const dir = `${tenant}/${projectId}/${renderId}`;
    const inputs = { camera: CAMERA };
    await sql`
      insert into public.render (id, tenant_id, project_id, model_version_id, camera_view_id, tier, inputs, render_no,
        status, output_path, preview_path, thumb_path)
      values (${renderId}::uuid, ${tenant}::uuid, ${projectId}::uuid, ${v!.id}::uuid, ${ids[0]!}::uuid, 'fast',
        ${sql.json(inputs)}, 1, 'client_ready', ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`})`;

    await page.goto(`/projects/${projectId}`);
    await expectEditorReady(page);
    await open3dTab(page);
    await expect(tid(page, 'scene-3d-views-count')).toHaveText('2');

    // The used view: the first question as before, then the warning; Cancel keeps the view.
    const dialog = page.getByRole('alertdialog');
    await pressDelete(page, 'Kitchen, island');
    await expect(dialog).toContainText('The saved view is removed for everyone on this project.');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(dialog).toContainText('1 render uses this view.');
    await expect(dialog).toContainText('Delete "Kitchen, island"?');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row(page, 'Kitchen, island')).toHaveCount(1);
    await expect(tid(page, 'scene-3d-views-count')).toHaveText('2');

    // The second press deletes it.
    await pressDelete(page, 'Kitchen, island');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(dialog).toContainText('1 render uses this view.');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(row(page, 'Kitchen, island')).toHaveCount(0);
    await expect(tid(page, 'scene-3d-views-count')).toHaveText('1');

    // AC-EZD-2120-3: the render stays, with its camera.
    const [r] = await sql<{ camera_view_id: string | null; inputs: unknown; status: string }[]>`
      select camera_view_id, inputs, status from public.render where id = ${renderId}::uuid`;
    expect(r).toEqual({ camera_view_id: null, inputs, status: 'client_ready' });

    // AC-EZD-2120-2: the unused view goes after the one question.
    await pressDelete(page, 'Hall, straight');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(row(page, 'Hall, straight')).toHaveCount(0);
    await expect(tid(page, 'scene-3d-views-empty')).toBeVisible();
    await page.goto('about:blank');
  });
});
