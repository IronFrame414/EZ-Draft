// EZD-3043 (AC-EZD-3043-2 to -5; 2.5D build spec "Generated views > Elevations": "One per wall face, viewed from inside
// the room. A wall picker and previous and next buttons switch walls"). Desktop 1600 x 1000, untagged. Each test makes
// its own company with fixture S and its own member. The sample kitchen's walls and room
// (packages/geometry/src/fixtures/sample-kitchen.ts: 145 1/2" x 169 1/2" inside, walls 96" high) are seeded on the
// project's floor through the `__ezdraftEditor` test hook, numbered north 1, east 2, south 3, the south wall's demo part
// 4, west 5 (vault/build/assumptions/EZD-3043.md), and saved before the page opens with `?view=elevation`.
// Expected values: the AC rows and the fixture. Budget: scripts/perf/budgets.mjs download.editor (500,000, as B11).
// No import.meta or __dirname (L-017).
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  harnessSql,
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

// EZD-3052: `catalog` seeds the company's Generic catalog line (the standard cabinet configurations, EZD-3031).
async function fixtureS(catalog = false) {
  const tenant = await createTenant();
  if (catalog) await harnessSql()`select private.seed_catalog_generic_line(${tenant}::uuid)`;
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
// EZD-3053: with `island`, the island run and its three base boxes (run and box ids remapped together).
async function seedKitchen(page: Page, devices = false, island = false): Promise<void> {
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
    const islandBox =
      o.type === 'cabinet_box' &&
      (o.data as { geometry?: { host?: { kind: string } } }).geometry?.host?.kind === 'run';
    const islandRun =
      o.type === 'cabinet_run' &&
      (o.data as { attributes: { kind?: string } }).attributes.kind === 'island';
    if (island && (islandBox || islandRun)) {
      const data: Record<string, unknown> = { ...(o.data as Record<string, unknown>), level };
      if (islandRun) {
        const a = data.attributes as { base: string[] };
        data.attributes = { ...a, base: a.base.map((m) => newId.get(m)!) };
      } else {
        const g = data.geometry as { host: { kind: string; runId: string } };
        data.geometry = { ...g, host: { ...g.host, runId: newId.get(g.host.runId)! } };
      }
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

  // EZD-3048 (AC-EZD-3048-1, -2, -4): the panel's Walls rows and Layers rows. Names: the spec's Layers table; the
  // west wall's two receptacles and switch: fixtures/sample-kitchen.ts.
  test('AC-EZD-3048-1, AC-EZD-3048-2, AC-EZD-3048-4: the third wall row shows its face; Electrical off hides the devices here and is off in the Plan panel; rows are focusable buttons', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page, true);
    await openReady(page, ids.P1, '?view=elevation');

    // AC-1: five wall rows and ten layer rows; the third wall row shows its face, marked current in the one list.
    const faces = id(page, 'elevation-face');
    await expect(faces).toHaveText(LABELS, slow);
    const rows = id(page, 'elevation-layer-row');
    await expect(rows).toHaveText([
      'Walls',
      'Demo',
      'Doors and windows',
      'Base cabinets',
      'Wall cabinets',
      'Tall cabinets',
      'Electrical',
      'Lighting',
      'Plumbing',
      'Dimensions',
    ]);
    await faces.nth(2).click();
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[2]!);
    await expect(faces.nth(2)).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('[data-testid="elevation-face"][aria-current="true"]')).toHaveCount(
      1,
    );
    // Next from the third steps the same list.
    await id(page, 'elevation-next').click();
    await expect(faces.nth(3)).toHaveAttribute('aria-current', 'true');

    // AC-2: on wall 5, Electrical off hides its two receptacles and its switch.
    await faces.nth(4).click();
    await expect(id(page, 'elevation-device')).toHaveCount(3, slow);
    // EZD-3049: the rail's Electrical tool has the same name, so the row is found in the Layers section.
    const electrical = id(page, 'elevation-layers').getByRole('button', { name: 'Electrical', exact: true });
    await expect(electrical).toHaveAttribute('aria-pressed', 'true');
    await electrical.click();
    await expect(electrical).toHaveAttribute('aria-pressed', 'false');
    await expect(id(page, 'elevation-device')).toHaveCount(0);
    // The outline and floor line stay.
    await expect(id(page, 'elevation-outline')).toHaveCount(1);
    await expect(id(page, 'elevation-floor')).toHaveCount(1);

    // AC-4: every row is a button reached by Tab, with a visible focus ring.
    await faces.nth(4).focus();
    await page.keyboard.press('Tab');
    await expect(rows.nth(0)).toBeFocused();
    const ring = await rows
      .nth(0)
      .evaluate((el) => [getComputedStyle(el).outlineStyle, getComputedStyle(el).outlineWidth]);
    expect(ring).toEqual(['solid', '2px']);
    await page.keyboard.press('Tab');
    await expect(rows.nth(1)).toBeFocused();
    // Space presses a focused row: Demo off, then on again.
    await page.keyboard.press('Space');
    await expect(rows.nth(1)).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Enter');
    await expect(rows.nth(1)).toHaveAttribute('aria-pressed', 'true');

    // AC-2: the Plan's panel shows Electrical off (the session's one layer store).
    await page
      .getByRole('navigation', { name: 'Views' })
      .getByRole('button', { name: 'Plan', exact: true })
      .click();
    await expect(page.getByTestId('model-layer-eye-electrical')).toHaveAttribute(
      'data-on',
      'false',
      slow,
    );
    await expect(page.getByTestId('model-layer-eye-lighting')).toHaveAttribute('data-on', 'true');
  });

  // AC-EZD-3048-4, phone: a phone width shows the phone screen, never the panel beside the canvas
  // (vault/build/assumptions/EZD-3048.md: the editor frame is not drawn under PHONE_LAYOUT_QUERY, Q-0908).
  test('AC-EZD-3048-4: at a phone width the Elevation panel is not beside the canvas', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/projects/${ids.P1}?view=elevation`);
    await expect(id(page, 'phone-notice-links')).toBeVisible(slow);
    await expect(id(page, 'elevation-panel')).toBeHidden();
    await expect(page.locator('[data-shell-region="left-panel"]')).toBeHidden();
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
  // EZD-3049 (AC-EZD-3049-2, -4; behavior test 5; "Placement behavior": the click's offset and the default height, not
  // the click's height): E turns the Electrical tool on, a click on the west wall's elevation at 100" along and 60" up
  // places a duplex receptacle at 16" to centre on that wall, which shows at once in the elevation and in the model the
  // Plan draws; Esc leaves the tool. The west wall's room face is not mirrored, so the offset is the elevation x; a
  // page point gives a fraction of an inch, so the offset is read to half an inch.
  test('AC-EZD-3049-2: E, then a click on wall 5 at 60" up, places a duplex receptacle at 16" at the click\'s offset; Esc leaves the tool', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page);
    await openReady(page, ids.P1, '?view=elevation');
    await id(page, 'elevation-face').nth(4).click();
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[4]!, slow);
    const electrical = page.locator('[data-rail-tool="elevation-electrical"]');
    await expect(electrical).toHaveAttribute('aria-pressed', 'false', slow);
    await page.locator('body').press('e');
    await expect(electrical).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'elevation-electrical-kind')).toHaveValue('receptacle_duplex');
    await expect(id(page, 'elevation-device')).toHaveCount(0);
    // The page point of elevation (100, 60), through the drawing's own transform.
    const at = await page.evaluate(() => {
      const g = document.querySelector('[data-testid="elevation-drawing"] > g') as SVGGElement;
      const p = new DOMPoint(100, 60).matrixTransform(g.getScreenCTM()!);
      return { x: p.x, y: p.y };
    });
    await page.mouse.click(at.x, at.y);
    const device = id(page, 'elevation-device');
    await expect(device).toHaveCount(1, slow);
    await expect(device).toHaveAttribute('data-y', '16');
    expect(Math.abs(Number(await device.getAttribute('data-x')) - 100)).toBeLessThanOrEqual(0.5);
    const placed = await page.evaluate(() =>
      (window as unknown as Win).__ezdraftEditor.objects().filter((o) => o.type === 'device'),
    );
    expect(placed).toHaveLength(1);
    const host = (placed[0]!.data.geometry as { host: { kind: string; offset: number; height: number } }).host;
    expect(host.kind).toBe('wall');
    expect(host.height).toBe(16);
    expect(Math.abs(host.offset - 100)).toBeLessThanOrEqual(0.5);
    expect(placed[0]!.data.attributes).toMatchObject({ kind: 'receptacle_duplex' });
    await page.keyboard.press('Escape');
    await expect(electrical).toHaveAttribute('aria-pressed', 'false');
    await expect(id(page, 'elevation-electrical')).toHaveCount(0);
  });
  // EZD-3050 (AC-EZD-3050-1, -4; "Placement behavior": the click's offset and the type's default height): L turns the
  // Wall lights tool on in the Elevation view, and a click on the west wall's elevation at 100" along and 30" up places
  // a wall sconce at 66" to centre (the spec's mounting table) at the click's offset, read to half an inch.
  test('AC-EZD-3050-1, AC-EZD-3050-4: L, then a click on wall 5 at 30" up, places a wall sconce at 66" at the click\'s offset', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page);
    await openReady(page, ids.P1, '?view=elevation');
    await id(page, 'elevation-face').nth(4).click();
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[4]!, slow);
    const lights = page.locator('[data-rail-tool="elevation-wall-lights"]');
    await expect(lights).toHaveAttribute('aria-pressed', 'false', slow);
    await expect(page.locator('[data-rail-tool="elevation-plumbing"]')).toBeVisible();
    await page.locator('body').press('l');
    await expect(lights).toHaveAttribute('aria-pressed', 'true');
    await expect(id(page, 'elevation-wall-lights')).toBeVisible();
    const at = await page.evaluate(() => {
      const g = document.querySelector('[data-testid="elevation-drawing"] > g') as SVGGElement;
      const p = new DOMPoint(100, 30).matrixTransform(g.getScreenCTM()!);
      return { x: p.x, y: p.y };
    });
    await page.mouse.click(at.x, at.y);
    await expect(id(page, 'elevation-device')).toHaveCount(1, slow);
    await expect(id(page, 'elevation-device')).toHaveAttribute('data-y', '66');
    const placed = await page.evaluate(() =>
      (window as unknown as Win).__ezdraftEditor.objects().filter((o) => o.type === 'device'),
    );
    expect(placed).toHaveLength(1);
    const host = (placed[0]!.data.geometry as { host: { kind: string; offset: number; height: number } }).host;
    expect(host.kind).toBe('wall');
    expect(host.height).toBe(66);
    expect(Math.abs(host.offset - 100)).toBeLessThanOrEqual(0.5);
    expect(placed[0]!.data.attributes).toMatchObject({ kind: 'wall_sconce' });
  });
  // EZD-3052 (AC-EZD-3052-1, -2, -4; "Placement behavior" Cabinet: pick from the catalog, then add to that wall's run):
  // C turns the Cabinet tool on; its card lists the company's standard configurations (EZD-3031's seed). B24 clicked
  // high on wall 5 (no cabinets, not mirrored) at 60" is centred there, offset 48, and drawn 0 to 34 1/2" whatever the
  // click's height; a dashed preview shows it first. W1830 clicked low hangs 54" to 84". Ctrl/Cmd+Z takes the last
  // one back. A page point gives a fraction of an inch, so offsets are read to half an inch.
  test('AC-EZD-3052-1, AC-EZD-3052-2, AC-EZD-3052-4: C, pick B24, click wall 5 at 60" high up: offset 48, 0 to 34 1/2"; W1830 clicked low hangs 54" to 84"; undo', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS(true);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page);
    await openReady(page, ids.P1, '?view=elevation');
    await id(page, 'elevation-face').nth(4).click();
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[4]!, slow);
    const cabinet = page.locator('[data-rail-tool="elevation-cabinet"]');
    await expect(cabinet).toHaveAttribute('aria-pressed', 'false', slow);
    await page.locator('body').press('c');
    await expect(cabinet).toHaveAttribute('aria-pressed', 'true');
    const choice = id(page, 'elevation-cabinet-choice');
    await expect(choice).toBeVisible(slow);
    const valueOf = (code: string) => choice.locator(`option[data-code="${code}"]`).getAttribute('value');
    await choice.selectOption((await valueOf('B24'))!);
    await expect(id(page, 'elevation-cabinet')).toHaveCount(0);
    const pagePoint = (x: number, y: number) =>
      page.evaluate(
        ([ex, ey]) => {
          const g = document.querySelector('[data-testid="elevation-drawing"] > g') as SVGGElement;
          const p = new DOMPoint(ex, ey).matrixTransform(g.getScreenCTM()!);
          return { x: p.x, y: p.y };
        },
        [x, y] as const,
      );
    const high = await pagePoint(60, 80);
    await page.mouse.move(high.x, high.y);
    const preview = id(page, 'elevation-cabinet-preview');
    await expect(preview).toHaveAttribute('data-bottom', '0');
    await expect(preview).toHaveAttribute('data-top', '34.5');
    expect(Math.abs(Number(await preview.getAttribute('data-x0')) - 48)).toBeLessThanOrEqual(0.5);
    await page.mouse.click(high.x, high.y);
    const drawn = id(page, 'elevation-cabinet');
    await expect(drawn).toHaveCount(1, slow);
    await expect(drawn).toHaveAttribute('data-code', 'B24');
    await expect(drawn).toHaveAttribute('data-y0', '0');
    await expect(drawn).toHaveAttribute('data-y1', '34.5');
    const boxes = () =>
      page.evaluate(() =>
        (window as unknown as Win).__ezdraftEditor
          .objects()
          .filter(
            (o) =>
              o.type === 'cabinet_box' &&
              (o.data.geometry as { host?: { kind: string } } | undefined)?.host?.kind === 'wall',
          ),
      );
    await expect.poll(async () => (await boxes()).length).toBe(1);
    const b24 = (await boxes())[0]!;
    const g = b24.data.geometry as { host: { kind: string; side: string }; offset: number };
    expect(g.host.kind).toBe('wall');
    expect(Math.abs(g.offset - 48)).toBeLessThanOrEqual(0.5);
    // W1830 clicked 10" up still hangs from the 84" wall-cabinet top.
    await choice.selectOption((await valueOf('W1830'))!);
    const low = await pagePoint(120, 10);
    await page.mouse.click(low.x, low.y);
    const upper = page.locator('[data-testid="elevation-cabinet"][data-code="W1830"]');
    await expect(upper).toHaveCount(1, slow);
    await expect(upper).toHaveAttribute('data-y0', '54');
    await expect(upper).toHaveAttribute('data-y1', '84');
    // One undo step per cabinet.
    await page.keyboard.press('ControlOrMeta+z');
    await expect(upper).toHaveCount(0, slow);
    await expect(drawn).toHaveCount(1);
  });
  // EZD-3051 (AC-EZD-3051-1, -3, -4; "Editing": "Clicking selects; the inspector shows editable fields", "Dragging
  // moves ... devices on the wall face", "Delete removes, Esc cancels"): with Select on, a click on a receptacle placed
  // on wall 5 selects it and the inspector shows its fields; a drag 20" along and 30" up stores the offset and height
  // in whole inches (the height 16 + 30 = 46); Esc during a second drag puts it back; Delete removes it. The exact AC
  // numbers are in src/lazy/elevation-view/elevation-select.test.tsx; a page point gives a fraction of an inch, so the
  // offset here is read to one inch.
  test('AC-EZD-3051-1, AC-EZD-3051-3, AC-EZD-3051-4: click selects a device into the inspector, a drag moves it in 1" steps, Esc puts it back, Delete removes it', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page);
    await openReady(page, ids.P1, '?view=elevation');
    await id(page, 'elevation-face').nth(4).click();
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[4]!, slow);
    const electrical = page.locator('[data-rail-tool="elevation-electrical"]');
    await expect(electrical).toHaveAttribute('aria-pressed', 'false', slow);
    const pagePoint = (x: number, y: number) =>
      page.evaluate(
        ([ex, ey]) => {
          const g = document.querySelector('[data-testid="elevation-drawing"] > g') as SVGGElement;
          const p = new DOMPoint(ex, ey).matrixTransform(g.getScreenCTM()!);
          return { x: p.x, y: p.y };
        },
        [x, y] as const,
      );
    const hostOfDevice = async () => {
      const placed = await page.evaluate(() =>
        (window as unknown as Win).__ezdraftEditor.objects().filter((o) => o.type === 'device'),
      );
      return placed.map((o) => ({
        host: (o.data.geometry as { host: { offset: number; height: number } }).host,
        kind: (o.data.attributes as { kind: string }).kind,
      }));
    };
    await page.locator('body').press('e');
    await expect(electrical).toHaveAttribute('aria-pressed', 'true');
    const place = await pagePoint(100, 60);
    await page.mouse.click(place.x, place.y);
    const device = id(page, 'elevation-device');
    await expect(device).toHaveCount(1, slow);
    // V back to Select.
    await page.locator('body').press('v');
    await expect(electrical).toHaveAttribute('aria-pressed', 'false');
    const start = (await hostOfDevice())[0]!.host;
    expect(start.height).toBe(16);
    // A click on empty wall clears the selection; a click on the device selects it and the inspector shows its fields.
    const empty = await pagePoint(40, 70);
    await page.mouse.click(empty.x, empty.y);
    await expect(device).not.toHaveAttribute('data-selected', 'true');
    // The inspector is beside the drawing before anything is selected, so a click does not move the drawing.
    await expect(page.locator('[data-shell-region="inspector"]')).toBeVisible();
    const at = await pagePoint(start.offset, 16);
    await page.mouse.click(at.x, at.y);
    await expect(device).toHaveAttribute('data-selected', 'true', slow);
    await expect(id(page, 'device-heightToCenter')).toHaveValue('16"', slow);
    // A drag 20" along and 30" up.
    const to = await pagePoint(start.offset + 20, 46);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await expect(id(page, 'elevation-drawing')).toHaveAttribute('data-dragging', 'true');
    await expect(device).toHaveAttribute('data-y', '46');
    // The model changes only at the release.
    expect((await hostOfDevice())[0]!.host).toMatchObject({ offset: start.offset, height: 16 });
    await page.mouse.up();
    await expect.poll(async () => (await hostOfDevice())[0]!.host.height, slow).toBe(46);
    const moved = (await hostOfDevice())[0]!;
    expect(Number.isInteger(moved.host.offset)).toBe(true);
    expect(Math.abs(moved.host.offset - (start.offset + 20))).toBeLessThanOrEqual(1);
    expect(moved.kind).toBe('receptacle_duplex');
    await expect(id(page, 'device-heightToCenter')).toHaveValue('46"', slow);
    // Esc during a drag puts the device back and leaves the model unchanged.
    const from = await pagePoint(moved.host.offset, 46);
    const away = await pagePoint(moved.host.offset - 30, 20);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(away.x, away.y, { steps: 8 });
    await expect(id(page, 'elevation-drawing')).toHaveAttribute('data-dragging', 'true');
    await page.keyboard.press('Escape');
    await expect(id(page, 'elevation-drawing')).not.toHaveAttribute('data-dragging', 'true');
    await page.mouse.up();
    await expect(device).toHaveAttribute('data-y', '46');
    expect((await hostOfDevice())[0]!.host).toMatchObject({ offset: moved.host.offset, height: 46 });
    // Delete removes the selected device.
    await page.keyboard.press('Delete');
    await expect(device).toHaveCount(0, slow);
    expect(await hostOfDevice()).toEqual([]);
  });

  test('AC-EZD-3053-4: the picker lists the five wall faces then the island\'s four sides, and Next steps through all nine', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page, false, true);
    await openReady(page, ids.P1, '?view=elevation');

    const SIDES = ['Island · Front', 'Island · Back', 'Island · Left end', 'Island · Right end'];
    const NINE = [...LABELS, ...SIDES];
    await expect(page.locator('[data-testid="elevation-face"], [data-testid="elevation-run-side"]')).toHaveText(
      NINE,
      slow,
    );
    await expect(id(page, 'elevation-title')).toHaveText(NINE[0]!);
    const next = id(page, 'elevation-next');
    for (let i = 1; i <= 9; i++) {
      await next.click();
      await expect(id(page, 'elevation-title')).toHaveText(NINE[i % 9]!);
    }
    // The island front: 72" wide, three boxes to 34 1/2" and the counter to 36".
    await id(page, 'elevation-run-side').nth(0).click();
    await expect(id(page, 'elevation-title')).toHaveText(SIDES[0]!);
    await expect(id(page, 'elevation-drawing')).toHaveAttribute('data-width', '72');
    const boxes = id(page, 'elevation-cabinet');
    await expect(boxes).toHaveCount(3, slow);
    for (let i = 0; i < 3; i++) await expect(boxes.nth(i)).toHaveAttribute('data-y1', '34.5');
    await expect(id(page, 'elevation-counter')).toHaveAttribute('data-y1', '36');
    // An end is 24" wide.
    await id(page, 'elevation-run-side').nth(3).click();
    await expect(id(page, 'elevation-drawing')).toHaveAttribute('data-width', '24');
  });

  // EZD-3054 (decision "Spec Q9"; AC-EZD-3054-1, -2): on the island's front, E and a click at 36" along and 25" up
  // place a duplex receptacle hosted on the run's front at offset 36 (the island has no overhang, so the elevation x
  // is the offset from the viewer's left end of the cabinets) and 16" to centre, drawn there at once; read to half an
  // inch, as a page point gives a fraction.
  test('AC-EZD-3054-1, AC-EZD-3054-2: E, then a click on the island front at x 36, places a duplex on that run side at 16"', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page, false, true);
    await openReady(page, ids.P1, '?view=elevation');
    await id(page, 'elevation-run-side').nth(0).click();
    await expect(id(page, 'elevation-title')).toHaveText('Island · Front', slow);
    await page.locator('body').press('e');
    await expect(id(page, 'elevation-drawing')).toHaveAttribute('data-placing', 'true', slow);
    const at = await page.evaluate(() => {
      const g = document.querySelector('[data-testid="elevation-drawing"] > g') as SVGGElement;
      const p = new DOMPoint(36, 25).matrixTransform(g.getScreenCTM()!);
      return { x: p.x, y: p.y };
    });
    await page.mouse.click(at.x, at.y);
    const device = id(page, 'elevation-device');
    await expect(device).toHaveCount(1, slow);
    await expect(device).toHaveAttribute('data-y', '16');
    expect(Math.abs(Number(await device.getAttribute('data-x')) - 36)).toBeLessThanOrEqual(0.5);
    const placed = await page.evaluate(() =>
      (window as unknown as Win).__ezdraftEditor.objects().filter((o) => o.type === 'device'),
    );
    expect(placed).toHaveLength(1);
    const host = (placed[0]!.data.geometry as { host: { kind: string; side: string; offset: number; height: number } })
      .host;
    expect(host).toMatchObject({ kind: 'run_side', side: 'front', height: 16 });
    expect(Math.abs(host.offset - 36)).toBeLessThanOrEqual(0.5);
    expect(placed[0]!.data.attributes).toMatchObject({ kind: 'receptacle_duplex' });
    // The back shows none.
    await id(page, 'elevation-run-side').nth(1).click();
    await expect(id(page, 'elevation-title')).toHaveText('Island · Back');
    await expect(id(page, 'elevation-device')).toHaveCount(0);
  });

  // EZD-3056 (AC-EZD-3056-1 to -4; 2.5D build spec "UI requirements > Behavior": "Touch: tap to select, drag to move,
  // pinch to zoom"; "Accessibility": "every tool and toggle is a real button with a label and a visible focus ring;
  // text contrast at least 4.5:1; every action has a keyboard path"). Wall 5 (the west wall, not mirrored, 169 1/2"
  // inside, no cabinets) takes a duplex receptacle at its default 16". The exact 1" steps on a mirrored face and the
  // zoom box's numbers are in src/lazy/elevation-view/elevation-touch-keys.test.ts.
  const drawingPoint = (page: Page, x: number, y: number) =>
    page.evaluate(
      ([ex, ey]) => {
        const g = document.querySelector('[data-testid="elevation-drawing"] > g') as SVGGElement;
        const p = new DOMPoint(ex, ey).matrixTransform(g.getScreenCTM()!);
        return { x: p.x, y: p.y };
      },
      [x, y] as const,
    );
  // The elevation point (inches) under screen point (x, y).
  const underScreen = (page: Page, x: number, y: number) =>
    page.evaluate(
      ([sx, sy]) => {
        const g = document.querySelector('[data-testid="elevation-drawing"] > g') as SVGGElement;
        const p = new DOMPoint(sx, sy).matrixTransform(g.getScreenCTM()!.inverse());
        return { x: p.x, y: p.y };
      },
      [x, y] as const,
    );
  const devicesNow = (page: Page) =>
    page
      .evaluate(() =>
        (window as unknown as Win).__ezdraftEditor.objects().filter((o) => o.type === 'device'),
      )
      .then((placed) =>
        placed.map((o) => ({
          host: (o.data.geometry as { host: { offset: number; height: number } }).host,
          kind: (o.data.attributes as { kind: string }).kind,
        })),
      );
  // Wall 5 with one duplex receptacle placed by the Electrical tool at x 100, then Select again; returns its host.
  // Previous from wall 1 wraps to wall 5 (under a touch screen the left panel starts folded).
  async function wall5WithReceptacle(page: Page) {
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[0]!, slow);
    await id(page, 'elevation-previous').click();
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[4]!, slow);
    const electrical = page.locator('[data-rail-tool="elevation-electrical"]');
    await page.locator('body').press('e');
    await expect(electrical).toHaveAttribute('aria-pressed', 'true', slow);
    const place = await drawingPoint(page, 100, 60);
    await page.mouse.click(place.x, place.y);
    await expect(id(page, 'elevation-device')).toHaveCount(1, slow);
    await page.locator('body').press('v');
    await expect(electrical).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(async () => (await devicesNow(page)).length, slow).toBe(1);
    return (await devicesNow(page))[0]!.host;
  }

  test.describe('EZD-3056 touch', () => {
    test.use({ hasTouch: true });

    test('AC-EZD-3056-1: a tap selects a device, a touch drag stores whole inches as one undo step, a pinch zooms about its centre and one finger on empty wall pans', async ({
      page,
      signInAs,
    }) => {
      test.setTimeout(120_000);
      const { ids, user } = await fixtureS();
      await signInAs(user.email);
      await openReady(page, ids.P1);
      await seedKitchen(page);
      await openReady(page, ids.P1, '?view=elevation');
      const start = await wall5WithReceptacle(page);
      expect(start.height).toBe(16);
      const device = id(page, 'elevation-device');
      const drawing = id(page, 'elevation-drawing');
      // A tap on empty wall clears the selection; a tap on the device selects it.
      const empty = await drawingPoint(page, 40, 70);
      await page.touchscreen.tap(empty.x, empty.y);
      await expect(device).not.toHaveAttribute('data-selected', 'true');
      const at = await drawingPoint(page, start.offset, 16);
      await page.touchscreen.tap(at.x, at.y);
      await expect(device).toHaveAttribute('data-selected', 'true', slow);
      // A touch drag 20" along and 30" up: the model changes once, at the lift, to whole inches.
      const touch = { pointerType: 'touch', bubbles: true, isPrimary: true, pointerId: 11 };
      const to = await drawingPoint(page, start.offset + 20, 46);
      await drawing.dispatchEvent('pointerdown', { ...touch, clientX: at.x, clientY: at.y });
      for (let i = 1; i <= 8; i++)
        await drawing.dispatchEvent('pointermove', {
          ...touch,
          clientX: at.x + ((to.x - at.x) * i) / 8,
          clientY: at.y + ((to.y - at.y) * i) / 8,
        });
      await expect(drawing).toHaveAttribute('data-dragging', 'true');
      await expect(device).toHaveAttribute('data-y', '46');
      expect((await devicesNow(page))[0]!.host).toMatchObject({ offset: start.offset, height: 16 });
      await drawing.dispatchEvent('pointerup', { ...touch, clientX: to.x, clientY: to.y });
      await expect.poll(async () => (await devicesNow(page))[0]!.host.height, slow).toBe(46);
      const moved = (await devicesNow(page))[0]!.host;
      expect(Number.isInteger(moved.offset)).toBe(true);
      expect(Math.abs(moved.offset - (start.offset + 20))).toBeLessThanOrEqual(1);
      // One undo puts it back where it started.
      await page.locator('body').press('ControlOrMeta+z');
      await expect.poll(async () => (await devicesNow(page))[0]!.host.height, slow).toBe(16);
      expect((await devicesNow(page))[0]!.host.offset).toBe(start.offset);

      // A pinch from 40 px apart to 80 px apart about one centre: twice the zoom, the point under the centre kept.
      await expect(drawing).toHaveAttribute('data-zoom', '1.00');
      const box = (await drawing.boundingBox())!;
      const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const before = await underScreen(page, c.x, c.y);
      const f1 = { pointerType: 'touch', bubbles: true, pointerId: 21, isPrimary: true };
      const f2 = { pointerType: 'touch', bubbles: true, pointerId: 22 };
      await drawing.dispatchEvent('pointerdown', { ...f1, clientX: c.x - 20, clientY: c.y });
      await drawing.dispatchEvent('pointerdown', { ...f2, clientX: c.x + 20, clientY: c.y });
      await drawing.dispatchEvent('pointermove', { ...f1, clientX: c.x - 40, clientY: c.y });
      await drawing.dispatchEvent('pointermove', { ...f2, clientX: c.x + 40, clientY: c.y });
      await drawing.dispatchEvent('pointerup', { ...f2, clientX: c.x + 40, clientY: c.y });
      await drawing.dispatchEvent('pointerup', { ...f1, clientX: c.x - 40, clientY: c.y });
      await expect(drawing).toHaveAttribute('data-zoom', '2.00');
      const after = await underScreen(page, c.x, c.y);
      expect(Math.abs(after.x - before.x)).toBeLessThan(0.01);
      expect(Math.abs(after.y - before.y)).toBeLessThan(0.01);
      // The pinch moved no device.
      expect((await devicesNow(page))[0]!.host).toMatchObject({ offset: start.offset, height: 16 });

      // One finger on empty wall drags the drawing: the point under it stays under it.
      const from = await drawingPoint(page, 40, 70);
      const held = await underScreen(page, from.x, from.y);
      const pan = { pointerType: 'touch', bubbles: true, pointerId: 31, isPrimary: true };
      await drawing.dispatchEvent('pointerdown', { ...pan, clientX: from.x, clientY: from.y });
      await drawing.dispatchEvent('pointermove', { ...pan, clientX: from.x + 30, clientY: from.y + 10 });
      await drawing.dispatchEvent('pointermove', { ...pan, clientX: from.x + 60, clientY: from.y + 20 });
      await drawing.dispatchEvent('pointerup', { ...pan, clientX: from.x + 60, clientY: from.y + 20 });
      const panned = await underScreen(page, from.x + 60, from.y + 20);
      expect(Math.abs(panned.x - held.x)).toBeLessThan(0.01);
      expect(Math.abs(panned.y - held.y)).toBeLessThan(0.01);
      await expect(drawing).toHaveAttribute('data-zoom', '2.00');
      // Fit takes it back to the whole face.
      await page.getByRole('button', { name: 'Fit to screen' }).click();
      await expect(drawing).toHaveAttribute('data-zoom', '1.00');
    });
  });

  test('AC-EZD-3056-2: with a device selected, Arrow Right adds 1" to its offset and Arrow Up 1" to its height, each press one undo step', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page);
    await openReady(page, ids.P1, '?view=elevation');
    const start = await wall5WithReceptacle(page);
    // A click selects it.
    const at = await drawingPoint(page, start.offset, 16);
    await page.mouse.click(at.x, at.y);
    await expect(id(page, 'elevation-device')).toHaveAttribute('data-selected', 'true', slow);
    await page.locator('body').press('ArrowRight');
    await expect.poll(async () => (await devicesNow(page))[0]!.host.offset, slow).toBe(
      Math.round(start.offset + 1),
    );
    await page.locator('body').press('ArrowUp');
    await expect.poll(async () => (await devicesNow(page))[0]!.host.height, slow).toBe(17);
    // One undo takes back the last press only.
    await page.locator('body').press('ControlOrMeta+z');
    await expect.poll(async () => (await devicesNow(page))[0]!.host.height, slow).toBe(16);
    expect((await devicesNow(page))[0]!.host.offset).toBe(Math.round(start.offset + 1));
  });

  test('AC-EZD-3056-3: with the receptacle tool on, Tab to the wall, three Arrow Rights and Enter place a receptacle at 88" and 16" without a pointer', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page);
    await openReady(page, ids.P1, '?view=elevation');
    // Keyboard only: the picker's wall 5 by Enter, E for the tool, then Tab on from Next to the wall.
    await id(page, 'elevation-face').nth(4).focus();
    await page.keyboard.press('Enter');
    await expect(id(page, 'elevation-title')).toHaveText(LABELS[4]!, slow);
    await page.keyboard.press('e');
    await expect(id(page, 'elevation-drawing')).toHaveAttribute('data-placing', 'true', slow);
    await id(page, 'elevation-next').focus();
    await page.keyboard.press('Tab');
    await expect(id(page, 'elevation-drawing')).toBeFocused();
    // The cursor starts at the middle of the 169 1/2" face, 85".
    const cursor = id(page, 'elevation-cursor');
    await expect(cursor).toHaveAttribute('data-x', '85', slow);
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await expect(cursor).toHaveAttribute('data-x', '88');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await devicesNow(page)).length, slow).toBe(1);
    const placed = (await devicesNow(page))[0]!;
    expect(placed.kind).toBe('receptacle_duplex');
    expect(placed.host).toMatchObject({ offset: 88, height: 16 });
    // Esc leaves the tool.
    await page.keyboard.press('Escape');
    await expect(id(page, 'elevation-drawing')).not.toHaveAttribute('data-placing', 'true');
  });

  test('AC-EZD-3056-4: every tool, toggle, picker and step control is a named button that Tab reaches with a visible focus ring, and the screen has no contrast failure', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const { ids, user } = await fixtureS();
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await seedKitchen(page);
    await openReady(page, ids.P1, '?view=elevation');
    await expect(id(page, 'elevation-face')).toHaveCount(5, slow);
    const controls = page.locator(
      [
        '[data-testid="elevation-face"]',
        '[data-testid="elevation-previous"]',
        '[data-testid="elevation-next"]',
        '[data-testid="elevation-layer-row"]',
        '[data-testid="zoom-stack"] button',
        '[data-rail-tool]',
      ].join(', '),
    );
    const n = await controls.count();
    // Five faces, Previous, Next, ten layers, three zoom buttons, and the rail's tools.
    expect(n).toBeGreaterThanOrEqual(5 + 2 + 10 + 3 + 4);
    const marks = await controls.evaluateAll((els) =>
      els.map((el, i) => {
        el.setAttribute('data-ezd3056', String(i));
        return {
          tag: el.tagName,
          name: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim(),
          visible: (el as HTMLElement).offsetParent !== null,
        };
      }),
    );
    for (const m of marks) {
      expect(m.tag).toBe('BUTTON');
      if (m.visible) expect(m.name.length).toBeGreaterThan(0);
    }
    // Tab from the page's start reaches every shown control, each with a ring.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const shown = marks.map((m, i) => [m, String(i)] as const).filter(([m]) => m.visible);
    const reached = new Map<string, { style: string; width: number }>();
    for (let i = 0; i < 200 && shown.some(([, mark]) => !reached.has(mark)); i++) {
      await page.keyboard.press('Tab');
      const now = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        const mark = el?.getAttribute('data-ezd3056');
        if (!el || mark === null || mark === undefined) return null;
        const s = getComputedStyle(el);
        return { mark, style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
      });
      if (now !== null) reached.set(now.mark, now);
    }
    for (const [m, mark] of shown) {
      const r = reached.get(mark);
      expect(r, `Tab reaches ${m.name}`).toBeDefined();
      expect(r!.style, `${m.name} ring`).not.toBe('none');
      expect(r!.width, `${m.name} ring width`).toBeGreaterThan(0);
    }
    // The automated scan: no text under 4.5:1 and no unnamed button on the Elevation screen, its panel and the rail.
    const result = await new AxeBuilder({ page })
      .include('[data-testid="elevation-screen"]')
      .include('[data-testid="elevation-panel"]')
      .include('[data-shell-region="rail"]')
      .withRules(['color-contrast', 'button-name'])
      .analyze();
    expect(result.violations.flatMap((v) => v.nodes.map((nd) => `${v.id} ${nd.target.join(' ')}`))).toEqual([]);

    // At a phone width the panels are not beside the canvas (vault/build/assumptions/EZD-3056.md).
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/projects/${ids.P1}?view=elevation`);
    await expect(id(page, 'phone-notice-links')).toBeVisible(slow);
    await expect(id(page, 'elevation-panel')).toBeHidden();
    await expect(page.locator('[data-shell-region="left-panel"]')).toBeHidden();
  });
});
