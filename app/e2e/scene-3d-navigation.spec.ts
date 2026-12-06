// EZD-1002 (AC-EZD-1002-1 "Clicking the TOP face snaps to top view and clicking again returns to free orbit";
// AC-EZD-1002-2 "Scripted drag orbits, right-drag pans, wheel zooms"; AC-EZD-1002-3 "Home and Fit reset"; S07
// Controls; vault/build/assumptions/EZD-1002.md Settled rows). Untagged, so desktop 1600 x 1000, with a real mouse
// on the 3D viewport. The benchmark project (POST /api/benchmark/project, EZD-237) in its own company, opened by a
// member with View projects, Edit model and System status. The camera is read through the 3D dev hook.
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
import { appOriginHeaders } from '../test-harness/e2e/same-origin';

type Xyz = [number, number, number];
type Cam = {
  projection: 'perspective' | 'ortho';
  snapped: string | null;
  position: Xyz;
  target: Xyz;
  up: Xyz;
  distance: number;
  halfHeight: number;
  view: number[];
  projectionMatrix: number[];
  bounds: { min: Xyz; max: Xyz } | null;
};
type Win = { __ezdraft3d?: { stats(): { frames: number }; camera(): Cam } };

const tid = (page: Page, id: string) => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const camera = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraft3d!.camera());
const frames = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraft3d!.stats().frames);

const sub = (a: Xyz, b: Xyz): Xyz => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: Xyz) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Xyz): Xyz => {
  const l = len(a);
  return [a[0] / l, a[1] / l, a[2] / l];
};
const forward = (c: Cam) => unit(sub(c.target, c.position));
const near = (a: Xyz, b: Xyz, tol: number) => a.every((v, i) => Math.abs(v - b[i]!) <= tol);

// Projects a point with the camera's column-major view and projection matrices to normalised device coordinates.
function ndc(c: Cam, p: Xyz): Xyz {
  const mul = (m: number[], v: [number, number, number, number]) =>
    [0, 1, 2, 3].map(
      (r) => m[r]! * v[0] + m[4 + r]! * v[1] + m[8 + r]! * v[2] + m[12 + r]! * v[3],
    ) as [number, number, number, number];
  const e = mul(c.view, [p[0], p[1], p[2], 1]);
  const clip = mul(c.projectionMatrix, e);
  return [clip[0] / clip[3], clip[1] / clip[3], clip[2] / clip[3]];
}
function corners(c: Cam): Xyz[] {
  const { min, max } = c.bounds!;
  const out: Xyz[] = [];
  for (const x of [min[0], max[0]])
    for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) out.push([x, y, z]);
  return out;
}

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
  await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
    timeout: 30_000,
  });
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
    timeout: 30_000,
  });
  await tab(page, '3D').click();
  await expect
    .poll(
      async () =>
        await page.evaluate(() => (window as unknown as Win).__ezdraft3d?.stats().frames ?? 0),
    )
    .toBeGreaterThan(0);
  await expect(tid(page, 'scene-3d-surface')).toBeVisible();
  const box = (await tid(page, 'scene-3d-surface').boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.describe('EZD-1002 3D navigation', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1002-2 a scripted drag orbits, a right-drag pans and the wheel zooms', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const mid = await open3d(page, signInAs);
    await expect(tid(page, 'scene-3d-hint')).toHaveText(
      // EZD-1003: board S07ThreeD's strip ends with Look up and its key.
      'Drag to orbit any direction · Shift-drag to pan · Look up U',
    );

    // Left-drag: the camera turns about the target at the same distance, and a frame is drawn.
    const start = await camera(page);
    expect(start.projection).toBe('perspective');
    let drawn = await frames(page);
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x + 120, mid.y + 40, { steps: 6 });
    await page.mouse.up();
    const orbited = await camera(page);
    expect(near(orbited.target, start.target, 1e-6)).toBe(true);
    expect(Math.abs(orbited.distance - start.distance)).toBeLessThan(1e-3 * start.distance);
    expect(near(forward(orbited), forward(start), 0.05)).toBe(false);
    await expect.poll(() => frames(page)).toBeGreaterThan(drawn);

    // Right-drag: the target and the camera move together; the view direction and distance stay.
    drawn = await frames(page);
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(mid.x - 90, mid.y + 60, { steps: 6 });
    await page.mouse.up({ button: 'right' });
    const panned = await camera(page);
    expect(len(sub(panned.target, orbited.target))).toBeGreaterThan(1);
    expect(near(forward(panned), forward(orbited), 1e-6)).toBe(true);
    expect(Math.abs(panned.distance - orbited.distance)).toBeLessThan(1e-3 * orbited.distance);
    await expect.poll(() => frames(page)).toBeGreaterThan(drawn);

    // Shift-drag pans as well.
    await page.keyboard.down('Shift');
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x + 50, mid.y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    const shifted = await camera(page);
    expect(len(sub(shifted.target, panned.target))).toBeGreaterThan(1);
    expect(near(forward(shifted), forward(panned), 1e-6)).toBe(true);

    // Wheel: scrolling up zooms in, scrolling down zooms out; the view direction stays.
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.wheel(0, -300);
    await expect.poll(async () => (await camera(page)).distance).toBeLessThan(shifted.distance);
    const zoomedIn = await camera(page);
    expect(near(forward(zoomedIn), forward(shifted), 1e-3)).toBe(true);
    await page.mouse.wheel(0, 600);
    await expect.poll(async () => (await camera(page)).distance).toBeGreaterThan(shifted.distance);
    await page.goto('about:blank');
  });

  test('AC-EZD-1002-1 the TOP face snaps to the top view and a second click returns to the free orbit', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const mid = await open3d(page, signInAs);
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x + 80, mid.y - 30, { steps: 4 });
    await page.mouse.up();
    const before = await camera(page);

    const top = tid(page, 'scene-3d-cube-top');
    await expect(top).toHaveAccessibleName('Top view');
    await top.click();
    const snapped = await camera(page);
    expect(snapped.projection).toBe('ortho');
    expect(snapped.snapped).toBe('top');
    expect(near(forward(snapped), [0, 0, -1], 1e-6)).toBe(true);
    // North up the screen.
    expect(near(snapped.up, [0, 1, 0], 1e-6)).toBe(true);
    await expect(top).toHaveAttribute('aria-pressed', 'true');

    await top.click();
    const back = await camera(page);
    expect(back.projection).toBe('perspective');
    expect(back.snapped).toBeNull();
    expect(near(back.position, before.position, 1e-6)).toBe(true);
    expect(near(back.target, before.target, 1e-6)).toBe(true);
    await expect(top).toHaveAttribute('aria-pressed', 'false');

    // FRONT and RIGHT on the board's cube look north and west.
    await tid(page, 'scene-3d-cube-front').click();
    expect(near(forward(await camera(page)), [0, 1, 0], 1e-6)).toBe(true);
    await tid(page, 'scene-3d-cube-right').click();
    expect(near(forward(await camera(page)), [-1, 0, 0], 1e-6)).toBe(true);
    await page.goto('about:blank');
  });

  test('AC-EZD-1002-3 Home resets the camera and Fit brings the whole model into view', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const mid = await open3d(page, signInAs);
    const home = await camera(page);

    // Away from home: orbit, pan and zoom in.
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x - 150, mid.y + 70, { steps: 6 });
    await page.mouse.up();
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(mid.x + 100, mid.y - 40, { steps: 4 });
    await page.mouse.up({ button: 'right' });
    await page.mouse.wheel(0, -1200);
    await expect.poll(async () => (await camera(page)).distance).toBeLessThan(home.distance);

    // Fit keeps the view direction and puts every corner of the model's box in the view.
    const away = await camera(page);
    await tid(page, 'scene-3d-fit').click();
    const fitted = await camera(page);
    expect(near(forward(fitted), forward(away), 1e-6)).toBe(true);
    for (const c of corners(fitted)) {
      const p = ndc(fitted, c);
      for (const n of p) expect(Math.abs(n)).toBeLessThanOrEqual(1);
    }

    // Home gives the first camera back.
    await tid(page, 'scene-3d-home').click();
    const reset = await camera(page);
    expect(reset.projection).toBe('perspective');
    expect(near(reset.position, home.position, 1e-3)).toBe(true);
    expect(near(reset.target, home.target, 1e-3)).toBe(true);
    await page.goto('about:blank');
  });
});
