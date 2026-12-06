// EZD-1006 (AC-EZD-1006-1 "A saved view restores the same camera"; vault/build/assumptions/EZD-1006.md Settled
// "Restores the same camera": position, target, fov, mode and eye_height round-trip within 1e-6; S07 "Saved view row"
// "Click moves camera to the view ... Selected state."; board S07ThreeD row lines "orbit · 60°", "walk · eye 5'-6"";
// 03g lengths `5' 6"`). The model is the navigation test's 120" x 96" box 96" tall at the origin. A camera is moved
// away from Home, saved through the store (the route is a stub that echoes the saved camera), moved again, and the
// row is clicked: the camera's state, view matrix and projection matrix are the saved ones.
import { Box3, Matrix4, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { createNavigation, type CameraState } from './navigation';
import { createScene3d } from './scene';
import {
  cleanViewName,
  createSavedViews,
  modeLineOf,
  savedCameraOf,
  thumbSize,
  toBase64,
  viewCameraOf,
  type SavedView,
} from './saved-views';

const BOX = new Box3(new Vector3(0, 0, 0), new Vector3(120, 96, 96));
const PROJECT = '11111111-1111-4111-8111-111111111111';
const TOLERANCE = 1e-6;

function nav() {
  const n = createNavigation({ bounds: () => BOX.clone(), onChange: () => {} });
  n.setSize(800, 600);
  n.home();
  return n;
}

type Call = { url: string; method: string; body: unknown };

// The route as a stub: GET lists, POST makes a view from the body, PATCH changes it, DELETE removes it.
function stubRoute(initial: SavedView[] = []) {
  const views = [...initial];
  const calls: Call[] = [];
  let n = 0;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body === undefined ? undefined : JSON.parse(init.body as string);
    calls.push({ url, method, body });
    const id = url.split('/camera-views/')[1];
    if (method === 'GET') return Response.json({ views }, { status: 200 });
    if (method === 'POST') {
      n += 1;
      const view = {
        id: `00000000-0000-4000-8000-00000000000${n}`,
        name: body.name,
        ...body.camera,
        thumbUrl: body.thumbnail === null ? null : `https://thumb/${n}`,
      };
      views.push(view);
      return Response.json({ view }, { status: 201 });
    }
    const at = views.findIndex((v) => v.id === id);
    if (at < 0) return Response.json({ error: { code: 'view_not_found' } }, { status: 404 });
    if (method === 'DELETE') {
      views.splice(at, 1);
      return Response.json({ ok: true }, { status: 200 });
    }
    const view = {
      ...views[at]!,
      ...(body.name ? { name: body.name } : {}),
      ...(body.camera ?? {}),
    };
    views[at] = view;
    return Response.json({ view }, { status: 200 });
  });
  return { fetch, calls, views };
}

const expectSameCamera = (a: CameraState, b: CameraState) => {
  expect(a.projection).toBe(b.projection);
  for (const k of ['position', 'target', 'up'] as const) {
    for (let i = 0; i < 3; i++)
      expect(Math.abs(a[k][i]! - b[k][i]!), `${k}[${i}]`).toBeLessThan(TOLERANCE);
  }
  expect(Math.abs(a.fov - b.fov)).toBeLessThan(TOLERANCE);
  expect(Math.abs(a.halfHeight - b.halfHeight)).toBeLessThan(TOLERANCE);
};

const matrices = (n: ReturnType<typeof nav>) => {
  const cam = n.camera;
  cam.updateMatrixWorld(true);
  return {
    view: new Matrix4().copy(cam.matrixWorldInverse).toArray(),
    projection: new Matrix4().copy(cam.projectionMatrix).toArray(),
  };
};

const expectSameMatrices = (a: ReturnType<typeof matrices>, b: ReturnType<typeof matrices>) => {
  for (let i = 0; i < 16; i++) {
    expect(Math.abs(a.view[i]! - b.view[i]!), `view[${i}]`).toBeLessThan(TOLERANCE);
    expect(Math.abs(a.projection[i]! - b.projection[i]!), `projection[${i}]`).toBeLessThan(
      TOLERANCE,
    );
  }
};

describe('EZD-1006 AC-EZD-1006-1 a saved view restores the same camera', () => {
  it('orbit: a rolled, panned and zoomed perspective camera comes back exactly', async () => {
    const n = nav();
    n.orbit(130, -470);
    n.pan(55, 20);
    n.zoom(0.6, { x: 0.3, y: -0.2 });
    const saved = n.state();
    const before = matrices(n);
    const route = stubRoute();
    const views = createSavedViews({
      projectId: PROJECT,
      navigation: n,
      capture: async () => null,
      fetch: route.fetch,
    });
    await views.load();
    expect(await views.save('Family room, overview')).toBe(true);
    const id = views.state().views[0]!.id;

    n.home();
    n.orbit(-300, 90);
    views.go(id);

    expectSameCamera(n.state(), saved);
    expectSameMatrices(matrices(n), before);
    expect(views.state().selected).toBe(id);
  });

  it('ortho: a snapped, zoomed cube view comes back in ortho at the same scale', async () => {
    const n = nav();
    n.cube('front');
    n.zoom(0.5, { x: 0.25, y: 0.1 });
    n.pan(30, -12);
    const saved = n.state();
    const before = matrices(n);
    const route = stubRoute();
    const views = createSavedViews({
      projectId: PROJECT,
      navigation: n,
      capture: async () => null,
      fetch: route.fetch,
    });
    await views.load();
    expect(await views.save('Kitchen wall, straight')).toBe(true);
    expect(route.calls[1]!.body).toMatchObject({
      camera: { mode: 'ortho', halfHeight: saved.halfHeight },
    });

    n.home();
    views.go(views.state().views[0]!.id);

    expect(n.state().projection).toBe('ortho');
    expect(n.state().snapped).toBeNull();
    expectSameCamera(n.state(), saved);
    expectSameMatrices(matrices(n), before);
  });

  it('a view read back from the route (JSON numbers) restores within 1e-6', async () => {
    const n = nav();
    n.orbit(77, 41);
    const saved = n.state();
    const view: SavedView = {
      id: '00000000-0000-4000-8000-0000000000aa',
      name: 'Island from family rm',
      ...JSON.parse(JSON.stringify(viewCameraOf(saved))),
      thumbUrl: null,
    };
    const route = stubRoute([view]);
    n.home();
    const views = createSavedViews({
      projectId: PROJECT,
      navigation: n,
      capture: async () => null,
      fetch: route.fetch,
    });
    await views.load();
    views.go(view.id);
    expectSameCamera(n.state(), saved);
  });
});

describe('EZD-1006 saved views store', () => {
  it('Save view sends the trimmed name, the camera now and the thumbnail as base64', async () => {
    const n = nav();
    const route = stubRoute();
    const bytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3]);
    const views = createSavedViews({
      projectId: PROJECT,
      navigation: n,
      capture: async () => bytes,
      fetch: route.fetch,
    });
    await views.load();
    expect(await views.save('  Vault, look up  ')).toBe(true);
    const post = route.calls[1]!;
    expect(post.url).toBe(`/api/projects/${PROJECT}/camera-views`);
    expect(post.method).toBe('POST');
    expect(post.body).toEqual({
      name: 'Vault, look up',
      camera: viewCameraOf(n.state()),
      thumbnail: toBase64(bytes),
    });
    expect(views.state().views.map((v) => v.name)).toEqual(['Vault, look up']);
  });

  it('a thumbnail that fails is sent as null and the view still saves', async () => {
    const route = stubRoute();
    const views = createSavedViews({
      projectId: PROJECT,
      navigation: nav(),
      capture: async () => {
        throw new Error('scene.frame_timeout');
      },
      fetch: route.fetch,
    });
    await views.load();
    expect(await views.save('A')).toBe(true);
    expect((route.calls[1]!.body as { thumbnail: unknown }).thumbnail).toBeNull();
  });

  it('a blank name is not sent', async () => {
    const route = stubRoute();
    const views = createSavedViews({
      projectId: PROJECT,
      navigation: nav(),
      capture: async () => null,
      fetch: route.fetch,
    });
    expect(await views.save('   ')).toBe(false);
    expect(route.calls).toHaveLength(0);
  });

  it('moving the camera leaves the selected row; restoring does not', async () => {
    const n = nav();
    const route = stubRoute();
    const views = createSavedViews({
      projectId: PROJECT,
      navigation: n,
      capture: async () => null,
      fetch: route.fetch,
    });
    await views.load();
    await views.save('A');
    const id = views.state().views[0]!.id;
    views.go(id);
    expect(views.state().selected).toBe(id);
    n.orbit(10, 0);
    expect(views.state().selected).toBeNull();
  });

  it('rename sends only the name; overwrite sends the camera now; delete removes the row', async () => {
    const n = nav();
    const route = stubRoute();
    const views = createSavedViews({
      projectId: PROJECT,
      navigation: n,
      capture: async () => null,
      fetch: route.fetch,
    });
    await views.load();
    await views.save('A');
    const id = views.state().views[0]!.id;

    expect(await views.rename(id, ' B ')).toBe(true);
    expect(route.calls.at(-1)).toEqual({
      url: `/api/projects/${PROJECT}/camera-views/${id}`,
      method: 'PATCH',
      body: { name: 'B' },
    });
    expect(views.state().views[0]!.name).toBe('B');

    n.orbit(200, 50);
    const overwritten = n.state();
    expect(await views.overwrite(id)).toBe(true);
    expect(route.calls.at(-1)!.body).toEqual({
      camera: viewCameraOf(overwritten),
      thumbnail: null,
    });
    n.home();
    views.go(id);
    expectSameCamera(n.state(), overwritten);

    expect(await views.remove(id)).toBe(true);
    expect(route.calls.at(-1)!.method).toBe('DELETE');
    expect(views.state().views).toEqual([]);
  });

  it('a failed list read is "failed" until a retry reads it', async () => {
    let fail = true;
    const route = stubRoute();
    const fetch = vi.fn(async (url: string, init?: RequestInit) =>
      fail ? new Response('', { status: 500 }) : route.fetch(url, init),
    );
    const views = createSavedViews({
      projectId: PROJECT,
      navigation: nav(),
      capture: async () => null,
      fetch,
    });
    await views.load();
    expect(views.state().status).toBe('failed');
    fail = false;
    await views.load();
    expect(views.state().status).toBe('ready');
  });
});

describe('EZD-1006 view helpers', () => {
  it('the mode line: orbit with its angle, walk with its eye height, ortho alone', () => {
    expect(modeLineOf({ mode: 'orbit', fov: 60, eyeHeight: null })).toEqual({
      key: 'orbit',
      angle: 60,
    });
    // 5'-6" eye height is 66 inches (S07 Decision 1); 03g writes it 5' 6".
    expect(modeLineOf({ mode: 'walk', fov: 50, eyeHeight: 66 })).toEqual({
      key: 'walk',
      eye: `5' 6"`,
    });
    expect(modeLineOf({ mode: 'ortho', fov: 50, eyeHeight: null })).toEqual({ key: 'ortho' });
  });

  it('names are trimmed and 1 to 80 characters', () => {
    expect(cleanViewName('  Kitchen  ')).toBe('Kitchen');
    expect(cleanViewName('   ')).toBeNull();
    expect(cleanViewName('x'.repeat(80))).toBe('x'.repeat(80));
    expect(cleanViewName('x'.repeat(81))).toBeNull();
  });

  it('the thumbnail is 320 px wide in the frame’s own shape', () => {
    expect(thumbSize(1600, 900)).toEqual({ width: 320, height: 180 });
    expect(thumbSize(800, 600)).toEqual({ width: 320, height: 240 });
    expect(thumbSize(0, 600)).toBeNull();
  });

  it('a perspective camera saves as orbit with no half height or eye height', () => {
    const c = viewCameraOf(nav().state());
    expect(c.mode).toBe('orbit');
    expect(c.fov).toBe(50);
    expect(c.halfHeight).toBeNull();
    expect(c.eyeHeight).toBeNull();
    expect(savedCameraOf(c).projection).toBe('perspective');
  });
});

// EZD-1006 Settled "thumbnail via EZD-224b's frame capture" (CAPTURE_TIMEOUT_MS 2,000 ms, R-058): the scene asks the
// renderer for a frame, gives up after 2,000 ms when none is drawn, and refuses once disposed.
describe('EZD-1006 Scene3d.afterFrame', () => {
  it('asks for a frame, times out at 2,000 ms with no frame, and refuses after dispose', async () => {
    vi.useFakeTimers();
    const scene = createScene3d({ store: createModelStore({ objects: new Map() }) });
    try {
      const invalidate = vi.fn();
      scene.setInvalidate(invalidate);
      const read = vi.fn(() => new ImageData(1, 1));
      const waiting = scene.afterFrame(read);
      const outcome = waiting.then(
        () => 'resolved',
        (e: Error) => e.message,
      );
      expect(invalidate).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1999);
      await vi.advanceTimersByTimeAsync(1);
      expect(await outcome).toBe('plan.capture_timeout');
      expect(read).not.toHaveBeenCalled();
    } finally {
      scene.dispose();
      vi.useRealTimers();
    }
    await expect(scene.afterFrame(() => new ImageData(1, 1))).rejects.toThrow('plan.detached');
  });
});
