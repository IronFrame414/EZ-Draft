// EZD-1105 (02 Stack "Browser path tracing | three-gpu-pathtracer (free photoreal option on user GPU)"; AC-EZD-1105-3
// "the path tracer code is absent from every bundle until the link is pressed"; docs/architecture.md lazy folders
// `pathtracer/`; vault/build/assumptions/EZD-1105.md Settled "Loading", "What it renders"). The lazy path tracer,
// imported by render-setup/device-render.ts only on the press of Render on this device. It traces a copy of the 3D
// scene's model from the chosen angle's camera, lit by the style preset's light colour, on its own WebGL2 canvas, one
// pass (one sample of every pixel) at a time, and answers the finished image as a PNG. Nothing here makes a request.
// The canvas's context is lost on every end (finished, cancelled or failed), so no GPU memory is kept.
import {
  ACESFilmicToneMapping,
  Color,
  DataTexture,
  DirectionalLight,
  EquirectangularReflectionMapping,
  FloatType,
  OrthographicCamera,
  PerspectiveCamera,
  RGBAFormat,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Camera,
  type Object3D,
} from 'three/src/Three.js';
import { WebGLPathTracer } from 'three-gpu-pathtracer';
import { withOneShadowRay } from './direct-light';

type Xyz = readonly [number, number, number];
/** The tracer's own shader material (three-gpu-pathtracer keeps it on its inner renderer). */
type TracerMaterial = { fragmentShader: string; needsUpdate: boolean };

/** The angle's camera, as a saved view keeps it (scene-3d/saved-views.ts ViewCamera). */
export type TraceCamera = {
  readonly mode: 'orbit' | 'walk' | 'ortho';
  readonly position: Xyz;
  readonly target: Xyz;
  readonly up: Xyz;
  readonly fov: number;
  readonly halfHeight: number | null;
};

export type TraceJob = {
  /** The 3D scene's model (copied here; the copy shares its geometry and materials, which are never disposed). */
  readonly model: Object3D;
  readonly camera: TraceCamera;
  readonly width: number;
  readonly height: number;
  /** The pass the trace stops at. */
  readonly passes: number;
  /** The light's colour, each channel 0 to 1. */
  readonly light: readonly [number, number, number];
  /** After each finished pass, with the traced canvas (its drawing buffer is kept). */
  readonly onPass?: (pass: number, canvas: HTMLCanvasElement) => void;
  readonly signal?: AbortSignal;
};

/** Over this long edge the trace is drawn in 2 x 2 tiles, so one frame stays short on a slow GPU. */
const ONE_TILE_MAX = 512;

export function cameraOf(c: TraceCamera, aspect: number): Camera {
  const cam =
    c.mode === 'ortho' && c.halfHeight !== null
      ? new OrthographicCamera(
          -c.halfHeight * aspect,
          c.halfHeight * aspect,
          c.halfHeight,
          -c.halfHeight,
          0.1,
          1e6,
        )
      : new PerspectiveCamera(c.fov, aspect, 0.5, 1e6);
  cam.position.set(...c.position);
  cam.up.set(...c.up);
  cam.lookAt(new Vector3(...c.target));
  cam.updateMatrixWorld(true);
  if ('updateProjectionMatrix' in cam) cam.updateProjectionMatrix();
  return cam;
}

/** An even sky of the light's colour: a 2 x 1 equirectangular map. */
function skyOf(light: readonly [number, number, number]): DataTexture {
  const [r, g, b] = light;
  const sky = new DataTexture(
    new Float32Array([r, g, b, 1, r, g, b, 1]),
    2,
    1,
    RGBAFormat,
    FloatType,
  );
  sky.mapping = EquirectangularReflectionMapping;
  sky.needsUpdate = true;
  return sky;
}

const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

/** The traced image as a PNG; null when the trace was cancelled. Rejects when the GPU cannot run it. */
export async function trace(job: TraceJob): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  const renderer = new WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  const sky = skyOf(job.light);
  let tracer: WebGLPathTracer | null = null;
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(job.width, job.height, false);
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.outputColorSpace = SRGBColorSpace;

    const scene = new Scene();
    scene.add(job.model.clone(true));
    scene.background = new Color(...job.light);
    scene.environment = sky;
    const camera = cameraOf(job.camera, job.width / job.height);
    const sun = new DirectionalLight(new Color(...job.light), 2);
    // Over the camera's shoulder, high up, toward the target.
    sun.position.set(job.camera.position[0], job.camera.position[1], job.camera.position[2]);
    sun.position.add(camera.up.clone().multiplyScalar(240));
    sun.target.position.set(...job.camera.target);
    scene.add(sun, sun.target);
    scene.updateMatrixWorld(true);

    tracer = new WebGLPathTracer(renderer);
    // EZD-2083: the light sampling with one shadow ray, before the shader is first compiled (direct-light.ts): the
    // first pass no longer waits minutes on a slow shader compiler (software WebGL on the GitHub runner).
    const material = (tracer as unknown as { _pathTracer?: { material?: TracerMaterial } })
      ._pathTracer?.material;
    if (material !== undefined && typeof material.fragmentShader === 'string') {
      material.fragmentShader = withOneShadowRay(material.fragmentShader);
      material.needsUpdate = true;
    }
    tracer.renderDelay = 0;
    tracer.minSamples = 0;
    tracer.fadeDuration = 0;
    tracer.dynamicLowRes = false;
    tracer.rasterizeScene = false;
    tracer.renderScale = 1;
    const tiles = Math.max(job.width, job.height) > ONE_TILE_MAX ? 2 : 1;
    tracer.tiles.set(tiles, tiles);
    tracer.setScene(scene, camera);

    let shown = 0;
    for (;;) {
      if (job.signal?.aborted) return null;
      await nextFrame();
      if (job.signal?.aborted) return null;
      tracer.renderSample();
      const pass = Math.min(job.passes, Math.floor(tracer.samples));
      if (pass > shown) {
        shown = pass;
        job.onPass?.(pass, canvas);
      }
      if (pass >= job.passes) break;
    }
    return await new Promise<Blob | null>((done, fail) =>
      canvas.toBlob((b) => (b === null ? fail(new Error('pathtracer_png')) : done(b)), 'image/png'),
    );
  } finally {
    tracer?.dispose();
    sky.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
