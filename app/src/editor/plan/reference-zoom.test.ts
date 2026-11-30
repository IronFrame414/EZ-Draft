// EZD-2050 (AC-EZD-2050-1, -2; vault/build/assumptions/EZD-2050.md): a zoom over a reference stretches the
// reference cache instead of drawing every layer each zoom frame (the benchmark zoom drew 150,000 entities a frame),
// and the layers are drawn sharp once the zoom stops. A view past the cache, a stretch past REFERENCE_ZOOM_BAND (2,
// the decided band) or a zoom that is not moving still draws the layers again, as EZD-901b did. A plan with no
// reference starts no timer and draws no extra frame. The cache draws are counted on a fake renderer's render().
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { OrthographicCamera, Scene, type WebGLRenderer } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createModelStore } from '../model/model-store';
import { REFERENCE_ZOOM_SETTLE_MS, createPlanController } from './controller';
import { REFERENCE_ZOOM_BAND, createPlanScene, type ReferenceLayerDraw } from './scene';

const GRAY = { r: 0.5, g: 0.5, b: 0.5 };
// One line from (-100, -100) to (100, 100): the drawing is bigger than every view below, so the cache covers the
// view and its quarter margin.
const layer: ReferenceLayerDraw = {
  name: 'A-WALL',
  color: GRAY,
  lines: new Float32Array([-100, -100, 0, 100, 100, 0]),
  hatchFrom: 2,
  fills: new Float32Array(),
  textPositions: new Float32Array(),
  textUvs: new Float32Array(),
  bounds: { minX: -100, minY: -100, maxX: 100, maxY: 100 },
};

// A 200 x 100 px drawing buffer; the camera's half width is 10 / zoom plan units, so the scale is 10 x zoom px.
function fakeRenderer() {
  const render = vi.fn();
  const renderer = {
    getDrawingBufferSize: (v: { set(x: number, y: number): unknown }) => v.set(200, 100),
    capabilities: { maxTextureSize: 8192 },
    getRenderTarget: () => null,
    setRenderTarget: vi.fn(),
    getClearAlpha: () => 1,
    getClearColor: (c: unknown) => c,
    setClearColor: vi.fn(),
    clear: vi.fn(),
    render,
    info: { autoReset: true, render: { frame: 7 } },
  };
  return { renderer: renderer as unknown as WebGLRenderer, render };
}

function setup() {
  const scene = createPlanScene();
  scene.setReferenceOrigin({ x: 0, y: 0 });
  scene.addReferenceLayer(layer);
  const quad = scene.group.children.find((c) => c.name === 'reference')!;
  const camera = new OrthographicCamera(-10, 10, 5, -5, 0.1, 1000);
  camera.position.set(0, 0, 100);
  const { renderer, render } = fakeRenderer();
  const frame = (zoom: number) => {
    camera.zoom = zoom;
    quad.onBeforeRender(renderer, new Scene(), camera, null as never, null as never, null as never);
  };
  return { scene, frame, render };
}

describe('EZD-2050 reference cache during a zoom', () => {
  it('EZD-2050 a moving zoom inside the band and the cache draws no layers; stopping draws them once', () => {
    const { scene, frame, render } = setup();
    frame(1);
    expect(render).toHaveBeenCalledTimes(1);
    // The same view again: the cache is used (EZD-901b).
    frame(1);
    expect(render).toHaveBeenCalledTimes(1);
    expect(REFERENCE_ZOOM_BAND).toBe(2);
    scene.setReferenceZooming(true);
    // Zooming in: the view stays inside the cache and the scale within 2x of the cache's.
    frame(1.25);
    frame(1.5);
    frame(2);
    expect(render).toHaveBeenCalledTimes(1);
    // Stopping: the cache was drawn at another scale, so one more frame is asked for and it draws the layers.
    expect(scene.setReferenceZooming(false)).toBe(true);
    frame(2);
    expect(render).toHaveBeenCalledTimes(2);
    // Stopping when the cache already matches asks for nothing.
    scene.setReferenceZooming(true);
    expect(scene.setReferenceZooming(false)).toBe(false);
    scene.dispose();
  });

  it('EZD-2050 a moving zoom past the band, or out past the cache, draws the layers again', () => {
    const { scene, frame, render } = setup();
    frame(1);
    scene.setReferenceZooming(true);
    // 2.5x the cache's scale is past the band.
    frame(2.5);
    expect(render).toHaveBeenCalledTimes(2);
    // Zooming out to 1.25: within the band of 2.5 but the view (8 x 4 units half size) is past the cache drawn at
    // 2.5 (the 4 x 2 view and a quarter-view margin each side: 6 x 3).
    frame(1.25);
    expect(render).toHaveBeenCalledTimes(3);
    scene.dispose();
  });

  it('EZD-2050 a zoom that is not moving draws the layers at every new scale (EZD-901b)', () => {
    const { scene, frame, render } = setup();
    frame(1);
    frame(1.25);
    frame(1.5);
    expect(render).toHaveBeenCalledTimes(3);
    expect(scene.setReferenceZooming(false)).toBe(false);
    scene.dispose();
  });
});

describe('EZD-2050 the controller stops the reference zoom', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function plan() {
    const F1 = '00000000-0000-4000-8000-000000000002';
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
      ]),
    });
    const root = {
      start: vi.fn(async () => {}),
      resize: vi.fn(),
      setCamera: vi.fn(),
      invalidate: vi.fn(),
      stats: vi.fn(() => ({ frames: 0, drawCalls: 0 })),
      captureFrame: vi.fn(),
      unmount: vi.fn(),
    };
    const controller = createPlanController(
      { store },
      { createRoot: () => root, keys: new EventTarget() },
    );
    controller.setCanvasRect({ left: 0, top: 0, width: 1600, height: 1000 });
    controller.setRegionRect({ left: 16, top: 92, width: 1568, height: 862 });
    return controller;
  }

  it('EZD-2050 with no reference a zoom starts no timer', () => {
    vi.useFakeTimers();
    const controller = plan();
    controller.handle.setZoomPercent(100);
    controller.handle.setZoomPercent(150);
    expect(vi.getTimerCount()).toBe(0);
    controller.dispose();
  });

  it('EZD-2050 with a reference each zoom restarts one 150 ms stop timer; dispose clears it', () => {
    vi.useFakeTimers();
    const controller = plan();
    controller.handle.setZoomPercent(100);
    controller.setReference({ x: 0, y: 0 });
    controller.addReferenceLayer(layer);
    expect(REFERENCE_ZOOM_SETTLE_MS).toBe(150);
    controller.handle.setZoomPercent(150);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(100);
    controller.handle.setZoomPercent(200);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(149);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(1);
    expect(vi.getTimerCount()).toBe(0);
    controller.handle.setZoomPercent(250);
    expect(vi.getTimerCount()).toBe(1);
    controller.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
