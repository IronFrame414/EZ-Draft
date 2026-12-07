// EZD-1017 (AC-EZD-1017-1 "Changing a box width updates the preview once"; AC-EZD-1017-2 "no frames are drawn while
// idle"; phase-10.md EZD-1017 "drawn once when the selection settles (300 ms after the last change) ... redrawn only
// when the selection or its geometry changes; uses the shared renderer, no second WebGL context and no frame loop";
// vault/build/assumptions/EZD-1017.md Settled "Test numbers": "A box width change gives exactly 1 preview draw after
// 300 ms; 0 frames while idle"; Settled "S05 More 'Show in 3D'": "camera fitted to the selection").
// The model is the 3D test kitchen (packages/geometry/src/scene3d/fixtures/kitchen-3d.md): base B36 is 36" wide, 24"
// deep and 34 1/2" high at the run's start (0, 120), fronts south, so its box is x 0..36, y 96..120, z 0..34.5 and its
// centre (18, 108, 17.25). The offscreen draw is a stub that counts its calls (the shared renderer's, EZD-813).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { PerspectiveCamera, type Camera, type Object3D } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createInspectorPreview, PREVIEW_HEIGHT, PREVIEW_WIDTH } from './preview';
import { createScene3d } from './scene';
import { FOV_DEG } from './navigation';

const model = JSON.parse(
  readFileSync(
    path.join(
      process.cwd(),
      '..',
      'packages',
      'geometry',
      'src',
      'scene3d',
      'fixtures',
      'kitchen-3d.model.json',
    ),
    'utf8',
  ),
) as { objects: { id: string; type: string; data: Record<string, unknown> }[] };

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const B36 = uid(0x41);
const SB36 = uid(0x42);
const FRIDGE = uid(0x73);
const RUN = uid(0x51);

const kitchen = () =>
  new Map<string, ObjectValue>(
    model.objects.map((o) => [
      o.id,
      { type: o.type, schemaVersion: CURRENT_SCHEMA_VERSION, data: o.data },
    ]),
  );

function setup() {
  const store = createModelStore({ objects: kitchen() });
  const scene = createScene3d({ store });
  const shownFrame = vi.fn();
  scene.setInvalidate(null);
  const calls: { object: Object3D; camera: Camera; width: number; height: number }[] = [];
  const draw = vi.fn((object: Object3D, camera: Camera, width: number, height: number) => {
    calls.push({ object, camera, width, height });
    return { width, height, pixels: new Uint8Array(width * height * 4) };
  });
  const preview = createInspectorPreview({ scene, store, draw });
  const setWidth = (id: string, width: number) => {
    const v = store.getState().objects.get(id)!;
    const data = v.data as { attributes: Record<string, unknown> };
    store.applyEdit([
      { id, value: { ...v, data: { ...v.data, attributes: { ...data.attributes, width } } } },
    ]);
  };
  return { store, scene, preview, draw, calls, setWidth, shownFrame };
}

describe('EZD-1017 inspector 3D preview', () => {
  let raf: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.useFakeTimers();
    raf = vi.fn(() => 0);
    vi.stubGlobal('requestAnimationFrame', raf);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('draws the selection once, 300 ms after it settles, through the shared renderer offscreen draw', () => {
    const { scene, preview, draw, calls } = setup();
    preview.setIds([B36]);
    expect(preview.state()).toEqual({ image: null, geometry: null });
    vi.advanceTimersByTime(299);
    expect(draw).toHaveBeenCalledTimes(0);
    vi.advanceTimersByTime(1);
    expect(draw).toHaveBeenCalledTimes(1);
    expect(preview.draws()).toBe(1);
    // The 3D scene, at the board's 300 x 180 box drawn at twice the size.
    expect(calls[0]!.object).toBe(scene.object);
    expect([calls[0]!.width, calls[0]!.height]).toEqual([PREVIEW_WIDTH, PREVIEW_HEIGHT]);
    expect([PREVIEW_WIDTH, PREVIEW_HEIGHT]).toEqual([600, 360]);
    const s = preview.state();
    expect(s.geometry).toBe(true);
    expect([s.image?.width, s.image?.height]).toEqual([600, 360]);
    expect(s.image?.data.length).toBe(600 * 360 * 4);
    // The camera looks at B36's centre.
    const cam = calls[0]!.camera as PerspectiveCamera;
    const forward = cam.getWorldDirection(cam.position.clone());
    const toCentre = cam.position
      .clone()
      .negate()
      .add({ x: 18, y: 108, z: 17.25 } as never)
      .normalize();
    expect(forward.dot(toCentre)).toBeCloseTo(1, 6);
    scene.dispose();
    preview.dispose();
  });

  it('AC-EZD-1017-1: changing a box width updates the preview once', () => {
    const { scene, preview, draw, setWidth } = setup();
    preview.setIds([B36]);
    vi.advanceTimersByTime(300);
    expect(draw).toHaveBeenCalledTimes(1);
    setWidth(B36, 30);
    vi.advanceTimersByTime(299);
    expect(draw).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(draw).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(10_000);
    expect(draw).toHaveBeenCalledTimes(2);
    scene.dispose();
    preview.dispose();
  });

  it('AC-EZD-1017-1: changes 100 ms apart are one update, 300 ms after the last', () => {
    const { scene, preview, draw, setWidth } = setup();
    preview.setIds([B36]);
    vi.advanceTimersByTime(300);
    setWidth(B36, 30);
    vi.advanceTimersByTime(100);
    setWidth(B36, 33);
    vi.advanceTimersByTime(299);
    expect(draw).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(draw).toHaveBeenCalledTimes(2);
    scene.dispose();
    preview.dispose();
  });

  it('AC-EZD-1017-2: no frames are drawn while idle (no draw, no timer, no animation frame)', () => {
    const { scene, preview, draw, setWidth } = setup();
    const frames = () => raf.mock.calls.length;
    preview.setIds([B36]);
    vi.advanceTimersByTime(300);
    setWidth(B36, 30);
    vi.advanceTimersByTime(300);
    expect(draw).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(draw).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    expect(frames()).toBe(0);
    scene.dispose();
    preview.dispose();
  });

  it('a change to an object outside the selection draws nothing; another selection draws once', () => {
    const { scene, preview, draw, store } = setup();
    preview.setIds([B36]);
    vi.advanceTimersByTime(300);
    store.applyEdit([{ id: FRIDGE, value: null }]);
    vi.advanceTimersByTime(1000);
    expect(draw).toHaveBeenCalledTimes(1);
    // The same selection again is no change.
    preview.setIds([B36]);
    vi.advanceTimersByTime(1000);
    expect(draw).toHaveBeenCalledTimes(1);
    // Another selection keeps the last still until its own is drawn.
    const last = preview.state().image;
    preview.setIds([SB36]);
    expect(preview.state().image).toBe(last);
    vi.advanceTimersByTime(300);
    expect(draw).toHaveBeenCalledTimes(2);
    expect(preview.state().image).not.toBe(last);
    scene.dispose();
    preview.dispose();
  });

  it('a selection with no 3D geometry draws nothing and says so', () => {
    const { scene, preview, draw } = setup();
    // The run places its members and has no mesh of its own (EZD-1001c).
    preview.setIds([RUN]);
    vi.advanceTimersByTime(300);
    expect(draw).toHaveBeenCalledTimes(0);
    expect(preview.state()).toEqual({ image: null, geometry: false });
    scene.dispose();
    preview.dispose();
  });

  it('Open 3D puts the 3D camera on the selection', () => {
    const { scene, preview } = setup();
    preview.focus([B36]);
    const state = scene.navigation.state();
    expect(state.projection).toBe('perspective');
    expect(state.target.map((n) => Math.round(n * 1e6) / 1e6)).toEqual([18, 108, 17.25]);
    expect(FOV_DEG).toBe(50);
    scene.dispose();
    preview.dispose();
  });
});
