// EZD-3044 (2.5D build spec "Generated views > Elevations": "Shows the wall outline, floor line, openings"; "Ceiling
// outline follows the ceiling type: soffits, trays and vaults show at their heights"; AC-EZD-3044-1 to -4;
// vault/build/assumptions/EZD-3044.md): one wall face's elevation as a drawing list, in elevation inches (x left to
// right for the viewer inside the room, EZD-3016; y up from the floor). Pure, no DOM.
// - The wall outline: the face's inside length by the wall's height, the top following wallTopProfile where the wall
//   is cut under a slope (cut pen, the wall's status as its layer).
// - The floor line at y 0, FLOOR_LINE_OVERHANG_IN past both ends.
// - Each opening on the wall as the sheet elevations draw it (wall-elevation.ts: a rectangle in the beyond pen, no
//   leaf), at the face frame's x of its offset, from its sill to sill + height (doors, garage doors and cased openings
//   from 0). The opening's status is its layer, so a demo opening draws in the demo style.
// - The ceiling outline of the room the face bounds, from roomCeilingRecord (EZD-3010): a flat line at the ceiling
//   height; a tray steps up by its step height across its inset's extent along the wall; a vault follows the room's
//   sloped ceiling along the face; each soffit with an edge on this face drops the line to its underside across that
//   edge, and is drawn as a rectangle from its underside to the ceiling.
import { roomCeilingRecord, type CeilingRecord } from '../ceiling/record';
import { slopeBends, slopedCeiling, wallTopProfile } from '../ceiling/wall-top';
import type { DrawingItem, DrawingLayer, DrawingList, LineWeightRole } from '../drawing/types';
import type { ModelObject, ObjectStatus, Point } from '../schema';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { offsetOfPoint, wallDirection, type WallFaceSide } from '../walls/frame';
import { wallFaceLines, wallLength, type WallObject } from '../walls/wall';
import { elevationFaces, type ElevationFace } from './faces';
import { elevationFrameOf, type Frame } from './orientation';
import { alongFace } from './wall-elevation';

const tol = COMPARISON_TOLERANCE_IN;

/** How far the floor line runs past each end of the wall outline, inches. */
export const FLOOR_LINE_OVERHANG_IN = 6;

/** Opening kinds drawn from the floor whatever their stored sill. */
const FROM_FLOOR = new Set(['door', 'garage_door', 'cased_opening']);

export type FaceElevationOpening = {
  readonly objectId: string;
  readonly kind: string;
  readonly status: ObjectStatus;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  readonly items: DrawingItem[];
};

export type FaceElevationSoffit = {
  readonly soffitId: string;
  readonly x0: number;
  readonly x1: number;
  /** Its underside, inches above the floor. */
  readonly bottom: number;
  /** The ceiling height it drops from. */
  readonly top: number;
};

export type FaceElevationCeiling = {
  readonly roomId: string;
  readonly kind: CeilingRecord['kind'];
  /** The ceiling outline left to right over [0, inside length]; a step is two points at one x. */
  readonly profile: Point[];
  readonly soffits: FaceElevationSoffit[];
};

export type FaceElevation = DrawingList & {
  readonly wallId: string;
  readonly side: WallFaceSide;
  readonly insideLength: number;
  readonly height: number;
  readonly frame: Frame;
  /** The wall outline, closed, counter-clockwise from (0, 0): the floor, the right end, the top right to left. */
  readonly outline: Point[];
  readonly floorLine: { readonly from: Point; readonly to: Point };
  readonly openings: FaceElevationOpening[];
  /** Null when the face bounds no room. */
  readonly ceiling: FaceElevationCeiling | null;
  /** The highest point drawn, inches (the wall top, a tray or a vault's ridge). */
  readonly top: number;
  // `items` (DrawingList): every line above, in drawing order: outline, floor line, openings, ceiling.
};

type Room = Extract<ModelObject, { type: 'room' }>;
type Opening = Extract<ModelObject, { type: 'opening' }>;
const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function layerOf(status: unknown): ObjectStatus {
  return status === 'existing' || status === 'demo' || status === 'new' ? status : 'new';
}

// A straight piece of a profile from (x0, y0) to (x1, y1).
type Span = { x0: number; x1: number; y0: number; y1: number };
const yAt = (s: Span, x: number) =>
  s.x1 - s.x0 <= tol ? s.y0 : s.y0 + ((s.y1 - s.y0) * (x - s.x0)) / (s.x1 - s.x0);

// Spans through points sorted by x (a function of x; equal x gives a zero-width span, dropped).
function spansOf(points: readonly Point[]): Span[] {
  const out: Span[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (b.x - a.x > tol) out.push({ x0: a.x, x1: b.x, y0: a.y, y1: b.y });
  }
  return out;
}

// The spans cut to [0, L].
function clipSpans(spans: readonly Span[], L: number): Span[] {
  const out: Span[] = [];
  for (const s of spans) {
    const x0 = Math.max(0, s.x0);
    const x1 = Math.min(L, s.x1);
    if (x1 - x0 <= tol) continue;
    out.push({ x0, x1, y0: yAt(s, x0), y1: yAt(s, x1) });
  }
  return out;
}

// The polyline of spans left to right, with an upright step where one span ends at a different height from the next;
// points on one straight line are merged.
function polylineOf(spans: readonly Span[]): Point[] {
  const out: Point[] = [];
  const push = (p: Point) => {
    const last = out[out.length - 1];
    if (last !== undefined && Math.abs(last.x - p.x) <= tol && Math.abs(last.y - p.y) <= tol)
      return;
    const prev = out[out.length - 2];
    if (prev !== undefined && last !== undefined && Math.abs(p.x - prev.x) > tol) {
      const onLine = prev.y + ((p.y - prev.y) * (last.x - prev.x)) / (p.x - prev.x);
      const between = last.x > prev.x + tol && last.x < p.x - tol;
      if (between && Math.abs(onLine - last.y) <= tol) out.pop();
    }
    out.push(p);
  };
  for (const s of spans) {
    push({ x: s.x0, y: s.y0 });
    push({ x: s.x1, y: s.y1 });
  }
  return out;
}

// Spans cut at every x in `cuts`.
function splitAt(spans: readonly Span[], cuts: readonly number[]): Span[] {
  const out: Span[] = [];
  for (const s of spans) {
    const xs = [s.x0, ...cuts.filter((c) => c > s.x0 + tol && c < s.x1 - tol), s.x1].sort(
      (a, b) => a - b,
    );
    for (let i = 0; i + 1 < xs.length; i++)
      out.push({ x0: xs[i]!, x1: xs[i + 1]!, y0: yAt(s, xs[i]!), y1: yAt(s, xs[i + 1]!) });
  }
  return out;
}

/** Elevation x range [a, b] (a <= b) of offsets s0..s1 on the face, clipped to [0, L]; null when nothing is left. */
function xRange(frame: Frame, s0: number, s1: number, L: number): [number, number] | null {
  const a = frame.offset + frame.along * s0;
  const b = frame.offset + frame.along * s1;
  const lo = Math.max(0, Math.min(a, b));
  const hi = Math.min(L, Math.max(a, b));
  return hi - lo > tol ? [lo, hi] : null;
}

// The ceiling's base outline (before soffits) as spans over [0, L].
function baseCeiling(
  rec: CeilingRecord,
  room: Room,
  wall: WallObject,
  side: WallFaceSide,
  frame: Frame,
  L: number,
  walls: readonly WallObject[],
): Span[] {
  const H = rec.height;
  const flat: Span[] = [{ x0: 0, x1: L, y0: H, y1: H }];
  if (rec.kind === 'vaulted') {
    const h = slopedCeiling(room, walls);
    const u = wallDirection(wall);
    if (h === null || u === null) return flat;
    const face = wallFaceLines(wall.data)[side];
    const length = wallLength(wall.data.geometry);
    // The face line's points by offset s from the wall's start (the face line starts at the wall's start offset).
    const at = (s: number): Point => ({ x: face.start.x + u.x * s, y: face.start.y + u.y * s });
    const sOf = (x: number) => (x - frame.offset) / frame.along;
    const xs = new Set<number>([0, L]);
    // Bends along the whole wall line, then mapped to this face's x.
    const far = Math.max(length, Math.abs(sOf(0)), Math.abs(sOf(L))) + 1;
    for (const s of slopeBends(
      room,
      { x: face.start.x - u.x * far, y: face.start.y - u.y * far },
      u,
      3 * far,
    )) {
      const x = frame.offset + frame.along * (s - far);
      if (x > tol && x < L - tol) xs.add(x);
    }
    const pts = [...xs].sort((a, b) => a - b).map((x) => ({ x, y: h(at(sOf(x))) }));
    return spansOf(pts);
  }
  if (rec.kind === 'tray' && rec.tray !== null && rec.tray.inset.length > 0) {
    const ss = rec.tray.inset.map((p) => offsetOfPoint(wall, p));
    const r = xRange(frame, Math.min(...ss), Math.max(...ss), L);
    if (r === null) return flat;
    const up = H + rec.tray.stepHeight;
    return clipSpans(
      [
        { x0: 0, x1: r[0], y0: H, y1: H },
        { x0: r[0], x1: r[1], y0: up, y1: up },
        { x0: r[1], x1: L, y0: H, y1: H },
      ],
      L,
    );
  }
  return flat;
}

// The x range on this face of each soffit with an outline edge on the face (within the sheet's 1" hosting gap).
function faceSoffits(
  rec: CeilingRecord,
  wall: WallObject,
  side: WallFaceSide,
  frame: Frame,
  L: number,
): FaceElevationSoffit[] {
  const out: FaceElevationSoffit[] = [];
  for (const s of rec.soffits) {
    const ring = s.outline;
    const on: number[] = [];
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]!;
      if (alongFace(wall, side, p, q)) on.push(offsetOfPoint(wall, p), offsetOfPoint(wall, q));
    });
    if (on.length === 0) continue;
    const r = xRange(frame, Math.min(...on), Math.max(...on), L);
    if (r === null) continue;
    out.push({ soffitId: s.soffitId, x0: r[0], x1: r[1], bottom: s.underside, top: rec.height });
  }
  return out;
}

function ceilingOf(
  room: Room,
  objects: readonly ModelObject[],
  wall: WallObject,
  side: WallFaceSide,
  frame: Frame,
  L: number,
  walls: readonly WallObject[],
): FaceElevationCeiling {
  const rec = roomCeilingRecord(room, objects);
  const soffits = faceSoffits(rec, wall, side, frame, L);
  const cuts = soffits.flatMap((s) => [s.x0, s.x1]);
  const spans = splitAt(baseCeiling(rec, room, wall, side, frame, L, walls), cuts).map((sp) => {
    const mid = (sp.x0 + sp.x1) / 2;
    const over = soffits.filter((s) => mid > s.x0 && mid < s.x1);
    if (over.length === 0) return sp;
    const y = Math.min(...over.map((s) => s.bottom));
    return { ...sp, y0: y, y1: y };
  });
  return { roomId: room.id, kind: rec.kind, profile: polylineOf(spans), soffits };
}

/**
 * The elevation of one face of a wall, as the viewer inside the room it bounds sees it; null when the wall is not in
 * the model or has no length.
 */
export function wallFaceElevation(
  objects: readonly ModelObject[],
  wallId: string,
  side: WallFaceSide,
): FaceElevation | null {
  const wall = objects.find((o): o is WallObject => o.type === 'wall' && sameId(o.id, wallId));
  if (wall === undefined || wallDirection(wall) === null) return null;
  const level = wall.data.level.toLowerCase();
  const walls = objects.filter(
    (o): o is WallObject => o.type === 'wall' && o.data.level.toLowerCase() === level,
  );
  const face: ElevationFace | undefined = elevationFaces(objects, wall.data.level).find(
    (f) => f.side === side && sameId(f.wallId, wall.id),
  );
  const frame = face?.frame ?? elevationFrameOf(wall, side, walls);
  const L = face?.insideLength ?? wallLength(wall.data.geometry);
  const H = wall.data.attributes.height;
  const X = (s: number) => frame.offset + frame.along * s;
  const items: DrawingItem[] = [];
  const line = (
    objectId: string,
    layer: DrawingLayer,
    role: LineWeightRole,
    from: Point,
    to: Point,
  ) => items.push({ kind: 'line', layer, objectId, role, from, to });
  const polyline = (
    objectId: string,
    layer: DrawingLayer,
    role: LineWeightRole,
    pts: readonly Point[],
  ) => {
    for (let i = 0; i + 1 < pts.length; i++) line(objectId, layer, role, pts[i]!, pts[i + 1]!);
  };
  const rect = (
    objectId: string,
    layer: DrawingLayer,
    role: LineWeightRole,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ) =>
    polyline(objectId, layer, role, [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
      { x: x0, y: y0 },
    ]);

  // The outline's top: the wall's own height, or its cut profile mapped to this face and clipped to [0, L].
  const profile = wallTopProfile(wall, objects);
  const topSpans: Span[] =
    profile === null
      ? [{ x0: 0, x1: L, y0: H, y1: H }]
      : clipSpans(spansOf(profile.map(([s, y]) => ({ x: X(s), y })).sort((a, b) => a.x - b.x)), L);
  // A cut profile that does not reach an end (an end past the stored line) keeps the end's nearest height.
  const top = polylineOf(topSpans.length > 0 ? topSpans : [{ x0: 0, x1: L, y0: H, y1: H }]);
  const first = top[0]!;
  const last = top[top.length - 1]!;
  if (first.x > tol) top.unshift({ x: 0, y: first.y });
  if (last.x < L - tol) top.push({ x: L, y: last.y });
  const outline: Point[] = [{ x: 0, y: 0 }, { x: L, y: 0 }, ...[...top].reverse()];
  const wallLayer = layerOf(wall.data.status);
  polyline(wall.id, wallLayer, 'cut', [...outline, { x: 0, y: 0 }]);

  const floorLine = {
    from: { x: -FLOOR_LINE_OVERHANG_IN, y: 0 },
    to: { x: L + FLOOR_LINE_OVERHANG_IN, y: 0 },
  };
  line(wall.id, 'rooms', 'cut', floorLine.from, floorLine.to);

  const openings: FaceElevationOpening[] = [];
  for (const o of objects) {
    if (o.type !== 'opening') continue;
    const op = o as Opening;
    const host = op.data.geometry.hostWallId;
    if (host === null || !sameId(host, wall.id)) continue;
    const s = op.data.geometry.offset ?? offsetOfPoint(wall, op.data.geometry.center);
    const { kind, width, height, sillHeight } = op.data.attributes;
    const a = X(s - width / 2);
    const b = X(s + width / 2);
    const x0 = Math.min(a, b);
    const x1 = Math.max(a, b);
    const y0 = FROM_FLOOR.has(kind) ? 0 : sillHeight;
    const y1 = y0 + height;
    const status = layerOf(op.data.status);
    const at = items.length;
    rect(op.id, status, 'beyond', x0, y0, x1, y1);
    openings.push({ objectId: op.id, kind, status, x0, x1, y0, y1, items: items.slice(at) });
  }

  let ceiling: FaceElevationCeiling | null = null;
  const room =
    face === undefined
      ? undefined
      : objects.find((o): o is Room => o.type === 'room' && sameId(o.id, face.roomId));
  if (room !== undefined) {
    ceiling = ceilingOf(room, objects, wall, side, frame, L, walls);
    const roomLayer = layerOf(room.data.status);
    polyline(room.id, roomLayer, 'cut', ceiling.profile);
    for (const sf of ceiling.soffits) {
      const so = objects.find((o) => sameId(o.id, sf.soffitId));
      rect(
        sf.soffitId,
        layerOf((so?.data as { status?: unknown } | undefined)?.status),
        'beyond',
        sf.x0,
        sf.bottom,
        sf.x1,
        sf.top,
      );
    }
  }

  const ys = [
    ...outline.map((p) => p.y),
    ...(ceiling?.profile.map((p) => p.y) ?? []),
    ...openings.map((o) => o.y1),
  ];
  return {
    level: wall.data.level,
    omitted: [],
    wallId: wall.id,
    side,
    insideLength: L,
    height: H,
    frame,
    outline,
    floorLine,
    openings,
    ceiling,
    top: Math.max(...ys),
    items,
  };
}
