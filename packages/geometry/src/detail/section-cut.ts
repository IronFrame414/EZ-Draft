// EZD-811 (AC-EZD-811-1 "A section line across the fixture wall opens a new detail holding one closed region per wall
// layer."; S03 Detail callout "Draw a section line to start a 'cut from the model' detail"; phase-08 EZD-811 "Cut
// geometry means each wall layer as a closed region at the cut line, with openings left out";
// vault/build/assumptions/EZD-811.md Settled "What the cut makes"): the regions a section line cuts from the model's
// walls. A vertical section along the line: each wall crossed gives one closed rectangle per layer, as wide as the
// layer's thickness ÷ sin(angle between cut and wall) and as tall as the wall, the layers in order from the wall's left
// face, each at its distance along the cut from the line's first point. A crossing inside an opening's width cuts
// nothing for that wall. Detail inches: x is the distance along the cut, y the height above the floor.
// Which walls are cut (Open rows in vault/build/assumptions/EZD-811.md): walls on the line's level, not Demo; a wall
// the line crosses only partly (an end inside the wall) and a wall the line runs along are not cut. Pure.
import type { OpeningData, Point, WallData, WallLayer } from '../schema';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { dot, sub } from '../vec';
import { wallFaceOffsets } from '../walls/wall';

export type SectionLine = { a: Point; b: Point };

/** One wall layer cut by the line: a closed rectangle from `a` to `b` in detail inches. */
export type CutRegion = {
  wallId: string;
  /** The layer's index in the wall's layers (left face first). */
  layer: number;
  material: WallLayer['material'];
  a: Point;
  b: Point;
};

/** A cut more nearly parallel to a wall than this (sine of the angle between them) does not cut it. */
const PARALLEL_SIN = 1e-6;


export function sectionCut(
  line: SectionLine,
  level: string,
  walls: readonly { id: string; data: WallData }[],
  openings: readonly { id: string; data: OpeningData }[] = [],
): CutRegion[] {
  const cutLen = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
  if (cutLen <= COMPARISON_TOLERANCE_IN) return [];
  const d: Point = { x: (line.b.x - line.a.x) / cutLen, y: (line.b.y - line.a.y) / cutLen };
  const out: { t: number; region: CutRegion }[] = [];
  for (const wall of walls) {
    const w = wall.data;
    if (w.level !== level || w.status === 'demo') continue;
    const { start, end } = w.geometry;
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    if (len <= COMPARISON_TOLERANCE_IN) continue;
    const along: Point = { x: (end.x - start.x) / len, y: (end.y - start.y) / len };
    const n: Point = { x: -along.y, y: along.x };
    const dn = dot(d, n);
    if (Math.abs(dn) < PARALLEL_SIN) continue;
    const base = dot(sub(line.a, start), n);
    // Distance along the cut where it meets the line offset `o` from the wall's line (along its left normal).
    const tAt = (o: number) => (o - base) / dn;
    // Distance along the wall of the cut's point at distance `t` along the cut.
    const uAt = (t: number) => dot(sub({ x: line.a.x + d.x * t, y: line.a.y + d.y * t }, start), along);
    const { oL, oR } = wallFaceOffsets(wall);
    const tL = tAt(oL);
    const tR = tAt(oR);
    const within = (v: number, max: number) =>
      v >= -COMPARISON_TOLERANCE_IN && v <= max + COMPARISON_TOLERANCE_IN;
    if (!within(tL, cutLen) || !within(tR, cutLen)) continue;
    if (!within(uAt(tL), len) || !within(uAt(tR), len)) continue;
    const uMid = uAt(tAt((oL + oR) / 2));
    const inOpening = openings.some((o) => {
      if (o.data.geometry.hostWallId !== wall.id) return false;
      const uC = dot(sub(o.data.geometry.center, start), along);
      return Math.abs(uMid - uC) < o.data.attributes.width / 2;
    });
    if (inOpening) continue;
    let o0 = oL;
    w.attributes.layers.forEach((layer, i) => {
      const o1 = o0 - layer.thickness;
      const t0 = tAt(o0);
      const t1 = tAt(o1);
      out.push({
        t: Math.min(t0, t1),
        region: {
          wallId: wall.id,
          layer: i,
          material: layer.material,
          a: { x: Math.min(t0, t1), y: 0 },
          b: { x: Math.max(t0, t1), y: w.attributes.height },
        },
      });
      o0 = o1;
    });
  }
  return out.sort((p, q) => p.t - q.t).map((r) => r.region);
}
