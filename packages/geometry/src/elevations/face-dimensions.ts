// EZD-3047 (2.5D build spec "Generated views > Elevations", Dimensions: wall height; base cabinet height and counter
// height; wall cabinet height and top; height to center of each device; overall inside length; "Units: ... The UI
// shows feet and inches to 1/8""; AC-EZD-3047-1 to -4; vault/build/assumptions/EZD-3047.md): the dimensions drawn on
// one wall face's elevation, in elevation inches (x left to right for the viewer inside the room, EZD-3016; y up from
// the floor). Pure, no DOM.
// - Each dimension measures between two points (`from`, `to`) and carries its text, written by the length formatter
//   (length.ts formatLength) at 1/8": the length is rounded half up to 1/8" first, then written at the formatter's
//   1/16" denominator, so no sixteenth shows.
// - Its items are in the dimension style of dimensions/items.ts (the `dimensions` layer, the dimension pen, extension
//   lines out to the line, the line broken for its text, end ticks across it, DM Mono text at the dimension paper
//   size), all on the `dimensions` drawing layer, so the Dimensions model layer hides them.
// - Placement: the wall height on the left of the wall, the overall inside length under the floor line; the cabinet
//   heights in lanes to the right of the wall, each measured at the right edge of the rightmost cabinet (or counter)
//   with that height; each device's height from the floor to its centre on a line just right of its symbol. One
//   dimension per distinct base height, counter height, wall cabinet height and wall cabinet top on the face; one per
//   device, even where several devices share a height.
import { DRAWING_FONTS, measureTextPt } from '../drawing/text';
import type { DrawingItem } from '../drawing/types';
import { SYMBOL_RADIUS_IN } from '../drawing/symbols';
import { GAP_PAD_EM, TICK_HALF_EM, type AnnotationScale } from '../dimensions/items';
import { formatLength } from '../length';
import { DIMENSION_PAPER_SIZE, PAPER_SIZE_IN, type ModelObject, type Point } from '../schema';
import { add } from '../vec';
import type { WallFaceSide } from '../walls/frame';
import { faceCabinets } from './face-cabinets';
import { faceDevices } from './face-devices';
import { wallFaceElevation } from './face-elevation';

/** The elevation canvas's annotation scale: a printed point is 0.5 model inches, as the symbols' text (symbols.ts). */
export const ELEVATION_ANNOTATION_SCALE: AnnotationScale = { paperPtPerIn: 72, modelInPerPt: 0.5 };
/** The wall height's line, this far left of the wall's left end. */
export const ELEVATION_WALL_HEIGHT_OFFSET_IN = 12;
/** The overall inside length's line, this far under the floor line. */
export const ELEVATION_LENGTH_OFFSET_IN = 12;
/** The cabinet heights' lanes: the first this far right of the wall's right end, each next one this much further. */
export const ELEVATION_CABINET_LANE_IN = 12;
/** A device's height line, this far right of its centre (clear of its symbol); a stacked device's line steps out by it. */
export const ELEVATION_DEVICE_OFFSET_IN = SYMBOL_RADIUS_IN + 4;

export type ElevationDimensionKind =
  | 'wall_height'
  | 'inside_length'
  | 'base_cabinet_height'
  | 'counter_height'
  | 'wall_cabinet_height'
  | 'wall_cabinet_top'
  | 'device_height';

export type ElevationDimension = {
  readonly kind: ElevationDimensionKind;
  /** The object it measures: the wall, a cabinet, the counter's first cabinet, or the device. */
  readonly objectId: string;
  /** The two measured points. */
  readonly from: Point;
  readonly to: Point;
  /** Inches between them. */
  readonly length: number;
  readonly text: string;
  readonly items: DrawingItem[];
};

const FONT = 'dm-mono-400' as const;
const tol = 1e-6;
// Half-up rounding margin, as the formatter's own (length.ts DISPLAY_ROUNDING_MARGIN_IN).
const ROUNDING_MARGIN_IN = 1e-6;

/** A length's text in feet and inches to 1/8" (the 2.5D build spec's UI precision), by the length formatter. */
export function formatElevationLength(inches: number): string {
  const eighths = Math.floor((inches + ROUNDING_MARGIN_IN) * 8 + 0.5) / 8;
  return formatLength(eighths, 16);
}


function readingDeg(d: Point): number {
  let deg = (Math.atan2(d.y, d.x) * 180) / Math.PI;
  if (deg <= -90) deg += 180;
  else if (deg > 90) deg -= 180;
  return deg;
}

// The items of a dimension measuring from -> to, its line `offset` inches out along `normal` (a unit vector).
// EZD-3053: exported as elevationDimension for the run side elevations (run-side-elevation.ts).
export function elevationDimension(
  kind: ElevationDimensionKind,
  objectId: string,
  from: Point,
  to: Point,
  normal: Point,
  offset: number,
  scale: AnnotationScale,
): ElevationDimension | null {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (!(length > tol)) return null;
  const dir = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const text = formatElevationLength(length);
  const sizePt = PAPER_SIZE_IN[DIMENSION_PAPER_SIZE] * scale.paperPtPerIn;
  const em = sizePt * scale.modelInPerPt;
  const widthPt = measureTextPt(DRAWING_FONTS[FONT], text, sizePt);
  const widthIn = widthPt * scale.modelInPerPt;
  const items: DrawingItem[] = [];
  const line = (a: Point, b: Point) =>
    items.push({ kind: 'line', role: 'dimension', layer: 'dimensions', objectId, from: a, to: b });
  const a = add(from, normal, offset);
  const b = add(to, normal, offset);
  if (Math.abs(offset) > tol) {
    line(from, a);
    line(to, b);
  }
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const half = widthIn / 2 + GAP_PAD_EM * em;
  let at = mid;
  if (2 * half < length) {
    line(a, add(mid, dir, -half));
    line(add(mid, dir, half), b);
  } else {
    line(a, b);
    at = add(mid, normal, em);
  }
  for (const p of [a, b])
    line(add(p, normal, -TICK_HALF_EM * em), add(p, normal, TICK_HALF_EM * em));
  items.push({
    kind: 'text',
    layer: 'dimensions',
    objectId,
    text,
    font: FONT,
    sizePt,
    widthPt,
    at,
    rotationDeg: readingDeg(dir),
    align: 'center',
  });
  return { kind, objectId, from, to, length, text, items };
}

const LEFT = { x: -1, y: 0 };
const RIGHT = { x: 1, y: 0 };
const DOWN = { x: 0, y: -1 };

// One entry per distinct value of `key` (within 1/64"), keeping the item with the largest right edge.
function distinctBy<T extends { x1: number }>(xs: readonly T[], key: (t: T) => number): T[] {
  const out: T[] = [];
  for (const t of xs) {
    const k = key(t);
    const i = out.findIndex((o) => Math.abs(key(o) - k) < 1 / 64);
    if (i < 0) out.push(t);
    else if (t.x1 > out[i]!.x1) out[i] = t;
  }
  return out.sort((p, q) => key(p) - key(q));
}

/**
 * The dimensions of one face of a wall's elevation: the wall height, the overall inside length, the base cabinet and
 * counter heights, the wall cabinet heights and tops, and each device's height to its centre. Empty when the wall is
 * not in the model or has no length.
 */
export function elevationDimensions(
  objects: readonly ModelObject[],
  wallId: string,
  side: WallFaceSide,
  scale: AnnotationScale = ELEVATION_ANNOTATION_SCALE,
): ElevationDimension[] {
  const e = wallFaceElevation(objects, wallId, side);
  if (e === null) return [];
  const L = e.insideLength;
  const out: ElevationDimension[] = [];
  const push = (d: ElevationDimension | null) => {
    if (d !== null) out.push(d);
  };

  push(
    elevationDimension(
      'wall_height',
      e.wallId,
      { x: 0, y: 0 },
      { x: 0, y: e.height },
      LEFT,
      ELEVATION_WALL_HEIGHT_OFFSET_IN,
      scale,
    ),
  );
  push(
    elevationDimension(
      'inside_length',
      e.wallId,
      { x: 0, y: 0 },
      { x: L, y: 0 },
      DOWN,
      ELEVATION_LENGTH_OFFSET_IN,
      scale,
    ),
  );

  // Cabinet heights in lanes right of the wall. Dimensions from the floor take one lane each; a wall cabinet's height
  // (its bottom to its top, clear of the base row) shares the first lanes.
  const { cabinets, counters } = faceCabinets(objects, e);
  const laneX = (lane: number) =>
    Math.max(L, ...cabinets.map((c) => c.x1)) + ELEVATION_CABINET_LANE_IN * lane;
  const bases = distinctBy(
    cabinets.filter((c) => c.group === 'base'),
    (c) => c.top,
  );
  const tops = distinctBy(
    counters.map((c) => ({ ...c, objectId: c.cabinetIds[0]! })),
    (c) => c.top,
  );
  const uppers = cabinets.filter((c) => c.group === 'wall');
  const upperHeights = distinctBy(uppers, (c) => c.top - c.bottom);
  const upperTops = distinctBy(uppers, (c) => c.top);
  let lane = 1;
  for (const c of bases)
    push(
      elevationDimension(
        'base_cabinet_height',
        c.objectId,
        { x: c.x1, y: 0 },
        { x: c.x1, y: c.top },
        RIGHT,
        laneX(lane++) - c.x1,
        scale,
      ),
    );
  for (const c of tops)
    push(
      elevationDimension(
        'counter_height',
        c.objectId,
        { x: c.x1, y: 0 },
        { x: c.x1, y: c.top },
        RIGHT,
        laneX(lane++) - c.x1,
        scale,
      ),
    );
  upperHeights.forEach((c, i) =>
    push(
      elevationDimension(
        'wall_cabinet_height',
        c.objectId,
        { x: c.x1, y: c.bottom },
        { x: c.x1, y: c.top },
        RIGHT,
        laneX(1 + i) - c.x1,
        scale,
      ),
    ),
  );
  for (const c of upperTops)
    push(
      elevationDimension(
        'wall_cabinet_top',
        c.objectId,
        { x: c.x1, y: 0 },
        { x: c.x1, y: c.top },
        RIGHT,
        laneX(lane++) - c.x1,
        scale,
      ),
    );

  // Each device, from the floor under its centre to its centre; a device at the same x as an earlier one steps out.
  const placed: number[] = [];
  for (const d of faceDevices(objects, e)) {
    const { x, y } = d.center;
    const stacked = placed.filter((p) => Math.abs(p - x) < ELEVATION_DEVICE_OFFSET_IN).length;
    placed.push(x);
    push(
      elevationDimension(
        'device_height',
        d.objectId,
        { x, y: 0 },
        { x, y },
        RIGHT,
        ELEVATION_DEVICE_OFFSET_IN * (1 + stacked),
        scale,
      ),
    );
  }
  return out;
}
