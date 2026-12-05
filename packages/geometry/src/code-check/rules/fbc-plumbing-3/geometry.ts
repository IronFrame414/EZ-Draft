// EZD-629 (vault/build/assumptions/EZD-629.md; catalog P-128, P-141, P-152, P-162, P-174): the plan geometry and the
// code tables the Plumbing (3 of 3) rules read. Pure; the rules themselves are app-side
// (app/src/lib/code-check/rule-sets/fbc-plumbing-3.ts). P-140's branch table is EZD-730's (../../../plumbing/diagram.ts
// branchDfuLimit), not repeated here.
import type { ModelObject, Point } from '../../../schema';

type Fixture = Extract<ModelObject, { type: 'fixture' }>;
type Wall = Extract<ModelObject, { type: 'wall' }>;

const tol = 1e-9;

/** The middle of a fixture's back edge (its depth runs to the left of `axis`; the back is that side, as EZD-729's
 * supply and drain locations are). */
export function fixtureBack(f: Fixture): Point {
  const { center: c, axis: a } = f.data.geometry;
  const back = f.data.attributes.depth / 2;
  return { x: c.x - a.y * back, y: c.y + a.x * back };
}

// P-128: two toilets back to back on one wall: facing opposite ways, their back edges within this many inches of each
// other (a wall's thickness between them; assumptions EZD-629).
export const BACK_TO_BACK_IN = 12;

/** True when two fixtures face opposite ways with their backs within BACK_TO_BACK_IN of each other. */
export function backToBack(a: Fixture, b: Fixture): boolean {
  const ax = a.data.geometry.axis;
  const bx = b.data.geometry.axis;
  if (ax.x * bx.x + ax.y * bx.y > -0.99) return false;
  const p = fixtureBack(a);
  const q = fixtureBack(b);
  return Math.hypot(p.x - q.x, p.y - q.y) <= BACK_TO_BACK_IN + tol;
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

// P-162: a sink in an island or peninsula: its back edge more than this many inches from every wall on its level
// (a sink against a wall has its back on the wall's face; assumptions EZD-629).
export const ISLAND_CLEAR_IN = 12;

/** True when the fixture's back edge is more than ISLAND_CLEAR_IN from each of the walls given. */
export function awayFromWalls(f: Fixture, walls: readonly Wall[]): boolean {
  const back = fixtureBack(f);
  return walls.every(
    (w) => distanceToSegment(back, w.data.geometry.start, w.data.geometry.end) > ISLAND_CLEAR_IN + tol,
  );
}

// The row of the largest listed size not over `size` (a size between two rows takes the smaller row); null under the
// smallest row.
function rowFor(rows: readonly (readonly [number, number])[], size: number): number | null {
  let value: number | null = null;
  for (const [s, v] of rows) if (s <= size + tol) value = v;
  return value;
}

// P-141 (FBC-R P3005.4.2): "Building drain at 1/4 in. per ft: 2 in. 21 d.f.u.; 2-1/2 in. 24; 3 in. 42; 4 in. 216. At
// 1/8 in. per ft: 3 in. 36; 4 in. 180."
export const BUILDING_DRAIN_QUARTER: readonly [number, number][] = [
  [2, 21],
  [2.5, 24],
  [3, 42],
  [4, 216],
];
export const BUILDING_DRAIN_EIGHTH: readonly [number, number][] = [
  [3, 36],
  [4, 180],
];

/** The most d.f.u. a building drain of `sizeIn` at `slopeInPerFt` carries: the 1/4 in. column at 1/4 in. per ft or
 * more, the 1/8 in. column from 1/8 up to 1/4; null under 1/8 in. per ft or for a size the column does not list. */
export function buildingDrainDfuLimit(sizeIn: number, slopeInPerFt: number): number | null {
  if (slopeInPerFt >= 0.25 - tol) return rowFor(BUILDING_DRAIN_QUARTER, sizeIn);
  if (slopeInPerFt >= 0.125 - tol) return rowFor(BUILDING_DRAIN_EIGHTH, sizeIn);
  return null;
}

// P-152 (FBC-R P3105.1): "Trap weir to vent: 1-1/4 in. trap 5 ft; 1-1/2 in. 6 ft; 2 in. 8 ft ...; 3 in. 12 ft and
// 4 in. 16 ft".
export const TRAP_ARM_FT: readonly [number, number][] = [
  [1.25, 5],
  [1.5, 6],
  [2, 8],
  [3, 12],
  [4, 16],
];

/** The longest trap arm, in feet, for a trap of `trapIn`; null under 1-1/4 in. */
export const trapArmLimitFt = (trapIn: number): number | null => rowFor(TRAP_ARM_FT, trapIn);

// P-174 (FBC-R P3201.7): "shower by total flow: 5.7 gpm or less 1-1/2 in., over 5.7 to 12.3 gpm 2 in., over 12.3 to
// 25.8 gpm 3 in., over 25.8 to 55.6 gpm 4 in."
export const SHOWER_TRAP_BY_GPM: readonly [number, number][] = [
  [5.7, 1.5],
  [12.3, 2],
  [25.8, 3],
  [55.6, 4],
];

/** The smallest trap, in inches, for a shower of `gpm` total flow; over 55.6 gpm, 4 in. (the table's last row). */
export function showerTrapIn(gpm: number): number {
  for (const [max, trap] of SHOWER_TRAP_BY_GPM) if (gpm <= max + tol) return trap;
  return 4;
}
