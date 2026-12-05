// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Panel position"): where a panel sits on a wall, where a Panel
// tool click puts one, and its plan mark's outline. Pure, and free of editor modules, so the sheet modules that draw
// the plan marks (ceiling/detail-marks.ts) can use it. A point offset toward a face faces that face, as the code
// rules read it (packages/geometry/src/code-check/rules/nec-100-230-1/panel.ts).
import { wallFaceLines, type ModelObject, type Point } from '@ezdraft/geometry';
import { sameId } from '../shared/ids';


export type Wall = Extract<ModelObject, { type: 'wall' }>;
type Panel = Extract<ModelObject, { type: 'panel' }>;

const TOL = 1e-6;
/** How far past a wall face a click still picks that wall. */
export const PANEL_SNAP_IN = 6;
/** How far behind the clicked face the panel's point is put. */
export const PANEL_INSET_IN = 0.5;
/** A panel's point counts as on a wall within this distance past a face (as the code rules read it). */
const WALL_REACH_IN = 1;

/** A wall's frame at a point: along its line, the normal (to its left), and its two faces' offsets on that normal. */
type WallSpot = {
  wall: Wall;
  on: Point;
  axis: Point;
  normal: Point;
  /** The offset of the point from the wall's middle, on the normal. */
  across: number;
  mid: number;
  half: number;
};

function spotOn(w: Wall, p: Point): WallSpot | null {
  const { start, end } = w.data.geometry;
  const len = Math.hypot(end.x - start.x, end.y - start.y);
  if (len <= TOL) return null;
  const axis = { x: (end.x - start.x) / len, y: (end.y - start.y) / len };
  const normal = { x: -axis.y, y: axis.x };
  const { left, right } = wallFaceLines(w.data);
  const by = (q: Point) => (q.x - start.x) * normal.x + (q.y - start.y) * normal.y;
  const leftBy = by(left.start);
  const rightBy = by(right.start);
  const along = (p.x - start.x) * axis.x + (p.y - start.y) * axis.y;
  if (along < -TOL || along > len + TOL) return null;
  const mid = (leftBy + rightBy) / 2;
  return {
    wall: w,
    on: { x: start.x + axis.x * along, y: start.y + axis.y * along },
    axis,
    normal,
    across: by(p) - mid,
    mid,
    half: Math.abs(leftBy - rightBy) / 2,
  };
}


/** The wall a point lies on (within its thickness plus `reach`), the nearest first; null when none. */
export function wallSpotAt(
  objects: readonly ModelObject[],
  level: string,
  p: Point,
  reach: number,
): WallSpot | null {
  let best: WallSpot | null = null;
  for (const o of objects) {
    if (o.type !== 'wall' || o.data.status === 'demo' || !sameId(o.data.level, level)) continue;
    const s = spotOn(o, p);
    if (s === null || Math.abs(s.across) > s.half + reach + TOL) continue;
    if (best === null || Math.abs(s.across) - s.half < Math.abs(best.across) - best.half) best = s;
  }
  return best;
}

/** The panel's spot on its wall, or null when it is on no wall (not placed). */
export const panelSpot = (objects: readonly ModelObject[], panel: Panel): WallSpot | null =>
  wallSpotAt(objects, panel.data.level, panel.data.geometry.point, WALL_REACH_IN);

/** Where a click at `p` puts a panel: half an inch behind the face on the clicked side; null off every wall. */
export function panelPointAt(objects: readonly ModelObject[], level: string, p: Point): Point | null {
  const s = wallSpotAt(objects, level, p, PANEL_SNAP_IN);
  if (s === null) return null;
  const side = s.across < 0 ? -1 : 1;
  const inset = Math.max(s.half - PANEL_INSET_IN, s.half / 2);
  const off = s.mid + side * inset;
  return { x: s.on.x + s.normal.x * off, y: s.on.y + s.normal.y * off };
}

// ---- The plan mark ----

/** A panel mark's size: the enclosure's width along the wall (Panel width, else 14 in.) and 4 in. into the wall. */
export const PANEL_MARK_WIDTH_IN = 14;
export const PANEL_MARK_DEPTH_IN = 4;

/**
 * The standard panelboard mark of a placed panel: its rectangle in the wall behind the face it faces, with one
 * diagonal (Q-0705 standard drafting marks). Null when the panel is on no wall.
 */
export function panelMarkOutline(objects: readonly ModelObject[], panel: Panel): Point[] | null {
  const s = panelSpot(objects, panel);
  if (s === null) return null;
  const side = s.across < 0 ? -1 : 1;
  const code = (panel.data as { code?: Record<string, unknown> }).code;
  const w = typeof code?.panel_width === 'number' && code.panel_width > 0 ? code.panel_width : PANEL_MARK_WIDTH_IN;
  const depth = Math.min(PANEL_MARK_DEPTH_IN, 2 * s.half);
  const face = s.mid + side * s.half;
  const back = face - side * depth;
  const at = (u: number, off: number): Point => ({
    x: s.on.x + s.axis.x * u + s.normal.x * off,
    y: s.on.y + s.axis.y * u + s.normal.y * off,
  });
  return [at(-w / 2, face), at(w / 2, face), at(w / 2, back), at(-w / 2, back)];
}
