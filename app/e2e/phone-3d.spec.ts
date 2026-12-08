// EZD-1013 (AC-EZD-1013-1 "Phone shows saved views in the bottom sheet"; S07 Layout "Phone: full-screen viewport with
// view cube, Measure button and saved views in a bottom sheet; no inspector"; board S17c; vault/build/assumptions/
// EZD-1013.md Settled "Where the phone opens the viewer", "Saved views bottom sheet"). Tagged @phone (390 x 844). The
// benchmark project (EZD-237) in its own company, with one saved view made through the camera-views route, opened on
// the phone editor route: the Q-0056 notice, View in 3D, the full-screen viewer, its sheet.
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
import { en } from '../src/server/messages/catalogs/en';

const T = en as unknown as Record<string, string>;
const tid = (page: Page, id: string) => page.getByTestId(id);

test.describe('EZD-1013 phone 3D viewer', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1013-1 phone shows saved views in the bottom sheet', { tag: ['@phone'] }, async ({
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
    const saved = await page.request.post(`/api/projects/${projectId}/camera-views`, {
      headers: appOriginHeaders(),
      data: {
        name: 'Kitchen, from the door',
        camera: {
          mode: 'orbit',
          position: [400, -300, 250],
          target: [120, 90, 40],
          up: [0, 0, 1],
          fov: 50,
          halfHeight: null,
          eyeHeight: null,
        },
        thumbnail: null,
      },
    });
    expect(saved.status()).toBe(201);
    const viewId = ((await saved.json()) as { view: { id: string } }).view.id;

    await page.goto(`/projects/${projectId}`);
    // The Q-0056 notice stays; once the project is open it has View in 3D.
    await expect(page.locator('[data-phone-notice]')).toHaveText(T['field.device.editor_on_phone']);
    const open = tid(page, 'phone-view-3d');
    await expect(open).toHaveText(T['field.device.view_3d'], { timeout: 30_000 });
    await open.click();

    // Full screen: the viewport with the view cube and Home (no Fit), Orbit and Measure, the S17c touch hints.
    const viewer = tid(page, 'phone-3d');
    await expect(viewer).toBeVisible();
    expect(await viewer.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
    await expect(tid(page, 'phone-3d-canvas')).toBeVisible({ timeout: 30_000 });
    await expect(tid(page, 'scene-3d-surface')).toBeVisible();
    await expect(tid(page, 'scene-3d-cube')).toBeVisible();
    await expect(tid(page, 'scene-3d-home')).toBeVisible();
    await expect(tid(page, 'scene-3d-fit')).toHaveCount(0);
    await expect(tid(page, 'phone-3d-hints')).toHaveText(
      [T['field.phone3d.hint_orbit'], T['field.phone3d.hint_pan'], T['field.phone3d.hint_pinch']].join(''),
    );
    // No inspector (S07 D8) and no desktop rail.
    await expect(page.locator('[data-shell-region]')).toHaveCount(0);

    // Measure turns on and off.
    const measure = tid(page, 'phone-3d-measure');
    await expect(measure).toHaveAttribute('aria-pressed', 'false');
    await measure.click();
    await expect(measure).toHaveAttribute('aria-pressed', 'true');
    await tid(page, 'phone-3d-orbit').click();
    await expect(measure).toHaveAttribute('aria-pressed', 'false');

    // The bottom sheet: the saved view's row with its name and mode, read only.
    const handle = tid(page, 'phone-3d-sheet-handle');
    await expect(handle).toHaveText(new RegExp(T['field.phone3d.saved_views']));
    await expect(handle).toHaveAttribute('aria-expanded', 'false');
    await handle.click();
    await expect(handle).toHaveAttribute('aria-expanded', 'true');
    const go = tid(page, `scene-3d-view-go-${viewId}`);
    await expect(go).toBeVisible();
    await expect(go).toContainText('Kitchen, from the door');
    await expect(go).toContainText('orbit · 50°');
    await expect(tid(page, `scene-3d-view-menu-${viewId}`)).toHaveCount(0);
    const goBox = (await go.boundingBox())!;
    expect(goBox.height).toBeGreaterThanOrEqual(44);

    // A tap moves the camera to the view (the row is selected) and closes the sheet.
    await go.click();
    await expect(handle).toHaveAttribute('aria-expanded', 'false');
    await handle.click();
    await expect(tid(page, `scene-3d-view-go-${viewId}`)).toHaveAttribute('aria-pressed', 'true');

    // The way back shows the notice again.
    await tid(page, 'phone-3d-back').click();
    await expect(viewer).toHaveCount(0);
    await expect(tid(page, 'phone-view-3d')).toBeVisible();
  });
});
