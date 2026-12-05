// EZD-645 (Q-0789; Q-0705 "standard drafting marks"; phase-57 EZD-645 "Plan symbol from packages/geometry: outline, a
// line at each tread nosing, handrail lines on railed sides and a walkline arrow with UP from the bottom nosing, in the
// drawing list on its status layer"; AC-EZD-645-1; vault/build/assumptions/EZD-645.md Settled "Stair plan symbol (no
// board)"): the plan drawing of one stair, its outline and its move. Pure.
//
// The stair's `point` is the middle of the bottom nosing and `axis` the unit direction of travel going up. A flight of
// N risers has N - 1 treads, so N - 1 nosing lines, the first on the bottom nosing and each next one a tread depth
// further up; the top riser (where the upper floor starts) is a tread depth past the last nosing and closes the
// outline. Every shape draws this way (vault/build/assumptions/EZD-645.md Open "Winder and spiral plan symbol").
import type { DrawingItem } from '../drawing/types';
import { DRAWING_FONTS, measureTextPt } from '../drawing/text';
import type { ModelObject, Point } from '../schema';

export type StairObject = Extract<ModelObject, { type: 'stair' }>;

/** A handrail line's distance inside the railed side, in inches (vault/build/assumptions/EZD-645.md Open). */
export const STAIR_HANDRAIL_INSET_IN = 3;
/** The walkline arrowhead: its length back from the tip and its half width, in inches. */
export const STAIR_ARROW_IN = { length: 6, halfWidth: 3 } as const;
/** The UP text sits this far below the bottom nosing, on the walkline, in inches. */
export const STAIR_UP_GAP_IN = 6;
/** The plan text (vault/build/assumptions/EZD-645.md Settled wording "plan text UP"). */
export const STAIR_UP_TEXT = 'UP';

type Frame = { p: Point; a: Point; r: Point; half: number; run: number };

// The stair's frame: `a` up the flight, `r` to the right going up, `run` from the bottom nosing to the top riser.
// A single riser still draws one tread deep, so the stair has a body to pick.
function frameOf(o: StairObject): Frame {
  const { point, axis } = o.data.geometry;
  const { width, riserCount, treadDepth } = o.data.attributes;
  return {
    p: point,
    a: axis,
    r: { x: axis.y, y: -axis.x },
    half: width / 2,
    run: Math.max(riserCount - 1, 1) * treadDepth,
  };
}

// The point `s` up the flight and `u` to the right of the walkline.
const at = (f: Frame, s: number, u: number): Point => ({
  x: f.p.x + f.a.x * s + f.r.x * u,
  y: f.p.y + f.a.y * s + f.r.y * u,
});

/** The run from the bottom nosing to the top riser, in inches: (risers − 1) × tread depth. */
export const stairRunIn = (o: StairObject): number => frameOf(o).run;

/**
 * The outline, counter-clockwise when the axis points +y: bottom nosing left, bottom right, top right, top left.
 * Left and right are as seen walking up.
 */
export function stairOutline(o: StairObject): [Point, Point, Point, Point] {
  const f = frameOf(o);
  return [at(f, 0, -f.half), at(f, 0, f.half), at(f, f.run, f.half), at(f, f.run, -f.half)];
}

/** The nosing lines, bottom first, each across the full width: risers − 1 of them. */
export function stairNosingLines(o: StairObject): { from: Point; to: Point }[] {
  const f = frameOf(o);
  const count = o.data.attributes.riserCount - 1;
  const out: { from: Point; to: Point }[] = [];
  for (let k = 0; k < count; k++) {
    const s = k * o.data.attributes.treadDepth;
    out.push({ from: at(f, s, -f.half), to: at(f, s, f.half) });
  }
  return out;
}

/** The handrail lines up the flight: none, the right side going up, or both sides; STAIR_HANDRAIL_INSET_IN inside. */
export function stairHandrailLines(o: StairObject): { from: Point; to: Point }[] {
  const f = frameOf(o);
  const u = f.half - STAIR_HANDRAIL_INSET_IN;
  const side = (k: number) => ({ from: at(f, 0, k * u), to: at(f, f.run, k * u) });
  switch (o.data.attributes.handrails) {
    case 'none':
      return [];
    case 'one_side':
      return [side(1)];
    case 'both_sides':
      return [side(1), side(-1)];
  }
}

/**
 * The plan items of one stair, on its status layer, all in the beyond weight: the outline's two sides and the top
 * riser, a line at each tread nosing (the first of them closes the outline at the bottom), the handrail lines, the
 * walkline arrow from the bottom nosing to the top riser with its two head strokes, and UP below the bottom nosing.
 */
export function stairItems(o: StairObject, textPt: number): DrawingItem[] {
  const f = frameOf(o);
  const base = { layer: o.data.status, objectId: o.id, kind: 'line', role: 'beyond' } as const;
  const line = (from: Point, to: Point): DrawingItem => ({ ...base, from, to });
  const [bl, br, tr, tl] = stairOutline(o);
  const items: DrawingItem[] = [line(bl, tl), line(br, tr), line(tl, tr)];
  for (const n of stairNosingLines(o)) items.push(line(n.from, n.to));
  for (const h of stairHandrailLines(o)) items.push(line(h.from, h.to));
  const tip = at(f, f.run, 0);
  const back = f.run - STAIR_ARROW_IN.length;
  items.push(
    line(at(f, 0, 0), tip),
    line(at(f, back, -STAIR_ARROW_IN.halfWidth), tip),
    line(at(f, back, STAIR_ARROW_IN.halfWidth), tip),
  );
  items.push({
    layer: o.data.status,
    objectId: o.id,
    kind: 'text',
    text: STAIR_UP_TEXT,
    font: 'dm-mono-400',
    sizePt: textPt,
    widthPt: measureTextPt(DRAWING_FONTS['dm-mono-400'], STAIR_UP_TEXT, textPt),
    at: at(f, -STAIR_UP_GAP_IN, 0),
    rotationDeg: 0,
    align: 'center',
  });
  return items;
}

/** The stair moved by `d`. */
export function moveStair(o: StairObject, d: Point): StairObject {
  const { point } = o.data.geometry;
  return {
    ...o,
    data: {
      ...o.data,
      geometry: { ...o.data.geometry, point: { x: point.x + d.x, y: point.y + d.y } },
    },
  };
}
