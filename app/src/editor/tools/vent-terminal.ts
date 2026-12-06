// EZD-655 (Q-0789; phase-57 EZD-655 "a vent terminal placed as a point on an exterior wall"; AC-EZD-655-3;
// vault/build/assumptions/EZD-655.md): where a fuel-burning appliance's vent terminal goes, and the change that stores
// it on the appliance (`attributes.ventTerminal`: the point and the wall it is on, EZD-644).
//
// From a point (the inspector passes the appliance's centre), the nearest exterior wall on the appliance's floor, not
// Demo, is taken (ties to the lower id), and the terminal sits on that wall's outside face, square to the point. A
// wall is exterior where the code check reads it (lib/code-check/model-index.ts isOuterWall, EZD-616 Settled
// "Exterior wall"): its own Exterior wall value when set, otherwise the plan: a drawn room on one side only, or none.
// Here the plan is read at the terminal (6 in. out from each face) rather than along the whole wall; the outside is the
// side with no room, or, with no room either side, the side away from the point. Pure; never mutates its input.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  pointInRing,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import type { Change, Objects } from '../model/patches';
import { idKey } from '../shared/ids';
import { isFuelKind } from './fuel-kinds';

type Wall = Extract<ModelObject, { type: 'wall' }>;
type Room = Extract<ModelObject, { type: 'room' }>;
type Hvac = Extract<ModelObject, { type: 'hvac' }>;
export type VentTerminal = { point: Point; hostWallId: string };

// How far past a face the plan is probed for a room, in inches.
export const VENT_SIDE_PROBE_IN = 6;

const exteriorFlag = (w: Wall): boolean | undefined => {
  const v = (w.data as { code?: Record<string, unknown> }).code?.exterior_wall;
  return typeof v === 'boolean' ? v : undefined;
};

// The wall's faces as offsets along its left normal (walking start to end): where its thickness lies.
function faceOffsets(w: Wall): { left: number; right: number } {
  const t = w.data.attributes.thickness;
  const side = w.data.attributes.thicknessSide;
  if (side === 'left') return { left: t, right: 0 };
  if (side === 'right') return { left: 0, right: -t };
  return { left: t / 2, right: -t / 2 };
}

/** The terminal on the nearest exterior wall to `at` on `level`, or null when the floor has none. */
export function ventTerminalAt(
  objects: readonly ModelObject[],
  level: string,
  at: Point,
): VentTerminal | null {
  const onLevel = (o: { data: { level: string; status: string } }) =>
    idKey(o.data.level) === idKey(level) && o.data.status !== 'demo';
  const rooms = objects.filter((o): o is Room => o.type === 'room' && onLevel(o));
  const inRoom = (p: Point) => rooms.some((r) => pointInRing(p, r.data.geometry.boundary));
  let best: { terminal: VentTerminal; dist: number; id: string } | null = null;
  for (const w of objects) {
    if (w.type !== 'wall' || !onLevel(w)) continue;
    const flag = exteriorFlag(w);
    if (flag === false) continue;
    const { start, end } = w.data.geometry;
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    if (!(len > 0)) continue;
    const u = { x: (end.x - start.x) / len, y: (end.y - start.y) / len };
    const n = { x: -u.y, y: u.x };
    const along = Math.max(0, Math.min(len, (at.x - start.x) * u.x + (at.y - start.y) * u.y));
    const foot = { x: start.x + u.x * along, y: start.y + u.y * along };
    const dist = Math.hypot(at.x - foot.x, at.y - foot.y);
    if (best !== null && (dist > best.dist || (dist === best.dist && idKey(w.id) > best.id)))
      continue;
    const faces = faceOffsets(w);
    const off = (k: number) => ({ x: foot.x + n.x * k, y: foot.y + n.y * k });
    const leftRoom = inRoom(off(faces.left + VENT_SIDE_PROBE_IN));
    const rightRoom = inRoom(off(faces.right - VENT_SIDE_PROBE_IN));
    // The side away from `at` (left when `at` is on the line or right of it).
    const awayLeft = (at.x - foot.x) * n.x + (at.y - foot.y) * n.y <= 0;
    let outLeft: boolean;
    if (leftRoom !== rightRoom) outLeft = !leftRoom;
    else if (!leftRoom || flag === true) outLeft = awayLeft;
    else continue;
    const point = off(outLeft ? faces.left : faces.right);
    best = { terminal: { point, hostWallId: w.id }, dist, id: idKey(w.id) };
  }
  return best?.terminal ?? null;
}

/** The fuel-burning appliance `id` names, or null when it is gone or not one. */
export function fuelApplianceOf(objects: Objects, id: string): Hvac | null {
  const key = idKey(id);
  for (const [k, v] of objects) {
    if (idKey(k) !== key) continue;
    if (v.type !== 'hvac') return null;
    const r = parseStoredObject({
      id: k,
      type: 'hvac',
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (!r.ok || r.object.type !== 'hvac') return null;
    return isFuelKind(r.object.data.attributes.kind) ? r.object : null;
  }
  return null;
}

/**
 * The change that places the appliance's vent terminal on the nearest exterior wall to `at` (its centre when not
 * given), or that removes it (`remove`). Null when the appliance is gone, no exterior wall is on its floor, or nothing
 * changes.
 */
export function ventTerminalChange(
  objects: Objects,
  modelObjects: readonly ModelObject[],
  id: string,
  opts: { at?: Point; remove?: boolean } = {},
): Change | null {
  const o = fuelApplianceOf(objects, id);
  if (o === null) return null;
  const stored = objects.get(o.id)!;
  let next: VentTerminal | null = null;
  if (opts.remove !== true) {
    next = ventTerminalAt(modelObjects, o.data.level, opts.at ?? o.data.geometry.center);
    if (next === null) return null;
  }
  const before = o.data.attributes.ventTerminal ?? null;
  if (
    before === null
      ? next === null
      : next !== null &&
        idKey(before.hostWallId ?? '') === idKey(next.hostWallId) &&
        before.point.x === next.point.x &&
        before.point.y === next.point.y
  )
    return null;
  const data = {
    ...stored.data,
    attributes: { ...(stored.data.attributes as object), ventTerminal: next },
  };
  const r = parseStoredObject({
    id: o.id,
    type: 'hvac',
    schema_version: CURRENT_SCHEMA_VERSION,
    data,
  });
  if (!r.ok) return null;
  return {
    id: o.id,
    value: {
      type: 'hvac',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: r.object.data as unknown as Record<string, unknown>,
    },
  };
}
