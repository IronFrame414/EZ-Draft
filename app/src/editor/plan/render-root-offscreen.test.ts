// EZD-813 (vault/build/assumptions/EZD-813.md Settled "The 3D viewer": "a scene in the editor's shared renderer (no new
// WebGL context) ... drawn only on change"; 11 rule 4): the render root's offscreen draw for the detail's 3D viewer
// card. It draws the given scene with the given camera into a render target of the same renderer, reads the pixels
// back, puts the shown target back, and makes no second WebGL context. three's renderer is replaced by a recorder (no
// WebGL in node), as in render-root.test.ts.
import { Group, PerspectiveCamera, WebGLRenderTarget, type Camera, type Object3D } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanScene } from './scene';

const h = vi.hoisted(() => {
  const made: FakeRenderer[] = [];
  class FakeRenderer {
    renders: Array<{ scene: Object3D; camera: Camera; target: unknown }> = [];
    reads: Array<{ target: unknown; w: number; h: number }> = [];
    target: unknown = null;
    ratio = 1;
    domElement = { height: 0 };
    info = { render: { frame: 0, calls: 0 } };
    toneMapping = 0;
    outputColorSpace = '';
    constructor() {
      made.push(this);
    }
    setPixelRatio(r: number) {
      this.ratio = r;
    }
    getPixelRatio() {
      return this.ratio;
    }
    setSize() {}
    setClearColor() {}
    getRenderTarget() {
      return this.target;
    }
    setRenderTarget(t: unknown) {
      this.target = t;
    }
    render(scene: Object3D, camera: Camera) {
      this.renders.push({ scene, camera, target: this.target });
    }
    readRenderTargetPixels(target: unknown, _x: number, _y: number, w: number, hh: number, out: Uint8Array) {
      this.reads.push({ target, w, h: hh });
      out.fill(7);
    }
    dispose() {}
    forceContextLoss() {}
  }
  return { made, FakeRenderer };
});

vi.mock('three', async (importOriginal) => ({
  ...(await importOriginal<typeof import('three')>()),
  WebGLRenderer: h.FakeRenderer,
}));

const { createPlanRoot, webglContextsCreated } = await import('./render-root');

beforeEach(() => {
  h.made.length = 0;
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('window', { devicePixelRatio: 1 });
});
afterEach(() => vi.unstubAllGlobals());

async function started() {
  const scene = { group: new Group(), setViewport: () => {} } as unknown as PlanScene;
  const root = createPlanRoot({} as HTMLCanvasElement, scene);
  await root.start({ width: 800, height: 600 });
  return { root, gl: h.made[h.made.length - 1]! };
}

describe('EZD-813 offscreen draw for the detail 3D viewer', () => {
  it('draws the piece scene into a render target of the same renderer and reads it back; no second context', async () => {
    const { root, gl } = await started();
    const contexts = webglContextsCreated();
    const pieces = new Group();
    const camera = new PerspectiveCamera(35, 1, 0.1, 100);
    const read = root.renderOffscreen!(pieces, camera, 240, 180);
    expect(read).not.toBeNull();
    expect(read!.width).toBe(240);
    expect(read!.height).toBe(180);
    expect(read!.pixels).toHaveLength(240 * 180 * 4);
    expect(read!.pixels[0]).toBe(7);
    // One draw, into a render target, with the given scene and camera; the read is of that same target.
    expect(gl.renders).toHaveLength(1);
    expect(gl.renders[0]!.scene).toBe(pieces);
    expect(gl.renders[0]!.camera).toBe(camera);
    expect(gl.renders[0]!.target).toBeInstanceOf(WebGLRenderTarget);
    expect(gl.reads[0]!.target).toBe(gl.renders[0]!.target);
    // The shown canvas is the target again, and no WebGL context was made.
    expect(gl.target).toBeNull();
    expect(h.made).toHaveLength(1);
    expect(webglContextsCreated()).toBe(contexts);
  });

  it('a second draw reuses the target; a new size resizes it', async () => {
    const { root, gl } = await started();
    const camera = new PerspectiveCamera();
    root.renderOffscreen!(new Group(), camera, 100, 50);
    root.renderOffscreen!(new Group(), camera, 100, 50);
    root.renderOffscreen!(new Group(), camera, 200, 80);
    const t = gl.renders[0]!.target as WebGLRenderTarget;
    expect(gl.renders.map((r) => r.target)).toEqual([t, t, t]);
    expect([t.width, t.height]).toEqual([200, 80]);
  });

  it('gives null after unmount', async () => {
    const { root } = await started();
    root.unmount();
    expect(root.renderOffscreen!(new Group(), new PerspectiveCamera(), 10, 10)).toBeNull();
  });
});
