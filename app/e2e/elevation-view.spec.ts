// EZD-3043 (AC-EZD-3043-2 to -5; 2.5D build spec "Generated views > Elevations": "One per wall face, viewed from inside
// the room. A wall picker and previous and next buttons switch walls"). Desktop 1600 x 1000, untagged. Each test makes
// its own company with fixture S and its own member. The sample kitchen's walls and room
// (packages/geometry/src/fixtures/sample-kitchen.ts: 145 1/2" x 169 1/2" inside, walls 96" high) are seeded on the
// project's floor through the `__ezdraftEditor` test hook, numbered north 1, east 2, south 3, the south wall's demo part
// 4, west 5 (vault/build/assumptions/EZD-3043.md), and saved before the page opens with `?view=elevation`.
// Expected values: the AC rows and the fixture. Budget: scripts/perf/budgets.mjs download.editor (500,000, as B11).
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
  signedInJsContents,
  signedInJsSize,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Change = { id: string; value: { type: string; schemaVersion: number; data: unknown } };
type Win = {
  __ezdraftEditor: { objects(): Obj[]; edit(changes: Change[]): string[] };
};

const id = (page: Page, testId: string) => page.getByTestId(testId);
const slow = { timeout: 30_000 };
const W = 145.5;
const D = 169.5;
type Line = { start: { x: number; y: number }; end: { x: number; y: number } };
const NUMBER_OF: [Line, number][] = [
  [{ start: { x: 0, y: D }, end: { x: W, y: D } }, 1],
  [{ start: { x: W, y: 0 }, end: { x: W, y: D } }, 2],
  [{ start: { x: 90, y: 0 }, end: { x: W, y: 0 } }, 3],
  [{ start: { x: 0, y: 0 }, end: { x: 90, y: 0 } }, 4],
  [{ start: { x: 0, y: 0 }, end: { x: 0, y: D } }, 5],
];
const LABELS = [
  'Wall 1 · Kitchen',
  'Wall 2 · Kitchen',
  'Wall 3 · Kitchen',
  'Wall 4 · Kitchen',
  'Wall 5 · Kitchen',
];

async function fixtureS() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
  return { ids, user };
}

async function openReady(page: Page, projectId: string, query = '') {
  await page.goto(`/projects/${projectId}${query}`);
  await expectEditorReady(page);
}

// The sample kitchen's five walls and its room on the project's floor, numbered, in one edit; returns once saved.
// EZD-3046: with `devices`, its devices too (wall hosts pointed at the new wall ids). EZD-3044: always its openings.
async function seedKitchen(page: Page, devices = false): Promise<void> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Win).__ezdraftEditor
      .objects()
      .find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const changes: Change[] = [];
  const want: Record<string, number> = {};
  const model = sampleKitchenModel();
  const newId = new Map(model.map((o) => [o.id, crypto.randomUUID()]));
  for (const o of model) {
    if (devices && o.type === 'device') {
      const data: Record<string, unknown> = { ...(o.data as Record<string, unknown>), level };
      const g = data.geometry as { host?: { kind: string; wallId?: string } };
      const host =
        g.host?.wallId === undefined ? g.host : { ...g.host, wallId: newId.get(g.host.wallId)! };
      data.geometry = { ...g, host };
      changes.push({
        id: newId.get(o.id)!,
        value: { type: o.type, schemaVersion: o.schema_version, data },
      });
      continue;
    }
    // EZD-3044: its door and window too (each opening's host pointed at the new wall id).
    if (o.type === 'opening') {
      const data: Record<string, unknown> = { ...(o.data as Record<string, unknown>), level };
      const g = data.geometry as { hostWallId: string };
      data.geometry = { ...g, hostWallId: newId.get(g.hostWallId)! };
      changes.push({
        id: newId.get(o.id)!,
        value: { type: o.type, schemaVersion: o.schema_version, data },
      });
      continue;
    }
    if (o.type !== 'wall' && o.type !== 'room') continue;
    const data: Record<string, unknown> = { ...(o.data as Record<string, unknown>), level };
    const objectId = newId.get(o.id)!;
    if (o.type === 'wall') {
      const g = data.geometry as Line;
      const n = NUMBER_OF.find(
        ([l]) => JSON.stringify(l) === JSON.stringify({ start: g.start, end: g.end }),
      )![1];
      data.attributes = { ...(data.attributes as object), number: n };
      want[objectId] = n;
    }
    changes.push({ id: objectId, value: { type: o.type, schemaVersion: o.schema_version, data } });
  }
  await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit(c), changes);
  // EZD-2220: wait for the save's answer (the server's numbers in the open model) before the page is opened again.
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
}

const outlineSize = async (page: Page) => {
  const outline = id(page, 'elevation-outline');
  return [await outline.getAttribute('data-width'), await outline.getAttribute('data-height')];
};

test.describe('EZD-3043 Elevation screen', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3043-2, AC-EZD-3043-3: ?view=elevation shows five faces, the north wall 145 1/2" x 96"; Next, Previous and the picker switch faces by mouse and keyboard', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page);
    await openReady(page, ids.P1, '?view=elevation');

    // AC-2: the picker's five entries, and the first face drawn as wide as the north wall's inside length, 96" high.
    const faces = id(page, 'elevation-face');
    await expect(faces).toHaveText(LABELS, slow);
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[0]!);
    expect(await outlineSize(page)).toEqual(['145.5', '96']);
    await expect(faces.nth(0)).toHaveAttribute('aria-current', 'true');
    // EZD-3044 AC-1: the north wall's 36" window from 44" to 86", centred at x 108, and the floor line.
    const win = id(page, 'elevation-opening');
    await expect(win).toHaveCount(1);
    expect(
      await Promise.all(
        ['data-kind', 'data-x0', 'data-x1', 'data-y0', 'data-y1'].map((a) => win.getAttribute(a)),
      ),
    ).toEqual(['window', '90', '126', '44', '86']);
    await expect(id(page, 'elevation-floor')).toHaveCount(1);

    // AC-EZD-3043-3: real buttons with their labels.
    await expect(page.getByRole('button', { name: 'Previous' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next' })).toBeVisible();
    for (const label of LABELS)
      await expect(page.getByRole('button', { name: label })).toBeVisible();

    // Next steps on and wraps from the last to the first.
    const next = id(page, 'elevation-next');
    const previous = id(page, 'elevation-previous');
    await next.click();
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[1]!);
    expect(await outlineSize(page)).toEqual(['169.5', '96']);
    await next.click();
    await next.click();
    await next.click();
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[4]!);
    await next.click();
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[0]!);
    // Previous does the reverse: from the first it wraps to the last.
    await previous.click();
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[4]!);
    await previous.click();
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[3]!);

    // Choosing a face in the picker shows it.
    await faces.nth(2).click();
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[2]!);
    await expect(faces.nth(2)).toHaveAttribute('aria-current', 'true');

    // By keyboard: Enter on Next, Space on Previous, Enter on a picker entry reached with Tab.
    await next.focus();
    await page.keyboard.press('Enter');
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[3]!);
    await previous.focus();
    await page.keyboard.press('Space');
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[2]!);
    await faces.nth(0).focus();
    await page.keyboard.press('Tab');
    await expect(faces.nth(1)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[1]!);
  });

  test('AC-EZD-3046-2: wall 5 draws its switch at 48 and receptacle at 16 at the same x, 79 3/4", under Electrical', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page, true);
    await openReady(page, ids.P1, '?view=elevation');
    await id(page, 'elevation-face').nth(4).click();
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[4]!, slow);
    // The west wall (fixtures/sample-kitchen.ts): a switch at 48" and a receptacle at 16", both 79 3/4" from its south
    // inside end, a second receptacle at 37 3/4", 16"; its viewer is not mirrored.
    const devices = id(page, 'elevation-device');
    await expect(devices).toHaveCount(3);
    const at = await devices.evaluateAll((els) =>
      els.map((e) => [e.getAttribute('data-x'), e.getAttribute('data-y')]),
    );
    // Model order follows the saved ids, so compare as a set.
    expect(at.map((p) => p.join(',')).sort()).toEqual(['37.75,16', '79.75,16', '79.75,48']);
    await expect(
      page.locator(
        '[data-testid="elevation-layer"][data-layer="electrical"] [data-testid="elevation-device"]',
      ),
    ).toHaveCount(3);
    // The drawn symbols are visible on the canvas.
    await expect(devices.first()).toBeVisible();
  });

  test('AC-EZD-3043-5: a project with no walls shows the empty state and no error', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openReady(page, ids.P1, '?view=elevation');
    await expect(id(page, 'elevation-empty')).toHaveText(
      'No elevations yet. Draw walls around a room on the Plan to see them here.',
      slow,
    );
    await expect(id(page, 'elevation-face')).toHaveCount(0);
    await expect(id(page, 'elevation-outline')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('AC-EZD-3043-4: the Elevation screen is not in the editor first load, and the route stays within 500,000 compressed bytes', async ({
    page,
    browser,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    const state = await page.context().storageState();
    const url = `/projects/${ids.P1}`;
    const contents = await signedInJsContents(browser, state, url, 'editor');
    expect('error' in contents).toBe(false);
    expect('value' in contents ? contents.value : -1).toBe(0);
    const modules = Object.keys(
      (contents.details as { modules?: Record<string, number> }).modules ?? {},
    );
    // The measure saw the editor's own code, so an absence below is not an empty list.
    expect(modules).toContain('app:editor/ProjectEditor.tsx');
    expect(modules).toContain('app:editor/features/elevation.tsx');
    expect(
      modules.filter(
        (m) =>
          m.startsWith('app:lazy/elevation-view/') ||
          m.includes('elevation-view.messages') ||
          m.includes('elevations/faces'),
      ),
    ).toEqual([]);
    const size = await signedInJsSize(browser, state, url);
    expect('error' in size).toBe(false);
    expect('value' in size ? size.value : Infinity).toBeLessThanOrEqual(500_000);
  });
});
