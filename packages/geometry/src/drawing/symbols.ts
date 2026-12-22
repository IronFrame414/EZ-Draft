// EZD-3030 (2.5D build spec "Generated views > Flattened plan sheets" "Each catalog item draws the symbol defined for
// that sheet" and "Generated views > Elevations" "devices at true height"; AC-EZD-3030-1 to -4;
// vault/build/assumptions/EZD-3030.md): the symbol drawing library. One drawing per symbol: planSymbol draws a
// symbol's plan mark at a point, turned by a rotation; elevationSymbol draws its elevation mark centred on a point
// (the device's offset along the wall and its height to centre). Both return drawing items in model inches, y up,
// on the 'beyond' pen. The electrical plan marks are the ones the plan drew before (EZD-602, EZD-507, EZD-3009, moved
// here from app/src/editor/ceiling/detail-marks.ts); the other shapes are standard drafting marks listed in the
// assumptions file. Unknown ids draw nothing. Pure, no DOM.
import type { Point } from '../schema';
import { DRAWING_FONTS, measureTextPt } from './text';
import type { DrawingItem, DrawingLayer } from './types';

export const SYMBOL_ID_LIST = [
  'receptacle',
  'receptacle_gfci',
  'receptacle_dedicated',
  'receptacle_240v',
  'receptacle_floor',
  'switch',
  'switch_3way',
  'switch_dimmer',
  'wall_sconce',
  'recessed_light',
  'pendant',
  'ceiling_fixture',
  'ceiling_fan',
  'ice_maker_box',
  'sink',
  'toilet',
  'tub',
  'shower',
  'cabinet_box',
  'dedicated_circuit',
  'supply_drain_tag',
] as const;
export type SymbolId = (typeof SYMBOL_ID_LIST)[number];

// The display names. Symbol names are sheet text, English only (S13 Decision 7), as the symbol key's labels
// (symbol-key.ts), so they are not catalog messages; `nameKey` is the key into this table.
export const SYMBOL_NAMES: Readonly<Record<SymbolId, string>> = {
  receptacle: 'Duplex receptacle',
  receptacle_gfci: 'GFCI receptacle',
  receptacle_dedicated: 'Dedicated receptacle',
  receptacle_240v: '240V receptacle',
  receptacle_floor: 'Floor receptacle',
  switch: 'Switch',
  switch_3way: '3-way switch',
  switch_dimmer: 'Dimmer switch',
  wall_sconce: 'Wall sconce',
  recessed_light: 'Recessed light',
  pendant: 'Pendant',
  ceiling_fixture: 'Ceiling fixture',
  ceiling_fan: 'Ceiling fan',
  ice_maker_box: 'Ice maker box',
  sink: 'Sink',
  toilet: 'Toilet',
  tub: 'Tub',
  shower: 'Shower',
  cabinet_box: 'Cabinet box',
  dedicated_circuit: 'Dedicated circuit',
  supply_drain_tag: 'Supply and drain',
};

export const SYMBOL_IDS: readonly { id: SymbolId; nameKey: SymbolId }[] = SYMBOL_ID_LIST.map(
  (id) => ({ id, nameKey: id }),
);

const isSymbolId = (id: string): id is SymbolId => Object.hasOwn(SYMBOL_NAMES, id);

/** The device symbol's circle radius, model inches (vault/build/assumptions.md EZD-229, the detector's). */
export const SYMBOL_RADIUS_IN = 4;
/** A ceiling fan's circle radius, model inches (EZD-507). */
export const SYMBOL_FAN_RADIUS_IN = 12;
const FAN_BLADE_DEG = [90, 210, 330] as const;

// The letters inside a lettered circle (the plan's, EZD-602).
export const SYMBOL_TEXT = {
  receptacle_240v: '240',
  switch: 'S',
  switch_3way: 'S3',
  switch_dimmer: 'SDM',
  ice_maker_box: 'IM',
} as const;
export const GFCI_TAG = 'GFCI';
export const SUPPLY_TAG = 'S';
export const DRAIN_TAG = 'D';

// The plumbing and cabinet plan marks' default sizes in model inches (width along x, depth along y), standard
// drafting sizes (assumptions file).
export const SYMBOL_PLAN_SIZE_IN = {
  sink: { width: 25, depth: 22 },
  toilet: { width: 20, depth: 28 },
  tub: { width: 60, depth: 30 },
  shower: { width: 36, depth: 36 },
  cabinet_box: { width: 24, depth: 24 },
} as const;

export type SymbolOptions = {
  /** The items' layer; 'new' when absent. */
  layer?: DrawingLayer;
  /** The items' object id; '' when absent. */
  objectId?: string;
  /** Letter size in points; the 09h sheet text minimum, 6.75 pt, when absent. */
  textPt?: number;
  /** Model inches per point of text, to place a tag beside its mark; the canvas's 0.5 when absent. */
  modelInPerPt?: number;
};

type Ctx = {
  base: { layer: DrawingLayer; objectId: string };
  textPt: number;
  modelInPerPt: number;
  out: DrawingItem[];
  /** A point at (dx, dy) from the symbol's point, turned by the rotation. */
  p: (dx: number, dy: number) => Point;
  rotation: number;
};

function context(at: Point, rotation: number, opts: SymbolOptions): Ctx {
  const rad = (rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    base: { layer: opts.layer ?? 'new', objectId: opts.objectId ?? '' },
    textPt: opts.textPt ?? 6.75,
    modelInPerPt: opts.modelInPerPt ?? 0.5,
    out: [],
    rotation,
    // Rotation 0 adds the offset to the point unchanged, so the plan's items stay the same numbers (AC-EZD-3030-4).
    p:
      rotation === 0
        ? (dx, dy) => ({ x: at.x + dx, y: at.y + dy })
        : (dx, dy) => ({ x: at.x + dx * cos - dy * sin, y: at.y + dx * sin + dy * cos }),
  };
}

const line = (c: Ctx, a: Point, b: Point): void => {
  c.out.push({ ...c.base, kind: 'line', role: 'beyond', from: a, to: b });
};
const ring = (c: Ctx, pts: readonly Point[]): void => {
  for (let i = 0; i < pts.length; i++) line(c, pts[i]!, pts[(i + 1) % pts.length]!);
};
const rect = (c: Ctx, cx: number, cy: number, w: number, h: number): void =>
  ring(c, [
    c.p(cx - w / 2, cy - h / 2),
    c.p(cx + w / 2, cy - h / 2),
    c.p(cx + w / 2, cy + h / 2),
    c.p(cx - w / 2, cy + h / 2),
  ]);
const circle = (c: Ctx, dx: number, dy: number, radius: number): void => {
  c.out.push({
    ...c.base,
    kind: 'arc',
    role: 'beyond',
    center: c.p(dx, dy),
    radius,
    startAngle: 0,
    endAngle: 360,
  });
};
const fill = (c: Ctx, pts: readonly (readonly [number, number])[]): void => {
  c.out.push({ ...c.base, kind: 'fill', points: pts.map(([x, y]) => c.p(x, y)) });
};
const disc = (radius: number, n = 16): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n;
    return [radius * Math.cos(a), radius * Math.sin(a)];
  });
const text = (c: Ctx, t: string, dx: number, dy: number): void => {
  const font = DRAWING_FONTS['dm-mono-400'];
  c.out.push({
    ...c.base,
    kind: 'text',
    text: t,
    font: 'dm-mono-400',
    sizePt: c.textPt,
    widthPt: measureTextPt(font, t, c.textPt),
    at: c.p(dx, dy),
    rotationDeg: c.rotation,
    align: 'center',
  });
};

// EZD-602: the duplex receptacle, a circle crossed by two parallel lines a third of its radius from the centre, 1.5
// radii each way.
function duplex(c: Ctx): void {
  const R = SYMBOL_RADIUS_IN;
  circle(c, 0, 0, R);
  const half = R * 1.5;
  const g = R / 3;
  for (const dx of [-g, g]) line(c, c.p(dx, -half), c.p(dx, half));
}

function lettered(c: Ctx, t: string): void {
  circle(c, 0, 0, SYMBOL_RADIUS_IN);
  text(c, t, 0, 0);
}

/**
 * The symbol's plan drawing at `at`, turned `rotation` degrees counter-clockwise about it. Model inches. An unknown
 * id draws nothing.
 */
export function planSymbol(
  symbolId: string,
  at: Point,
  rotation: number,
  opts: SymbolOptions = {},
): DrawingItem[] {
  if (!isSymbolId(symbolId)) return [];
  const c = context(at, rotation, opts);
  const R = SYMBOL_RADIUS_IN;
  switch (symbolId) {
    case 'receptacle':
      duplex(c);
      break;
    case 'receptacle_gfci': {
      // The duplex with GFCI above it.
      duplex(c);
      const h = c.textPt * c.modelInPerPt;
      text(c, GFCI_TAG, 0, R * 1.5 + 1 + h / 2);
      break;
    }
    case 'receptacle_dedicated': {
      // The duplex with a solid triangle below it.
      duplex(c);
      const top = -R * 1.5 - 1;
      const side = R;
      const tall = (side * Math.sqrt(3)) / 2;
      fill(c, [
        [0, top],
        [side / 2, top - tall],
        [-side / 2, top - tall],
      ]);
      break;
    }
    case 'receptacle_floor':
      // The duplex in a square, its lines reaching the square's sides.
      duplex(c);
      rect(c, 0, 0, R * 3, R * 3);
      break;
    case 'receptacle_240v':
    case 'switch':
    case 'switch_3way':
    case 'switch_dimmer':
      lettered(c, SYMBOL_TEXT[symbolId]);
      break;
    case 'recessed_light':
      circle(c, 0, 0, R);
      break;
    case 'wall_sconce': {
      // A half circle on its wall line, bulging toward +y (into the room at rotation 0).
      const a0 = rotation;
      c.out.push({
        ...c.base,
        kind: 'arc',
        role: 'beyond',
        center: c.p(0, 0),
        radius: R,
        startAngle: a0,
        endAngle: a0 + 180,
      });
      line(c, c.p(-R, 0), c.p(R, 0));
      break;
    }
    case 'pendant':
      // A circle with a solid dot at its centre.
      circle(c, 0, 0, R);
      fill(c, disc(R / 3));
      break;
    case 'ceiling_fixture': {
      // A circle with an X across it.
      circle(c, 0, 0, R);
      const d = R / Math.SQRT2;
      line(c, c.p(-d, -d), c.p(d, d));
      line(c, c.p(-d, d), c.p(d, -d));
      break;
    }
    case 'ceiling_fan':
      // EZD-507: a circle with three blades from its centre.
      circle(c, 0, 0, SYMBOL_FAN_RADIUS_IN);
      for (const deg of FAN_BLADE_DEG) {
        const r = (deg * Math.PI) / 180;
        line(
          c,
          c.p(0, 0),
          c.p(SYMBOL_FAN_RADIUS_IN * Math.cos(r), SYMBOL_FAN_RADIUS_IN * Math.sin(r)),
        );
      }
      break;
    case 'ice_maker_box':
      // A 6 x 4 box with IM in it.
      rect(c, 0, 0, 6, 4);
      text(c, SYMBOL_TEXT.ice_maker_box, 0, 0);
      break;
    case 'sink': {
      // The counter cut-out with its bowl 2" inside and the drain.
      const { width, depth } = SYMBOL_PLAN_SIZE_IN.sink;
      rect(c, 0, 0, width, depth);
      rect(c, 0, 0, width - 4, depth - 4);
      circle(c, 0, 0, 1);
      break;
    }
    case 'toilet': {
      // The tank at the back (+y), 8" deep, and the bowl's ellipse in front of it.
      const { width, depth } = SYMBOL_PLAN_SIZE_IN.toilet;
      const tankDepth = 8;
      rect(c, 0, depth / 2 - tankDepth / 2, width, tankDepth);
      const ry = (depth - tankDepth) / 2;
      const rx = 7.5;
      const cy = depth / 2 - tankDepth - ry;
      ring(
        c,
        Array.from({ length: 24 }, (_, i) => {
          const a = (2 * Math.PI * i) / 24;
          return c.p(rx * Math.cos(a), cy + ry * Math.sin(a));
        }),
      );
      break;
    }
    case 'tub': {
      // The rim and the basin 3" inside, the drain at the -x end.
      const { width, depth } = SYMBOL_PLAN_SIZE_IN.tub;
      rect(c, 0, 0, width, depth);
      rect(c, 0, 0, width - 6, depth - 6);
      circle(c, -width / 2 + 6, 0, 1);
      break;
    }
    case 'shower': {
      // The pan with its drain at the centre and the two diagonals.
      const { width, depth } = SYMBOL_PLAN_SIZE_IN.shower;
      rect(c, 0, 0, width, depth);
      line(c, c.p(-width / 2, -depth / 2), c.p(width / 2, depth / 2));
      line(c, c.p(-width / 2, depth / 2), c.p(width / 2, -depth / 2));
      circle(c, 0, 0, 1.5);
      break;
    }
    case 'cabinet_box': {
      const { width, depth } = SYMBOL_PLAN_SIZE_IN.cabinet_box;
      rect(c, 0, 0, width, depth);
      break;
    }
    case 'dedicated_circuit': {
      // A circle with a solid triangle in it.
      circle(c, 0, 0, R);
      const k = R * 0.7;
      fill(c, [
        [0, k],
        [k * Math.cos((210 * Math.PI) / 180), k * Math.sin((210 * Math.PI) / 180)],
        [k * Math.cos((330 * Math.PI) / 180), k * Math.sin((330 * Math.PI) / 180)],
      ]);
      break;
    }
    case 'supply_drain_tag':
      // A circle split across, S (supply) above and D (drain) below.
      circle(c, 0, 0, R);
      line(c, c.p(-R, 0), c.p(R, 0));
      text(c, SUPPLY_TAG, 0, R / 2);
      text(c, DRAIN_TAG, 0, -R / 2);
      break;
  }
  return c.out;
}

/**
 * The symbol's elevation drawing centred on `at` (x along the wall, y the height): its outline's bounding box is
 * centred on the point. Model inches. Lines, full circles and fills only, so the box is exact. An unknown id draws
 * nothing.
 */
export function elevationSymbol(
  symbolId: string,
  at: Point,
  opts: SymbolOptions = {},
): DrawingItem[] {
  if (!isSymbolId(symbolId)) return [];
  const c = context(at, 0, opts);
  // A single-gang cover plate, 2 3/4" x 4 1/2".
  const plate = () => rect(c, 0, 0, 2.75, 4.5);
  switch (symbolId) {
    case 'receptacle':
    case 'receptacle_dedicated':
      plate();
      circle(c, 0, 1, 0.6);
      circle(c, 0, -1, 0.6);
      if (symbolId === 'receptacle_dedicated')
        fill(c, [
          [0, 0.4],
          [0.35, -0.2],
          [-0.35, -0.2],
        ]);
      break;
    case 'receptacle_gfci':
      // A decorator face with its test and reset buttons.
      plate();
      rect(c, 0, 0, 1.3, 2.6);
      line(c, c.p(-0.4, 0.2), c.p(0.4, 0.2));
      line(c, c.p(-0.4, -0.2), c.p(0.4, -0.2));
      break;
    case 'receptacle_240v':
      // A two-gang plate with one round outlet.
      rect(c, 0, 0, 4.5, 4.5);
      circle(c, 0, 0, 1.2);
      break;
    case 'receptacle_floor':
      // The floor box's cover seen edge on.
      rect(c, 0, 0, 4.5, 1);
      break;
    case 'switch':
    case 'switch_3way':
      plate();
      rect(c, 0, 0, 0.4, 1);
      if (symbolId === 'switch_3way') line(c, c.p(-0.6, 0), c.p(0.6, 0));
      break;
    case 'switch_dimmer':
      plate();
      rect(c, 0, 0, 0.5, 2.5);
      break;
    case 'wall_sconce':
      // The shade, wider at the bottom.
      ring(c, [c.p(-4, -4), c.p(4, -4), c.p(2.5, 4), c.p(-2.5, 4)]);
      break;
    case 'recessed_light':
      // The trim ring seen edge on.
      rect(c, 0, 0, 6, 1);
      break;
    case 'pendant':
      // The cord and the shade.
      line(c, c.p(0, 6), c.p(0, 0));
      ring(c, [c.p(-1.5, 0), c.p(1.5, 0), c.p(4, -6), c.p(-4, -6)]);
      break;
    case 'ceiling_fixture':
      ring(c, [c.p(-6, 2), c.p(6, 2), c.p(4, -2), c.p(-4, -2)]);
      break;
    case 'ceiling_fan':
      // The downrod, the motor and the two blades seen edge on, 52" across (DEFAULT_FAN_BLADE_SPAN_IN).
      line(c, c.p(0, 8), c.p(0, 0));
      rect(c, 0, -4, 8, 8);
      line(c, c.p(-26, -4), c.p(-4, -4));
      line(c, c.p(4, -4), c.p(26, -4));
      break;
    case 'ice_maker_box':
      // The recessed box with its valve.
      rect(c, 0, 0, 7, 8);
      circle(c, 0, 0, 0.75);
      break;
    case 'sink':
      rect(c, 0, 0, 25, 9);
      break;
    case 'toilet':
      rect(c, 0, 9, 20, 12);
      rect(c, 0, -6, 14, 18);
      break;
    case 'tub':
      rect(c, 0, 0, 60, 16);
      break;
    case 'shower':
      // The opening with the valve and the head arm.
      rect(c, 0, 0, 36, 84);
      circle(c, 0, -6, 3);
      line(c, c.p(0, 30), c.p(0, 36));
      break;
    case 'cabinet_box':
      rect(c, 0, 0, 24, 34.5);
      break;
    case 'dedicated_circuit':
      // A junction box cover with a knockout.
      rect(c, 0, 0, 4, 4);
      circle(c, 0, 0, 1.5);
      break;
    case 'supply_drain_tag':
      // The two supply stubs and the drain between them.
      circle(c, -4, 2, 1);
      circle(c, 4, 2, 1);
      circle(c, 0, -2, 1);
      break;
  }
  return c.out;
}
