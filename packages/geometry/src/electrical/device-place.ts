// EZD-3013 (2.5D build spec "Model data > Device and fixture": host "wall id, ceiling or floor", offset and height
// "Wall-hosted: along the wall and center height AFF", position "Ceiling and floor items"; audit reversal 3 and its
// decision "Devices (reversal 3)"; vault/build/assumptions/EZD-3013.md): where a device sits in plan, and the height
// its wire comes to. A wall-hosted device is on the wall's face line for its side, `offset` inches from the wall's
// start (walls/frame.ts pointAtOffset), so it follows the wall when the wall moves. A run-side device is on that side
// of the run's box footprint. A floor, ceiling or unhosted device is at its stored point. Every reader of a device's
// place in plan (tools, circuits, switch legs, wire takeoff, the plan drawing, the code check) reads it from here.
import type { CabinetRun, CabinetRunMember } from '../cabinets/run';
import type { DeviceData, ModelObject, Point } from '../schema';
import { add, dot, sub } from '../vec';
import { pointAtOffset } from '../walls/frame';
import { wallFaceLines, type WallObject } from '../walls/wall';

export type HasDeviceData = { data: DeviceData };

const lower = (s: string) => s.toLowerCase();

// The run member types (cabinets/run.ts isCabinetRunMember), kept here so the editor's first download does not take
// that module with it (CLAUDE.md rule 11; e2e EZD-2080).
const MEMBER_TYPES = new Set(['cabinet_box', 'cabinet_filler', 'cabinet_panel', 'cabinet_corner', 'cabinet_shelf']);
const isCabinetRunMember = (o: ModelObject): o is CabinetRunMember => MEMBER_TYPES.has(o.type);

// One id lookup per objects list, built once (the code check and the takeoff read every device of a model).
const lookups = new WeakMap<readonly ModelObject[], Map<string, ModelObject>>();
export function findObject(objects: readonly ModelObject[], id: string): ModelObject | undefined {
  let byId = lookups.get(objects);
  if (byId === undefined) {
    byId = new Map(objects.map((o) => [lower(o.id), o]));
    lookups.set(objects, byId);
  }
  return byId.get(lower(id));
}

// The run's front: the side of its axis away from its host wall's body; for a run off every wall the axis's left
// (schema/cabinet.ts "front is the axis's left"), as countertops/trace.ts and the receptacle rules read it.
export function runFront(run: CabinetRun, objects: readonly ModelObject[]): Point {
  const { start, axis, hostWallId } = run.data.geometry;
  const left = { x: -axis.y, y: axis.x };
  if (hostWallId === null) return left;
  const host = findObject(objects, hostWallId);
  if (host === undefined || host.type !== 'wall') return left;
  const f = wallFaceLines(host.data);
  const c = {
    x: (f.left.start.x + f.left.end.x + f.right.start.x + f.right.end.x) / 4,
    y: (f.left.start.y + f.left.end.y + f.right.start.y + f.right.end.y) / 4,
  };
  return dot(sub(c, start), left) > 0 ? { x: -left.x, y: -left.y } : left;
}

// A base box's usual depth (cabinets/autofill.ts CABINET_BASE_DEPTH). Kept here, not imported, so the editor's first
// download does not take the cabinet elevation layout with it (CLAUDE.md rule 11; e2e EZD-2080).
const BASE_DEPTH_IN = 24;

/**
 * The run's base-box footprint in its own frame: along the axis from `u0` to `u1` (inches from the run's start), and
 * from its back (0) to its front (`depth`). The base members are those in the run's base list and those hosted on the
 * run that are not in its upper list: a member hosted on the run stands at its offset, one with no host just after the
 * member before it (as cabinets/run-view.ts cabinetRunRowPlaces places them). A run with no base members is zero long
 * at its start, 24" deep.
 */
export function runFootprint(
  run: CabinetRun,
  objects: readonly ModelObject[],
): { u0: number; u1: number; depth: number; front: Point } {
  const front = runFront(run, objects);
  const key = lower(run.id);
  const upper = new Set(run.data.attributes.upper.map(lower));
  const spans: { x: number; width: number; depth: number }[] = [];
  const seen = new Set<string>();
  const hostedOffset = (m: CabinetRunMember): number | null => {
    const g = m.data.geometry;
    return g !== undefined && g.host.kind === 'run' && lower(g.host.runId) === key ? g.offset : null;
  };
  const pushSpan = (m: CabinetRunMember, x: number) =>
    spans.push({ x, width: m.data.attributes.width, depth: m.data.attributes.depth });
  let end = 0;
  for (const id of run.data.attributes.base) {
    const m = findObject(objects, id);
    if (m === undefined || !isCabinetRunMember(m)) continue;
    seen.add(lower(m.id));
    const x = hostedOffset(m) ?? end;
    pushSpan(m, x);
    end = x + m.data.attributes.width;
  }
  for (const o of objects) {
    if (!isCabinetRunMember(o) || seen.has(lower(o.id)) || upper.has(lower(o.id))) continue;
    const x = hostedOffset(o);
    if (x !== null) pushSpan(o, x);
  }
  if (spans.length === 0) return { u0: 0, u1: 0, depth: BASE_DEPTH_IN, front };
  return {
    u0: Math.min(...spans.map((s) => s.x)),
    u1: Math.max(...spans.map((s) => s.x + s.width)),
    depth: Math.max(...spans.map((s) => s.depth)),
    front,
  };
}

/**
 * The device's place in plan, model inches. A wall host: the point `offset` inches from the wall's start on its
 * `side` face. A run side: on that side of the run's base footprint, `offset` inches from the end of the cabinets at
 * the left of a viewer standing outside that side facing the run (EZD-3054, the run side elevation's frame, EZD-3053):
 * the front from the axis's far end toward its start, the back from the start toward the far end, the left end (the
 * run's start end) from the front toward the back, the right end (the far end) from the back toward the front. Floor,
 * ceiling and unhosted: the stored point. A device whose host wall or run is not in `objects` reads its stored point
 * if it has one, else null.
 */
export function devicePlanPoint(device: HasDeviceData, objects: readonly ModelObject[]): Point | null {
  const { point, host } = device.data.geometry;
  const stored = point === undefined ? null : { x: point.x, y: point.y };
  if (host === undefined || host.kind === 'floor' || host.kind === 'ceiling') return stored;
  if (host.kind === 'wall') {
    const wall = findObject(objects, host.wallId);
    if (wall === undefined || wall.type !== 'wall') return stored;
    return pointAtOffset(wall as WallObject, host.offset, host.side);
  }
  const run = findObject(objects, host.runId);
  if (run === undefined || run.type !== 'cabinet_run') return stored;
  const { start, axis } = run.data.geometry;
  const fp = runFootprint(run, objects);
  const at = (u: number, v: number) => add(add(start, axis, u), fp.front, v);
  switch (host.side) {
    case 'front':
      return at(fp.u1 - host.offset, fp.depth);
    case 'back':
      return at(fp.u0 + host.offset, 0);
    // EZD-3054 (assumptions/EZD-3053.md): the left end is the run's start end, named as its stored overhang is.
    case 'left':
      return at(fp.u0, fp.depth - host.offset);
    case 'right':
      return at(fp.u1, host.offset);
  }
}

/**
 * The device's centre height above the floor, inches: a wall or run-side host's height, else the device's own
 * attributes.height; null when neither is set (the caller's usual height for the kind applies).
 */
export function deviceMountHeight(device: HasDeviceData): number | null {
  const host = device.data.geometry.host;
  if (host !== undefined && (host.kind === 'wall' || host.kind === 'run_side')) return host.height;
  return device.data.attributes.height ?? null;
}
