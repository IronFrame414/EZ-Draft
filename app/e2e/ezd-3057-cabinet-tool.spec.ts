// EZD-3057 (2.5D build spec "Input and editing > Placement behavior" Cabinet; "Tools by view" Plan; AC-EZD-3057-1,
// -3, -4). Desktop. Each test makes its own company (never tenant 1) with fixture S, its Generic catalog line seeded,
// and its own member; the project gets one 120" wall, the north wall of a room below it: from (120, 96) to (0, 96),
// thickness to its right (north), so its stored line is the inside face. Expected values from the acceptance
// criteria: B24 clicked 10" off the face at 60" from the wall's start is one box at offset 48 (60 - 24 / 2), group
// base, one undo step; a click farther off than its 24" depth changes nothing. Helpers are copies of
// ezd-2155-cabinet-start.spec.ts. No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import type { Locator, Page } from '@playwright/test';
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const EDITOR = ['view_projects', 'edit_model'];

async function fixtureS() {
  const tenant = await createTenant();
  await harnessSql()`select private.seed_catalog_generic_line(${tenant}::uuid)`;
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, EDITOR as never);
  return { tenant, ids, user };
}

type Obj = { id: string; type: string; data: Record<string, unknown> };
type View = { x: number; y: number; ppi: number };
type Window2 = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
  __ezdraftPlan: {
    handle: {
      setView(v: View): void;
      modelToScreen(p: { x: number; y: number }): { x: number; y: number };
    };
  };
};

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const tool = (page: Page, which: string) => page.locator(`[data-rail-tool="${which}"]`);

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
const boxes = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Window2).__ezdraftEditor.objects().filter((o) => o.type === 'cabinet_box'),
  );

// Seeds the one wall; returns its id.
async function seedWall(page: Page): Promise<string> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor.objects().find((x) => x.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const made = createWallData({ start: { x: 120, y: 96 }, end: { x: 0, y: 96 }, level, thicknessSide: 'right' });
  if (!made.ok) throw new Error('wall data');
  const wallId = crypto.randomUUID();
  const done = await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    [{ id: wallId, value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data } }],
  );
  expect(done.length).toBeGreaterThan(0);
  return wallId;
}

// The page point of a model point (view as ezd-2155-cabinet-start.spec.ts: 8/3 px per inch).
async function planPoint(page: Page, x: number, y: number) {
  await page.evaluate(() =>
    (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -150, y: 144, ppi: 8 / 3 }),
  );
  const region = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!region) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x, y },
  );
  return { x: region.x + s.x, y: region.y + s.y };
}

async function clickAt(page: Page, x: number, y: number) {
  const at = await planPoint(page, x, y);
  await page.mouse.click(at.x, at.y);
}

test.describe('EZD-3057 Cabinet tool on the Plan', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3057-1, -3, -4 C, pick B24 from the catalog, click near the wall; undo; too far; Esc', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    const wallId = await seedWall(page);
    await saved(page);

    // AC-4: a labeled button on the Plan rail, run from the C key. It is in the rail's end group, so at this height it
    // is under More tools (vault/build/assumptions/EZD-3057.md).
    await tool(page, 'more-tools').click();
    const button = page.locator('[data-rail-more] [data-rail-tool="cabinet"]');
    await expect(button).toContainText('Cabinet');
    await expect(button.locator('kbd')).toHaveText('C');
    await page.keyboard.press('Escape');
    await expect(button).toHaveCount(0);
    await page.keyboard.press('c');
    // The pressed tool under More tools shows on the More tools button.
    await expect(tool(page, 'more-tools')).toHaveAttribute('aria-pressed', 'true');
    // The picker lists the seeded codes.
    const picker = id(page, 'cabinet-picker');
    await expect(picker).toBeVisible();
    for (const code of ['B24', 'DB24', 'SB36', 'W3030', 'T2484'])
      await expect(picker.locator(`[data-testid="cabinet-picker-row"][data-code="${code}"]`)).toHaveCount(1);

    // AC-1: B24, then a click 10" off the face at 60" from the wall's start (x = 60).
    const b24 = picker.locator('[data-testid="cabinet-picker-row"][data-code="B24"]');
    await b24.click();
    await expect(b24).toHaveAttribute('aria-pressed', 'true');
    await clickAt(page, 60, 86);
    await expect.poll(async () => (await boxes(page)).length).toBe(1);
    const [box] = await boxes(page);
    expect(box!.data).toMatchObject({
      geometry: { host: { kind: 'wall', wallId, side: 'left' }, offset: 48 },
      attributes: { code: 'B24', group: 'base' },
    });
    // AC-3: 36" off the face (deeper than W3030's 12") changes nothing. EZD-3058: a base cabinet there starts an
    // island run, so the wall cabinet shows the rule.
    await picker.locator('[data-testid="cabinet-picker-row"][data-code="W3030"]').click();
    await clickAt(page, 60, 60);
    await expect(page.getByText('Click within a cabinet depth of a wall').first()).toBeVisible();
    expect(await boxes(page)).toHaveLength(1);

    // AC-4: Esc leaves the tool.
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(tool(page, 'more-tools')).toHaveAttribute('aria-pressed', 'false');

    // One undo step removes the cabinet.
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await boxes(page)).length).toBe(0);
  });
});
