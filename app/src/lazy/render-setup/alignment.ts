// EZD-1107 (S08 Controls "Align to model (not in mockup) | Preview area, when the source is a site photo | Optional
// camera match: user drags 4 photo corners to model corners so geometry and placement stay exact. | Optional. Photo +
// text instruction renders without it."; S08 Decision 5; S08 Data shown "inputs (angle, photo, alignment if any, ...)";
// vault/build/assumptions/EZD-1107.md Settled "Align to model" ("Four handles on four room corners of the model
// overlay, dragged onto the photo; stored as four pairs (model point xyz, photo px) in render.inputs; the guide camera
// is solved from them") and "Numbers for tests"). Pure: the four pairs, the camera solved from them, the photo's pixel
// under a pointer, and the render inputs the setup gives Generate (EZD-1109 spreads them into RenderRequest.inputs).
//
// Camera convention (as the 3D scene's perspective camera, three.js): model inches, z up; `fov` is the vertical field
// of view in degrees; the principal point is the photo's centre and pixels are square. A model point P is seen at
//   u = W/2 + F·(d·r)/(d·f),  v = H/2 − F·(d·c)/(d·f),  d = P − position,  F = (H/2)/tan(fov/2),
// with f the unit view direction (target − position), r = f × up and c = r × f.
// The four model corners are a room's floor corners, so they lie on one plane (z = the floor's level): the solve is a
// plane-to-photo homography, the focal length from the orthogonality and equal length of the plane's two axes in the
// camera (Zhang), then the pose.
import type { ViewCamera } from '../scene-3d/saved-views';
import type { Angle, RenderSetupState } from './angle';

export type Xyz = readonly [number, number, number];
export type Px = readonly [number, number];
export type ImageSize = { readonly width: number; readonly height: number };

/** One pair: a model point (inches) and where it is in the photo (the photo's own pixels, from its top left). */
export type AlignCorner = { readonly model: Xyz; readonly photo: Px };

export type Alignment = {
  readonly sitePhotoId: string;
  /** The photo's pixel size the corners are measured in (its display copy). */
  readonly image: ImageSize;
  readonly corners: readonly AlignCorner[];
  /** The guide camera solved from the corners; null when they give none (three in a line, a corner behind). */
  readonly camera: ViewCamera | null;
};

export const ALIGN_CORNERS = 4;

type V3 = [number, number, number];
const sub = (a: readonly number[], b: readonly number[]): V3 => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
const add = (a: readonly number[], b: readonly number[]): V3 => [a[0]! + b[0]!, a[1]! + b[1]!, a[2]! + b[2]!];
const scale = (a: readonly number[], s: number): V3 => [a[0]! * s, a[1]! * s, a[2]! * s];
const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const cross = (a: readonly number[], b: readonly number[]): V3 => [
  a[1]! * b[2]! - a[2]! * b[1]!,
  a[2]! * b[0]! - a[0]! * b[2]!,
  a[0]! * b[1]! - a[1]! * b[0]!,
];
const norm = (a: readonly number[]) => Math.sqrt(dot(a, a));
const unit = (a: readonly number[]): V3 => scale(a, 1 / norm(a));

const focalOf = (camera: Pick<ViewCamera, 'fov'>, image: ImageSize) =>
  image.height / 2 / Math.tan((camera.fov * Math.PI) / 360);

/** The camera's axes: r (right), c (up on the photo), f (forward). */
function axes(camera: Pick<ViewCamera, 'position' | 'target' | 'up'>) {
  const f = unit(sub(camera.target, camera.position));
  const r = unit(cross(f, camera.up));
  const c = cross(r, f);
  return { r, c, f };
}

/** Where a model point shows in a photo of `image` size taken by `camera`; null when it is behind the camera. */
export function projectPoint(camera: ViewCamera, image: ImageSize, p: Xyz): Px | null {
  const { r, c, f } = axes(camera);
  const d = sub(p, camera.position);
  const z = dot(d, f);
  if (!(z > 1e-9)) return null;
  const F = focalOf(camera, image);
  return [image.width / 2 + (F * dot(d, r)) / z, image.height / 2 - (F * dot(d, c)) / z];
}

// Solves A·x = b (n×n) by Gaussian elimination with partial pivoting; null when singular.
function solveLinear(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let i = col + 1; i < n; i += 1) if (Math.abs(m[i]![col]!) > Math.abs(m[pivot]![col]!)) pivot = i;
    if (Math.abs(m[pivot]![col]!) < 1e-12) return null;
    [m[col], m[pivot]] = [m[pivot]!, m[col]!];
    for (let i = col + 1; i < n; i += 1) {
      const k = m[i]![col]! / m[col]![col]!;
      for (let j = col; j <= n; j += 1) m[i]![j]! -= k * m[col]![j]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i -= 1) {
    let s = m[i]![n]!;
    for (let j = i + 1; j < n; j += 1) s -= m[i]![j]! * x[j]!;
    x[i] = s / m[i]![i]!;
  }
  return x;
}

// The 3×3 homography (row major, h33 = 1) taking plane points (X, Y) to photo points (x, y).
function homography(from: readonly (readonly [number, number])[], to: readonly Px[]): number[] | null {
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i += 1) {
    const [X, Y] = from[i]!;
    const [x, y] = to[i]!;
    a.push([X, Y, 1, 0, 0, 0, -x * X, -x * Y]);
    b.push(x);
    a.push([0, 0, 0, X, Y, 1, -y * X, -y * Y]);
    b.push(y);
  }
  const h = solveLinear(a, b);
  return h === null ? null : [...h, 1];
}

/**
 * The guide camera from four model points on one level (a room's floor corners) and where each is in the photo.
 * Null when they give no camera: not four, not on one level, three in a line, or no real focal length.
 */
export function solveCamera(corners: readonly AlignCorner[], image: ImageSize): ViewCamera | null {
  if (corners.length !== ALIGN_CORNERS || !(image.width > 0 && image.height > 0)) return null;
  const level = corners[0]!.model[2];
  if (corners.some((k) => Math.abs(k.model[2] - level) > 1e-6)) return null;
  // Plane points about their centre (in front of the camera, so h33 is not near 0), photo points about the photo's
  // centre with y up.
  const cx = corners.reduce((s, k) => s + k.model[0], 0) / 4;
  const cy = corners.reduce((s, k) => s + k.model[1], 0) / 4;
  const span = Math.max(...corners.map((k) => Math.hypot(k.model[0] - cx, k.model[1] - cy)));
  if (!(span > 1e-9)) return null;
  const plane = corners.map((k) => [(k.model[0] - cx) / span, (k.model[1] - cy) / span] as const);
  const half = Math.max(image.width, image.height) / 2;
  const photo = corners.map(
    (k) => [(k.photo[0] - image.width / 2) / half, -(k.photo[1] - image.height / 2) / half] as const,
  );
  const h = homography(plane, photo);
  if (h === null) return null;
  const h1 = [h[0]!, h[3]!, h[6]!];
  const h2 = [h[1]!, h[4]!, h[7]!];
  const h3 = [h[2]!, h[5]!, h[8]!];
  // With w = 1/F²: orthogonal axes  (h1x·h2x + h1y·h2y)·w + h1z·h2z = 0,
  //                equal lengths    (h1x² + h1y² − h2x² − h2y²)·w + (h1z² − h2z²) = 0; least squares over both.
  const eq = [
    [h1[0]! * h2[0]! + h1[1]! * h2[1]!, h1[2]! * h2[2]!],
    [h1[0]! ** 2 + h1[1]! ** 2 - h2[0]! ** 2 - h2[1]! ** 2, h1[2]! ** 2 - h2[2]! ** 2],
  ];
  const aa = eq.reduce((s, [p]) => s + p! * p!, 0);
  if (!(aa > 1e-18)) return null;
  const w = -eq.reduce((s, [p, q]) => s + p! * q!, 0) / aa;
  if (!(w > 0)) return null;
  const F = 1 / Math.sqrt(w);
  const kinv = (v: number[]): V3 => [v[0]! / F, v[1]! / F, v[2]!];
  const k1 = kinv(h1);
  const k2 = kinv(h2);
  let lambda = (norm(k1) + norm(k2)) / 2;
  // The plane's centre must be in front of the camera.
  if (h3[2]! / lambda < 0) lambda = -lambda;
  const c1 = scale(k1, 1 / lambda);
  const c2raw = scale(k2, 1 / lambda);
  const t = scale(kinv(h3), 1 / lambda);
  // Nearest orthonormal pair (half the error each way), then the third column; the rows (r, c, f) are left handed.
  const e1 = unit(c1);
  const e2 = unit(c2raw);
  const bis = unit(add(e1, e2));
  const perp = unit(sub(e1, e2));
  const s = Math.SQRT1_2;
  const a1 = add(scale(bis, s), scale(perp, s));
  const a2 = sub(scale(bis, s), scale(perp, s));
  const a3 = scale(cross(a1, a2), -1);
  // Camera axes in model terms: r = row 0, c = row 1, f = row 2 of R = [a1 a2 a3].
  const r: V3 = [a1[0], a2[0], a3[0]];
  const c: V3 = [a1[1], a2[1], a3[1]];
  const f: V3 = [a1[2], a2[2], a3[2]];
  // t = R·(O − position) in plane units, O the plane's centre at the level.
  const back = add(add(scale(r, t[0]), scale(c, t[1])), scale(f, t[2]));
  const position = sub([cx, cy, level], scale(back, span));
  const depth = t[2] * span;
  const target = add(position, scale(f, depth));
  // F above is in units of half the photo's longer side; the vertical field of view is over half its height.
  const vfov = (2 * Math.atan(image.height / 2 / half / F) * 180) / Math.PI;
  if (!Number.isFinite(vfov) || !position.every(Number.isFinite)) return null;
  return {
    mode: 'orbit',
    position,
    target,
    up: c,
    fov: vfov,
    halfHeight: null,
    eyeHeight: null,
  };
}

/** The four corners with the camera solved from them, for a photo of that size. */
export function alignmentOf(
  sitePhotoId: string,
  image: ImageSize,
  corners: readonly AlignCorner[],
): Alignment {
  return { sitePhotoId, image, corners, camera: solveCamera(corners, image) };
}

/** A box on the page (getBoundingClientRect). */
export type Box = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };

// The photo is drawn whole and centred in its box (object-fit: contain).
function fit(box: Box, image: ImageSize) {
  const s = Math.min(box.width / image.width, box.height / image.height);
  return {
    s,
    x: box.left + (box.width - image.width * s) / 2,
    y: box.top + (box.height - image.height * s) / 2,
  };
}

/** The photo's pixel under a page point, kept inside the photo. */
export function photoPxAt(client: { x: number; y: number }, box: Box, image: ImageSize): Px {
  const k = fit(box, image);
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
  return [clamp((client.x - k.x) / k.s, image.width), clamp((client.y - k.y) / k.s, image.height)];
}

/** Where a photo pixel is drawn, from the box's top left (for the handles). */
export function boxPxOf(p: Px, box: Pick<Box, 'width' | 'height'>, image: ImageSize): Px {
  const k = fit({ left: 0, top: 0, width: box.width, height: box.height }, image);
  return [k.x + p[0] * k.s, k.y + p[1] * k.s];
}

/**
 * Where the four handles start before they are dragged: a floor-like quadrilateral in the photo's lower half, in the
 * corners' order (Settled "Align to model"; vault/build/assumptions/EZD-1107.md Open "Handle start").
 */
export function startHandles(image: ImageSize): Px[] {
  const { width: w, height: h } = image;
  return [
    [0.15 * w, 0.9 * h],
    [0.85 * w, 0.9 * h],
    [0.7 * w, 0.6 * h],
    [0.3 * w, 0.6 * h],
  ];
}

/** The alignment the setup holds for its chosen photo; null for any other angle, or a different photo. */
export function alignmentFor(state: Pick<RenderSetupState, 'angle' | 'alignment'>): Alignment | null {
  const a = state.alignment ?? null;
  if (a === null || state.angle?.kind !== 'photo' || state.angle.sitePhotoId !== a.sitePhotoId) return null;
  return a;
}

/**
 * The render's inputs from the setup (03c render "inputs (angle, photo, alignment if any, ...)"): an unsaved camera
 * (Model view, Current 3D camera; EZD-1101 Settled "the camera then lives in inputs"), and the four pairs with their
 * camera when the photo is aligned. An unaligned photo has no alignment key: it renders with no alignment step
 * (S08 Decision 5).
 */
export function renderInputs(state: Pick<RenderSetupState, 'angle' | 'alignment'>): Record<string, unknown> {
  const angle: Angle | null = state.angle;
  if (angle === null) return {};
  if (angle.kind === 'camera') return { camera: angle.camera };
  const alignment = alignmentFor(state);
  if (alignment === null) return {};
  return {
    alignment: {
      image: { width: alignment.image.width, height: alignment.image.height },
      corners: alignment.corners.map((k) => ({ model: [...k.model], photo: [...k.photo] })),
      camera: alignment.camera,
    },
  };
}
