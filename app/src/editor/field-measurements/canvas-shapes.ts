// EZD-1413 (S21 Layout "canvas shows the plan with the measured object highlighted and both values dimensioned";
// board S21FieldMeasReview): where the selected measurement draws on the plan, in screen pixels. The field value is
// dimensioned from point A to point B; the model value is dimensioned from A along the same line, 30 px to the lower
// side (the board draws it 30 px under the field line); the field value's pill sits 14 px to the upper side of the
// field line's middle, the model value's 14 px past the model line's middle, and the difference chip 40 px past B
// beside the field pill. Pure: the layer writes these onto its elements at each camera change.
export type Pt = { readonly x: number; readonly y: number };

export const MODEL_OFFSET = 30;
export const PILL_OFFSET = 14;
export const CHIP_PAST_B = 40;

export type DimensionShapes = {
  readonly a: Pt;
  readonly b: Pt;
  readonly modelA: Pt;
  readonly modelB: Pt;
  readonly fieldPill: Pt;
  readonly modelPill: Pt;
  readonly chip: Pt;
};

const add = (p: Pt, v: Pt, k: number): Pt => ({ x: p.x + v.x * k, y: p.y + v.y * k });
const mid = (p: Pt, q: Pt): Pt => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });

/** Null when A and B are one point (nothing to dimension). `model` is the model value in inches. */
export function dimensionShapes(
  m: { readonly pointA: Pt; readonly pointB: Pt; readonly model: number },
  toScreen: (p: Pt) => Pt,
): DimensionShapes | null {
  const dx = m.pointB.x - m.pointA.x;
  const dy = m.pointB.y - m.pointA.y;
  const span = Math.hypot(dx, dy);
  if (!(span > 1e-9)) return null;
  const a = toScreen(m.pointA);
  const b = toScreen(m.pointB);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(len > 1e-9)) return null;
  const u: Pt = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  // The side normal that points down the screen (to the right for a vertical line).
  let n: Pt = { x: -u.y, y: u.x };
  if (n.y < -1e-9 || (Math.abs(n.y) <= 1e-9 && n.x < 0)) n = { x: -n.x, y: -n.y };
  const modelEnd = toScreen({ x: m.pointA.x + (dx / span) * m.model, y: m.pointA.y + (dy / span) * m.model });
  const modelA = add(a, n, MODEL_OFFSET);
  const modelB = add(modelEnd, n, MODEL_OFFSET);
  return {
    a,
    b,
    modelA,
    modelB,
    fieldPill: add(mid(a, b), n, -PILL_OFFSET),
    modelPill: add(mid(modelA, modelB), n, PILL_OFFSET),
    chip: add(add(b, u, CHIP_PAST_B), n, -PILL_OFFSET),
  };
}
