// EZD-2053 (AC-EZD-2053-2): once the reference has loaded and no input arrives, the Plan is idle: no redraw loop,
// no timer left running, no layer loaded again. The plan asks for one frame when the reference is set and one per
// layer added (EZD-901b "the page adds at most one finished layer per animation frame"), and nothing after the
// last layer. The REFERENCE_ZOOM_SETTLE_MS timer (EZD-2050) starts only on a zoom, so a load alone leaves none.
// loadReference adds each layer once and clears "Loading layers n of m" after the last.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { ReferenceLayerGeometry } from '../../lib/reference/layer-geometry';
import { loadReference, type ReferenceFilesBody } from '../../lazy/reference/load-reference';
import { createModelStore } from '../model/model-store';
import { createPlanController } from './controller';
import { createReferenceStatus } from './ReferenceDrawing';
import type { ReferenceLayerDraw } from './scene';

const F1 = '00000000-0000-4000-8000-000000000002';
const LAYERS = 10;

const layerDraw = (i: number): ReferenceLayerDraw => ({
  name: `L${i}`,
  color: { r: 0.5, g: 0.5, b: 0.5 },
  lines: new Float32Array([-100, -100, 0, 100, 100, 0]),
  hatchFrom: 2,
  fills: new Float32Array(),
  textPositions: new Float32Array(),
  textUvs: new Float32Array(),
  bounds: { minX: -100, minY: -100, maxX: 100, maxY: 100 },
});

async function readyPlan() {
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
  expect(await controller.attachCanvas({} as HTMLCanvasElement)).toBe('ready');
  return { controller, root };
}

describe('EZD-2053 the Plan is idle once the reference has loaded', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('EZD-2053 one frame for the reference and one per layer, then none and no timer with no input', async () => {
    const { controller, root } = await readyPlan();
    vi.useFakeTimers();
    root.invalidate.mockClear();
    controller.setReference({ x: 0, y: 0 });
    expect(root.invalidate).toHaveBeenCalledTimes(1);
    for (let i = 0; i < LAYERS; i++) controller.addReferenceLayer(layerDraw(i));
    expect(root.invalidate).toHaveBeenCalledTimes(1 + LAYERS);
    expect(controller.referenceStats().layers).toBe(LAYERS);
    // No input: nothing is left to fire and no frame is asked for, however long the plan sits.
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(root.invalidate).toHaveBeenCalledTimes(1 + LAYERS);
    expect(controller.referenceStats().layers).toBe(LAYERS);
    controller.dispose();
  });

  it('EZD-2053 loadReference adds each layer once, clears the loading count, and adds nothing after', async () => {
    const files: ReferenceFilesBody = {
      id: 'r1',
      units: { name: 'inches', inchesPerUnit: 1 },
      origin: { x: 0, y: 0 },
      layers: Array.from({ length: LAYERS }, (_, i) => ({
        name: `L${i}`,
        color: '#808080',
        visible: true,
        count: 1,
        file: `l${i}.bin`,
        url: `https://files.test/l${i}.bin`,
      })),
    };
    const plan = { setReference: vi.fn(), addReferenceLayer: vi.fn() };
    const status = createReferenceStatus();
    const run = vi.fn(async (): Promise<ReferenceLayerGeometry> => {
      const d = layerDraw(0);
      return {
        lines: d.lines,
        hatchFrom: d.hatchFrom,
        fills: d.fills,
        textPositions: d.textPositions,
        textUvs: d.textUvs,
        glyphs: 0,
        bounds: d.bounds,
      };
    });
    const n = await loadReference({
      files,
      plan,
      status,
      run,
      keyOf: (f) => f,
      nextFrame: () => Promise.resolve(),
    });
    expect(n).toBe(LAYERS);
    expect(run).toHaveBeenCalledTimes(LAYERS);
    expect(plan.setReference).toHaveBeenCalledTimes(1);
    expect(plan.addReferenceLayer).toHaveBeenCalledTimes(LAYERS);
    expect(status.get()).toEqual({ units: 'inches', loading: null });
    await new Promise((r) => setTimeout(r, 0));
    expect(plan.addReferenceLayer).toHaveBeenCalledTimes(LAYERS);
    expect(run).toHaveBeenCalledTimes(LAYERS);
  });
});
