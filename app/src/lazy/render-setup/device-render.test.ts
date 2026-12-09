// EZD-1105 (AC-EZD-1105-1 "the path tracer runs a few samples at a 64 px test size through a test hook ... makes no
// request to a render provider and saves a render record at cost 0, and Cancel stops it."; vault/build/assumptions/
// EZD-1105.md Settled "What it renders" ("the angle's aspect at 1600 px long edge", "Progress reads '{n} of {N}
// passes'", "Leaving the Render tab, or Cancel, stops and discards"), "Saving the result" ("The server sets tier and
// cost; the browser never sends them"), "Unsupported browser", "Where the link shows" ("Disabled for a site-photo angle
// and with no angle"); EZD-1107 Settled "Preview tint per style preset"). Render on this device's steps, with a stub
// tracer and a stub fetch: nothing here runs WebGL or reaches a server.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/storage/upload', () => ({ uploadFile: vi.fn(async () => undefined) }));

import { uploadFile } from '../../lib/storage/upload';
import type { Angle, RenderSetupState } from './angle';
import {
  angleTraceable,
  createDeviceRender,
  DEVICE_LONG_EDGE,
  DEVICE_PASSES,
  isIpad,
  lightOf,
  outputSize,
  type DeviceScene,
} from './device-render';

const P = '11111111-1111-4111-8111-111111111111';
const R = '77777777-7777-4777-8777-777777777777';
const V = '44444444-4444-4444-8444-444444444444';
const CAMERA = {
  mode: 'orbit' as const,
  position: [120, -240, 60] as const,
  target: [72, 60, 36] as const,
  up: [0, 0, 1] as const,
  fov: 50,
  halfHeight: null,
  eyeHeight: null,
};
const MODEL_ANGLE: Angle = { kind: 'camera', source: 'model', camera: CAMERA };
const setupWith = (angle: Angle | null, style: string | null = 'Golden'): RenderSetupState => ({
  angle,
  step: 'style',
  orbit: false,
  style,
});
const SCENE: DeviceScene = { model: {} as never, camera: CAMERA, aspect: 4 / 3 };

type Call = { url: string; body: Record<string, unknown> | null };

function stubFetch(o: { completeStatus?: number } = {}) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body =
      typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    calls.push({ url, body });
    if (body?.step === 'start')
      return Response.json(
        {
          render: {
            id: R,
            renderNo: 5,
            upload: {
              bucket: 'renders',
              path: `t/${P}/${R}/full.png`,
              token: 'tok',
              url: 'https://storage.test/up',
            },
          },
        },
        { status: 201 },
      );
    if (body?.step === 'complete')
      return Response.json(
        { render: { id: R, renderNo: 5, status: 'needs_review' } },
        { status: o.completeStatus ?? 200 },
      );
    return Response.json({ render: { id: R, status: 'failed' } }, { status: 200 });
  });
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}

/** A tracer that reports `passes` passes, one per tick, unless cancelled. */
function stubTracer() {
  const jobs: Record<string, unknown>[] = [];
  const trace = vi.fn(
    async (job: {
      passes: number;
      signal?: AbortSignal;
      onPass?: (n: number, c: HTMLCanvasElement) => void;
    }) => {
      jobs.push(job as never);
      for (let n = 1; n <= job.passes; n += 1) {
        await Promise.resolve();
        if (job.signal?.aborted) return null;
        job.onPass?.(n, {} as HTMLCanvasElement);
      }
      return new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' });
    },
  );
  return { jobs, trace };
}

afterEach(() => vi.clearAllMocks());

describe('EZD-1105 Render on this device', () => {
  it('the output is the angle’s aspect at 1600 px on the long edge', () => {
    expect(DEVICE_LONG_EDGE).toBe(1600);
    expect(outputSize(4 / 3, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(outputSize(16 / 9, 1600)).toEqual({ width: 1600, height: 900 });
    expect(outputSize(9 / 16, 1600)).toEqual({ width: 900, height: 1600 });
    // AC-EZD-1105-1's 64 px test size, 4:3.
    expect(outputSize(4 / 3, 64)).toEqual({ width: 64, height: 48 });
  });

  it('the light is the style preset’s colour (EZD-1107 tint): white mixed toward the tint by its opacity', () => {
    // Daylight: rgb(255, 255, 255) at 0.12 → white.
    expect(lightOf('Daylight')).toEqual([1, 1, 1]);
    // Golden: rgb(255, 176, 64) at 0.35 → 0.65 + 0.35 × c / 255.
    expect(lightOf('Golden')).toEqual([1, 0.892, 0.738]);
    // No preset: Daylight.
    expect(lightOf(null)).toEqual([1, 1, 1]);
  });

  it('the link works for a model view or a saved view, not a site photo or no angle', () => {
    expect(angleTraceable(MODEL_ANGLE)).toBe(true);
    expect(angleTraceable({ kind: 'view', cameraViewId: V, name: 'Kitchen' })).toBe(true);
    expect(
      angleTraceable({
        kind: 'photo',
        sitePhotoId: V,
        name: 'IMG_1',
        displayUrl: null,
        createdAt: null,
      }),
    ).toBe(false);
    expect(angleTraceable(null)).toBe(false);
  });

  it('iPad is any iPad user agent or a Mac with more than one touch point; a Surface is desktop', () => {
    expect(
      isIpad({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', maxTouchPoints: 5 }),
    ).toBe(true);
    expect(
      isIpad({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }),
    ).toBe(true);
    expect(
      isIpad({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 }),
    ).toBe(false);
    expect(
      isIpad({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Touch', maxTouchPoints: 10 }),
    ).toBe(false);
  });

  it('AC-EZD-1105-1 the test hook traces a few passes at 64 px, then saves through the device route only, sending no tier or cost', async () => {
    const { calls, fetchImpl } = stubFetch();
    const tracer = stubTracer();
    const d = createDeviceRender({
      projectId: P,
      fetchImpl,
      loadTracer: async () => tracer,
      supported: () => true,
      testHook: () => ({ size: 64, passes: 3 }),
    });
    const seen: string[] = [];
    d.subscribe(() => {
      const s = d.get();
      seen.push(s.status === 'tracing' ? `tracing ${s.pass}/${s.passes}` : s.status);
    });
    const onSaved = vi.fn();
    await d.start({
      setup: setupWith(MODEL_ANGLE),
      scene: SCENE,
      designOptionId: null,
      visibleObjectIds: [V],
      onSaved,
    });
    expect(tracer.jobs[0]).toMatchObject({
      width: 64,
      height: 48,
      passes: 3,
      light: [1, 0.892, 0.738],
    });
    expect(seen).toEqual([
      'tracing 0/3',
      'tracing 1/3',
      'tracing 2/3',
      'tracing 3/3',
      'saving',
      'saved',
    ]);
    expect(d.get()).toEqual({ status: 'saved', renderNo: 5 });
    expect(onSaved).toHaveBeenCalledTimes(1);

    // Only the device route: no request to /renders (Generate) or to any provider.
    expect(calls.map((c) => [c.url, c.body?.step])).toEqual([
      [`/api/projects/${P}/renders/device`, 'start'],
      [`/api/projects/${P}/renders/device`, 'complete'],
    ]);
    const start = calls[0]!.body!;
    expect(Object.keys(start).sort()).toEqual(
      ['cameraViewId', 'designOptionId', 'inputs', 'step', 'style', 'visibleObjectIds'].sort(),
    );
    expect(start).toMatchObject({
      cameraViewId: null,
      designOptionId: null,
      style: 'Golden',
      visibleObjectIds: [V],
    });
    expect(vi.mocked(uploadFile).mock.calls[0]![0]).toEqual({
      bucket: 'renders',
      path: `t/${P}/${R}/full.png`,
      token: 'tok',
      url: 'https://storage.test/up',
    });
    expect(vi.mocked(uploadFile).mock.calls[0]![2]).toMatchObject({ contentType: 'image/png' });
  });

  it('without the test hook the trace is 1600 px at the set pass count', async () => {
    const { fetchImpl } = stubFetch();
    const tracer = stubTracer();
    const d = createDeviceRender({
      projectId: P,
      fetchImpl,
      loadTracer: async () => tracer,
      supported: () => true,
    });
    await d.start({
      setup: setupWith({ kind: 'view', cameraViewId: V, name: 'Kitchen' }),
      scene: { ...SCENE, aspect: 16 / 9 },
      designOptionId: null,
      visibleObjectIds: null,
    });
    expect(tracer.jobs[0]).toMatchObject({ width: 1600, height: 900, passes: DEVICE_PASSES });
  });

  it('AC-EZD-1105-1 Cancel stops the trace and discards it: no row is asked for', async () => {
    const { calls, fetchImpl } = stubFetch();
    const tracer = stubTracer();
    const d = createDeviceRender({
      projectId: P,
      fetchImpl,
      loadTracer: async () => tracer,
      supported: () => true,
      testHook: () => ({ size: 64, passes: 50 }),
    });
    let cancelledAt = -1;
    d.subscribe(() => {
      const s = d.get();
      if (s.status === 'tracing' && s.pass === 2) {
        cancelledAt = s.pass;
        d.cancel();
      }
    });
    await d.start({
      setup: setupWith(MODEL_ANGLE),
      scene: SCENE,
      designOptionId: null,
      visibleObjectIds: null,
    });
    expect(cancelledAt).toBe(2);
    expect(d.get()).toEqual({ status: 'idle' });
    expect(calls).toEqual([]);
    expect(uploadFile).not.toHaveBeenCalled();
    const signal = (tracer.jobs[0] as { signal: AbortSignal }).signal;
    expect(signal.aborted).toBe(true);
  });

  it('leaving the Render tab stops the trace the same way', async () => {
    const { calls, fetchImpl } = stubFetch();
    const tracer = stubTracer();
    const d = createDeviceRender({
      projectId: P,
      fetchImpl,
      loadTracer: async () => tracer,
      supported: () => true,
      testHook: () => ({ size: 64, passes: 50 }),
    });
    const run = d.start({
      setup: setupWith(MODEL_ANGLE),
      scene: SCENE,
      designOptionId: null,
      visibleObjectIds: null,
    });
    d.stop();
    await run;
    expect(d.get()).toEqual({ status: 'idle' });
    expect(calls).toEqual([]);
  });

  it('a browser without WebGL2 float targets gets the message, and nothing is loaded', async () => {
    const loadTracer = vi.fn();
    const d = createDeviceRender({ projectId: P, loadTracer, supported: () => false });
    await d.start({
      setup: setupWith(MODEL_ANGLE),
      scene: SCENE,
      designOptionId: null,
      visibleObjectIds: null,
    });
    expect(d.get()).toEqual({ status: 'unsupported' });
    expect(loadTracer).not.toHaveBeenCalled();
  });

  it('a site-photo angle starts nothing', async () => {
    const loadTracer = vi.fn();
    const d = createDeviceRender({ projectId: P, loadTracer, supported: () => true });
    await d.start({
      setup: setupWith({
        kind: 'photo',
        sitePhotoId: V,
        name: 'IMG_1',
        displayUrl: null,
        createdAt: null,
      }),
      scene: SCENE,
      designOptionId: null,
      visibleObjectIds: null,
    });
    expect(d.get()).toEqual({ status: 'idle' });
    expect(loadTracer).not.toHaveBeenCalled();
  });

  it('an upload that fails asks the route to fail the row and shows the failure', async () => {
    const { calls, fetchImpl } = stubFetch();
    vi.mocked(uploadFile).mockRejectedValueOnce(new Error('upload_interrupted'));
    const tracer = stubTracer();
    const d = createDeviceRender({
      projectId: P,
      fetchImpl,
      loadTracer: async () => tracer,
      supported: () => true,
      testHook: () => ({ size: 64, passes: 1 }),
    });
    await d.start({
      setup: setupWith(MODEL_ANGLE),
      scene: SCENE,
      designOptionId: null,
      visibleObjectIds: null,
    });
    expect(calls.map((c) => c.body)).toEqual([
      expect.objectContaining({ step: 'start' }),
      { step: 'fail', renderId: R },
    ]);
    expect(d.get()).toEqual({ status: 'failed' });
  });
});
