// EZD-2115 (AC-EZD-2115-3 "The detail canvas pans with the Pan tool, a middle-button drag and a two-finger drag, as the
// plan editor does"; S03 Canvas interactions "two-finger drag | Pan"; plan/input.ts): which presses pan the detail
// canvas and what a two-finger move does to the view. Pure; no React.
import type { Point } from '@ezdraft/geometry';
import { panBy, zoomAt, type PlanView } from '../plan/view';

/**
 * A press that pans: the middle button of a mouse or pen with any tool, or, with the Pan tool on, the left button or
 * one finger (the Sheets canvas's rule). A second finger takes over as the two-finger pan.
 */
export const pansOnPress = (button: number, pointerType: string, tool: string | null): boolean =>
  (button === 1 && pointerType !== 'touch') || (button === 0 && tool === 'pan');

const centroid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * The plan's two-finger rule (plan/input.ts): the view pans by the move of the two fingers' midpoint and zooms about
 * it by the change in their distance apart.
 */
export function twoFingerView(
  view: PlanView,
  before: readonly [Point, Point],
  after: readonly [Point, Point],
  zoom100: number,
): PlanView {
  const c0 = centroid(before[0], before[1]);
  const c1 = centroid(after[0], after[1]);
  const d0 = Math.hypot(before[0].x - before[1].x, before[0].y - before[1].y);
  const d1 = Math.hypot(after[0].x - after[1].x, after[0].y - after[1].y);
  const panned = panBy(view, c1.x - c0.x, c1.y - c0.y);
  return zoomAt(panned, c1, d0 === 0 ? 1 : d1 / d0, zoom100);
}
