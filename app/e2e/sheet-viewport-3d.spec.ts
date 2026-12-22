// EZD-3095 (spec additions 2026-12-19-model-2-5d-build-spec.md "Export": "A 3D line drawing can be placed on a sheet as
// true vector lines with hidden lines removed"; AC-EZD-3095-2, -4). Desktop 1600 x 1000, untagged. Fixture S (P1 starts
// with "Floor 1") in its own company with a member who may edit the model. One 120 in wall is added through the editor
// test hook and one saved 3D view looking at it is made through the camera-views route. On A2.0, Add 3D line drawing
// is reached and pressed with the keyboard, the saved view picker takes the focus, and Enter places the drawing: the
// hidden-line worker's lines are drawn on the sheet.
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import type { Locator, Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';
import { appOriginHeaders } from '../test-harness/e2e/same-origin';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = { __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] } };

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
// From the west, looking east at the wall's middle, up up.
const CAMERA = {
  mode: 'orbit',
  position: [-400, 60, 48],
  target: [0, 60, 48],
  up: [0, 0, 1],
  fov: 50,
  halfHeight: null,
  eyeHeight: null,
};

test.describe('EZD-3095 3D line drawing on a sheet', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3095-4 Add 3D line drawing has a keyboard path; Enter places the drawing on A2.0', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
    await signInAs(user.email);
    await page.goto(`/projects/${ids.P1}`);
    await expectEditorReady(page);
    await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');

    const objects = await page.evaluate(() => (window as unknown as Window2).__ezdraftEditor.objects());
    const level = objects.find((o) => o.type === 'floor')!.id;
    const made = createWallData({
      start: { x: 0, y: 0 },
      end: { x: 0, y: 120 },
      level,
      thicknessSide: 'right',
      status: 'existing',
    });
    if (!made.ok) throw new Error('wall data');
    const wall = { id: crypto.randomUUID(), value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data } };
    await page.evaluate((c) => (window as unknown as Window2).__ezdraftEditor.edit(c), [wall]);
    await expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

    const saved = await page.request.post(`/api/projects/${ids.P1}/camera-views`, {
      headers: appOriginHeaders(),
      data: { name: 'West wall', camera: CAMERA, thumbnail: null },
    });
    expect(saved.status()).toBe(201);
    const viewId = ((await saved.json()) as { view: { id: string } }).view.id;

    await tab(page, 'Sheets').click();
    await id(page, 'sheet-row-A2.0').click();
    await expect(id(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'A2.0');

    // Tab from Add viewport reaches Add 3D line drawing, a button named by its text.
    const add3d = page.getByRole('button', { name: 'Add 3D line drawing', exact: true });
    await id(page, 'sheet-viewport-add').focus();
    await page.keyboard.press('Tab');
    await expect(add3d).toBeFocused();
    await page.keyboard.press('Enter');
    const picker = page.getByRole('combobox', { name: 'Saved view' });
    await expect(picker).toBeFocused();
    await expect(picker).toHaveValue(viewId);
    // Escape closes the form; Enter on the button opens it again, and Enter on the picker places the drawing.
    await page.keyboard.press('Escape');
    await expect(id(page, 'sheet-place-3d-form')).toHaveCount(0);
    await add3d.focus();
    await page.keyboard.press('Enter');
    await expect(picker).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(id(page, 'sheet-place-3d-form')).toHaveCount(0);
    await expect(id(page, 'sheet-viewport-1-saved-view')).toHaveValue(viewId);
    const drawing = page.locator('[data-testid="sheet-3d-drawing"][data-viewport-index="1"]');
    await expect.poll(async () => drawing.locator('line').count(), { timeout: 30_000 }).toBeGreaterThan(0);
  });
});
