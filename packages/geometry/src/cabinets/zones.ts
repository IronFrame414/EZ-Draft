// EZD-3019 (2.5D build spec "Geometry and height rules > Cabinet placement on a wall", first bullet; AC-EZD-3019-1 to
// -3; vault/build/assumptions/EZD-3019.md): a cabinet keeps clear of others in the same zone on a wall face. The floor
// zone holds base cabinets, tall cabinets and appliance spaces; the upper zone holds wall cabinets, and a tall cabinet
// also takes the upper zone against a wall cabinet whose bottom is below the tall cabinet's top. Cabinets in different
// zones never conflict: a wall cabinet over a base cabinet is clear. Heights come from the EZD-3017 rules
// (hostedCabinetHeights), else the stored box height and the default wall-cabinet top. Spans are along the wall from
// its start: a cabinet's offset to its offset plus its width.
import {
  CABINET_HOST_SIDES,
  type CabinetGroup,
  type CabinetHostSide,
  type CabinetRow,
  type ModelObject,
  type Point,
} from '../schema';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { pointAtOffset, wallDirection, wallInsideNormal } from '../walls/frame';
import { findWallJoins } from '../walls/joins';
import { DEFAULT_WALL_CABINET_TOP_IN, type WallObject } from '../walls/wall';
import { hostedCabinetHeights, type CabinetHeightSpan } from './heights';
import { cabinetGroup, cabinetsOnWall, type CabinetOnWall } from './hosting';
import { isCabinetRunMember, type CabinetRunMember } from './run';

export type CabinetZone = 'floor' | 'upper';

// A span along the wall, [start, end] in inches from the wall's start.
export type ZoneSpan = readonly [start: number, end: number];

export type ZoneConflict = { zone: CabinetZone; a: CabinetRunMember; b: CabinetRunMember };

const tol = COMPARISON_TOLERANCE_IN;

const zoneOfGroup = (group: CabinetGroup): CabinetZone => (group === 'wall' ? 'upper' : 'floor');

// The cabinet's own zone: 'upper' for wall cabinets, 'floor' for base, tall and appliance groups. A member with no
// group reads by its row, as cabinetGroup does.
export const cabinetZone = (cabinet: CabinetRunMember, row: CabinetRow = 'base'): CabinetZone =>
  zoneOfGroup(cabinetGroup(cabinet, row));

const rowOf = (group: CabinetGroup): CabinetRow => (group === 'wall' ? 'upper' : 'base');

// The box's height span up the wall: the EZD-3017 rules when its host is in the model, else its stored height (a wall
// cabinet hangs from its override or the default 84" top; anything else stands on the floor). Exported for EZD-3020's
// placement, which measures a new tall or wall cabinet against the ones already on the face.
export function cabinetOnWallHeights(
  c: CabinetOnWall,
  objects: readonly ModelObject[],
): CabinetHeightSpan {
  const ruled = hostedCabinetHeights(c.cabinet, rowOf(c.group), objects);
  if (ruled !== null) return ruled;
  const height = c.cabinet.data.attributes.height;
  if (c.group !== 'wall') return { bottom: 0, top: height };
  const override =
    c.cabinet.type === 'cabinet_box' ? c.cabinet.data.attributes.heightOverride : undefined;
  const top = override ?? DEFAULT_WALL_CABINET_TOP_IN;
  return { bottom: top - height, top };
}

// Whether a tall cabinet also takes the upper zone against the given wall cabinet: its top is above that wall
// cabinet's bottom by more than the comparison tolerance.
export const tallTakesUpperZone = (
  tall: CabinetHeightSpan,
  wallCabinet: CabinetHeightSpan,
): boolean => tall.top - wallCabinet.bottom > tol;

type Placed = CabinetOnWall & { span: ZoneSpan; heights: CabinetHeightSpan };

function placedOnWall(
  objects: readonly ModelObject[],
  wallId: string,
  side: CabinetHostSide,
): Placed[] {
  return cabinetsOnWall(objects, wallId, side).map((c) => ({
    ...c,
    span: [c.offset, c.offset + c.cabinet.data.attributes.width] as const,
    heights: cabinetOnWallHeights(c, objects),
  }));
}

const overlap = (a: ZoneSpan, b: ZoneSpan): number => Math.min(a[1], b[1]) - Math.max(a[0], b[0]);

// The occupied spans of the zone along the wall face, in offset order; spans that touch or overlap (within the
// comparison tolerance) merge into one. The upper zone holds the wall cabinets and every tall cabinet whose top is
// above the lowest wall cabinet's bottom on the face; with no wall cabinet on the face it holds none.
export function zoneSpans(
  objects: readonly ModelObject[],
  wallId: string,
  side: CabinetHostSide,
  zone: CabinetZone,
): ZoneSpan[] {
  const placed = placedOnWall(objects, wallId, side);
  const walls = placed.filter((p) => p.group === 'wall');
  const lowest = Math.min(...walls.map((p) => p.heights.bottom));
  const inZone = placed.filter((p) =>
    zone === 'floor'
      ? zoneOfGroup(p.group) === 'floor'
      : p.group === 'wall' ||
        (p.group === 'tall' &&
          walls.length > 0 &&
          tallTakesUpperZone(p.heights, { bottom: lowest, top: lowest })),
  );
  const spans = inZone.map((p) => p.span).sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [s, e] of spans) {
    const last = merged[merged.length - 1];
    if (last !== undefined && s <= last[1] + tol) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return merged;
}

// Pairs of cabinets on the wall face in the same zone whose spans overlap by more than the comparison tolerance, in
// offset order. Floor pairs first come from the floor zone; an upper pair is two wall cabinets, or a tall cabinet and a
// wall cabinet whose bottom is below the tall cabinet's top. Each pair is listed once.
export function zoneConflicts(
  objects: readonly ModelObject[],
  wallId: string,
  side: CabinetHostSide,
): ZoneConflict[] {
  const placed = placedOnWall(objects, wallId, side);
  const conflicts: ZoneConflict[] = [];
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i]!;
      const b = placed[j]!;
      if (overlap(a.span, b.span) <= tol) continue;
      const za = zoneOfGroup(a.group);
      const zb = zoneOfGroup(b.group);
      if (za === zb) {
        conflicts.push({ zone: za, a: a.cabinet, b: b.cabinet });
        continue;
      }
      const tall = a.group === 'tall' ? a : b.group === 'tall' ? b : null;
      const upper = za === 'upper' ? a : b;
      if (tall !== null && tallTakesUpperZone(tall.heights, upper.heights))
        conflicts.push({ zone: 'upper', a: a.cabinet, b: b.cabinet });
    }
  }
  return conflicts;
}

// EZD-3021 (2.5D build spec "Geometry and height rules > Cabinet placement on a wall", last bullet: "Corner conflicts
// between runs on two walls are flagged, not blocked"; AC-EZD-3021-1, -2; vault/build/assumptions/EZD-3021.md): two
// cabinets on two walls joined at a corner (walls/joins.ts) whose plan footprints overlap, in the same zone. A
// footprint is the cabinet's span along its host face (offset to offset + width, from the wall's start along that
// face) by its depth out from the face into the room. Footprints that only touch are clear (comparison tolerance).
// Zones are the ones above: floor against floor, wall cabinet against wall cabinet, and a tall cabinet against a wall
// cabinet whose bottom is below its top. Placement (placement.ts) never reads this: a conflict is flagged only.
export type CornerConflict = { zone: CabinetZone; a: string; b: string; corner: Point };

type Footprint = Placed & { ring: readonly [Point, Point, Point, Point] };

function footprintsOnWall(objects: readonly ModelObject[], wall: WallObject): Footprint[] {
  const u = wallDirection(wall);
  if (u === null) return [];
  const out: Footprint[] = [];
  for (const side of CABINET_HOST_SIDES) {
    const n = wallInsideNormal(wall, side)!;
    for (const p of placedOnWall(objects, wall.id, side)) {
      const depth = p.cabinet.data.attributes.depth;
      const a = pointAtOffset(wall, p.span[0], side);
      const b = pointAtOffset(wall, p.span[1], side);
      const out1 = { x: b.x + n.x * depth, y: b.y + n.y * depth };
      const out0 = { x: a.x + n.x * depth, y: a.y + n.y * depth };
      out.push({ ...p, ring: [a, b, out1, out0] });
    }
  }
  return out;
}

// Separating axes for two convex rings: they overlap when, on every edge normal of both, their projections overlap by
// more than the comparison tolerance.
function ringsOverlap(a: readonly Point[], b: readonly Point[]): boolean {
  for (const ring of [a, b]) {
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]!;
      const q = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      if (len <= tol) continue;
      const ax = -(q.y - p.y) / len;
      const ay = (q.x - p.x) / len;
      const proj = (r: readonly Point[]) => r.map((v) => v.x * ax + v.y * ay);
      const pa = proj(a);
      const pb = proj(b);
      const depth =
        Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb));
      if (depth <= tol) return false;
    }
  }
  return true;
}

// The zone two cabinets on different walls share, or null when they are in different zones.
function sharedZone(a: Placed, b: Placed): CabinetZone | null {
  const za = zoneOfGroup(a.group);
  const zb = zoneOfGroup(b.group);
  if (za === zb) return za;
  const tall = a.group === 'tall' ? a : b.group === 'tall' ? b : null;
  const upper = za === 'upper' ? a : b;
  return tall !== null && tallTakesUpperZone(tall.heights, upper.heights) ? 'upper' : null;
}

// Every pair of cabinets on two walls of the level joined at a corner whose footprints overlap in the same zone, with
// both ids (`a` on the wall that comes first in the model) and the corner: the walls' shared endpoint. Walls in model
// order, then each wall's cabinets by face ('left' first) and offset. Empty when no cabinet on the level is wall-hosted.
export function cornerConflicts(objects: readonly ModelObject[], level: string): CornerConflict[] {
  const lv = level.toLowerCase();
  const hasHosted = objects.some(
    (o) =>
      isCabinetRunMember(o) &&
      o.data.geometry?.host.kind === 'wall' &&
      o.data.level.toLowerCase() === lv,
  );
  if (!hasHosted) return [];
  const walls = objects.filter(
    (o): o is WallObject => o.type === 'wall' && o.data.level.toLowerCase() === lv,
  );
  const order = new Map(walls.map((w, i) => [w.id.toLowerCase(), i]));
  const footprints = new Map<string, Footprint[]>();
  const footprintsOf = (w: WallObject): Footprint[] => {
    const k = w.id.toLowerCase();
    let f = footprints.get(k);
    if (f === undefined) {
      f = footprintsOnWall(objects, w);
      footprints.set(k, f);
    }
    return f;
  };
  const conflicts: CornerConflict[] = [];
  for (const [i, wall] of walls.entries()) {
    for (const j of findWallJoins(walls, wall.id)) {
      if (j.kind !== 'corner') continue;
      const k = order.get(j.otherId.toLowerCase());
      if (k === undefined || k <= i) continue;
      const other = walls[k]!;
      const corner = wall.data.geometry[j.end];
      for (const a of footprintsOf(wall)) {
        for (const b of footprintsOf(other)) {
          const zone = sharedZone(a, b);
          if (zone === null || !ringsOverlap(a.ring, b.ring)) continue;
          conflicts.push({ zone, a: a.cabinet.id, b: b.cabinet.id, corner: { ...corner } });
        }
      }
    }
  }
  return conflicts;
}
