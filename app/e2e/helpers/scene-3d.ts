// EZD-2076 (AC-EZD-2076-2): the one way the browser specs open the 3D tab and wait for it, in place of each file's own
// `expect.poll(... __ezdraft3d?.stats().frames ...)`.
// What the CI traces showed (runs 47840442542 and 47837743545, e2e devices shards 2 and 3): the 3D view does not
// stall. After the press the lazy `scene-3d` code (80 to 90 requests, every one passed through the test harness's
// request routing, into a browser with an empty cache) comes from the one `next start` server the four workers
// share; the first frame was drawn 4.4 to 5.2 s after the press, and the test's reads of the busy page took up to
// 3.3 s each. The old wait gave the load and the first frame 5 s together and sampled once a second, so it gave up
// with the frame drawn or about to be.
// So the wait is in two parts, each on what the app reports:
// 1. the scene is in and shown: the 3D dev hook is there with `stats().shown` true (editor/dev-hooks.ts puts it up
//    when the lazy module has made the scene; until then the left panel reads "Updating from plan"). The app sets
//    no time limit on that load, so the specs give it the 30 s they give the editor's own load
//    (`data-editor-state`, `data-plan-state`);
// 2. its first frame is drawn: `stats().frames` over 0 within 5 s, the limit the specs always had, counted on the
//    page's clock (scene-3d-read.ts).
// AC-EZD-2076-3 (the CI gate passes; the scene-3d specs pass 10 runs in a row on the Mac under load) and
// AC-EZD-2076-4 (the gate passes): the tests that turned CI red all wait through this helper now, and the gate's e2e
// step (the four device shards on GitHub) runs them: scene-3d-navigation.spec.ts (AC-EZD-1002-2, -3),
// scene-3d-rail.spec.ts (the view-only member; outside every room), scene-3d-section.spec.ts (the view cube face;
// Shaded, Lines and X-ray) and scene-3d-walk.spec.ts (AC-EZD-1003-2, the touch joystick, through `walkedAhead`).
// CI run 47854425646 (this branch, with this helper) passed every part, and `playwright test e2e/scene-3d` passed 10
// runs in a row on the Mac with one busy process per core (12), 30 of 30 tests each run.
import { expect, type expectTouchTargets } from '../../test-harness/e2e/test';
import { readScene3dOver } from './scene-3d-read';

// The load of the lazy 3D code and the making of the scene: the specs' limit for the editor's load.
export const SCENE_3D_LOAD_TIMEOUT_MS = 30_000;
// The first frame of a scene that is shown, and a walk's first 12": the limits these waits had before.
export const SCENE_3D_FRAME_TIMEOUT_MS = 5_000;
export const SCENE_3D_WALK_TIMEOUT_MS = 5_000;
// EZD-2222: a camera field reaching a value (eye height, pitch, mode): the expect limit these waits had (5 s).
export const SCENE_3D_CAMERA_TIMEOUT_MS = 5_000;

// Playwright's Page, read off the harness (only *.spec.ts files import @playwright/test: conventions C7).
type Page = Parameters<typeof expectTouchTargets>[0];

type Win = { __ezdraft3d?: { stats(): { shown: boolean } } };

const tab3d = (page: Page) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: '3D', exact: true });

// After a press of 3D: the scene is in and shown, and its first frame is drawn.
export async function scene3dReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => (window as unknown as Win).__ezdraft3d?.stats().shown === true,
    null,
    { timeout: SCENE_3D_LOAD_TIMEOUT_MS, polling: 100 },
  );
  const frames = await page.evaluate(readScene3dOver, {
    reading: { what: 'frames' as const },
    over: 0,
    limitMs: SCENE_3D_FRAME_TIMEOUT_MS,
  });
  expect(frames, 'frames drawn of the 3D scene').toBeGreaterThan(0);
}

// Presses the 3D tab and waits until the scene is drawn.
export async function open3dTab(page: Page): Promise<void> {
  await tab3d(page).click();
  await scene3dReady(page);
}

// How far (model inches) the camera has gone from `start` along its heading: the value once it is over `over`, or
// the value after 5 s on the page's clock.
export function walkedAhead(
  page: Page,
  start: { position: readonly number[]; heading: number },
  over: number,
): Promise<number> {
  return page.evaluate(readScene3dOver, {
    reading: {
      what: 'ahead' as const,
      from: [start.position[0]!, start.position[1]!] as const,
      heading: start.heading,
    },
    over,
    limitMs: SCENE_3D_WALK_TIMEOUT_MS,
  });
}

// EZD-2222 (AC-EZD-2222-2, -3): a camera field the test waits on, read in the page on the page's clock, for the same
// reason as readScene3dOver (scene-3d-read.ts): on the GitHub runner a `camera()` read from the test answered 1.4 to
// 1.7 s late (CI run 51586770516, scene-3d-walk.spec.ts AC-EZD-1003-1), so an `expect.poll` with the 5 s expect limit
// took only two or three reads and gave up with an old one, though the camera had already got there.
export type CameraField = 'z' | 'pitch' | 'eyeHeight' | 'mode';
export type CameraWait = {
  readonly field: CameraField;
  // A number is met within half a unit of the `digits`-th decimal (as toBeCloseTo(value, digits) reads it).
  readonly value: number | string;
  readonly digits?: number;
  readonly limitMs: number;
};

// The field's value once it is `value`, or the last value read when `limitMs` has passed. Self-contained: page.evaluate
// sends this function's text.
export function readCameraField(o: CameraWait): Promise<number | string | null> {
  type Hook = { camera(): { position: number[]; pitch: number; eyeHeight: number; mode: string } };
  const read = (): number | string | null => {
    const hook = (globalThis as unknown as { __ezdraft3d?: Hook }).__ezdraft3d;
    if (hook === undefined) return null;
    const c = hook.camera();
    if (o.field === 'z') return c.position[2]!;
    if (o.field === 'pitch') return c.pitch;
    if (o.field === 'eyeHeight') return c.eyeHeight;
    return c.mode;
  };
  const met = (v: number | string | null): boolean =>
    typeof v === 'number' && typeof o.value === 'number'
      ? Math.abs(v - o.value) < 10 ** -(o.digits ?? 2) / 2
      : v === o.value;
  return new Promise((resolve) => {
    const began = performance.now();
    const step = (): void => {
      const value = read();
      if (met(value) || performance.now() - began >= o.limitMs) resolve(value);
      else setTimeout(step, 50);
    };
    step();
  });
}

// The camera's `field` once it reads `value` (or the last read after the expect limit, 5 s), for the spec to assert.
export function cameraField(
  page: Page,
  field: CameraField,
  value: number | string,
  digits?: number,
): Promise<number | string | null> {
  return page.evaluate(readCameraField, {
    field,
    value,
    ...(digits === undefined ? {} : { digits }),
    limitMs: SCENE_3D_CAMERA_TIMEOUT_MS,
  });
}
