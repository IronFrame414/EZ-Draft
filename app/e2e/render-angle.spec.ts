// EZD-1106 (AC-EZD-1106-1 "Steps 2 and 3 stay locked until an angle is chosen"; AC-EZD-1106-2 "a HEIC upload shows as
// Before in Chrome"; S08 Controls "Step bar", "Saved view tile", "Model view (orbit)", "Current 3D camera · Use", "Site
// photo drop zone / browse", "Uploaded photo row"; S08 States "No saved views and no photos"; vault/build/assumptions/
// EZD-1106.md Settled "Render tab rail" ("EZD-1106 adds the 'P on the Render tab opens the catalog' browser test"),
// "HEIC display copy" ("the e2e reuses app/e2e/fixtures/assistant/photo.heic")). Untagged, so desktop 1600 x 1000 in
// Chromium, which cannot show HEIC itself. Its own company with fixture S (P1); a member with View projects, Edit
// model and Run fast renders. The site photo's display copy is written by the app's own job runner.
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
import { seedFixtureS } from '../test-harness/projects-fixture';
import { open3dTab } from './helpers/scene-3d';

const HEIC = 'e2e/fixtures/assistant/photo.heic';

const tid = (page: Page, id: string) => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const railTool = (page: Page, t: string) =>
  page.locator(`[data-shell-region="rail"] [data-rail-tool="${t}"]`);

async function openP1(page: Page, signInAs: (email: string) => Promise<unknown>) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model', 'run_fast_renders'] as never);
  await signInAs(m.email);
  await page.goto(`/projects/${ids.P1}`);
  await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
  return { tenant, projectId: ids.P1!, member: m };
}

async function openRender(page: Page) {
  await tab(page, 'Render').click();
  await expect(tab(page, 'Render')).toHaveAttribute('aria-current', 'page');
  await expect(tid(page, 'render-angle-panel')).toBeVisible({ timeout: 30_000 });
}

async function expectLocked(page: Page) {
  for (const s of ['style', 'generate']) {
    await expect(tid(page, `render-step-${s}`)).toHaveAttribute('aria-disabled', 'true');
    await expect(tid(page, `render-step-${s}`)).toHaveAttribute('data-state', 'locked');
  }
  await expect(tid(page, 'render-step-angle')).toHaveAttribute('aria-current', 'step');
}

async function expectUnlocked(page: Page, name: string) {
  await expect(tid(page, 'render-step-style')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(tid(page, 'render-step-style')).toHaveAttribute('aria-current', 'step');
  await expect(tid(page, 'render-step-generate')).toHaveAttribute('data-state', 'open');
  await expect(tid(page, 'render-step-angle-name')).toHaveText(`· ${name}`);
}

test.describe('EZD-1106 Render Step 1: angle', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1106-1 Steps 2 and 3 stay locked until a saved view is picked', async ({ page, signInAs }) => {
    const { tenant, projectId } = await openP1(page, signInAs);
    await openRender(page);
    await expect(tid(page, 'render-angle-hint')).toHaveText('Pick the camera first');
    await expect(tid(page, 'render-angle-empty')).toHaveText('Save a view in 3D or add a site photo');
    await expectLocked(page);
    // A press on a locked step does nothing.
    await tid(page, 'render-step-style').click({ force: true });
    await expectLocked(page);

    await harnessSql()`
      insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
      values (${tenant}::uuid, ${projectId}::uuid, 'Kitchen, fam rm', 'orbit',
              '{0,-240,96}', '{0,0,48}', '{0,0,1}', 60)`;
    await page.reload();
    await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    await openRender(page);
    await expect(tid(page, 'render-angle-empty')).toHaveCount(0);
    const tile = tid(page, 'render-view-tile');
    await expect(tile).toHaveText(/Kitchen, fam rm/);
    await expectLocked(page);
    await tile.click();
    await expect(tile).toHaveAttribute('aria-pressed', 'true');
    await expectUnlocked(page, 'Kitchen, fam rm');
    await expect(tid(page, 'render-status-angle')).toHaveText('AngleKitchen, fam rm');
    // A done step is clicked to go back to it.
    await tid(page, 'render-step-angle').click();
    await expect(tid(page, 'render-step-angle')).toHaveAttribute('aria-current', 'step');
    await expect(tid(page, 'render-step-style')).toHaveAttribute('data-state', 'open');
  });

  test('AC-EZD-1106-2 a HEIC upload shows as Before in Chrome, then from its 2048 px display copy', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { projectId } = await openP1(page, signInAs);
    await openRender(page);
    await expectLocked(page);
    await tid(page, 'render-photo-input').setInputFiles(HEIC);
    const before = tid(page, 'render-before');
    await expect(before).toBeVisible({ timeout: 30_000 });
    // Chrome draws it: the image decoded (a HEIC would not), from the project's media photo folder.
    await expect
      .poll(() => before.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth), {
        timeout: 15_000,
      })
      .toBeGreaterThan(0);
    await expect(before).toHaveAttribute('src', new RegExp(`/media/[^?]*/${projectId}/photo/[0-9a-f-]{36}\\.(upload\\.)?jpg`));
    await expect(tid(page, 'render-before-label')).toContainText('Before · site photo,');
    await expectUnlocked(page, 'photo.heic');
    const row = tid(page, 'render-photo-row');
    await expect(row).toHaveCount(1);
    await expect(row).toHaveAttribute('aria-pressed', 'true');

    // The original is kept as a HEIC photo source_file; the job writes the display copy beside it.
    const [file] = await harnessSql()<{ id: string; kind: string; content_type: string }[]>`
      select id, kind, content_type from public.source_file where project_id = ${projectId}::uuid`;
    expect(file).toMatchObject({ kind: 'photo', content_type: 'image/heic' });
    await expect
      .poll(
        async () => {
          const res = await page.request.get(`/api/projects/${projectId}/site-photos`);
          const body = (await res.json()) as { photos: { displayUrl: string | null }[] };
          return body.photos[0]?.displayUrl ?? '';
        },
        { timeout: 60_000 },
      )
      .toMatch(new RegExp(`/photo/${file!.id}\\.jpg`));
    // After a reload the photo row is the angle's source again, shown from the display copy, at most 2048 px.
    await page.reload();
    await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
    await openRender(page);
    await tid(page, 'render-photo-row').click();
    await expect(before).toHaveAttribute('src', new RegExp(`/photo/${file!.id}\\.jpg`));
    await expect
      .poll(() => before.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);
    const size = await before.evaluate((img: HTMLImageElement) =>
      Math.max(img.naturalWidth, img.naturalHeight),
    );
    expect(size).toBeLessThanOrEqual(2048);
  });

  test('Model view: orbit, then Use this angle; Current 3D camera: Use once 3D has a camera', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openP1(page, signInAs);
    await openRender(page);
    // Before the 3D tab has a camera, Use is off.
    await expect(tid(page, 'render-current-camera-use')).toBeDisabled();
    await tid(page, 'render-model-view').click();
    await expect(tid(page, 'render-model-view')).toHaveAttribute('aria-pressed', 'true');
    const use = tid(page, 'render-use-angle');
    await expect(use).toBeEnabled({ timeout: 30_000 });
    await expect(tid(page, 'render-save-angle')).toBeVisible();
    await expectLocked(page);
    await use.click();
    await expectUnlocked(page, 'Model view');
    await expect(tid(page, 'render-model-view')).toHaveAttribute('aria-pressed', 'false');

    await open3dTab(page);
    await openRender(page);
    const current = tid(page, 'render-current-camera-use');
    await expect(current).toBeEnabled();
    await expect(tid(page, 'render-current-camera')).toContainText('orbit ·');
    await current.click();
    await expectUnlocked(page, 'Current 3D camera');
  });

  test('P on the Render tab opens the catalog; a drawing tool opens Plan', async ({ page, signInAs }) => {
    await openP1(page, signInAs);
    await openRender(page);
    const drawer = tid(page, 'catalog-drawer');
    await expect(drawer).toHaveCount(0);
    await page.keyboard.press('p');
    await expect(drawer).toBeVisible();
    await page.keyboard.press('p');
    await expect(drawer).toHaveCount(0);
    await expect(tab(page, 'Render')).toHaveAttribute('aria-current', 'page');
    await railTool(page, 'wall').click();
    await expect(tab(page, 'Plan')).toHaveAttribute('aria-current', 'page');
    await expect(railTool(page, 'wall')).toHaveAttribute('aria-pressed', 'true');
  });
});
