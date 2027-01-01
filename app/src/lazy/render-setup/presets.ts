// EZD-3147 (2.5D build spec "Flow of one render" step 1: "the user picks a camera (saved views, presets, or the current
// 3D view)"; AC-EZD-3147-1, -2; vault/build/assumptions/EZD-3147.md "Presets", "Eye height", "Inset", "Center"): the
// Cameras panel's presets, worked out from the model and never stored. For each room, one camera from each corner of
// its outline, looking at the room's center, at one fixed eye height above the room's floor.
// - A corner is a vertex of the room's boundary where the outline turns: a repeated closing point and points on a
//   straight run are not corners.
// - The center is the outline's area centroid (for a rectangle, the middle of its box).
// - The camera stands PRESET_INSET_IN in from the corner toward the center, so it is inside the outline, not on it; a
//   corner whose inset point is outside the outline (an inside corner of an L-shaped room) has no preset.
// - Eye and target are both PRESET_EYE_HEIGHT_IN above the room's floor, so the camera looks level.
// Plan frame: inches, +x east, +y north, z up (the 3D scene's frame, scene-3d/navigation.ts).
import { parseStoredObject, type Point } from '@ezdraft/geometry';
import type { Objects } from '../../editor/model/patches';
import type { ViewCamera } from '../scene-3d/saved-views';

/** The 3D walk's default eye height, 5'-6" (scene-3d/navigation.ts DEFAULT_EYE_HEIGHT_IN; not imported: three). */
export const PRESET_EYE_HEIGHT_IN = 66;
/** The 3D view's field of view (scene-3d/navigation.ts FOV_DEG). */
export const PRESET_FOV_DEG = 50;
/** How far in from the corner the camera stands, toward the center. */
export const PRESET_INSET_IN = 12;

export type CameraPreset = {
  /** `<room id>:<corner number>`, stable while the room's outline is. */
  readonly id: string;
  readonly roomId: string;
  readonly roomName: string;
  /** 1-based, in boundary order. */
  readonly corner: number;
  readonly camera: ViewCamera;
};

const EPS = 1e-6;

/** The outline's corners: the closing repeat and points on a straight run dropped. */
export function outlineCorners(boundary: readonly Point[]): Point[] {
  const pts = [...boundary];
  while (pts.length > 1) {
    const a = pts[0]!;
    const z = pts[pts.length - 1]!;
    if (Math.abs(a.x - z.x) < EPS && Math.abs(a.y - z.y) < EPS) pts.pop();
    else break;
  }
  // Drop repeats, then points where the outline runs straight on, until none is left.
  let out = pts;
  for (let changed = true; changed && out.length >= 3; ) {
    changed = false;
    const keep: Point[] = [];
    for (let i = 0; i < out.length; i++) {
      const p = out[(i - 1 + out.length) % out.length]!;
      const c = out[i]!;
      const n = out[(i + 1) % out.length]!;
      const same = Math.abs(p.x - c.x) < EPS && Math.abs(p.y - c.y) < EPS;
      const cross = (c.x - p.x) * (n.y - c.y) - (c.y - p.y) * (n.x - c.x);
      if (same || Math.abs(cross) < EPS) changed = true;
      else keep.push(c);
    }
    if (changed) out = keep;
  }
  return out.length >= 3 ? out : [];
}

/** The outline's area centroid (its box's middle when it has no area). */
export function outlineCenter(pts: readonly Point[]): Point {
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    const cross = p.x * q.y - q.x * p.y;
    a2 += cross;
    cx += (p.x + q.x) * cross;
    cy += (p.y + q.y) * cross;
  }
  if (Math.abs(a2) < EPS) {
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  }
  return { x: cx / (3 * a2), y: cy / (3 * a2) };
}

/** Strictly inside the outline (even-odd). */
export function insideOutline(pts: readonly Point[], at: Point): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!;
    const b = pts[j]!;
    if (a.y > at.y !== b.y > at.y) {
      const x = ((b.x - a.x) * (at.y - a.y)) / (b.y - a.y) + a.x;
      if (at.x < x) inside = !inside;
    }
  }
  return inside;
}

/** The presets of one outline on a floor at `level` inches. */
export function outlinePresets(
  boundary: readonly Point[],
  level: number,
): { corner: number; camera: ViewCamera }[] {
  const corners = outlineCorners(boundary);
  if (corners.length === 0) return [];
  const center = outlineCenter(corners);
  const z = level + PRESET_EYE_HEIGHT_IN;
  const out: { corner: number; camera: ViewCamera }[] = [];
  corners.forEach((c, i) => {
    const dx = center.x - c.x;
    const dy = center.y - c.y;
    const d = Math.hypot(dx, dy);
    if (d <= PRESET_INSET_IN) return;
    const at = { x: c.x + (dx / d) * PRESET_INSET_IN, y: c.y + (dy / d) * PRESET_INSET_IN };
    if (!insideOutline(corners, at)) return;
    out.push({
      corner: i + 1,
      camera: {
        mode: 'orbit',
        position: [at.x, at.y, z],
        target: [center.x, center.y, z],
        up: [0, 0, 1],
        fov: PRESET_FOV_DEG,
        halfHeight: null,
        eyeHeight: null,
      },
    });
  });
  return out;
}

/** Every room's presets, rooms in model order; `levelOf` gives a floor's height in inches (0 when unknown). */
export function cameraPresets(
  objects: Objects,
  levelOf: (floorId: string) => number = () => 0,
): CameraPreset[] {
  const out: CameraPreset[] = [];
  for (const [id, v] of objects) {
    if (v.type !== 'room') continue;
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (!r.ok || r.object.type !== 'room') continue;
    const room = r.object.data;
    for (const p of outlinePresets(room.geometry.boundary, levelOf(room.level))) {
      out.push({
        id: `${id}:${p.corner}`,
        roomId: id,
        roomName: room.attributes.name,
        corner: p.corner,
        camera: p.camera,
      });
    }
  }
  return out;
}
