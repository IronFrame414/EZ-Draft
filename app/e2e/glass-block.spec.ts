// EZD-652 (AC-EZD-652-4; phase-57 EZD-652 "Glass block as a wall layer material in the wall inspector's layers ... under
// Code: unit type ... and unit thickness"; vault/build/assumptions/EZD-652.md). Desktop, untagged. The test makes its
// own company with fixture S and its own member; helpers are copies of garage-door.spec.ts and inspector.spec.ts. The
// drawing list's grid hatch is checked by packages/geometry/src/drawing/glass-block-drawing.test.ts; here a wall is
// made glass block in its layer rows, given its unit in the Code section, and reloaded. No import.meta or __dirname
// (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData, type Point } from '@ezdraft/geometry';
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
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: { handle: { setView(v: View): void; modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
};

async function fixtureS() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
  return { ids, user };
}

const id = (page: Page, testId: string) => page.getByTestId(testId);

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}

// Model (0, 0) at region px (128, 600); 2 px per inch.
async function view(page: Page) {
  await page.evaluate(() =>
    (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -64, y: 300, ppi: 2 }),
  );
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen({ x: 0, y: 0 })),
    )
    .toEqual({ x: 128, y: 600 });
}

async function clickAt(page: Page, x: number, y: number) {
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x, y },
  );
  await page.mouse.click(box.x + s.x, box.y + s.y);
}

// One 12 ft wall (0, 0) to (144, 0), thick to its right (below the line); returns its id.
async function addWall(page: Page): Promise<string> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const made = createWallData({ start: { x: 0, y: 0 }, end: { x: 144, y: 0 }, level, thicknessSide: 'right' });
  if (!made.ok) throw new Error('wall data');
  const wallId = crypto.randomUUID();
  const change = { id: wallId, value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data } };
  await page.evaluate((c) => (window as unknown as Window2).__ezdraftEditor.edit(c), [change]);
  return wallId;
}

const wallOf = async (page: Page, wallId: string) => {
  const all = await page.evaluate(() => (window as unknown as Window2).__ezdraftEditor.objects());
  const w = all.find((o) => o.id === wallId);
  if (!w) throw new Error('no wall');
  return (w.data as { attributes: Record<string, unknown> & { layers: { material: string }[] } }).attributes;
};
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

test.describe('EZD-652 glass block walls', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-652-4: a wall made glass block in its layer rows takes its unit and survives reload', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    const wallId = await addWall(page);
    await view(page);

    await clickAt(page, 72, -2);
    await expect(id(page, 'inspector')).toHaveAttribute('data-inspector-kind', 'wall');
    // A framed wall shows no glass block fields.
    await expect(id(page, 'glass-block-code')).toHaveCount(0);

    // Its stud layer becomes Glass block.
    const studAt = (await wallOf(page, wallId)).layers.findIndex((l) => l.material === 'stud');
    await id(page, 'inspector-edit-layers').click();
    await id(page, `inspector-layer-${studAt}-material`).selectOption('glass_block');
    await expect.poll(async () => (await wallOf(page, wallId)).layers[studAt]!.material).toBe('glass_block');

    // Its Code section: Unit type and Unit thickness, stored together once both are given.
    await expect(id(page, 'glass-block-code')).toContainText('Unit thickness');
    await id(page, 'glass-block-unit-type').selectOption('standard');
    await id(page, 'glass-block-unit-thickness').fill('3 7/8');
    await id(page, 'glass-block-unit-thickness').press('Enter');
    await expect
      .poll(async () => (await wallOf(page, wallId)).glassBlockUnit)
      .toEqual({ unitType: 'standard', thickness: 3.875 });

    await saved(page);
    await page.reload();
    await openReady(page, ids.P1);
    const again = await wallOf(page, wallId);
    expect(again.layers[studAt]!.material).toBe('glass_block');
    expect(again.glassBlockUnit).toEqual({ unitType: 'standard', thickness: 3.875 });

    await view(page);
    await clickAt(page, 72, -2);
    await expect(id(page, 'glass-block-unit-type')).toHaveValue('standard');
    await expect(id(page, 'glass-block-unit-thickness')).toHaveValue('3 7/8"');
  });
});
