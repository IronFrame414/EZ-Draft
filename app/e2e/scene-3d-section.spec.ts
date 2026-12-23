// EZD-1004 (AC-EZD-1004-1 "Flip reverses the kept side"; S07 Controls "Section", "Shaded / Lines / X-ray"; S07
// Decisions 2 and 6; vault/build/assumptions/EZD-1004.md Settled rows). Untagged, so desktop 1600 x 1000, with a real
// mouse on the 3D viewport. The benchmark project (POST /api/benchmark/project, EZD-237) in its own company, opened
// by a member with View projects, Edit model and System status. The section plane and the display mode are read
// through the 3D dev hook; the kept side is also read from the picture: in the TOP view the plane is a line across
// the middle of the viewport, and the side that is cut away shows only the canvas colour.
import type { Page } from '@playwright/test';
import sharp from 'sharp';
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
import { open3dTab } from './helpers/scene-3d';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Xyz = [number, number, number];
type Cam = {
  projection: 'perspective' | 'ortho';
  snapped: string | null;
  position: Xyz;
  target: Xyz;
  bounds: { min: Xyz; max: Xyz } | null;
};
type Section = { flipped: boolean; normal: Xyz; constant: number; point: Xyz } | null;
type Win = {
  __ezdraft3d?: {
    stats(): { frames: number };
    camera(): Cam;
    section(): Section;
    displayMode(): string;
  };
};

const tid = (page: Page, id: string) => page.getByTestId(id);
const camera = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraft3d!.camera());
const section = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraft3d!.section());
const displayMode = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraft3d!.displayMode());
const frames = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraft3d!.stats().frames);

const near = (a: Xyz, b: Xyz, tol: number) => a.every((v, i) => Math.abs(v - b[i]!) <= tol);
const sub = (a: Xyz, b: Xyz): Xyz => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Xyz, b: Xyz) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// Which side of the plane a point is on: kept when 0 or more.
const side = (s: NonNullable<Section>, p: Xyz) => dot(s.normal, p) + s.constant;

async function open3d(page: Page, signInAs: (email: string) => Promise<unknown>) {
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
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
    timeout: 30_000,
  });
  await open3dTab(page);
  await expect(tid(page, 'scene-3d-surface')).toBeVisible();
  const box = (await tid(page, 'scene-3d-surface').boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// The colours in a 300 x 100 px band of the viewport, as numbers; `dy` is the band's top from the viewport's middle.
async function bandColours(page: Page, mid: { x: number; y: number }, dy: number) {
  const png = await page.screenshot({
    clip: { x: Math.round(mid.x) - 150, y: Math.round(mid.y) + dy, width: 300, height: 100 },
  });
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const colours = new Set<number>();
  for (let i = 0; i + 2 < data.length; i += info.channels)
    colours.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
  return colours;
}
// North of the plane is above the viewport's middle in the TOP view, south below; clear of the handle on the line.
const northBand = (page: Page, mid: { x: number; y: number }) => bandColours(page, mid, -140);
const southBand = (page: Page, mid: { x: number; y: number }) => bandColours(page, mid, 40);

test.describe('EZD-1004 3D section and display modes', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1004-1 Section cuts the model at a plane through the orbit target, Flip reverses the kept side and Section again clears it', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const mid = await open3d(page, signInAs);
    const sectionButton = tid(page, 'scene-3d-section');
    await expect(sectionButton).toHaveText('Section');
    await expect(sectionButton).toHaveAttribute('aria-pressed', 'false');
    await expect(tid(page, 'scene-3d-section-flip')).toHaveCount(0);
    await expect(tid(page, 'scene-3d-section-handle')).toHaveCount(0);
    expect(await section(page)).toBeNull();

    // EZD-3037a: every phase is shown now (the New walls were hidden before), so from the top the ceilings and the
    // walls cover the view in one even gray; the Ceiling and Walls layers are hidden so the picture shows the floors'
    // grid below them, more than one colour.
    await tid(page, 'scene-3d-layer-eye-ceiling').click();
    await tid(page, 'scene-3d-layer-eye-walls').click();
    // Looking straight down with north up, the plane faces north: the south half of the model is cut away.
    await tid(page, 'scene-3d-cube-top').click();
    const cam = await camera(page);
    expect(cam.snapped).toBe('top');
    await sectionButton.click();
    await expect(sectionButton).toHaveAttribute('aria-pressed', 'true');
    const placed = (await section(page))!;
    expect(placed.flipped).toBe(false);
    expect(near(placed.normal, [0, 1, 0], 1e-6)).toBe(true);
    expect(near(placed.point, cam.target, 1e-6)).toBe(true);
    const { min, max } = cam.bounds!;
    const southCorner: Xyz = [min[0], min[1], min[2]];
    const northCorner: Xyz = [max[0], max[1], max[2]];
    expect(side(placed, southCorner)).toBeLessThan(0);
    expect(side(placed, northCorner)).toBeGreaterThan(0);

    // In the picture: south of the line only the canvas colour is left; north of it the model is drawn.
    await expect.poll(async () => (await southBand(page, mid)).size).toBe(1);
    const canvas = [...(await southBand(page, mid))][0]!;
    expect((await northBand(page, mid)).size).toBeGreaterThan(1);

    // Flip: the same plane, the other side kept.
    const flip = tid(page, 'scene-3d-section-flip');
    await expect(flip).toHaveText('Flip');
    await expect(flip).toHaveAttribute('aria-pressed', 'false');
    await flip.click();
    await expect(flip).toHaveAttribute('aria-pressed', 'true');
    const flipped = (await section(page))!;
    expect(flipped.flipped).toBe(true);
    expect(near(flipped.normal, [0, -1, 0], 1e-6)).toBe(true);
    expect(near(flipped.point, placed.point, 1e-6)).toBe(true);
    expect(side(flipped, southCorner)).toBeGreaterThan(0);
    expect(side(flipped, northCorner)).toBeLessThan(0);
    await expect.poll(async () => [...(await northBand(page, mid))]).toEqual([canvas]);
    expect((await southBand(page, mid)).size).toBeGreaterThan(1);

    // Flip again gives the first side back.
    await flip.click();
    await expect(flip).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(async () => [...(await southBand(page, mid))]).toEqual([canvas]);
    expect((await northBand(page, mid)).size).toBeGreaterThan(1);

    // Section again clears it: both sides are drawn, and Flip and the handle go.
    await sectionButton.click();
    await expect(sectionButton).toHaveAttribute('aria-pressed', 'false');
    expect(await section(page)).toBeNull();
    await expect(flip).toHaveCount(0);
    await expect(tid(page, 'scene-3d-section-handle')).toHaveCount(0);
    await expect.poll(async () => (await southBand(page, mid)).size).toBeGreaterThan(1);
    expect((await northBand(page, mid)).size).toBeGreaterThan(1);
    await page.goto('about:blank');
  });

  test('a view cube face aligns the section without moving the camera, and the arrow handle moves it', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await open3d(page, signInAs);
    const home = await camera(page);
    await tid(page, 'scene-3d-section').click();

    // Placed vertical, facing the camera's horizontal direction, through the orbit target.
    const placed = (await section(page))!;
    const f = sub(home.target, home.position);
    const h = Math.hypot(f[0], f[1]);
    expect(near(placed.normal, [f[0] / h, f[1] / h, 0], 1e-6)).toBe(true);
    expect(near(placed.point, home.target, 1e-6)).toBe(true);
    // The camera's side is cut away.
    expect(side(placed, home.position)).toBeLessThan(0);

    // FRONT turns the plane to face north; the camera stays in its free orbit where it was.
    const front = tid(page, 'scene-3d-cube-front');
    await front.click();
    const aligned = (await section(page))!;
    expect(near(aligned.normal, [0, 1, 0], 1e-6)).toBe(true);
    expect(near(aligned.point, placed.point, 1e-6)).toBe(true);
    const after = await camera(page);
    expect(after.projection).toBe('perspective');
    expect(after.snapped).toBeNull();
    expect(near(after.position, home.position, 1e-9)).toBe(true);
    expect(near(after.target, home.target, 1e-9)).toBe(true);
    await expect(front).toHaveAttribute('aria-pressed', 'false');
    // RIGHT faces west.
    await tid(page, 'scene-3d-cube-right').click();
    expect(near((await section(page))!.normal, [-1, 0, 0], 1e-6)).toBe(true);
    expect(near((await camera(page)).position, home.position, 1e-9)).toBe(true);

    // The corner still moves the camera, and the section stays.
    await tid(page, 'scene-3d-cube-corner').click();
    expect((await camera(page)).snapped).toBe('front-right-top');
    expect(near((await section(page))!.normal, [-1, 0, 0], 1e-6)).toBe(true);
    await tid(page, 'scene-3d-cube-corner').click();
    expect((await camera(page)).snapped).toBeNull();

    // The handle: a drag moves the plane along its direction (west) and nowhere else.
    await tid(page, 'scene-3d-cube-front').click();
    const handle = tid(page, 'scene-3d-section-handle');
    await expect(handle).toHaveAccessibleName('Move section plane');
    const start = (await section(page))!;
    const drawn = await frames(page);
    const box = (await handle.boundingBox())!;
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 20, at.y - 60, { steps: 6 });
    await page.mouse.up();
    const dragged = (await section(page))!;
    const moved = sub(dragged.point, start.point);
    expect(Math.abs(moved[1])).toBeGreaterThan(1);
    expect(Math.abs(moved[0])).toBeLessThan(1e-6);
    expect(Math.abs(moved[2])).toBeLessThan(1e-6);
    expect(near(dragged.normal, start.normal, 1e-9)).toBe(true);
    await expect.poll(() => frames(page)).toBeGreaterThan(drawn);
    // The handle went with the plane.
    const movedBox = (await handle.boundingBox())!;
    expect(Math.hypot(movedBox.x - box.x, movedBox.y - box.y)).toBeGreaterThan(5);

    // The arrow keys move it an inch a press.
    await handle.focus();
    await page.keyboard.press('ArrowUp');
    const keyed = (await section(page))!;
    expect(keyed.point[1] - dragged.point[1]).toBeCloseTo(1, 6);
    await page.keyboard.press('ArrowDown');
    expect((await section(page))!.point[1]).toBeCloseTo(dragged.point[1], 6);
    await page.goto('about:blank');
  });

  test('Shaded, Lines and X-ray: one display mode is active', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    await open3d(page, signInAs);
    const mode = (m: string) => tid(page, `scene-3d-display-${m}`);
    await expect(tid(page, 'scene-3d-display')).toHaveAccessibleName('Display mode');
    await expect(mode('shaded')).toHaveText('Shaded');
    await expect(mode('lines')).toHaveText('Lines');
    await expect(mode('xray')).toHaveText('X-ray');
    const pressed = async () =>
      Promise.all(
        ['shaded', 'lines', 'xray'].map((m) => mode(m).getAttribute('aria-pressed')),
      );
    expect(await pressed()).toEqual(['true', 'false', 'false']);
    expect(await displayMode(page)).toBe('shaded');

    for (const [m, want] of [
      ['lines', ['false', 'true', 'false']],
      ['xray', ['false', 'false', 'true']],
      ['shaded', ['true', 'false', 'false']],
    ] as const) {
      const drawn = await frames(page);
      await mode(m).click();
      await expect(mode(m)).toHaveAttribute('aria-pressed', 'true');
      expect(await pressed()).toEqual(want);
      expect(await displayMode(page)).toBe(m);
      // The view is drawn again in the new mode, Lines too.
      await expect.poll(() => frames(page)).toBeGreaterThan(drawn);
    }
    await page.goto('about:blank');
  });

  // EZD-3072 (AC-EZD-3072-3): Finishes is a labeled toggle, off for the session at first, with a focus ring; X-ray
  // still works beside it.
  test('Finishes: a labeled toggle with a pressed state and a focus ring; X-ray still works', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    await open3d(page, signInAs);
    const finishes = tid(page, 'scene-3d-finishes');
    await expect(finishes).toHaveAccessibleName('Finishes');
    await expect(finishes).toHaveAttribute('aria-pressed', 'false');
    const drawn = await frames(page);
    await finishes.click();
    await expect(finishes).toHaveAttribute('aria-pressed', 'true');
    // The view is drawn again with the selections.
    await expect.poll(() => frames(page)).toBeGreaterThan(drawn);
    await finishes.click();
    await expect(finishes).toHaveAttribute('aria-pressed', 'false');
    // Keyboard focus draws the ring.
    await tid(page, 'scene-3d-display-xray').focus();
    await page.keyboard.press('Tab');
    await expect(finishes).toBeFocused();
    const ring = await finishes.evaluate((el) => {
      const s = getComputedStyle(el);
      return { style: s.outlineStyle, width: s.outlineWidth };
    });
    expect(ring).toEqual({ style: 'solid', width: '2px' });
    // X-ray, finishes off and on.
    await tid(page, 'scene-3d-display-xray').click();
    await expect(tid(page, 'scene-3d-display-xray')).toHaveAttribute('aria-pressed', 'true');
    expect(await displayMode(page)).toBe('xray');
    await finishes.click();
    expect(await displayMode(page)).toBe('xray');
    await expect(tid(page, 'scene-3d-display-xray')).toHaveAttribute('aria-pressed', 'true');
    await page.goto('about:blank');
  });
});
