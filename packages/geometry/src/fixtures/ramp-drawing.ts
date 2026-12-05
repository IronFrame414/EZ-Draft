// EZD-647 (Q-0789; Q-0705 "standard drafting marks"; phase-57 EZD-647 "ramp outline with an arrow and its slope as
// 1:N"; AC-EZD-647-2; vault/build/assumptions/EZD-644.md Open "Ramp outline"; vault/build/assumptions/EZD-647.md Open
// "Ramp plan symbol", "Slope label"): the plan drawing of one ramp, its frame, its resize and its move. Pure.
//
// The ramp's boundary is four corners: boundary[0] to boundary[1] is the bottom edge, boundary[3] is above
// boundary[0] and boundary[2] above boundary[1]. Its width is the bottom edge's length and its run the distance up.
import type { DrawingItem } from '../drawing/types';
import { DRAWING_FONTS, measureTextPt } from '../drawing/text';
import type { ModelObject, Point } from '../schema';

export type RampObject = Extract<ModelObject, { type: 'ramp' }>;

/** The arrowhead: its length back from the tip and its half width, in inches (the stair's walkline arrow). */
export const RAMP_ARROW_IN = { length: 6, halfWidth: 3 } as const;

/**
 * The slope as the plan writes it, 1:N with N = run / rise. A whole N is written whole (6 in 72 is 1:12); otherwise N
 * is cut down to a tenth, never rounded up, so a ramp steeper than 1:12 never reads 1:12 (11.66 is 1:11.6).
 */
export function rampSlopeLabel(rise: number, run: number): string {
  const n = run / rise;
  const whole = Math.round(n);
  if (Math.abs(n - whole) < 1e-6) return `1:${whole}`;
  const tenths = Math.floor(n * 10 + 1e-6) / 10;
  return `1:${tenths.toFixed(1).replace(/\.0$/, '')}`;
}

type Frame = { p: Point; along: Point; up: Point; width: number; run: number };

/** The ramp's frame from its boundary: the bottom-left corner, the unit directions along the bottom and up, its sizes. */
export function rampFrame(boundary: readonly Point[]): Frame {
  const [b0, b1, , b3] = boundary as [Point, Point, Point, Point];
  const width = Math.hypot(b1.x - b0.x, b1.y - b0.y);
  const run = Math.hypot(b3.x - b0.x, b3.y - b0.y);
  return {
    p: b0,
    along: width === 0 ? { x: 1, y: 0 } : { x: (b1.x - b0.x) / width, y: (b1.y - b0.y) / width },
    up: run === 0 ? { x: 0, y: 1 } : { x: (b3.x - b0.x) / run, y: (b3.y - b0.y) / run },
    width,
    run,
  };
}

const at = (f: Frame, u: number, s: number): Point => ({
  x: f.p.x + f.along.x * u + f.up.x * s,
  y: f.p.y + f.along.y * u + f.up.y * s,
});

/** The four corners of a ramp `width` wide and `run` deep on the bottom-left corner and directions of `f`. */
export function rampCorners(
  f: Pick<Frame, 'p' | 'along' | 'up'>,
  width: number,
  run: number,
): Point[] {
  const g = { ...f, width, run };
  return [at(g, 0, 0), at(g, width, 0), at(g, width, run), at(g, 0, run)];
}

/**
 * The plan items of one ramp, on its status layer, in the beyond weight: its four sides, the arrow up the middle from
 * the bottom edge to the top edge with its two head strokes, and the slope label, upright, a quarter of the width to
 * the right of the arrow at mid-run.
 */
export function rampItems(o: RampObject, textPt: number): DrawingItem[] {
  const boundary = o.data.geometry.boundary;
  const f = rampFrame(boundary);
  const base = { layer: o.data.status, objectId: o.id, kind: 'line', role: 'beyond' } as const;
  const line = (from: Point, to: Point): DrawingItem => ({ ...base, from, to });
  const items: DrawingItem[] = [];
  for (let i = 0; i < 4; i++) items.push(line({ ...boundary[i]! }, { ...boundary[(i + 1) % 4]! }));
  const mid = f.width / 2;
  const tip = at(f, mid, f.run);
  const back = Math.max(f.run - RAMP_ARROW_IN.length, 0);
  items.push(
    line(at(f, mid, 0), tip),
    line(at(f, mid - RAMP_ARROW_IN.halfWidth, back), tip),
    line(at(f, mid + RAMP_ARROW_IN.halfWidth, back), tip),
  );
  const text = rampSlopeLabel(o.data.attributes.rise, o.data.attributes.run);
  items.push({
    layer: o.data.status,
    objectId: o.id,
    kind: 'text',
    text,
    font: 'dm-mono-400',
    sizePt: textPt,
    widthPt: measureTextPt(DRAWING_FONTS['dm-mono-400'], text, textPt),
    at: at(f, mid + f.width / 4, f.run / 2),
    rotationDeg: 0,
    align: 'center',
  });
  return items;
}

/** The ramp moved by `d`, every corner. */
export function moveRamp(o: RampObject, d: Point): RampObject {
  return {
    ...o,
    data: {
      ...o.data,
      geometry: { boundary: o.data.geometry.boundary.map((p) => ({ x: p.x + d.x, y: p.y + d.y })) },
    },
  };
}
