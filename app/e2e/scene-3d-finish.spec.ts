// EZD-1007 (AC-EZD-1007-1 "A finish applied to a wall shows as its texture"; S07 Controls "Click object", "Right-click
// object (not in mockup) | Menu: Edit in plan, Apply finish, Hide.", "Apply finish (not in mockup) | Viewport, click a
// surface with Select | Inspector shows a Finish picker; choosing a catalog item applies it as a texture. | Edit model,
// plus the edit lock."; vault/build/assumptions/EZD-1007.md Settled rows). Desktop 1600 x 1000, untagged. Each test
// makes its own company with fixture S, one member and one paint item in the catalog; the item's picture is answered
// by a stub (CLAUDE.md rule 5). The model is a 144" x 120" box of four Existing walls (4.5" thick inside the box, 96"
// high) and no room, so no ceiling stands between the camera and the walls. The Home camera looks in from the
// front-left and above, so it sees the north wall's inside: that wall runs (0,120) to (144,120) walking east, so its
// right face, inside the box, is y = 115.5 and its left face, outside, y = 120. No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData, type Point } from '@ezdraft/geometry';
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Array<{ id: string; value: unknown }>): string[] };
  __ezdraft3d?: {
    stats(): { frames: number };
    finishShown(id: string, surface: 'left' | 'right' | 'floor' | 'ceiling'): boolean;
    ndcOf(p: [number, number, number]): [number, number];
  };
};

// A 1 x 1 PNG, the paint item's texture.
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const tid = (page: Page, id: string) => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

async function setUp(page: Page, signInAs: (email: string) => Promise<unknown>, permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, permissions as never);
  const [paint] = await harnessSql()<{ id: string }[]>`
    insert into public.catalog_item (tenant_id, category, name)
    values (${tenant}::uuid, 'paint', 'Agreeable Gray') returning id`;
  await signInAs(user.email);
  // The item's own read (the 3D finish and the inspector's name) answers with a picture.
  await page.route(`**/api/catalog/${paint!.id}`, (route) =>
    route.fulfill({
      status: 200,
      json: { item: { id: paint!.id, name: 'Agreeable Gray', height: null, textureUrl: PIXEL, thumbUrl: null } },
    }),
  );
  await page.goto(`/projects/${ids.P1}`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 30_000 });
  const north = await page.evaluate(
    ({ version, make }) => {
      const w = window as unknown as Win;
      const floor = w.__ezdraftEditor.objects().find((o) => o.type === 'floor');
      if (!floor) throw new Error('no floor');
      const changes = (make as { start: Point; end: Point; data: Record<string, unknown> }[]).map((m) => ({
        id: crypto.randomUUID(),
        value: { type: 'wall', schemaVersion: version, data: { ...m.data, level: floor.id } },
      }));
      w.__ezdraftEditor.edit(changes);
      return changes[0]!.id;
    },
    { version: CURRENT_SCHEMA_VERSION, make: box() },
  );
  return { paint: paint!.id, north };
}

// The four walls, clockwise; the first is the north wall. The level is put in the page.
function box() {
  const ring: Point[] = [
    { x: 0, y: 120 },
    { x: 144, y: 120 },
    { x: 144, y: 0 },
    { x: 0, y: 0 },
  ];
  return ring.map((start, i) => {
    const end = ring[(i + 1) % 4]!;
    const made = createWallData({ start, end, level: crypto.randomUUID(), thicknessSide: 'right', status: 'existing' });
    if (!made.ok) throw new Error('wall data');
    return { start, end, data: made.data as unknown as Record<string, unknown> };
  });
}

// Opens 3D and returns the page point of a model point on the 3D canvas.
async function open3d(page: Page) {
  await open3dTab(page);
  // EZD-3072: selections show only with finishes on.
  await tid(page, 'scene-3d-finishes').click();
  await expect(tid(page, 'scene-3d-finishes')).toHaveAttribute('aria-pressed', 'true');
}

async function pagePoint(page: Page, p: [number, number, number]) {
  const rect = await tid(page, 'scene-3d-surface').boundingBox();
  if (!rect) throw new Error('no 3D surface');
  const [x, y] = await page.evaluate((q) => (window as unknown as Win).__ezdraft3d!.ndcOf(q), p);
  return { x: rect.x + ((x + 1) / 2) * rect.width, y: rect.y + ((1 - y) / 2) * rect.height };
}

// A point on the north wall's inside (right) face, high on the wall so the walls in front are below the line of sight.
const NORTH_INSIDE: [number, number, number] = [72, 115.5, 80];

test.describe('EZD-1007 select and apply finish in 3D', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1007-1: a finish applied to a wall face shows as its texture', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    const { paint, north } = await setUp(page, signInAs, ['view_projects', 'edit_model']);
    await open3d(page);
    expect(await page.evaluate((id) => (window as unknown as Win).__ezdraft3d!.finishShown(id, 'right'), north)).toBe(
      false,
    );

    // Click object: the wall is selected, the inspector shows its panel and the Finish section for its right face.
    const at = await pagePoint(page, NORTH_INSIDE);
    await page.mouse.click(at.x, at.y);
    await expect(tid(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'wall');
    await expect(tid(page, 'scene-3d-finish')).toHaveAttribute('data-surface', 'right');
    await expect(tid(page, 'scene-3d-finish-name')).toHaveText('Pick a finish');
    await expect(tid(page, 'scene-3d-tag')).toBeVisible();

    // Apply finish: the picker on the paint group; the pick is stored on the wall's right face.
    await tid(page, 'scene-3d-finish-tile').click();
    await tid(page, 'catalog-category-paint').click();
    await page.getByTestId('catalog-item').filter({ hasText: 'Agreeable Gray' }).click();
    await expect(tid(page, 'scene-3d-finish-name')).toHaveText('Agreeable Gray');
    const stored = await page.evaluate(
      (id) => (window as unknown as Win).__ezdraftEditor.objects().find((o) => o.id === id)!.data,
      north,
    );
    expect((stored.attributes as { finishItemId: unknown }).finishItemId).toEqual({ left: null, right: paint });

    // AC-EZD-1007-1: the face shows as the item's texture.
    await expect
      .poll(() => page.evaluate((id) => (window as unknown as Win).__ezdraft3d!.finishShown(id, 'right'), north))
      .toBe(true);
    expect(await page.evaluate((id) => (window as unknown as Win).__ezdraft3d!.finishShown(id, 'left'), north)).toBe(
      false,
    );
    await expect(tid(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
    await page.goto('about:blank');
  });

  test('Right-click: Edit in plan, Apply finish, Hide; Hide is undone by Show hidden in Layers', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await setUp(page, signInAs, ['view_projects', 'edit_model']);
    await open3d(page);
    const at = await pagePoint(page, NORTH_INSIDE);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    const menu = tid(page, 'scene-3d-menu');
    await expect(menu.getByRole('menuitem')).toHaveText(['Edit in plan', 'Apply finish', 'Hide']);

    // Apply finish opens the inspector's Finish picker.
    await tid(page, 'scene-3d-menu-apply-finish').click();
    await expect(menu).toBeHidden();
    // EZD-2144: the picker is a part loaded on first use; under a loaded gate that takes longer than the default 5 s.
    await expect(tid(page, 'catalog-picker')).toBeVisible({ timeout: 30_000 });

    await page.mouse.click(at.x, at.y, { button: 'right' });
    await tid(page, 'scene-3d-menu-hide').click();
    await expect(tid(page, 'scene-3d-show-hidden')).toHaveText('Show hidden (1)');
    await tid(page, 'scene-3d-show-hidden').click();
    await expect(tid(page, 'scene-3d-show-hidden')).toBeHidden();

    // Edit in plan: Plan with the wall selected.
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await tid(page, 'scene-3d-menu-edit-in-plan').click();
    await expect(tab(page, 'Plan')).toHaveAttribute('aria-current', 'page');
    await expect(tid(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'wall');
    await page.goto('about:blank');
  });

  // EZD-1012's rail (04 Tool rail: Select, Measure): S07 "click a surface with Select", so with Measure the click
  // places a measure point and picks nothing; back on Select it picks.
  test('with Measure on, a click does not pick; with Select it does', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    await setUp(page, signInAs, ['view_projects', 'edit_model']);
    await open3d(page);
    const measure = page.locator('[data-shell-region="rail"] [data-rail-tool="measure"]');
    await measure.click();
    await expect(measure).toHaveAttribute('aria-pressed', 'true');
    const at = await pagePoint(page, NORTH_INSIDE);
    await page.mouse.click(at.x, at.y);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect(tid(page, 'scene-3d-tag')).toHaveCount(0);
    await expect(tid(page, 'scene-3d-finish')).toHaveCount(0);
    await expect(tid(page, 'scene-3d-menu')).toBeHidden();

    await measure.click();
    await expect(measure).toHaveAttribute('aria-pressed', 'false');
    await page.mouse.click(at.x, at.y);
    await expect(tid(page, 'scene-3d-finish')).toHaveAttribute('data-surface', 'right');
    await page.goto('about:blank');
  });

  // Settled "Object details and canvas tag": the 3D pick follows the editor's selection, so after the selection is
  // dropped in Plan (Escape) the 3D screen shows no Finish section and no tag for the old pick.
  test('a pick dropped in Plan (Escape) is gone on the way back to 3D', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    await setUp(page, signInAs, ['view_projects', 'edit_model']);
    await open3d(page);
    const at = await pagePoint(page, NORTH_INSIDE);
    await page.mouse.click(at.x, at.y);
    await expect(tid(page, 'scene-3d-finish')).toHaveAttribute('data-surface', 'right');
    await expect(tid(page, 'scene-3d-tag')).toBeVisible();

    await tab(page, 'Plan').click();
    await expect(tid(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'wall');
    await page.keyboard.press('Escape');
    await expect(tid(page, 'inspector')).not.toHaveAttribute('data-inspector-kind', 'wall');
    await tab(page, '3D').click();
    await expect(tab(page, '3D')).toHaveAttribute('aria-current', 'page');
    await expect(tid(page, 'scene-3d-tag')).toHaveCount(0);
    await expect(tid(page, 'scene-3d-finish')).toHaveCount(0);
    await page.goto('about:blank');
  });
});
