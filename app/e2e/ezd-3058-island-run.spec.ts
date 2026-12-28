// EZD-3058 (2.5D build spec "Input and editing > Placement behavior": "Base cabinets clicked in open floor start or
// join an island run"; AC-EZD-3058-1, -2, -3). Desktop. Each test makes its own company (never tenant 1) with fixture
// S, its Generic catalog line seeded, and its own member; the project gets one 120" wall from (120, 96) to (0, 96),
// its stored line the inside face, the room to the south. Expected values from the acceptance criteria: B24 clicked
// 60" off that face (open floor, past its 24" depth) is one island run with baseHeight 34 1/2" and one box centred on
// the click, one undo step; a second B24 5" past the run's east end joins it flush; W3030 there changes nothing.
// Helpers are copies of ezd-3057-cabinet-tool.spec.ts. No import.meta or __dirname (L-017).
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

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
}
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
const boxes = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Window2).__ezdraftEditor
      .objects()
      .filter((o) => o.type === 'cabinet_box'),
  );

// Seeds the one wall; returns its id.
async function seedWall(page: Page): Promise<string> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((x) => x.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const made = createWallData({
    start: { x: 120, y: 96 },
    end: { x: 0, y: 96 },
    level,
    thicknessSide: 'right',
  });
  if (!made.ok) throw new Error('wall data');
  const wallId = crypto.randomUUID();
  const done = await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    [
      {
        id: wallId,
        value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data },
      },
    ],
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

const runs = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Window2).__ezdraftEditor
      .objects()
      .filter((o) => o.type === 'cabinet_run'),
  );

test.describe('EZD-3058 island runs from the Cabinet tool', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3058-1, -2, -3 B24 in open floor starts an island run, a second joins it, W3030 adds nothing', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedWall(page);
    await saved(page);

    await page.keyboard.press('c');
    const picker = id(page, 'cabinet-picker');
    await expect(picker).toBeVisible();
    const row = (code: string) =>
      picker.locator(`[data-testid="cabinet-picker-row"][data-code="${code}"]`);

    // AC-1: B24 60" off the wall's face, at x = 60.
    await row('B24').click();
    await clickAt(page, 60, 36);
    await expect.poll(async () => (await runs(page)).length).toBe(1);
    const [run] = await runs(page);
    const [box] = await boxes(page);
    expect(run!.data).toMatchObject({
      geometry: { hostWallId: null, start: { x: 48, y: 24 }, axis: { x: 1, y: 0 } },
      attributes: { kind: 'island', baseHeight: 34.5, base: [box!.id] },
    });
    expect(box!.data).toMatchObject({
      geometry: {
        host: { kind: 'run', runId: run!.id },
        offset: 0,
        position: { x: 60, y: 36 },
        rotation: 0,
      },
    });

    // AC-2: a second B24 5" past the east end (x 72) joins flush.
    await clickAt(page, 77, 36);
    await expect.poll(async () => (await boxes(page)).length).toBe(2);
    expect(await runs(page)).toHaveLength(1);
    const second = (await boxes(page)).find((b) => b.id !== box!.id)!;
    expect(second.data).toMatchObject({ geometry: { host: { runId: run!.id }, offset: 24 } });

    // AC-3: W3030 in open floor changes nothing.
    await row('W3030').click();
    await clickAt(page, 60, 0);
    await expect(page.getByText('Click within a cabinet depth of a wall').first()).toBeVisible();
    expect(await boxes(page)).toHaveLength(2);

    // AC-1: each click is one undo step.
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await boxes(page)).length).toBe(1);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await runs(page)).length).toBe(0);
    expect(await boxes(page)).toHaveLength(0);
  });
});
