// EZD-2229 (AC-EZD-2229-1 to -3; accessibility audit 2027-01-02 P2, P3, P4, P7; 11 Non-functional requirements "iPad
// touch targets at least 44 px"). On the iPad profile (1180 x 820, touch, a coarse pointer):
// - AC-1: the Electrical tool's list, the zone height box and the zone card's buttons are at least 44 px high (the
//   buttons 44 px wide too), draw no unseen ::after tap area, and the zone rows' boxes do not overlap.
// - AC-2: the zone line is dragged from a strip 44 px high (a mouse press and a finger press 20 px off the line each
//   take it); a tap 20 px off a receptacle's centre selects it (on this wall at fit 6 in is already wider than 22 px,
//   so the 22 px rule itself is proven in src/lazy/elevation-view/ezd-2229-touch-pick.test.ts).
// - AC-3: with the Electrical tool on, a two-finger pinch followed by a click (as Safari may send one) places nothing;
//   the next single tap places one receptacle.
// On the desktop (mouse only) the same controls keep their 32 px and the strip its 14 px.
// The sample kitchen's walls and room are seeded as in elevation-zones.spec.ts (wall 1 north, wall 5 west, 96" high).
// Each test makes its own company with fixture S and its own member. No import.meta or __dirname (L-017).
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

// The sample kitchen's five numbered walls and its room on the project's floor, in one edit; returns once saved.
async function seedKitchen(page: Page): Promise<void> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Win).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const changes: Change[] = [];
  const want: Record<string, number> = {};
  for (const o of sampleKitchenModel()) {
    if (o.type !== 'wall' && o.type !== 'room') continue;
    const data: Record<string, unknown> = { ...(o.data as Record<string, unknown>), level };
    const objectId = crypto.randomUUID();
    if (o.type === 'wall') {
      const g = data.geometry as Line;
      const line = JSON.stringify({ start: g.start, end: g.end });
      const n = NUMBER_OF.find(([l]) => JSON.stringify(l) === line)![1];
      data.attributes = { ...(data.attributes as object), number: n };
      want[objectId] = n;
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
}

// The page point of elevation point (x, y) inches, through the drawing's own transform.
const drawingPoint = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([ex, ey]) => {
      const g = document.querySelector('[data-testid="elevation-drawing"] > g') as SVGGElement;
      const p = new DOMPoint(ex, ey).matrixTransform(g.getScreenCTM()!);
      return { x: p.x, y: p.y };
    },
    [x, y] as const,
  );

const devices = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Win).__ezdraftEditor.objects().filter((o) => o.type === 'device').length,
  );

const coarse = (page: Page) => page.evaluate(() => matchMedia('(any-pointer: coarse)').matches);

// Wall 1's elevation open, seeded and ready.
async function openWall1(page: Page, signInAs: (email: string) => Promise<unknown>) {
  const { ids, user } = await fixtureS();
  await signInAs(user.email);
  await openReady(page, ids.P1);
  await seedKitchen(page);
  await openReady(page, ids.P1, '?view=elevation');
  await expect(id(page, 'elevation-title')).toHaveText('Wall 1 · Kitchen', slow);
}

// The Zones tool on, with band lines at 36" and 48" added through its card.
async function twoZoneLines(page: Page) {
  const zonesTool = page.locator('[data-rail-tool="elevation-zones"]');
  await zonesTool.click();
  await expect(zonesTool).toHaveAttribute('aria-pressed', 'true', slow);
  const height = id(page, 'elevation-zones-height');
  await height.fill(`3'`);
  await height.press('Enter');
  await expect(id(page, 'elevation-band-line')).toHaveCount(1, slow);
  await height.fill(`4'`);
  await height.press('Enter');
  await expect(id(page, 'elevation-band-line')).toHaveCount(2, slow);
}

test.describe('EZD-2229 Elevation on a touch screen', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-2229-1, AC-EZD-2229-2: the Electrical list, the zone box and the zone rows are 44 px with no overlapping tap areas; a zone line is dragged from 20 px off it @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(120_000);
      await openWall1(page, signInAs);
      expect(await coarse(page)).toBe(true);

      // The Electrical tool's list.
      await page.locator('body').press('e');
      const kind = id(page, 'elevation-electrical-kind');
      await expect(kind).toBeVisible(slow);
      expect((await kind.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await page.locator('body').press('v');

      // The Zones card: the height box, Add band, and each line's four buttons.
      await twoZoneLines(page);
      const boxes = await page.evaluate(() => {
        const sel =
          '[data-testid="elevation-zones-height"], [data-testid="elevation-zones-add"], [data-testid="elevation-zones-line"] button';
        return Array.from(document.querySelectorAll(sel)).map((el) => {
          const r = el.getBoundingClientRect();
          return {
            tag: el.tagName.toLowerCase(),
            width: r.width,
            height: r.height,
            after: getComputedStyle(el, '::after').content,
          };
        });
      });
      expect(boxes.length).toBe(2 + 2 * 4);
      for (const b of boxes) {
        expect(b.height).toBeGreaterThanOrEqual(44);
        if (b.tag === 'button') expect(b.width).toBeGreaterThanOrEqual(44);
        expect(['none', 'normal']).toContain(b.after);
      }
      // The two rows, top to bottom, do not overlap.
      const rows = await page.evaluate(() =>
        Array.from(document.querySelectorAll('[data-testid="elevation-zones-line"]'))
          .map((el) => el.getBoundingClientRect())
          .map((r) => ({ top: r.top, bottom: r.bottom }))
          .sort((a, b) => a.top - b.top),
      );
      expect(rows).toHaveLength(2);
      expect(rows[0]!.bottom).toBeLessThanOrEqual(rows[1]!.top);

      // AC-2: the 36" line's strip is 44 px: a point 20 px below the line, near the wall's left end (clear of the zone
      // labels), is on it, and a press there drags it down.
      const handle = page.locator('[data-testid="elevation-band-line"][data-top="36"] [data-testid="elevation-band-handle"]');
      expect(await handle.evaluate((el) => getComputedStyle(el).strokeWidth)).toBe('44px');
      const on = await drawingPoint(page, 10, 36);
      const from = { x: on.x, y: on.y + 20 };
      expect(
        await page.evaluate(
          ([x, y]) => document.elementFromPoint(x!, y!)?.getAttribute('data-testid') ?? null,
          [from.x, from.y] as const,
        ),
      ).toBe('elevation-band-handle');
      const to = await drawingPoint(page, 10, 20);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y + 20, { steps: 10 });
      await page.mouse.up();
      await expect(page.locator('[data-testid="elevation-band-line"][data-top="36"]')).toHaveCount(0, slow);
      const tops = await id(page, 'elevation-band-line').evaluateAll((els) =>
        els.map((el) => Number(el.getAttribute('data-top'))),
      );
      expect(tops.some((t) => t < 36)).toBe(true);

      // A finger does the same: a touch press 20 px below the 48" line takes its strip and drags it down 5", and
      // the drawing does not pan or zoom.
      const zoom = await id(page, 'elevation-drawing').getAttribute('data-zoom');
      // Found by its band id: its data-top changes as it moves.
      const band48 = await page
        .locator('[data-testid="elevation-band-line"][data-top="48"]')
        .getAttribute('data-band-id');
      const handle48 = page.locator(
        `[data-testid="elevation-band-line"][data-band-id="${band48}"] [data-testid="elevation-band-handle"]`,
      );
      const on48 = await drawingPoint(page, 10, 48);
      const to48 = await drawingPoint(page, 10, 43);
      const finger = { pointerType: 'touch', bubbles: true, isPrimary: true, pointerId: 51, button: 0 };
      await handle48.dispatchEvent('pointerdown', { ...finger, clientX: on48.x, clientY: on48.y + 20 });
      for (let i = 1; i <= 8; i++)
        await handle48.dispatchEvent('pointermove', {
          ...finger,
          clientX: on48.x,
          clientY: on48.y + 20 + ((to48.y - on48.y) * i) / 8,
        });
      await handle48.dispatchEvent('pointerup', { ...finger, clientX: to48.x, clientY: to48.y + 20 });
      await expect(page.locator('[data-testid="elevation-band-line"][data-top="48"]')).toHaveCount(0, slow);
      await expect(page.locator('[data-testid="elevation-band-line"][data-top="43"]')).toHaveCount(1, slow);
      await expect(id(page, 'elevation-drawing')).toHaveAttribute('data-zoom', zoom!);
    },
  );

  test(
    'AC-EZD-2229-2, AC-EZD-2229-3: a pinch with the Electrical tool on places nothing, the next tap places one, and a tap 20 px off it selects it @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(120_000);
      await openWall1(page, signInAs);
      expect(await coarse(page)).toBe(true);
      await id(page, 'elevation-previous').click();
      await expect(id(page, 'elevation-title')).toHaveText('Wall 5 · Kitchen', slow);
      const electrical = page.locator('[data-rail-tool="elevation-electrical"]');
      await page.locator('body').press('e');
      await expect(electrical).toHaveAttribute('aria-pressed', 'true', slow);
      const drawing = id(page, 'elevation-drawing');

      // Two fingers from 40 px to 80 px apart, then the click a browser may send at the end of the gesture.
      const c = await drawingPoint(page, 100, 60);
      const f1 = { pointerType: 'touch', bubbles: true, pointerId: 41, isPrimary: true };
      const f2 = { pointerType: 'touch', bubbles: true, pointerId: 42 };
      await drawing.dispatchEvent('pointerdown', { ...f1, clientX: c.x - 20, clientY: c.y });
      await drawing.dispatchEvent('pointerdown', { ...f2, clientX: c.x + 20, clientY: c.y });
      await drawing.dispatchEvent('pointermove', { ...f1, clientX: c.x - 40, clientY: c.y });
      await drawing.dispatchEvent('pointermove', { ...f2, clientX: c.x + 40, clientY: c.y });
      await drawing.dispatchEvent('pointerup', { ...f2, clientX: c.x + 40, clientY: c.y });
      await drawing.dispatchEvent('pointerup', { ...f1, clientX: c.x - 40, clientY: c.y });
      await expect(drawing).not.toHaveAttribute('data-zoom', '1.00');
      await drawing.dispatchEvent('click', { bubbles: true, clientX: c.x, clientY: c.y, button: 0 });
      await page.waitForTimeout(500);
      expect(await devices(page)).toBe(0);
      await expect(id(page, 'elevation-device')).toHaveCount(0);

      // The next single tap places one.
      await page.getByRole('button', { name: 'Fit to screen' }).click();
      const at = await drawingPoint(page, 100, 60);
      await page.touchscreen.tap(at.x, at.y);
      await expect(id(page, 'elevation-device')).toHaveCount(1, slow);
      await expect.poll(() => devices(page), slow).toBe(1);

      // Select again: a tap 20 px to the right of the receptacle's centre selects it.
      await page.locator('body').press('v');
      await expect(electrical).toHaveAttribute('aria-pressed', 'false');
      const device = id(page, 'elevation-device');
      const x = Number(await device.getAttribute('data-x'));
      const y = Number(await device.getAttribute('data-y'));
      const empty = await drawingPoint(page, 40, 70);
      await page.touchscreen.tap(empty.x, empty.y);
      await expect(device).not.toHaveAttribute('data-selected', 'true');
      const centre = await drawingPoint(page, x, y);
      await page.touchscreen.tap(centre.x + 20, centre.y);
      await expect(device).toHaveAttribute('data-selected', 'true', slow);
    },
  );

  test('AC-EZD-2229-1, AC-EZD-2229-2: with a mouse only the list, zone box and buttons keep 32 px and the zone strip 14 px', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openWall1(page, signInAs);
    expect(await coarse(page)).toBe(false);
    await page.locator('body').press('e');
    const kind = id(page, 'elevation-electrical-kind');
    await expect(kind).toBeVisible(slow);
    expect(await kind.evaluate((el) => getComputedStyle(el).minHeight)).toBe('32px');
    await page.locator('body').press('v');
    await twoZoneLines(page);
    expect(await id(page, 'elevation-zones-height').evaluate((el) => getComputedStyle(el).minHeight)).toBe('32px');
    expect(await id(page, 'elevation-zones-add').evaluate((el) => getComputedStyle(el).minHeight)).toBe('32px');
    const handle = id(page, 'elevation-band-handle').first();
    expect(await handle.evaluate((el) => getComputedStyle(el).strokeWidth)).toBe('14px');
  });
});
