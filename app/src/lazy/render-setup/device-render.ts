// EZD-1105 (AC-EZD-1105-1 "In the browser test the path tracer runs a few samples at a 64 px test size through a test
// hook, draws a non-blank canvas, makes no request to a render provider and saves a render record at cost 0, and
// Cancel stops it."; AC-EZD-1105-3; 13b R30; vault/build/assumptions/EZD-1105.md Settled "Where the link shows",
// "Loading", "What it renders", "Saving the result", "Unsupported browser", "Numbers for tests"). Render on this device,
// the state and its steps, without the path tracer: that is lazy/pathtracer, imported only on the press (AC-3).
// 1. The press: no WebGL2 with float render targets → the one-line message, nothing starts. Otherwise the tracer is
//    loaded and traces the 3D scene's model from the angle's camera at the angle's aspect, 1600 px on the long edge,
//    to DEVICE_PASSES passes ("{n} of {N} passes"). With the editor's dev hooks on, window.__ezdraftPathTracer
//    ({ size, passes }) sets a test size and pass count instead.
// 2. Cancel, or leaving the Render tab (stop), ends the trace and discards it: no row is made.
// 3. Finished: the device route makes the row (Photoreal, $0.00, running), the PNG goes up through its signed upload,
//    and the route completes it (Needs review). An upload that fails asks the route to fail the row.
import type { ValueStore } from '../../editor/shared/value-store';
import { createListeners } from '../../editor/shared/value-store';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { uploadFile, type SignedUpload } from '../../lib/storage/upload';
import type { Angle, RenderSetupState } from './angle';
import { directionInputs } from './direct';
import { boundedInputs } from './generate';
import { setupInputs } from './inputs';
import { previewTint } from './preview-tint';

/** The pass count a trace stops at (vault/build/assumptions/EZD-1105.md Open "Pass count"). */
export const DEVICE_PASSES = 100;
/** Settled "What it renders": "the angle's aspect at 1600 px long edge". */
export const DEVICE_LONG_EDGE = 1600;

/** The tracer, loaded on the first press only (AC-EZD-1105-3). */
export const pathTracer = lazyModule(() => import('../pathtracer'));
type Tracer = Awaited<ReturnType<typeof pathTracer.load>>;
type TraceJob = Parameters<Tracer['trace']>[0];

export type DeviceState =
  | { readonly status: 'idle' }
  | { readonly status: 'unsupported' }
  | { readonly status: 'tracing'; readonly pass: number; readonly passes: number }
  | { readonly status: 'saving' }
  | { readonly status: 'saved'; readonly renderNo: number }
  | { readonly status: 'failed' };

/** What the press traces: the 3D scene's model and the angle's camera, read at the press. */
export type DeviceScene = {
  readonly model: TraceJob['model'];
  readonly camera: TraceJob['camera'];
  /** Width over height of the angle's frame. */
  readonly aspect: number;
};

export type TestHook = { size?: number; passes?: number };

export type DeviceRender = {
  get(): DeviceState;
  subscribe(listener: () => void): () => void;
  start(o: {
    setup: RenderSetupState;
    scene: DeviceScene;
    designOptionId: string | null;
    visibleObjectIds: readonly string[] | null;
    /** Each pass's canvas, to show it. */
    onPass?: (canvas: HTMLCanvasElement) => void;
    /** After a save, the Renders list is read again. */
    onSaved?: () => void;
  }): Promise<void>;
  /** Cancel: ends the trace and discards it. */
  cancel(): void;
  /** Leaving the Render tab: the same as Cancel, and the message or result line goes. */
  stop(): void;
};

export type DeviceRenderDeps = {
  projectId: string;
  fetchImpl?: typeof fetch;
  loadTracer?: () => Promise<Pick<Tracer, 'trace'>>;
  supported?: () => boolean;
  /** Only with the editor's dev hooks on (never in production). */
  testHook?: () => TestHook | null;
};

/** The output size: the aspect at `longEdge` on its long side, whole pixels, at least 1. */
export function outputSize(aspect: number, longEdge: number): { width: number; height: number } {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 4 / 3;
  if (a >= 1) return { width: longEdge, height: Math.max(1, Math.round(longEdge / a)) };
  return { width: Math.max(1, Math.round(longEdge * a)), height: longEdge };
}

/** Settled "Where the link shows": disabled for a site-photo angle and with no angle. */
export const angleTraceable = (a: Angle | null): boolean => a !== null && a.kind !== 'photo';

/** iPad as the benchmark detects it (any iPad user agent, or a Mac with more than one touch point). */
export function isIpad(nav: { userAgent: string; maxTouchPoints?: number }): boolean {
  if (nav.userAgent.includes('iPad')) return true;
  return nav.userAgent.includes('Macintosh') && (nav.maxTouchPoints ?? 0) > 1;
}

/** The style preset's light colour (EZD-1107 tint) as light: white mixed toward the tint by its opacity. */
export function lightOf(style: string | null | undefined): [number, number, number] {
  const t = previewTint(style);
  const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(t.color);
  const rgb = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [255, 255, 255];
  return rgb.map((c) => Math.round((1 - t.opacity + (t.opacity * c) / 255) * 1000) / 1000) as [
    number,
    number,
    number,
  ];
}

/** WebGL2 with float render targets (three-gpu-pathtracer's needs), asked of a throwaway canvas. */
export function webgl2FloatSupported(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl === null) return false;
    const ok = gl.getExtension('EXT_color_buffer_float') !== null;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

const readTestHook = (): TestHook | null => {
  const w = window as unknown as { __ezdraftPathTracer?: TestHook };
  return w.__ezdraftPathTracer ?? null;
};

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  credentials: 'same-origin',
  cache: 'no-store',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const whole = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null;

export function createDeviceRender(d: DeviceRenderDeps): DeviceRender {
  const fetchImpl = d.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const loadTracer = d.loadTracer ?? (() => pathTracer.load());
  const supported = d.supported ?? webgl2FloatSupported;
  const listeners = createListeners();
  let state: DeviceState = { status: 'idle' };
  let run: AbortController | null = null;
  const set = (s: DeviceState) => {
    state = s;
    listeners.notify();
  };
  const base = `/api/projects/${encodeURIComponent(d.projectId)}/renders/device`;

  async function save(png: Blob, o: Parameters<DeviceRender['start']>[0]): Promise<number> {
    const dir = directionInputs(o.setup);
    const angle = o.setup.angle;
    const started = await fetchImpl(
      base,
      post({
        step: 'start',
        cameraViewId: angle?.kind === 'view' ? angle.cameraViewId : null,
        designOptionId: o.designOptionId,
        style: dir.style,
        inputs: boundedInputs(setupInputs(o.setup)),
        visibleObjectIds: o.visibleObjectIds === null ? [] : [...o.visibleObjectIds],
      }),
    );
    if (!started.ok) throw new Error(`http_${started.status}`);
    const { render } = (await started.json()) as {
      render: { id: string; renderNo: number; upload: SignedUpload };
    };
    try {
      await uploadFile(render.upload, png, { contentType: 'image/png', fetchImpl });
    } catch (e) {
      await fetchImpl(base, post({ step: 'fail', renderId: render.id })).catch(() => undefined);
      throw e;
    }
    const done = await fetchImpl(base, post({ step: 'complete', renderId: render.id }));
    if (!done.ok) throw new Error(`http_${done.status}`);
    return render.renderNo;
  }

  return {
    get: () => state,
    subscribe: (l) => listeners.add(l),
    async start(o) {
      if (state.status === 'tracing' || state.status === 'saving') return;
      if (!angleTraceable(o.setup.angle)) return;
      if (!supported()) {
        set({ status: 'unsupported' });
        return;
      }
      const hook = d.testHook?.() ?? null;
      const longEdge = whole(hook?.size, 8, DEVICE_LONG_EDGE) ?? DEVICE_LONG_EDGE;
      const passes = whole(hook?.passes, 1, 10_000) ?? DEVICE_PASSES;
      const me = new AbortController();
      run = me;
      set({ status: 'tracing', pass: 0, passes });
      try {
        const tracer = await loadTracer();
        if (me.signal.aborted) return;
        const size = outputSize(o.scene.aspect, longEdge);
        const png = await tracer.trace({
          model: o.scene.model,
          camera: o.scene.camera,
          ...size,
          passes,
          light: lightOf(o.setup.style),
          signal: me.signal,
          onPass: (pass, canvas) => {
            if (me.signal.aborted) return;
            o.onPass?.(canvas);
            set({ status: 'tracing', pass, passes });
          },
        });
        if (png === null || me.signal.aborted) return;
        set({ status: 'saving' });
        const renderNo = await save(png, o);
        if (run === me) {
          set({ status: 'saved', renderNo });
          o.onSaved?.();
        }
      } catch {
        if (!me.signal.aborted) set({ status: 'failed' });
      } finally {
        if (run === me) run = null;
      }
    },
    cancel() {
      // Once saving, the row is being made: Cancel is not shown then.
      if (state.status !== 'tracing' || run === null) return;
      run.abort();
      run = null;
      set({ status: 'idle' });
    },
    stop() {
      if (state.status === 'tracing' && run !== null) {
        run.abort();
        run = null;
      }
      if (state.status !== 'saving') set({ status: 'idle' });
    },
  };
}

// One per page's setup store (the Quality panel and the Render part read the same one).
const perSetup = new WeakMap<ValueStore<RenderSetupState>, DeviceRender>();

export function deviceRenderFor(
  projectId: string,
  setup: ValueStore<RenderSetupState>,
  devHooks = false,
): DeviceRender {
  let r = perSetup.get(setup);
  if (r === undefined) {
    r = createDeviceRender({ projectId, ...(devHooks ? { testHook: readTestHook } : {}) });
    perSetup.set(setup, r);
  }
  return r;
}
