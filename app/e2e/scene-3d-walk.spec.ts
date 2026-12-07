// EZD-1003 (AC-EZD-1003-1 "In a browser test, holding W in Walk moves the camera along its heading with its height
// fixed at the eye-height setting"; AC-EZD-1003-2 "the touch joystick does the same under touch emulation"; S07
// Controls "Walk", "Look up"; Decision 1; vault/build/assumptions/EZD-1003.md Settled "Eye height" (registry
// walk_eye_height, 66" = 5'-6"), "Joystick" (bottom left on coarse-pointer devices), "Look up"). The benchmark project
// (POST /api/benchmark/project, EZD-237) in its own company, opened by a member with View projects, Edit model and
// System status. The camera is read through the 3D dev hook. AC-1 runs on the desktop project with a real keyboard;
// AC-2 on the Surface project (Chromium with touch, a coarse pointer) with real touch input through CDP.
import type { CDPSession, Page } from '@playwright/test';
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
import { appOriginHeaders } from '../test-harness/e2e/same-origin';

type Xyz = [number, number, number];
type Cam = {
  mode: 'orbit' | 'walk';
  projection: 'perspective' | 'ortho';
  position: Xyz;
  target: Xyz;
  eyeHeight: number;
  heading: number;
  pitch: number;
};
type Win = { __ezdraft3d?: { stats(): { frames: number; shown: boolean }; camera(): Cam } };

// The company default eye height, 5'-6" (S07 Controls "Walk"; registry walk_eye_height).
const EYE_IN = 66;

const tid = (page: Page, id: string) => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const camera = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraft3d!.camera());
const shown = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__ezdraft3d!.stats().shown);

async function open3d(
  page: Page,
  signInAs: (email: string) => Promise<unknown>,
  eyeHeight: number | null = null,
) {
  const tenant = await createTenant();
  // The company's own walk_eye_height (Settings → Defaults), when the test gives one.
  if (eyeHeight !== null)
    await harnessSql()`update public.tenant set defaults = coalesce(defaults, '{}'::jsonb) || jsonb_build_object('walk_eye_height', ${eyeHeight}::numeric) where id = ${tenant}::uuid`;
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
}

// The walk from `a` to `b` lies along the heading `h`: square to it within `tol` inches, and forward.
function alongHeading(a: Cam, b: Cam, h: number, tol = 0.5) {
  const dx = b.position[0] - a.position[0];
  const dy = b.position[1] - a.position[1];
  const ahead = dx * Math.cos(h) + dy * Math.sin(h);
  const across = -dx * Math.sin(h) + dy * Math.cos(h);
  return { ahead, across: Math.abs(across) <= tol };
}

test.describe('EZD-1003 Walk and Look up', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1003-1 holding W in Walk moves the camera along its heading at the eye height', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await open3d(page, signInAs);
    // Board S07ThreeD: the toolbar starts Orbit, Walk, Look up; Orbit is on.
    await expect(tid(page, 'scene-3d-orbit')).toHaveAttribute('aria-pressed', 'true');
    await tid(page, 'scene-3d-walk').click();
    await expect(tid(page, 'scene-3d-walk')).toHaveAttribute('aria-pressed', 'true');
    await expect(tid(page, 'scene-3d-hint')).toHaveText(
      'Drag to look · W A S D or arrows to move · Look up U',
    );
    // The status bar shows the eye height setting.
    // The status bar shows the eye height setting, 5'-6" (written as the app writes lengths).
    await expect(tid(page, 'scene-3d-eye-height')).toHaveValue(/^5'[ -]6"$/);
    const start = await camera(page);
    expect(start.mode).toBe('walk');
    expect(start.eyeHeight).toBe(EYE_IN);
    expect(start.position[2]).toBeCloseTo(EYE_IN, 6);
    expect(start.pitch).toBe(0);

    // Hold W (one keydown, no key repeat): the camera walks on while it is held.
    await tid(page, 'scene-3d-surface').hover();
    await page.keyboard.down('w');
    await expect
      .poll(async () => alongHeading(start, await camera(page), start.heading).ahead, {
        timeout: 5_000,
      })
      .toBeGreaterThan(12);
    await page.keyboard.up('w');
    const walked = await camera(page);
    const way = alongHeading(start, walked, start.heading);
    expect(way.across).toBe(true);
    expect(walked.heading).toBeCloseTo(start.heading, 6);
    expect(walked.position[2]).toBeCloseTo(EYE_IN, 6);
    // Letting go stops it.
    await page.waitForTimeout(300);
    const settled = await camera(page);
    await page.waitForTimeout(300);
    expect((await camera(page)).position).toEqual(settled.position);
    // W walked in Walk: the 3D view still shows (W is the Wall tool only outside Walk).
    expect(await shown(page)).toBe(true);

    // A new eye height in the status bar moves the walk camera to it, for this session.
    await tid(page, 'scene-3d-eye-height').fill(`5'`);
    await tid(page, 'scene-3d-eye-height').press('Enter');
    await expect.poll(async () => (await camera(page)).position[2]).toBeCloseTo(60, 6);
    await tid(page, 'scene-3d-eye-height').blur();
    // The up arrow walks forward too, at the new height.
    const atFive = await camera(page);
    await page.keyboard.down('ArrowUp');
    await expect
      .poll(async () => alongHeading(atFive, await camera(page), atFive.heading).ahead, {
        timeout: 5_000,
      })
      .toBeGreaterThan(6);
    await page.keyboard.up('ArrowUp');
    expect((await camera(page)).position[2]).toBeCloseTo(60, 6);

    // U is Look up: straight up from where the walker stands, heading kept.
    await tid(page, 'scene-3d-surface').hover();
    const before = await camera(page);
    await page.keyboard.press('u');
    await expect.poll(async () => (await camera(page)).pitch).toBeCloseTo(Math.PI / 2, 6);
    const up = await camera(page);
    expect(up.position).toEqual(before.position);
    expect(up.heading).toBeCloseTo(before.heading, 6);
    // Orbit leaves Walk.
    await tid(page, 'scene-3d-orbit').click();
    await expect.poll(async () => (await camera(page)).mode).toBe('orbit');
    // Outside Walk, W does not walk.
    const orbiting = await camera(page);
    await tid(page, 'scene-3d-surface').hover();
    await page.keyboard.press('w');
    await page.waitForTimeout(300);
    expect((await camera(page)).position).toEqual(orbiting.position);
  });

  test('AC-EZD-1003-1 the walk height is the company eye-height setting', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    // A company that set the eye height to 5'-0".
    await open3d(page, signInAs, 60);
    await tid(page, 'scene-3d-walk').click();
    await expect.poll(async () => (await camera(page)).eyeHeight).toBe(60);
    const start = await camera(page);
    expect(start.position[2]).toBeCloseTo(60, 6);
    await tid(page, 'scene-3d-surface').hover();
    await page.keyboard.down('w');
    await expect
      .poll(async () => alongHeading(start, await camera(page), start.heading).ahead, {
        timeout: 5_000,
      })
      .toBeGreaterThan(12);
    await page.keyboard.up('w');
    const walked = await camera(page);
    expect(alongHeading(start, walked, start.heading).across).toBe(true);
    expect(walked.position[2]).toBeCloseTo(60, 6);
  });

  test('AC-EZD-1003-2 the touch joystick walks along the heading at the eye height @surface', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await open3d(page, signInAs);
    // No joystick in Orbit.
    await expect(tid(page, 'scene-3d-joystick')).toHaveCount(0);
    await tid(page, 'scene-3d-walk').tap();
    await expect(tid(page, 'scene-3d-joystick')).toBeVisible();
    await expect(tid(page, 'scene-3d-hint')).toHaveText('Drag to look · Joystick to move · Look up U');
    // Bottom left of the canvas.
    const pad = (await tid(page, 'scene-3d-joystick').boundingBox())!;
    const canvas = (await tid(page, 'scene-3d-surface').boundingBox())!;
    expect(pad.x - canvas.x).toBeLessThan(canvas.width / 4);
    expect(canvas.y + canvas.height - (pad.y + pad.height)).toBeLessThan(canvas.height / 4);

    const start = await camera(page);
    expect(start.mode).toBe('walk');
    expect(start.position[2]).toBeCloseTo(EYE_IN, 6);

    // A finger on the pad pushes the knob straight up (forward) and holds it there.
    const cdp: CDPSession = await page.context().newCDPSession(page);
    const cx = pad.x + pad.width / 2;
    const cy = pad.y + pad.height / 2;
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }],
      });
    await touch('touchStart', cx, cy);
    for (const d of [10, 20, 30, 40, 50]) await touch('touchMove', cx, cy - d);
    await expect
      .poll(async () => alongHeading(start, await camera(page), start.heading).ahead, {
        timeout: 5_000,
      })
      .toBeGreaterThan(12);
    await touch('touchEnd', cx, cy - 50);
    const walked = await camera(page);
    expect(alongHeading(start, walked, start.heading).across).toBe(true);
    expect(walked.heading).toBeCloseTo(start.heading, 6);
    expect(walked.pitch).toBe(0);
    expect(walked.position[2]).toBeCloseTo(EYE_IN, 6);
    // Lifting the finger stops it.
    await page.waitForTimeout(300);
    const settled = await camera(page);
    await page.waitForTimeout(300);
    expect((await camera(page)).position).toEqual(settled.position);
  });
});
