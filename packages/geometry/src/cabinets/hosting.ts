// EZD-410 (S04 Validation "Hosted cabinet left off a wall after a wall move: red 'Not on a wall' flag (Round 11)";
// AC-EZD-410-1; vault/build/assumptions.md EZD-410): whether a cabinet run still stands on its host wall. A wall move
// leaves hosted items where they stand (walls/move.ts), so the flag is read from the model each time, never stored:
// undo, a move back or a wall delete set or clear it with no extra edit. A run stands on its wall when its start lies
// on the wall's location line or one of its faces, its axis runs along the wall (either way), and its rows share some
// length with the wall. A run longer or shorter than its wall is still on it: that is the fit chip's mismatch. A run
// with no host is a freestanding (island) run: a wall move never clears a host, so it is never flagged.
import {
  effectiveCabinetRunKind,
  type CabinetGroup,
  type CabinetHost,
  type CabinetHostSide,
  type CabinetRow,
  type CabinetRunKind,
  type CabinetRunOverhang,
  type ModelObject,
  type Point,
} from '../schema';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { wallFaceOffsets, wallLength, type WallObject } from '../walls/wall';
import {
  cabinetRowSummary,
  isCabinetRunMember,
  objectLookup,
  type CabinetRun,
  type CabinetRunMember,
} from './run';

const tol = COMPARISON_TOLERANCE_IN;
const lower = (s: string) => s.toLowerCase();

export type CabinetRunHostProblem = 'host_not_found' | 'off_wall';

// null when the run stands on its host wall or has none (freestanding); else why it is flagged "Not on a wall".
export function cabinetRunHostProblem(
  run: CabinetRun,
  objects: readonly ModelObject[],
): CabinetRunHostProblem | null {
  const hostId = run.data.geometry.hostWallId;
  if (hostId === null) return null;
  const host = objects.find(
    (o): o is WallObject => o.type === 'wall' && lower(o.id) === lower(hostId),
  );
  if (host === undefined || lower(host.data.level) !== lower(run.data.level))
    return 'host_not_found';
  return cabinetRunOnWall(run, host, objects) ? null : 'off_wall';
}

export const isCabinetRunOffWall = (run: CabinetRun, objects: readonly ModelObject[]): boolean =>
  cabinetRunHostProblem(run, objects) !== null;

function cabinetRunOnWall(
  run: CabinetRun,
  wall: WallObject,
  objects: readonly ModelObject[],
): boolean {
  const { start: ws, end: we } = wall.data.geometry;
  const L = wallLength(wall.data.geometry);
  if (L <= tol) return false;
  const d: Point = { x: (we.x - ws.x) / L, y: (we.y - ws.y) / L };
  const { start, axis } = run.data.geometry;

  // Along the wall, either way: the cross product of the two unit directions is ~0.
  if (Math.abs(axis.x * d.y - axis.y * d.x) > tol / L) return false;

  // The start's signed offset from the location line (left normal positive), against the line and both faces.
  const px = start.x - ws.x;
  const py = start.y - ws.y;
  const across = d.x * py - d.y * px;
  const { oL, oR } = wallFaceOffsets(wall);
  if (![0, oL, oR].some((o) => Math.abs(across - o) <= tol)) return false;

  // The rows' extent along the axis from the start, against the wall's extent on the same axis.
  const lookup = objectLookup(objects);
  const length = Math.max(
    cabinetRowSummary(run, 'base', lookup).total,
    cabinetRowSummary(run, 'upper', lookup).total,
  );
  const a = (ws.x - start.x) * axis.x + (ws.y - start.y) * axis.y;
  const b = (we.x - start.x) * axis.x + (we.y - start.y) * axis.y;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  if (length <= tol) return lo - tol <= 0 && 0 <= hi + tol;
  return Math.min(hi, length) - Math.max(lo, 0) > tol;
}

// EZD-3006 (2.5D build spec "Model data > Cabinet": host, offset, group "From the catalog"; AC-EZD-3006-1 to -4):
// readers of a run member's own place. A member with no geometry has no host of its own and stands in its run's list
// as before (cabinetRowMembers), so these readers skip it.

// The member's own host, or null when it has no geometry (it stands in its run's list).
export const cabinetHost = (cabinet: CabinetRunMember): CabinetHost | null =>
  cabinet.data.geometry?.host ?? null;

// A box's group; absent (or a member that is not a box) reads 'base' in a run's base row and 'wall' in its upper row.
export function cabinetGroup(cabinet: CabinetRunMember, row: CabinetRow): CabinetGroup {
  const group = cabinet.type === 'cabinet_box' ? cabinet.data.attributes.group : undefined;
  return group ?? (row === 'upper' ? 'wall' : 'base');
}

export type CabinetOnWall = { cabinet: CabinetRunMember; offset: number; group: CabinetGroup };

// Which row lists each member, by lower-case id; a member in no run's upper row reads as the base row.
function memberRows(objects: readonly ModelObject[]): Map<string, CabinetRow> {
  const rows = new Map<string, CabinetRow>();
  for (const o of objects) {
    if (o.type !== 'cabinet_run') continue;
    for (const id of o.data.attributes.base) rows.set(lower(id), 'base');
    for (const id of o.data.attributes.upper) rows.set(lower(id), 'upper');
  }
  return rows;
}

// Every member hosted on the given face of the wall, nearest the wall's start first. Members at the same offset keep
// their model order (a base box and the wall box above it).
export function cabinetsOnWall(
  objects: readonly ModelObject[],
  wallId: string,
  side: CabinetHostSide,
): CabinetOnWall[] {
  const rows = memberRows(objects);
  const found: CabinetOnWall[] = [];
  for (const o of objects) {
    if (!isCabinetRunMember(o)) continue;
    const geometry = o.data.geometry;
    if (geometry === undefined) continue;
    const { host, offset } = geometry;
    if (host.kind !== 'wall' || lower(host.wallId) !== lower(wallId) || host.side !== side)
      continue;
    found.push({ cabinet: o, offset, group: cabinetGroup(o, rows.get(lower(o.id)) ?? 'base') });
  }
  return found.sort((a, b) => a.offset - b.offset);
}

// EZD-3007 (2.5D build spec "Model data > Island or peninsula run"; AC-EZD-3007-2): readers of a run's kind, base
// height and overhang with their defaults. The project's island_base_height lives in the app's defaults registry
// (EZD-3003), so the caller passes it in; absent it is the registry's seeded 34 1/2".
export const ISLAND_BASE_HEIGHT_DEFAULT = 34.5;

export const cabinetRunKind = (run: CabinetRun): CabinetRunKind =>
  effectiveCabinetRunKind(run.data.attributes.kind, run.data.geometry.hostWallId);

// The run's own base height, else the project's island_base_height. A wall run with none reads the same project
// value (assumptions/EZD-3007.md), which the seeded 34 1/2" wall base height equals.
export const cabinetRunBaseHeight = (
  run: CabinetRun,
  islandBaseHeight: number = ISLAND_BASE_HEIGHT_DEFAULT,
): number => run.data.attributes.baseHeight ?? islandBaseHeight;

export const cabinetRunOverhang = (run: CabinetRun): CabinetRunOverhang => {
  const o = run.data.attributes.overhang;
  return o === undefined
    ? { front: 0, back: 0, left: 0, right: 0 }
    : { front: o.front, back: o.back, left: o.left, right: o.right };
};
