// EZD-3094 (spec additions 2026-12-19-model-2-5d-build-spec.md "Export": "A 3D line drawing can be placed on a sheet
// as true vector lines with hidden lines removed (see Libraries)"; "Libraries": an edge-projection add-on for three.js;
// AC-EZD-3094-1, -2). The hidden-line drawing of a 3D view: the model's 3D solids (the trial's modelGeometries, from
// @ezdraft/geometry/scene3d) seen by a camera, answered as the visible edges in drawing units (model inches at full
// size). Settled by the ticket: a parallel projection along the camera's view direction with the camera's up as the
// drawing's up (vault/build/assumptions/EZD-3094.md). Demo items are left out as in the 3D view (spec "3D view": demo
// items are hidden). Nothing is stored; the segments are worked from the model on every call. Only the hidden-line
// worker's job (app/src/workers/hidden-line-job.ts) loads this module, so the library stays in the worker's chunk.
import type { StoredObject } from '@ezdraft/geometry/schema';
import type { SolidContext } from '@ezdraft/geometry/scene3d';
import { modelLayerOf } from '@ezdraft/geometry/drawing';
import {
  modelGeometries,
  projectVisibleEdges,
  type ProjectionView,
  type SheetPoint,
  type SheetSegment,
  type Vec3,
} from '.';

/** A 3D view's camera, as the 3D view's navigation states it: model inches, x east, y north, z up. */
export type HiddenLineCamera = { position: Vec3; target: Vec3; up: Vec3 };

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (v: Vec3): Vec3 | null => {
  const n = Math.hypot(v[0], v[1], v[2]);
  return Number.isFinite(n) && n > 1e-9 ? [v[0] / n, v[1] / n, v[2] / n] : null;
};

/**
 * The drawing's axes for `camera`: right is the view direction × the camera's up, and the drawing's up is the
 * camera's up made square to the view direction. Throws when the camera has no direction or its up lies along it.
 */
export function cameraView(camera: HiddenLineCamera): ProjectionView {
  const forward = unit(sub(camera.target, camera.position));
  if (forward === null) throw new RangeError('hidden_line_camera');
  const right = unit(cross(forward, camera.up));
  if (right === null) throw new RangeError('hidden_line_camera');
  return { right, up: cross(right, forward) };
}

/**
 * Whether the 3D view hides `object` with Demo (off there): its model layer is Demo, or it has no model layer and is
 * marked for demolition (scene-3d layers.ts layerOf).
 */
export function isDemoIn3d(object: StoredObject, objects: readonly StoredObject[]): boolean {
  const layer = modelLayerOf(object, objects);
  if (layer !== null) return layer === 'demo';
  const data = object.data as { status?: unknown } | null;
  return typeof data === 'object' && data !== null && data.status === 'demo';
}

const zero = (v: number) => (v === 0 ? 0 : v);
const before = (p: SheetPoint, q: SheetPoint) => p.x - q.x || p.y - q.y;

/**
 * The segments in one order every time (the library answers them in an order and direction that change from run to
 * run): each from its lower x (then y) end, the list sorted by start then end, and -0 written as 0.
 */
export function canonicalSegments(segments: readonly SheetSegment[]): SheetSegment[] {
  return segments
    .map((s) => {
      const a = { x: zero(s.a.x), y: zero(s.a.y) };
      const b = { x: zero(s.b.x), y: zero(s.b.y) };
      return before(a, b) <= 0 ? { a, b } : { a: b, b: a };
    })
    .sort((s, t) => before(s.a, t.a) || before(s.b, t.b));
}

/**
 * The visible edges of the model's 3D solids (one floor's objects; demo items left out) seen by `camera`, hidden
 * lines removed, as 2D segments in drawing inches: x along the drawing's right, y along its up, both measured from
 * the model's origin, in canonicalSegments order. An empty model gives an empty list.
 */
export function hiddenLineDrawing(
  objects: readonly StoredObject[],
  camera: HiddenLineCamera,
  ctx: SolidContext,
): SheetSegment[] {
  const view = cameraView(camera);
  const geometries = modelGeometries(objects, ctx, (o) => !isDemoIn3d(o, objects));
  if (geometries.length === 0) return [];
  const segments = projectVisibleEdges(geometries, view);
  for (const g of geometries) g.dispose();
  return canonicalSegments(segments);
}
