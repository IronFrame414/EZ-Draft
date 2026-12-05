// EZD-912 (S11 "Cut section / callout from reference"; Q-0786 "keep a small gray copy of the architect's linework
// around the cut"; vault/build/assumptions/EZD-912.md Settled "The gray copy of the architect's linework (Q-0786)"):
// the architect's reference lines kept by a section or callout started on the reference, clipped around the cut and
// moved into the detail's inches.
// - A section line keeps what lies within REFERENCE_COPY_REACH_IN of the line on each side, along its length (a band
//   from the first point to the second, so no kept point is farther than the reach from the cut). In the detail, x is
//   the distance along the cut from its first point (as sectionCut's regions, so the plan strip lines up under the
//   walls it cuts) and the strip lies wholly below the floor line: y = offset to the line's left − reach (Open row
//   "Where the strip sits").
// - A bubble keeps what lies inside its circle; in the detail the bubble's centre is (0, 0) and the plan's axes stay.
// Segments come and go flat: x1, y1, x2, y2 per segment. Pure.
import type { Point } from '../schema';
import type { SectionLine } from './section-cut';

/** Settled (Q-0786): reference lines within 24 in. of the section line are kept (an agent number). */
export const REFERENCE_COPY_REACH_IN = 24;

const EPS = 1e-9;

/** The box (plan inches) holding the band a section line keeps, to ask the reference index for its lines. */
export function sectionCopyBox(
  line: SectionLine,
  reach = REFERENCE_COPY_REACH_IN,
): { minX: number; minY: number; maxX: number; maxY: number } {
  return {
    minX: Math.min(line.a.x, line.b.x) - reach,
    minY: Math.min(line.a.y, line.b.y) - reach,
    maxX: Math.max(line.a.x, line.b.x) + reach,
    maxY: Math.max(line.a.y, line.b.y) + reach,
  };
}

/** The box (plan inches) holding a bubble's circle. */
export function bubbleCopyBox(
  center: Point,
  radius: number,
): { minX: number; minY: number; maxX: number; maxY: number } {
  return { minX: center.x - radius, minY: center.y - radius, maxX: center.x + radius, maxY: center.y + radius };
}

/** The shown layers of ReferenceSnapIndex.shownLayers (a hidden layer gives no line and no text). */
export function shownReferenceLayers<L>(all: {
  origin: Point;
  layers: readonly { shown: boolean; layer: L }[];
}): { origin: Point; layers: L[] } {
  return { origin: all.origin, layers: all.layers.filter((e) => e.shown).map((e) => e.layer) };
}

type CopyBox = { minX: number; minY: number; maxX: number; maxY: number };

/**
 * Every line of the shown reference layers (ReferenceSnapIndex.shownLayers) with an end or a part in the box, flat
 * x1, y1, x2, y2 with the origin added. One pass over each layer (a one-off on a click, so no grid).
 */
export function referenceSegmentsIn(
  shown: { origin: Point; layers: readonly { lines: ArrayLike<number> }[] },
  box: CopyBox,
): number[] {
  const { origin } = shown;
  const minX = box.minX - origin.x;
  const minY = box.minY - origin.y;
  const maxX = box.maxX - origin.x;
  const maxY = box.maxY - origin.y;
  const out: number[] = [];
  for (const { lines: v } of shown.layers) {
    for (let r = 0; r + 5 < v.length; r += 6) {
      const x0 = v[r]!;
      const y0 = v[r + 1]!;
      const x1 = v[r + 3]!;
      const y1 = v[r + 4]!;
      if (Math.max(x0, x1) < minX || Math.min(x0, x1) > maxX) continue;
      if (Math.max(y0, y1) < minY || Math.min(y0, y1) > maxY) continue;
      out.push(x0 + origin.x, y0 + origin.y, x1 + origin.x, y1 + origin.y);
    }
  }
  return out;
}

/**
 * The reference segments (plan inches, flat) inside the section line's band, clipped to it, in detail inches (flat).
 * A line shorter than a hundredth of an inch keeps nothing.
 */
export function sectionReferenceCopy(
  line: SectionLine,
  segments: ArrayLike<number>,
  reach = REFERENCE_COPY_REACH_IN,
): number[] {
  const len = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
  const out: number[] = [];
  if (len < 0.01) return out;
  const dx = (line.b.x - line.a.x) / len;
  const dy = (line.b.y - line.a.y) / len;
  // u along the cut, v to its left.
  const local = (x: number, y: number): [number, number] => {
    const rx = x - line.a.x;
    const ry = y - line.a.y;
    return [rx * dx + ry * dy, -rx * dy + ry * dx];
  };
  for (let i = 0; i + 3 < segments.length; i += 4) {
    const [u0, v0] = local(segments[i]!, segments[i + 1]!);
    const [u1, v1] = local(segments[i + 2]!, segments[i + 3]!);
    const c = clipToBox(u0, v0, u1, v1, 0, -reach, len, reach);
    if (c === null) continue;
    out.push(c[0], c[1] - reach, c[2], c[3] - reach);
  }
  return out;
}

/** The reference segments (plan inches, flat) inside a bubble's circle, clipped to it, about its centre (flat). */
export function bubbleReferenceCopy(center: Point, radius: number, segments: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i + 3 < segments.length; i += 4) {
    const x0 = segments[i]! - center.x;
    const y0 = segments[i + 1]! - center.y;
    const x1 = segments[i + 2]! - center.x;
    const y1 = segments[i + 3]! - center.y;
    const ex = x1 - x0;
    const ey = y1 - y0;
    const a = ex * ex + ey * ey;
    const r2 = radius * radius;
    if (a < EPS) continue;
    // |p0 + t e|² = r²: the part with t in [0, 1] inside the circle.
    const b = 2 * (x0 * ex + y0 * ey);
    const c = x0 * x0 + y0 * y0 - r2;
    const disc = b * b - 4 * a * c;
    if (disc <= 0) continue;
    const s = Math.sqrt(disc);
    const t0 = Math.max(0, (-b - s) / (2 * a));
    const t1 = Math.min(1, (-b + s) / (2 * a));
    if (t1 - t0 < EPS) continue;
    out.push(x0 + ex * t0, y0 + ey * t0, x0 + ex * t1, y0 + ey * t1);
  }
  return out;
}

// Liang–Barsky: the part of a segment inside an axis-aligned box, or null.
function clipToBox(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): [number, number, number, number] | null {
  const ex = x1 - x0;
  const ey = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-ex, x0 - minX],
    [ex, maxX - x0],
    [-ey, y0 - minY],
    [ey, maxY - y0],
  ];
  for (const [p, q] of edges) {
    if (Math.abs(p) < EPS) {
      if (q < -EPS) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return null;
  }
  if ((t1 - t0) * Math.hypot(ex, ey) < EPS) return null;
  return [x0 + ex * t0, y0 + ey * t0, x0 + ex * t1, y0 + ey * t1];
}

// ---- Text (Settled "Text and hatches are kept as lines and text") ----

/** The plan's text midline above the baseline, in em (app editor/plan/glyph-atlas.ts TEXT_MIDLINE_EM). */
export const REFERENCE_TEXT_MIDLINE_EM = 0.35;

/** One line of reference text: its middle (half its width along, on the midline), turn in degrees, font size, text. */
export type ReferenceCopyText = { x: number; y: number; rotationDeg: number; height: number; text: string };

/** The shown layers' text (ReferenceSnapIndex.shownLayers), each by its middle, with the origin added. */
export function referenceTextsOf(shown: {
  origin: Point;
  layers: readonly {
    texts?: readonly { x: number; y: number; em: number; rot: number; width: number; text: string }[];
  }[];
}): ReferenceCopyText[] {
  const out: ReferenceCopyText[] = [];
  for (const l of shown.layers) {
    for (const t of l.texts ?? []) {
      const cos = Math.cos(t.rot);
      const sin = Math.sin(t.rot);
      const up = REFERENCE_TEXT_MIDLINE_EM * t.em;
      out.push({
        x: shown.origin.x + t.x + (cos * t.width) / 2 - sin * up,
        y: shown.origin.y + t.y + (sin * t.width) / 2 + cos * up,
        rotationDeg: (t.rot * 180) / Math.PI,
        height: t.em,
        text: t.text,
      });
    }
  }
  return out;
}

// A turn in (-180, 180].
const turn = (deg: number): number => {
  const d = ((deg % 360) + 360) % 360;
  return d > 180 ? d - 360 : d;
};

/**
 * The text whose middle lies in the section line's band, in detail inches (x along the cut, y = offset to its left −
 * reach), turned by the cut's direction. A text is kept whole or not at all.
 */
export function sectionReferenceTexts(
  line: SectionLine,
  texts: readonly ReferenceCopyText[],
  reach = REFERENCE_COPY_REACH_IN,
): ReferenceCopyText[] {
  const len = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
  if (len < 0.01) return [];
  const dx = (line.b.x - line.a.x) / len;
  const dy = (line.b.y - line.a.y) / len;
  const cutDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const out: ReferenceCopyText[] = [];
  for (const t of texts) {
    const rx = t.x - line.a.x;
    const ry = t.y - line.a.y;
    const u = rx * dx + ry * dy;
    const v = -rx * dy + ry * dx;
    if (u < -EPS || u > len + EPS || Math.abs(v) > reach + EPS) continue;
    out.push({ ...t, x: u, y: v - reach, rotationDeg: turn(t.rotationDeg - cutDeg) });
  }
  return out;
}

/** The text whose middle lies inside a bubble's circle, about its centre. */
export function bubbleReferenceTexts(
  center: Point,
  radius: number,
  texts: readonly ReferenceCopyText[],
): ReferenceCopyText[] {
  return texts
    .filter((t) => Math.hypot(t.x - center.x, t.y - center.y) <= radius + EPS)
    .map((t) => ({ ...t, x: t.x - center.x, y: t.y - center.y }));
}
