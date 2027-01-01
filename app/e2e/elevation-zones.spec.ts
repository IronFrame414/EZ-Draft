// EZD-3132 (AC-EZD-3132-1 to -4; 2.5D build spec "Selections and materials > Wall zones"; ticket spec_ref): the Zones
// tool on a wall elevation in the browser. Desktop 1600 x 1000, untagged. Each test makes its own company with fixture S
// and its own member; the sample kitchen's walls and room are seeded through the `__ezdraftEditor` test hook, numbered
// as e2e/elevation-view.spec.ts numbers them, and saved before the page opens with `?view=elevation`.
// Expected values: the AC rows and the fixture (packages/geometry/src/fixtures/sample-kitchen.ts): wall 2, the east
// wall, runs (145 1/2, 0) to (145 1/2, 169 1/2), 96" high, with no openings, so a band from a to b inches is
// 169 1/2 x (b - a) / 144 SF: 0-36 is 42.4, 36-96 is 70.6, 36-48 is 14.1 and 48-96 is 56.5.
// No import.meta or __dirname (L-017).
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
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

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Change = { id: string; value: { type: string; schemaVersion: number; data: unknown } };
type Win = { __ezdraftEditor: { objects(): Obj[]; edit(changes: Change[]): string[] } };
type Band = { id: string; top: number | null; selectionId: string | null };

const id = (page: Page, testId: string) => page.getByTestId(testId);
const slow = { timeout: 30_000 };
const W = 145.5;
const D = 169.5;
const EAST_LINE = JSON.stringify({ start: { x: W, y: 0 }, end: { x: W, y: D } });
type Line = { start: { x: number; y: number }; end: { x: number; y: number } };
const NUMBER_OF: [Line, number][] = [
  [{ start: { x: 0, y: D }, end: { x: W, y: D } }, 1],
  [{ start: { x: W, y: 0 }, end: { x: W, y: D } }, 2],
  [{ start: { x: 90, y: 0 }, end: { x: W, y: 0 } }, 3],
  [{ start: { x: 0, y: 0 }, end: { x: 90, y: 0 } }, 4],
  [{ start: { x: 0, y: 0 }, end: { x: 0, y: D } }, 5],
];

async function fixtureS() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
  return { tenant, ids, user };
}

async function openReady(page: Page, projectId: string, query = '') {
  await page.goto(`/projects/${projectId}${query}`);
  await expectEditorReady(page);
}

// The sample kitchen's five walls and its room on the project's floor, numbered, in one edit; returns the east wall's
// id once saved. `bands` go on both faces of the east wall.
async function seedKitchen(page: Page, bands: Band[] = []): Promise<string> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Win).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const changes: Change[] = [];
  const want: Record<string, number> = {};
  let east = '';
  for (const o of sampleKitchenModel()) {
    if (o.type !== 'wall' && o.type !== 'room') continue;
    const data: Record<string, unknown> = { ...(o.data as Record<string, unknown>), level };
    const objectId = crypto.randomUUID();
    if (o.type === 'wall') {
      const g = data.geometry as Line;
      const line = JSON.stringify({ start: g.start, end: g.end });
      const n = NUMBER_OF.find(([l]) => JSON.stringify(l) === line)![1];
      const faces = line === EAST_LINE && bands.length > 0 ? { faces: { left: bands, right: bands } } : {};
      data.attributes = { ...(data.attributes as object), number: n, ...faces };
      want[objectId] = n;
      if (line === EAST_LINE) east = objectId;
    }
    changes.push({ id: objectId, value: { type: o.type, schemaVersion: o.schema_version, data } });
  }
  await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit(c), changes);
  await expect
    .poll(
      () =>
        page.evaluate((w) => {
          const objects = (window as unknown as Win).__ezdraftEditor.objects();
          return Object.entries(w).every(([wallId, n]) => {
            const o = objects.find((x) => x.id.toLowerCase() === wallId.toLowerCase());
            return (o?.data.attributes as { number?: unknown } | undefined)?.number === n;
          });
        }, want),
      slow,
    )
    .toBe(true);
  return east;
}

// The stored tops of the shown face's bands (null for the last).
const storedTops = (page: Page, wallId: string, side: string) =>
  page.evaluate(
    ([w, s]) => {
      const o = (window as unknown as Win).__ezdraftEditor.objects().find((x) => x.id.toLowerCase() === w!.toLowerCase());
      const faces = (o?.data.attributes as { faces?: Record<string, Band[]> } | undefined)?.faces;
      return (faces?.[s!] ?? []).map((b) => b.top);
    },
    [wallId, side] as const,
  );

const pagePoint = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([ex, ey]) => {
      const g = document.querySelector('[data-testid="elevation-drawing"] > g') as SVGGElement;
      const p = new DOMPoint(ex, ey).matrixTransform(g.getScreenCTM()!);
      return { x: p.x, y: p.y };
    },
    [x, y] as const,
  );

const labels = (page: Page) => id(page, 'elevation-zone-label');

test.describe('EZD-3132 Zone editor on a wall elevation', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3132-1, -2, -3, -4: add at 36" and 48" by keyboard and button, drag the 36" line to 47", undo, arrows, Delete, and a zone opens its Material slot', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    const east = await seedKitchen(page);
    await openReady(page, ids.P1, '?view=elevation');
    await id(page, 'elevation-face').nth(1).click();
    await expect(id(page, 'elevation-title')).toHaveText('Wall 2 · Kitchen', slow);
    const side = (await id(page, 'elevation-drawing').getAttribute('data-side'))!;
    await expect(id(page, 'elevation-zones')).toHaveCount(0);

    // The Zones tool from the rail; its card has the labeled Add band.
    const zonesTool = page.locator('[data-rail-tool="elevation-zones"]');
    await zonesTool.click();
    await expect(zonesTool).toHaveAttribute('aria-pressed', 'true');
    const height = page.getByLabel('Band top');
    await expect(height).toBeVisible();

    // AC-1: 3' typed and Enter (the keyboard path), then 4' 0" and the Add band button.
    await height.fill(`3'`);
    await height.press('Enter');
    await expect(id(page, 'elevation-band-line')).toHaveCount(1, slow);
    await expect(labels(page)).toHaveText(['Neutral · 42.4 SF', 'Neutral · 70.6 SF']);
    await height.fill(`4' 0"`);
    await page.getByRole('button', { name: 'Add band' }).click();
    await expect(id(page, 'elevation-band-line')).toHaveCount(2);
    await expect(labels(page)).toHaveText(['Neutral · 42.4 SF', 'Neutral · 14.1 SF', 'Neutral · 56.5 SF']);
    expect(await storedTops(page, east, side)).toEqual([36, 48, null]);
    // Each add is one undo step.
    await page.locator('body').press('ControlOrMeta+z');
    await expect.poll(() => storedTops(page, east, side), slow).toEqual([36, null]);
    await height.fill('48');
    await height.press('Enter');
    await expect.poll(() => storedTops(page, east, side), slow).toEqual([36, 48, null]);

    // AC-3: a typed height that is not feet and inches, or not under the wall top, is refused with a message.
    await height.fill('tall');
    await height.press('Enter');
    await expect(id(page, 'elevation-zones-error')).toHaveText(`Enter a height in feet and inches, like 3' 6".`);
    await height.fill(`8' 6"`);
    await height.press('Enter');
    await expect(id(page, 'elevation-zones-error')).toHaveText('Enter a height between the floor and the top of the wall.');
    expect(await storedTops(page, east, side)).toEqual([36, 48, null]);

    // AC-2: the 36" line dragged up past the 48" line stops at 47"; the model changes once, at the release.
    const line36 = page.locator('[data-testid="elevation-band-line"][data-top="36"]');
    const from = await pagePoint(page, 80, 36);
    const to = await pagePoint(page, 80, 70.3);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 10 });
    await expect(page.locator('[data-testid="elevation-band-line"][data-top="47"]')).toHaveCount(1);
    expect(await storedTops(page, east, side)).toEqual([36, 48, null]);
    await page.mouse.up();
    await expect.poll(() => storedTops(page, east, side), slow).toEqual([47, 48, null]);
    // The whole drag is one undo step.
    await page.locator('body').press('ControlOrMeta+z');
    await expect.poll(() => storedTops(page, east, side), slow).toEqual([36, 48, null]);
    await expect(line36).toHaveCount(1);

    // AC-4: the chosen line takes ArrowUp (1") and Delete, and each row has its labeled buttons.
    await page.getByRole('button', { name: `Line at 3' 0"`, exact: true }).click();
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => storedTops(page, east, side), slow).toEqual([37, 48, null]);
    await page.getByRole('button', { name: `Move the line at 3' 1" down 1"` }).click();
    await expect.poll(() => storedTops(page, east, side), slow).toEqual([36, 48, null]);
    await expect(page.getByRole('button', { name: `Move the line at 3' 0" up 1"` })).toBeVisible();
    await expect(page.getByRole('button', { name: `Delete the line at 4' 0"` })).toBeVisible();
    // AC-3: Delete removes the 36" line; the lower zone runs from the floor to 48".
    await page.getByRole('button', { name: `Line at 3' 0"`, exact: true }).click();
    await page.keyboard.press('Delete');
    await expect.poll(() => storedTops(page, east, side), slow).toEqual([48, null]);
    await expect(labels(page)).toHaveText(['Neutral · 56.5 SF', 'Neutral · 56.5 SF']);
    const lower = page.locator('[data-testid="elevation-zone"][data-kind="band"]').first();
    await expect(lower).toHaveAttribute('data-bottom', '0');
    await expect(lower).toHaveAttribute('data-top', '48');
    // Undo brings it back; the button deletes it again.
    await page.locator('body').press('ControlOrMeta+z');
    await expect.poll(() => storedTops(page, east, side), slow).toEqual([36, 48, null]);
    await page.getByRole('button', { name: `Delete the line at 3' 0"` }).click();
    await expect.poll(() => storedTops(page, east, side), slow).toEqual([48, null]);

    // Selecting a zone opens the Material section at that zone's slot.
    const bandIds = await page.evaluate(
      ([w, s]) => {
        const o = (window as unknown as Win).__ezdraftEditor.objects().find((x) => x.id.toLowerCase() === w!.toLowerCase());
        return ((o?.data.attributes as { faces: Record<string, Band[]> }).faces[s!] ?? []).map((b) => b.id);
      },
      [east, side] as const,
    );
    const upper = await pagePoint(page, 60, 80);
    await page.mouse.click(upper.x, upper.y);
    const slot = page.locator(`[data-testid="inspector-material-slot"][data-slot="faces.${side}.${bandIds[1]}"]`);
    await expect(slot).toHaveAttribute('data-focused', 'true', slow);
    await expect(id(page, 'inspector-material')).toHaveAttribute('open', '');
  });

  test('AC-EZD-3132-4: a member without Edit model sees the zones and no Zones tool', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    const { tenant, ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page, [
      { id: crypto.randomUUID(), top: 36, selectionId: null },
      { id: crypto.randomUUID(), top: null, selectionId: null },
    ]);
    await setPermissions(tenant, user.membershipId, ['view_projects'] as never);
    await openReady(page, ids.P1, '?view=elevation');
    await id(page, 'elevation-face').nth(1).click();
    await expect(id(page, 'elevation-title')).toHaveText('Wall 2 · Kitchen', slow);
    await expect(page.locator('[data-testid="elevation-band-line"][data-top="36"]')).toHaveCount(1, slow);
    await expect(labels(page)).toHaveText(['Neutral · 42.4 SF', 'Neutral · 70.6 SF']);
    await expect(page.locator('[data-rail-tool="elevation-zones"]')).toHaveCount(0);
    await expect(id(page, 'elevation-zones-tool')).toHaveCount(0);
    await expect(id(page, 'elevation-band-handle')).toHaveCount(0);
  });
});
