// EZD-3020 (2.5D build spec "Geometry and height rules > Cabinet placement on a wall", bullets 2 and 3, and "Input
// and editing > Snapping": cabinet edges and wall inside ends; AC-EZD-3020-1 to -4; vault/build/assumptions/EZD-3020.md):
// where a new cabinet lands on a wall face when it is clicked. The click is the cabinet's centre, so the first
// candidate starts at clickOffset - width / 2, clamped to the face's inside length (walls/frame.ts: between the corners at its ends).
// An edge within 8" of a neighbour's edge in the same zone, or of the wall's inside end, moves the cabinet so the edges
// meet (nearest one wins). A candidate that still overlaps a cabinet in its zone moves to the nearest free side; when
// no gap on the wall is wide enough it is refused ('no_room'). Zones are EZD-3019's (zones.ts).
import type { CabinetGroup, CabinetHostSide, ModelObject } from '../schema';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { wallInsideRange } from '../walls/frame';
import { wallCabinetHeights, type WallObject } from '../walls/wall';
import type { CabinetHeightSpan } from './heights';
import { cabinetsOnWall } from './hosting';
import { cabinetOnWallHeights, tallTakesUpperZone, type ZoneSpan } from './zones';

// "Placement snaps to a neighbor's edge or the wall's inside end within 8"."
export const CABINET_SNAP_DISTANCE_IN = 8;

export type PlaceCabinetOnWallInput = {
  objects: readonly ModelObject[];
  wallId: string;
  side: CabinetHostSide;
  group: CabinetGroup;
  width: number;
  boxHeight: number;
  clickOffset: number;
};

// 'no_wall': the wall is not in the model. 'no_room': no gap on the face is wide enough.
export type CabinetPlacementRefusal = 'no_room' | 'no_wall';

export type CabinetPlacement =
  { ok: true; offset: number; snapped: boolean } | { ok: false; reason: CabinetPlacementRefusal };

// The editor's message for each refusal (app catalog, office namespace).
export const CABINET_PLACEMENT_MESSAGE_KEYS: Readonly<Record<CabinetPlacementRefusal, string>> = {
  no_room: 'office.cabinets.placement.no_room',
  no_wall: 'office.cabinets.placement.no_wall',
};

const tol = COMPARISON_TOLERANCE_IN;
const lower = (s: string) => s.toLowerCase();

const isFloorGroup = (g: CabinetGroup) => g !== 'wall';

// The spans along the face the new cabinet must keep clear of, by EZD-3019's zones: a floor-zone cabinet meets every
// floor-zone cabinet; a tall one also meets each wall cabinet whose bottom is below its top; a wall cabinet meets
// every wall cabinet and each tall cabinet whose top is above its bottom.
function obstacles(input: PlaceCabinetOnWallInput, wall: WallObject): ZoneSpan[] {
  const { objects, wallId, side, group, boxHeight } = input;
  const wallTop = wallCabinetHeights(wall).wallTop;
  const own: CabinetHeightSpan =
    group === 'wall'
      ? { bottom: wallTop - boxHeight, top: wallTop }
      : { bottom: 0, top: boxHeight };
  const spans: ZoneSpan[] = [];
  for (const c of cabinetsOnWall(objects, wallId, side)) {
    const span: ZoneSpan = [c.offset, c.offset + c.cabinet.data.attributes.width];
    const same = isFloorGroup(c.group) === isFloorGroup(group);
    const across =
      (group === 'tall' &&
        c.group === 'wall' &&
        tallTakesUpperZone(own, cabinetOnWallHeights(c, objects))) ||
      (group === 'wall' &&
        c.group === 'tall' &&
        tallTakesUpperZone(cabinetOnWallHeights(c, objects), own));
    if (same || across) spans.push(span);
  }
  return spans;
}

const overlaps = (s: number, width: number, spans: readonly ZoneSpan[]): boolean =>
  spans.some(([a, b]) => Math.min(s + width, b) - Math.max(s, a) > tol);

// The free stretches of [lo, hi] between the occupied spans, in offset order.
function freeGaps(spans: readonly ZoneSpan[], lo: number, hi: number): ZoneSpan[] {
  const sorted = [...spans].sort((a, b) => a[0] - b[0]);
  const gaps: ZoneSpan[] = [];
  let at = lo;
  for (const [a, b] of sorted) {
    if (a > at) gaps.push([at, Math.min(a, hi)]);
    at = Math.max(at, b);
    if (at >= hi) break;
  }
  if (at < hi) gaps.push([at, hi]);
  return gaps;
}

export function placeCabinetOnWall(input: PlaceCabinetOnWallInput): CabinetPlacement {
  const { objects, wallId, width, clickOffset } = input;
  const wall = objects.find(
    (o): o is WallObject => o.type === 'wall' && lower(o.id) === lower(wallId),
  );
  if (wall === undefined) return { ok: false, reason: 'no_wall' };
  const walls = objects.filter((o): o is WallObject => o.type === 'wall');
  const range = wallInsideRange(wall, input.side, walls);
  if (range === null || width > range[1] - range[0] + tol) return { ok: false, reason: 'no_room' };
  const [lo, hi] = range;

  const spans = obstacles(input, wall);
  const first = Math.min(Math.max(clickOffset - width / 2, lo), hi - width);

  // Snap: the start meets a neighbour's end or the wall's start; the end meets a neighbour's start or the wall's end.
  // The nearest move within 8" wins; a move that would overlap a cabinet in the zone is passed over.
  const moves = [
    ...[lo, ...spans.map((s) => s[1])].map((t) => t - first),
    ...[hi, ...spans.map((s) => s[0])].map((t) => t - (first + width)),
  ]
    .filter((m) => Math.abs(m) <= CABINET_SNAP_DISTANCE_IN + tol)
    .filter((m) => first + m >= lo - tol && first + m + width <= hi + tol)
    .filter((m) => !overlaps(first + m, width, spans))
    .sort((a, b) => Math.abs(a) - Math.abs(b));
  const snap = moves[0];
  const candidate = snap === undefined ? first : first + snap;
  if (!overlaps(candidate, width, spans))
    return { ok: true, offset: candidate, snapped: Math.abs(candidate - first) > tol };

  // Still overlapping: the nearest place in a gap wide enough, which lies against what it overlapped.
  let best: number | null = null;
  for (const [a, b] of freeGaps(spans, lo, hi)) {
    if (b - a < width - tol) continue;
    const at = Math.min(Math.max(candidate, a), b - width);
    if (best === null || Math.abs(at - candidate) < Math.abs(best - candidate) - tol) best = at;
  }
  if (best === null) return { ok: false, reason: 'no_room' };
  return { ok: true, offset: best, snapped: true };
}
