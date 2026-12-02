// EZD-905 (vault/build/assumptions/EZD-905.md Settled "As drawn layouts and viewports": "Model objects are hidden
// while a layout is shown (paper space is not aligned to the model)"): the plan scene hides every object but the
// grid and the reference quad by moving it to a layer the camera does not draw, so the visibility other code sets is
// kept; an object added while hidden arrives hidden; showing Model brings every object back.
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import { Camera, Mesh } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createModelStore } from '../model/model-store';
import { createPlanController } from './controller';
import type { InputSurface } from './input';
import { createPlanScene, MODEL_HIDDEN_LAYER } from './scene';

const drawnBy = (camera: Camera) => (o: { layers: Camera['layers'] }) =>
  o.layers.test(camera.layers);

describe('EZD-905 model hidden while a layout is shown', () => {
  it('hides model objects (also ones added later) but never the grid or the reference; Model brings them back', () => {
    const scene = createPlanScene();
    const camera = new Camera();
    const drawn = drawnBy(camera);
    scene.setReferenceOrigin({ x: 0, y: 0 });
    scene.addReferenceLayer({
      name: 'A-TTLB',
      color: { r: 0, g: 0, b: 0 },
      lines: new Float32Array([0, 0, 0, 36, 0, 0]),
      hatchFrom: 2,
      fills: new Float32Array(0),
      textPositions: new Float32Array(0),
      textUvs: new Float32Array(0),
      bounds: { minX: 0, minY: 0, maxX: 36, maxY: 0 },
    });
    const before = new Mesh();
    before.visible = false;
    scene.group.add(before);
    const grid = scene.group.children.find((c) => c.renderOrder === 0)!;
    const quad = scene.group.children.find((c) => c.name === 'reference')!;
    expect(scene.modelHidden()).toBe(false);

    scene.setModelHidden(true);
    expect(scene.modelHidden()).toBe(true);
    expect(MODEL_HIDDEN_LAYER).not.toBe(0);
    expect(drawn(before)).toBe(false);
    // The visibility other code set is untouched.
    expect(before.visible).toBe(false);
    const after = new Mesh();
    scene.group.add(after);
    expect(drawn(after)).toBe(false);
    expect(drawn(grid)).toBe(true);
    expect(drawn(quad)).toBe(true);

    scene.setModelHidden(false);
    expect(drawn(before)).toBe(true);
    expect(drawn(after)).toBe(true);
    expect(drawn(grid)).toBe(true);
    expect(drawn(quad)).toBe(true);
    scene.dispose();
  });
});

// EZD-905: what is hidden cannot be edited. While a layout is shown the controller gives no tool the pointer and
// hovers nothing (the plan picks from its own index, not by three.js raycasting); Model gives both back.
describe('EZD-905 the hidden model takes no input', () => {
  const F1 = '00000000-0000-4000-8000-000000000002';
  const W1 = '00000000-0000-4000-8000-000000000011';

  function setup() {
    const made = createWallData({ start: { x: 0, y: 0 }, end: { x: 120, y: 0 }, level: F1 });
    if (!made.ok) throw new Error('wall fixture');
    const store = createModelStore({
      objects: new Map<string, ObjectValue>([
        [
          F1,
          {
            type: 'floor',
            schemaVersion: CURRENT_SCHEMA_VERSION,
            data: { name: 'Floor 1', order: 1 },
          },
        ],
        [
          W1,
          {
            type: 'wall',
            schemaVersion: CURRENT_SCHEMA_VERSION,
            data: made.data as unknown as Record<string, unknown>,
          },
        ],
      ]),
    });
    const fake = {
      start: vi.fn(async () => {}),
      resize: vi.fn(),
      setCamera: vi.fn(),
      invalidate: vi.fn(),
      stats: vi.fn(() => ({ frames: 0, drawCalls: 0 })),
      captureFrame: vi.fn(async () => null),
      unmount: vi.fn(),
    };
    const controller = createPlanController(
      { store },
      { createRoot: () => fake as never, keys: new EventTarget() },
    );
    controller.setCanvasRect({ left: 0, top: 0, width: 1600, height: 1000 });
    controller.setRegionRect({ left: 16, top: 92, width: 1568, height: 862 });
    const surface = new EventTarget() as unknown as InputSurface;
    Object.assign(surface, {
      getBoundingClientRect: () => ({ left: 16, top: 92, width: 1568, height: 862 }),
      setPointerCapture: vi.fn(),
    });
    controller.attachSurface(surface);
    return { controller, surface };
  }

  const pointer = (surface: InputSurface, type: string, at: { x: number; y: number }) =>
    surface.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), {
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        buttons: type === 'pointerdown' ? 1 : 0,
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        clientX: at.x + 16,
        clientY: at.y + 92,
      }),
    );

  it('no tool gets the pointer and nothing is hovered while hidden; Model gives both back', async () => {
    const { controller, surface } = setup();
    expect(await controller.attachCanvas({} as HTMLCanvasElement)).toBe('ready');
    const { handle } = controller;
    handle.setHoverMode('wall');
    const onWall = handle.modelToScreen({ x: 60, y: 0 });
    const received: string[] = [];
    handle.setPointerReceiver((e) => received.push(e.kind));

    pointer(surface, 'pointermove', onWall);
    expect(handle.getHoveredWallId()).toBe(W1);
    pointer(surface, 'pointerdown', onWall);
    pointer(surface, 'pointerup', onWall);
    expect(received).toContain('down');

    controller.setModelHidden(true);
    expect(handle.getHoveredWallId()).toBeNull();
    received.length = 0;
    pointer(surface, 'pointermove', onWall);
    pointer(surface, 'pointerdown', onWall);
    pointer(surface, 'pointerup', onWall);
    expect(received).toEqual([]);
    expect(handle.getHoveredWallId()).toBeNull();

    controller.setModelHidden(false);
    pointer(surface, 'pointermove', { x: onWall.x + 1, y: onWall.y });
    expect(handle.getHoveredWallId()).toBe(W1);
    pointer(surface, 'pointerdown', onWall);
    expect(received).toContain('down');
    controller.dispose();
  });

  // EZD-904 (S11 "Layer row: EZ model | Eye toggles model visibility"; vault/build/assumptions/EZD-904.md Settled
  // "View state"): the EZ model eye hides the model the same way; the model shows only when neither the eye nor a
  // layout hides it, so going back to Model from a layout keeps an EZ model eye that is off.
  it('EZD-904 the EZ model eye hides the model too; only with the eye on and Model shown does it take input', async () => {
    const { controller, surface } = setup();
    expect(await controller.attachCanvas({} as HTMLCanvasElement)).toBe('ready');
    const { handle } = controller;
    handle.setHoverMode('wall');
    const onWall = handle.modelToScreen({ x: 60, y: 0 });
    const hovered = (dx: number) => {
      pointer(surface, 'pointermove', { x: onWall.x + dx, y: onWall.y });
      return handle.getHoveredWallId();
    };
    expect(hovered(0)).toBe(W1);
    controller.setModelEye(false);
    expect(hovered(1)).toBeNull();
    controller.setModelHidden(true);
    controller.setModelHidden(false);
    expect(hovered(0)).toBeNull();
    controller.setModelEye(true);
    expect(hovered(1)).toBe(W1);
    controller.setModelHidden(true);
    expect(hovered(0)).toBeNull();
    controller.setModelHidden(false);
    expect(hovered(1)).toBe(W1);
    controller.dispose();
  });
});
