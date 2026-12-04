// EZD-628 (vault/build/assumptions/EZD-628.md Settled "P-062 and P-077"; catalog P-062, P-077): the plan geometry the
// Plumbing (2 of 3) rules read. Pure functions of the model; the rules themselves are app-side
// (app/src/lib/code-check/rule-sets/fbc-plumbing-2.ts).
// - P-062: whether a disposal's center lies inside a sink's outline (the sink it sits under).
// - P-077: the distance from a shower handle to a tub's or shower's outline (the handle at that tub or shower).
import { fixtureOutline } from '../../../fixtures/fixtures';
import type { ModelObject, Point } from '../../../schema';

type Fixture = Extract<ModelObject, { type: 'fixture' }>;

/** The plan outline of a fixture, or the footprint of a tile shower. */
export const planOutline = (o: Fixture | Extract<ModelObject, { type: 'tile_shower' }>): readonly Point[] =>
  o.type === 'tile_shower' ? o.data.geometry.footprint : fixtureOutline(o.data);

/** True when the point lies inside the outline (on its edge counts as inside). */
export function insideOutline(p: Point, outline: readonly Point[]): boolean {
  if (distanceToEdges(p, outline) <= 1e-6) return true;
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[i] as Point;
    const b = outline[j] as Point;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

const distanceToEdges = (p: Point, outline: readonly Point[]): number =>
  Math.min(...outline.map((a, i) => distanceToSegment(p, a, outline[(i + 1) % outline.length] as Point)));

/** The distance from a point to an outline; 0 inside it. */
export const distanceToOutline = (p: Point, outline: readonly Point[]): number =>
  insideOutline(p, outline) ? 0 : distanceToEdges(p, outline);
