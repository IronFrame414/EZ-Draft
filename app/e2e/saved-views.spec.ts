// EZD-1006 (AC-EZD-1006-1 "A saved view restores the same camera"; S07 Controls "Save view" "prompts for a name",
// "Saved view row" "Click moves camera to the view. Row shows thumbnail, name, mode", "Saved view rename / delete /
// update"; board S07ThreeD; vault/build/assumptions/EZD-1006.md Settled "Restores the same camera" (within 1e-6),
// "Thumbnail capture and path" (320 px wide)). Untagged, so desktop 1600 x 1000. The benchmark project (EZD-237) in
// its own company, opened by a member with View projects, Edit model and System status. The camera is read through
// the 3D dev hook: position, target, up, half height and the view and projection matrices. A reload proves the view
// came back from the database, not from memory.
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { appOriginHeaders } from '../test-harness/e2e/same-origin';
import { open3dTab } from './helpers/scene-3d';

type Xyz = [number, number, number];
type Cam = {
  projection: 'perspective' | 'ortho';
  position: Xyz;
  target: Xyz;
  up: Xyz;
  halfHeight: number;
  fov: number;
  view: number[];
  projectionMatrix: number[];
};
type Win = { __ezdraft3d?: { stats(): { frames: number }; camera(): Cam } };

const TOLERANCE = 1e-6;
const tid = (page: Page, id: string) => page.getByTestId(id);
const camera = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraft3d!.camera());

function expectSameCamera(a: Cam, b: Cam) {
  expect(a.projection).toBe(b.projection);
  for (const k of ['position', 'target', 'up'] as const)
    for (let i = 0; i < 3; i++)
      expect(Math.abs(a[k][i] - b[k][i]), `${k}[${i}]`).toBeLessThan(TOLERANCE);
  expect(Math.abs(a.halfHeight - b.halfHeight)).toBeLessThan(TOLERANCE);
  expect(Math.abs(a.fov - b.fov)).toBeLessThan(TOLERANCE);
  for (let i = 0; i < 16; i++) {
    expect(Math.abs(a.view[i]! - b.view[i]!), `view[${i}]`).toBeLessThan(TOLERANCE);
    expect(
      Math.abs(a.projectionMatrix[i]! - b.projectionMatrix[i]!),
      `projection[${i}]`,
    ).toBeLessThan(TOLERANCE);
  }
}

async function show3d(page: Page) {
  await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
    timeout: 30_000,
  });
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
    timeout: 30_000,
  });
  await open3dTab(page);
  await expect(tid(page, 'scene-3d-surface')).toBeVisible();
  await expect(tid(page, 'scene-3d-views')).not.toHaveAttribute('aria-busy', 'true');
}

async function saveView(page: Page, name: string) {
  await tid(page, 'scene-3d-save-view').click();
  const field = tid(page, 'scene-3d-save-view-name');
  await expect(field).toBeVisible();
  await field.fill(name);
  await tid(page, 'scene-3d-save-view-submit').click();
  await expect(tid(page, 'scene-3d-save-view-prompt')).toHaveCount(0);
}

const row = (page: Page, name: string) =>
  tid(page, 'scene-3d-views').getByRole('listitem').filter({ hasText: name });
// The row's own button (thumbnail, name, mode line), not its menu.
const go = (page: Page, name: string) =>
  row(page, name).locator('[data-testid^="scene-3d-view-go-"]');

test.describe('EZD-1006 saved views', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1006-1 a saved view restores the same camera, also after a reload', async ({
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
    await page.goto(`/projects/${projectId}`);
    await show3d(page);

    await expect(
      tid(page, 'scene-3d-views').getByRole('heading', { name: 'Saved views' }),
    ).toBeVisible();
    await expect(tid(page, 'scene-3d-views-empty')).toHaveText('No saved views yet');

    // Orbit, pan and zoom away from Home.
    const box = (await tid(page, 'scene-3d-surface').boundingBox())!;
    const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x + 140, mid.y - 90, { steps: 6 });
    await page.mouse.up();
    await page.mouse.move(mid.x + 40, mid.y + 30);
    await page.mouse.wheel(0, -300);
    await page.keyboard.down('Shift');
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x + 60, mid.y + 25, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    const orbit = await camera(page);
    expect(orbit.projection).toBe('perspective');

    await saveView(page, 'Family room, overview');
    const first = row(page, 'Family room, overview');
    await expect(first).toContainText('orbit · 50°');
    await expect(tid(page, 'scene-3d-views-count')).toHaveText('1');
    // The thumbnail: 320 px wide, taken from the frame.
    const thumb = first.locator('img');
    await expect(thumb).toBeVisible();
    await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(320);

    // An ortho cube view, zoomed.
    await tid(page, 'scene-3d-cube-front').click();
    await page.mouse.move(mid.x - 30, mid.y + 10);
    await page.mouse.wheel(0, -200);
    const ortho = await camera(page);
    expect(ortho.projection).toBe('ortho');
    await saveView(page, 'Kitchen wall, straight');
    await expect(row(page, 'Kitchen wall, straight')).toContainText('ortho');

    // Home, then each row: the same camera.
    await tid(page, 'scene-3d-home').click();
    await go(page, 'Family room, overview').click();
    expectSameCamera(await camera(page), orbit);
    await expect(first).toHaveAttribute('data-selected', 'true');
    await go(page, 'Kitchen wall, straight').click();
    expectSameCamera(await camera(page), ortho);

    // After a reload the views come from the database.
    await page.reload();
    await show3d(page);
    await expect(tid(page, 'scene-3d-views-count')).toHaveText('2');
    await go(page, 'Family room, overview').click();
    expectSameCamera(await camera(page), orbit);
    await go(page, 'Kitchen wall, straight').click();
    expectSameCamera(await camera(page), ortho);

    // Rename, overwrite with the camera now, delete.
    const kitchen = row(page, 'Kitchen wall, straight');
    await kitchen.getByRole('button', { name: 'Options for Kitchen wall, straight' }).click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    const input = tid(page, 'scene-3d-view-rename-input');
    await input.fill('Kitchen wall');
    await input.press('Enter');
    await expect(row(page, 'Kitchen wall')).toHaveCount(1);
    await expect(row(page, 'Kitchen wall, straight')).toHaveCount(0);

    await tid(page, 'scene-3d-home').click();
    const home = await camera(page);
    const renamed = row(page, 'Kitchen wall');
    await renamed.getByRole('button', { name: 'Options for Kitchen wall' }).click();
    // EZD-2087 (AC-EZD-2087-2): Update takes the camera at the press (Home, set at once), then a thumbnail of the
    // next drawn frame, then saves; the row reads "ortho" until the save answers. On GitHub run 48739810800 that save
    // was still out when the 5 s of the label check ran out. So the label is read once the save has answered.
    const saved = page.waitForResponse(
      (r) =>
        r.request().method() === 'PATCH' &&
        /\/camera-views\/[0-9a-f-]{36}$/.test(new URL(r.url()).pathname),
    );
    await page.getByRole('menuitem', { name: 'Update to current view' }).click();
    expect((await saved).status()).toBe(200);
    await expect(renamed).toContainText('orbit · 50°');
    await go(page, 'Family room, overview').click();
    await go(page, 'Kitchen wall').click();
    expectSameCamera(await camera(page), home);

    await renamed.getByRole('button', { name: 'Options for Kitchen wall' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Delete "Kitchen wall"?');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(row(page, 'Kitchen wall')).toHaveCount(0);
    await expect(tid(page, 'scene-3d-views-count')).toHaveText('1');
    await page.goto('about:blank');
  });

  test('without Edit model the views move the camera and Save view is hidden', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const owner = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, owner.membershipId, [
      'view_projects',
      'edit_model',
      'settings_system_status',
    ]);
    await signInAs(owner.email);
    const made = await page.request.post('/api/benchmark/project', { headers: appOriginHeaders() });
    const projectId = ((await made.json()) as { project: { id: string } }).project.id;
    const saved = await page.request.post(`/api/projects/${projectId}/camera-views`, {
      headers: appOriginHeaders(),
      data: {
        name: 'From the hall',
        camera: {
          mode: 'orbit',
          position: [-200.5, -300.25, 250.125],
          target: [100, 80, 40],
          up: [0, 0, 1],
          fov: 50,
          halfHeight: null,
          eyeHeight: null,
        },
        thumbnail: null,
      },
    });
    expect(saved.status()).toBe(201);

    const viewer = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, viewer.membershipId, ['view_projects', 'settings_system_status']);
    await signInAs(viewer.email);
    await page.goto(`/projects/${projectId}`);
    await show3d(page);
    await expect(tid(page, 'scene-3d-save-view')).toHaveCount(0);
    const hall = row(page, 'From the hall');
    await expect(hall.getByRole('button', { name: /Options for/ })).toHaveCount(0);
    await go(page, 'From the hall').click();
    const c = await camera(page);
    expect(c.position).toEqual([-200.5, -300.25, 250.125]);
    expect(c.target).toEqual([100, 80, 40]);
    await page.goto('about:blank');
  });
});
