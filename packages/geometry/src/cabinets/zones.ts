// EZD-3019 (2.5D build spec "Geometry and height rules > Cabinet placement on a wall", first bullet; AC-EZD-3019-1 to
// -3; vault/build/assumptions/EZD-3019.md): a cabinet keeps clear of others in the same zone on a wall face. The floor
// zone holds base cabinets, tall cabinets and appliance spaces; the upper zone holds wall cabinets, and a tall cabinet
// also takes the upper zone against a wall cabinet whose bottom is below the tall cabinet's top. Cabinets in different
// zones never conflict: a wall cabinet over a base cabinet is clear. Heights come from the EZD-3017 rules
// (hostedCabinetHeights), else the stored box height and the default wall-cabinet top. Spans are along the wall from
// its start: a cabinet's offset to its offset plus its width.
import type { CabinetGroup, CabinetHostSide, CabinetRow, ModelObject } from '../schema';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { DEFAULT_WALL_CABINET_TOP_IN } from '../walls/wall';
import { hostedCabinetHeights, type CabinetHeightSpan } from './heights';
import { cabinetGroup, cabinetsOnWall, type CabinetOnWall } from './hosting';
import type { CabinetRunMember } from './run';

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
