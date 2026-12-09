// EZD-1115 (phase-11 EZD-1115 "At render request, store visible_object_ids from an object-id pass of the guide image
// (for an unaligned site-photo render, the ids of every object in the photo's room)"; vault/build/assumptions/
// EZD-1115.md Settled "visible_object_ids at request" and Open rows "Id pass grid", "No scene at Generate"). The pass
// over a fake scene (the unit project has no WebGL), the choice per angle, and the Generate press sending the ids.
import { describe, expect, it } from 'vitest';
import { createValueStore } from '../../editor/shared/value-store';
import type { Objects } from '../../editor/model/patches';
import type { ViewCamera } from '../scene-3d/saved-views';
import { chooseAngle, INITIAL_SETUP, type Angle, type RenderSetupState } from './angle';
import { createGenerate, startBody } from './generate';
import type { SetupData } from './setup-data';
import {
  allObjectIds,
  gridIds,
  ID_PASS_GRID,
  MODEL_GUIDE_ASPECT,
  sceneIdPass,
  visibleObjectIds,
} from './visible-ids';

const CAM: ViewCamera = {
  mode: 'orbit',
  position: [100, -200, 60],
  target: [100, 0, 40],
  up: [0, 0, 1],
  fov: 50,
  halfHeight: null,
  eyeHeight: null,
};

// A fake scene: the left half of the image shows the cabinet in front of the wall, the right half the window.
function fakeScene(perspective = true) {
  const v3 = () => ({
    x: 0,
    y: 0,
    z: 0,
    set(x: number, y: number, z: number) {
      Object.assign(this, { x, y, z });
    },
  });
  const camera = {
    isPerspectiveCamera: perspective,
    position: v3(),
    up: v3(),
    quaternion: { clone: () => 'q0', copy: () => {} },
    fov: 40,
    aspect: 1.5,
    lookAt: () => {},
    updateProjectionMatrix: () => {},
    updateMatrixWorld: () => {},
  };
  camera.position.set(1, 2, 3);
  const seen: Array<{ fov: number; aspect: number; at: number[] }> = [];
  let picks = 0;
  const scene = {
    camera,
    pickObjects(ndc: { x: number; y: number }) {
      picks += 1;
      seen.push({ fov: camera.fov, aspect: camera.aspect, at: [camera.position.x, camera.position.y] });
      return ndc.x < 0
        ? [{ id: 'cab-1' }, { id: 'wall-1' }]
        : [{ id: 'window-1' }];
    },
  };
  return { scene: scene as never, camera, seen, picks: () => picks };
}

const objects = (ids: string[]): Objects => new Map(ids.map((id) => [id, {} as never]));

const VIEW: Angle = { kind: 'view', cameraViewId: '11111111-1111-4111-8111-111111111111', name: 'Kitchen' };
const PHOTO: Angle = {
  kind: 'photo',
  sitePhotoId: '22222222-2222-4222-8222-222222222222',
  name: 'IMG_2041.HEIC',
  displayUrl: null,
  createdAt: null,
};

describe('EZD-1115 visible object ids', () => {
  it('the grid picks every point once, at cell centres, and keeps each id once, sorted', () => {
    const at: Array<{ x: number; y: number }> = [];
    const ids = gridIds(
      (ndc) => {
        at.push(ndc);
        return ndc.y > 0 ? [{ id: 'b' }, { id: 'a' }] : [{ id: 'a' }];
      },
      { cols: 2, rows: 2 },
    );
    expect(ids).toEqual(['a', 'b']);
    expect(at).toEqual([
      { x: -0.5, y: 0.5 },
      { x: 0.5, y: 0.5 },
      { x: -0.5, y: -0.5 },
      { x: 0.5, y: -0.5 },
    ]);
    expect(ID_PASS_GRID).toEqual({ cols: 40, rows: 24 });
  });

  it('the scene pass runs from the guide camera and puts the scene camera back', () => {
    const f = fakeScene();
    expect(sceneIdPass(f.scene, CAM, 2)).toEqual(['cab-1', 'wall-1', 'window-1']);
    expect(f.picks()).toBe(40 * 24);
    expect(f.seen[0]).toEqual({ fov: 50, aspect: 2, at: [100, -200] });
    expect([f.camera.position.x, f.camera.position.y, f.camera.position.z]).toEqual([1, 2, 3]);
    expect(f.camera.fov).toBe(40);
    expect(f.camera.aspect).toBe(1.5);
  });

  it('an ortho angle or an ortho scene camera gives no pass', () => {
    expect(sceneIdPass(fakeScene().scene, { ...CAM, mode: 'ortho' }, 2)).toBeNull();
    expect(sceneIdPass(fakeScene(false).scene, CAM, 2)).toBeNull();
  });

  it('per angle: a camera or saved view passes the scene; an unaligned photo or no scene sends every object', () => {
    const all = objects(['wall-1', 'cab-1', 'window-1', 'sink-1']);
    const deps = (scene: unknown) => ({
      scene: scene as never,
      objects: all,
      viewCamera: () => CAM,
    });
    const camera = chooseAngle(INITIAL_SETUP, { kind: 'camera', source: 'model', camera: CAM });
    const f = fakeScene();
    expect(visibleObjectIds(camera, deps(f.scene))).toEqual(['cab-1', 'wall-1', 'window-1']);
    expect(f.seen[0]?.aspect).toBe(MODEL_GUIDE_ASPECT);
    expect(visibleObjectIds(chooseAngle(INITIAL_SETUP, VIEW), deps(fakeScene().scene))).toEqual([
      'cab-1',
      'wall-1',
      'window-1',
    ]);
    expect(visibleObjectIds(chooseAngle(INITIAL_SETUP, PHOTO), deps(fakeScene().scene))).toEqual(
      allObjectIds(all),
    );
    expect(allObjectIds(all)).toEqual(['cab-1', 'sink-1', 'wall-1', 'window-1']);
    expect(visibleObjectIds(camera, deps(null))).toEqual(allObjectIds(all));
    expect(visibleObjectIds(INITIAL_SETUP, deps(fakeScene().scene))).toEqual([]);
  });

  it('an aligned photo passes the scene from its solved camera, at the photo’s aspect', () => {
    const s: RenderSetupState = {
      ...chooseAngle(INITIAL_SETUP, PHOTO),
      alignment: {
        sitePhotoId: (PHOTO as { sitePhotoId: string }).sitePhotoId,
        image: { width: 1200, height: 800 },
        corners: [],
        camera: CAM,
      },
    };
    const f = fakeScene();
    expect(
      visibleObjectIds(s, { scene: f.scene, objects: objects(['sink-1']), viewCamera: () => null }),
    ).toEqual(['cab-1', 'wall-1', 'window-1']);
    expect(f.seen[0]?.aspect).toBe(1.5);
  });

  it('the start step carries the ids when given', () => {
    const s = chooseAngle(INITIAL_SETUP, VIEW);
    const o = { tier: 'fast' as const, count: 1, designOptionId: null, guide: false };
    expect(startBody(s, o)).not.toHaveProperty('visibleObjectIds');
    expect(startBody(s, { ...o, visibleObjectIds: ['a', 'b'] })?.visibleObjectIds).toEqual(['a', 'b']);
  });

  it('the Generate press sends the ids read at the press', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== 'POST')
        return Response.json({ tiers: [{ tier: 'fast', hasModel: true, outputSize: '1k', costUsd: 0.03 }] });
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      bodies.push(body);
      if (body.step === 'start')
        return Response.json({ renders: [{ id: 'r-1', renderNo: 1 }] }, { status: 201 });
      return Response.json({ renders: [{ id: 'r-1', jobId: 'j' }] }, { status: 202 });
    }) as typeof fetch;
    const data = {
      get: () => ({
        views: { status: 'ready', list: [] },
        photos: { status: 'ready', list: [], canUpload: true },
        upload: { status: 'idle' },
      }),
      subscribe: () => () => {},
      loadViews: async () => {},
      loadPhotos: async () => {},
      upload: async () => {},
      refreshPhoto: async () => {},
    } as unknown as SetupData;
    const setup = createValueStore<RenderSetupState>(chooseAngle(INITIAL_SETUP, PHOTO));
    const g = createGenerate({ projectId: 'p1', setup, data, fetchImpl, retryDelaysMs: [] });
    await g.loadTiers();
    let reads = 0;
    g.setVisibleIds((s) => {
      reads += 1;
      return s.angle?.kind === 'photo' ? ['obj-a', 'obj-b'] : [];
    });
    expect(reads).toBe(0);
    await g.run();
    expect(reads).toBe(1);
    expect(bodies[0]).toMatchObject({ step: 'start', visibleObjectIds: ['obj-a', 'obj-b'] });
    expect(g.get().result).toEqual({ status: 'queued', renderNos: [1] });
  });
});
