// EZD-234 Build (S03 Fixtures, Validation "Moving an appliance shows which utilities must move"; 09e:7; Q-0704
// 05-screens "After an appliance moves, its linked utility points stay put and are listed with kind and distance from
// the appliance's new outline; the list only informs and blocks nothing"; 09q Utilities to move; AC-EZD-234-1, -3):
// new fixture and utility point data, the utility point link and the utilities-to-move list. Pure; never mutates its
// input. Loaded only with the lazy Fixtures module (11 rule 7).
// EZD-227 Build (AC-EZD-227-1, -3; Q-0704; vault/build/assumptions.md EZD-227): placing grab-bar blocking on the
// nearest wall, on the side clicked.
import {
  COMPARISON_TOLERANCE_IN,
  placeBlockingOnWall,
  wallLength,
  type BlockingData,
  type BlockingObject,
  type WallLine,
  type WallObject,
  fixtureOutline,
  pointInRing,
  pointsEqual,
  type FixtureData,
  type FixtureKind,
  type FixtureObject,
  type ModelObject,
  type ObjectStatus,
  type Point,
  type TileShowerData,
  type UtilityKind,
  type UtilityPointData,
  type UtilityPointObject,
  type UtilityToMove,
} from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import { idKey } from '../shared/ids';
import { isFuelKind } from './fuel-kinds';

// Starting sizes in the Fixtures panel, each editable before placing (vault/build/assumptions.md EZD-234).
export const FIXTURE_DEFAULT_SIZES: Readonly<
  Record<FixtureKind, { width: number; depth: number }>
> = {
  toilet: { width: 20, depth: 28 },
  lavatory: { width: 20, depth: 18 },
  tub: { width: 60, depth: 30 },
  shower_prefab: { width: 36, depth: 36 },
  sink: { width: 33, depth: 22 },
  cooktop: { width: 30, depth: 21 },
  range: { width: 30, depth: 26 },
  hood: { width: 30, depth: 20 },
  refrigerator: { width: 36, depth: 30 },
  dishwasher: { width: 24, depth: 24 },
  disposal: { width: 9, depth: 9 },
  washer: { width: 27, depth: 30 },
  dryer: { width: 27, depth: 30 },
  water_heater: { width: 22, depth: 22 },
  // EZD-2044: a 6" circle on the wall face, the utility point's size (vault/build/assumptions/EZD-2044.md).
  shower_head: { width: 6, depth: 6 },
  shower_handle: { width: 6, depth: 6 },
  // EZD-644 (phase-57 EZD-661 "a 6 in. square").
  floor_drain: { width: 6, depth: 6 },
  // EZD-665: common sizes, a 30 in. over-the-range microwave and a 30 in. wall oven (assumptions EZD-665).
  microwave: { width: 30, depth: 16 },
  wall_oven: { width: 30, depth: 24 },
};

// Where the fixture's front faces on the plan (+y is north, up on screen).
export const FIXTURE_FACINGS = ['down', 'left', 'up', 'right'] as const;
export type FixtureFacing = (typeof FIXTURE_FACINGS)[number];

// The axis runs along the width; the back lies to the left of the axis, so the front faces its right.
const FACING_AXES: Readonly<Record<FixtureFacing, Point>> = {
  down: { x: 1, y: 0 },
  up: { x: -1, y: 0 },
  right: { x: 0, y: 1 },
  left: { x: 0, y: -1 },
};

export function facingAxis(facing: FixtureFacing): Point {
  const a = FACING_AXES[facing];
  return { x: a.x, y: a.y };
}

export function newFixtureData(input: {
  kind: FixtureKind;
  center: Point;
  facing: FixtureFacing;
  width: number;
  depth: number;
  status: ObjectStatus;
  level: string;
}): FixtureData {
  return {
    geometry: { center: { x: input.center.x, y: input.center.y }, axis: facingAxis(input.facing) },
    status: input.status,
    level: input.level,
    attributes: { kind: input.kind, width: input.width, depth: input.depth, ...FIXTURE_START_VALUES[input.kind] },
  };
}

// EZD-666 (phase-58 EZD-666 "a microwave starts with Mount Over the range and Connection Cord and plug, a wall oven with
// Connection Hard-wired"): the values a kind starts with beyond its size; the other kinds start with none.
export const FIXTURE_START_VALUES: Readonly<Partial<Record<FixtureKind, Partial<FixtureData['attributes']>>>> = {
  microwave: { mount: 'over_range', connection: 'cord' },
  wall_oven: { connection: 'hardwired' },
};

// EZD-226 Build (Q-0704; AC-EZD-226-1, -2; vault/build/assumptions.md EZD-226): a new tile shower centred on the
// click. Its front (side 0, footprint[0] to footprint[1]) faces `facing`, as a fixture's front does, so the frame's
// y runs from the front to the back. The curb and the glass piece are along the front; niches, all one size, go the
// first on the back wall (side 2) and the second on the right wall (side 1); a linear drain runs the full length of
// the back wall when the shower is at least as wide as deep, otherwise of the right wall; a center drain sits at the
// middle.
const NICHE_SIDES = [2, 1] as const;

export function newTileShowerData(input: {
  center: Point;
  facing: FixtureFacing;
  width: number;
  depth: number;
  curb: { height: number; width: number } | null;
  nicheCount: number;
  niche: { width: number; height: number; bottomHeight: number };
  bench: { width: number; depth: number; height: number } | null;
  glass: { type: 'fixed' | 'door'; length: number; swing: 'in' | 'out' } | null;
  drain: 'center' | 'linear';
  panSlope: number;
  status: ObjectStatus;
  level: string;
}): TileShowerData {
  const a = facingAxis(input.facing);
  const n = { x: -a.y, y: a.x };
  const c = input.center;
  const hw = input.width / 2;
  const hd = input.depth / 2;
  const at = (u: number, v: number): Point => ({
    x: c.x + a.x * u + n.x * v,
    y: c.y + a.y * u + n.y * v,
  });
  const longBack = input.width >= input.depth;
  return {
    geometry: { footprint: [at(-hw, -hd), at(hw, -hd), at(hw, hd), at(-hw, hd)] },
    status: input.status,
    level: input.level,
    attributes: {
      curb: input.curb === null ? null : { height: input.curb.height, width: input.curb.width },
      niches: NICHE_SIDES.slice(0, Math.max(0, Math.min(2, input.nicheCount))).map((side) => ({
        width: input.niche.width,
        height: input.niche.height,
        bottomHeight: input.niche.bottomHeight,
        side,
      })),
      bench: input.bench === null ? null : { ...input.bench },
      glass:
        input.glass === null
          ? []
          : input.glass.type === 'door'
            ? [{ type: 'door', length: input.glass.length, side: 0, swing: input.glass.swing }]
            : [{ type: 'fixed', length: input.glass.length, side: 0 }],
      panSlope: input.panSlope,
      drain:
        input.drain === 'center'
          ? { type: 'center', at: { x: hw, y: hd } }
          : longBack
            ? { type: 'linear', side: 2, offset: 0, length: input.width }
            : { type: 'linear', side: 1, offset: 0, length: input.depth },
    },
  };
}

export function newUtilityPointData(input: {
  kind: UtilityKind;
  point: Point;
  status: ObjectStatus;
  level: string;
  volts: 120 | 240 | null;
  amps: number | null;
  servesObjectId: string | null;
}): UtilityPointData {
  const electric = input.kind === 'electric';
  return {
    geometry: { point: { x: input.point.x, y: input.point.y } },
    status: input.status,
    level: input.level,
    attributes: {
      kind: input.kind,
      volts: electric ? input.volts : null,
      amps: electric ? input.amps : null,
      servesObjectId: input.servesObjectId,
    },
  };
}

function segmentDistance(p: Point, s: Point, e: Point): number {
  const dx = e.x - s.x;
  const dy = e.y - s.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - s.x) * dx + (p.y - s.y) * dy) / len2));
  return Math.hypot(p.x - (s.x + t * dx), p.y - (s.y + t * dy));
}

// Inches from a point to an outline; a point inside the outline reads 0.
export function distanceToOutline(p: Point, ring: readonly Point[]): number {
  if (pointInRing(p, ring)) return 0;
  let best = Infinity;
  for (let i = 0; i < ring.length; i++)
    best = Math.min(best, segmentDistance(p, ring[i]!, ring[(i + 1) % ring.length]!));
  return best;
}

const isFixture = (o: ModelObject): o is FixtureObject => o.type === 'fixture';
const isUtilityPoint = (o: ModelObject): o is UtilityPointObject => o.type === 'utility_point';

// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Which circuit an appliance or HVAC unit is on": an electric
// utility point may serve an air handler or condenser as well as a fixture): the HVAC units an electric point serves.
export type ServedHvac = Extract<ModelObject, { type: 'hvac' }>;
export const isServedHvac = (o: ModelObject): o is ServedHvac =>
  o.type === 'hvac' && (o.data.attributes.kind === 'air_handler' || o.data.attributes.kind === 'condenser');

// EZD-655 (tools/fuel-kinds.ts): a gas point may serve a fuel-burning hvac.
export const isFuelHvac = (o: ModelObject): o is ServedHvac =>
  o.type === 'hvac' && isFuelKind(o.data.attributes.kind);

// The objects a utility point of `kind` may serve besides fixtures: an electric point an air handler or condenser
// (EZD-630), a gas point a fuel-burning hvac kind (EZD-655).
const servesHvac = (kind: UtilityKind, o: ModelObject): o is ServedHvac =>
  kind === 'electric' ? isServedHvac(o) : kind === 'gas' ? isFuelHvac(o) : false;

// The fixture a point serves; an id that names no live fixture reads as no appliance (Q-0704).
// EZD-630: or, for an electric point, the air handler or condenser it serves.
// EZD-655: or, for a gas point, the fuel-burning hvac it serves.
export function linkedFixture(
  point: UtilityPointObject,
  objects: readonly ModelObject[],
): FixtureObject | ServedHvac | null {
  const id = point.data.attributes.servesObjectId;
  if (id === null) return null;
  const kind = point.data.attributes.kind;
  return (
    objects.find(
      (o): o is FixtureObject | ServedHvac =>
        (isFixture(o) || servesHvac(kind, o)) && idKey(o.id) === idKey(id),
    ) ?? null
  );
}

// The fixture on `level` whose outline holds `p`, the smallest when several do; a new utility point placed there
// links to it (vault/build/assumptions.md EZD-234).
export function fixtureAt(
  objects: readonly ModelObject[],
  p: Point,
  level: string,
): FixtureObject | null {
  let best: FixtureObject | null = null;
  for (const o of objects) {
    if (!isFixture(o) || idKey(o.data.level) !== idKey(level)) continue;
    if (!pointInRing(p, fixtureOutline(o.data))) continue;
    const area = o.data.attributes.width * o.data.attributes.depth;
    if (best === null || area < best.data.attributes.width * best.data.attributes.depth) best = o;
  }
  return best;
}

// EZD-630: the object a new utility point of `kind` placed at `p` serves: the fixture there, or for an electric point
// the smallest fixture, air handler or condenser whose outline holds it.
// EZD-655: for a gas point, the smallest fixture or fuel-burning hvac whose outline holds it.
export function servedAt(
  objects: readonly ModelObject[],
  p: Point,
  level: string,
  kind: UtilityKind,
): FixtureObject | ServedHvac | null {
  if (kind !== 'electric' && kind !== 'gas') return fixtureAt(objects, p, level);
  let best: FixtureObject | ServedHvac | null = null;
  let bestArea = Infinity;
  for (const o of objects) {
    if (!(isFixture(o) || servesHvac(kind, o)) || idKey(o.data.level) !== idKey(level)) continue;
    if (!pointInRing(p, fixtureOutline(o.data))) continue;
    const area = o.data.attributes.width * o.data.attributes.depth;
    if (area < bestArea) {
      best = o;
      bestArea = area;
    }
  }
  return best;
}

const sameAxis = (a: Point, b: Point) => pointsEqual(a, b);

// For each fixture that moved from `before` to `after`, its linked utility points that stayed where they were, with
// the distance from the fixture's new outline. A fixture that did not move, was deleted or has no linked points that
// stayed gives no entry. Fixtures and points are in `after` model order.
// EZD-668 (phase-58 EZD-668 "Moving a served object lists the disconnect to move, as EZD-234's utility points";
// vault/build/assumptions/EZD-668.md Settled "What a disconnect may serve"): and the disconnects serving it that stayed
// where they were, after its utility points. An air handler or condenser lists only its disconnects (its electric
// points are listed as before EZD-668, which is not at all).
export function utilitiesToMove(
  before: readonly ModelObject[],
  after: readonly ModelObject[],
): { fixtureId: string; utilities: UtilityToMove[] }[] {
  const was = new Map(before.map((o) => [idKey(o.id), o]));
  const out: { fixtureId: string; utilities: UtilityToMove[] }[] = [];
  // EZD-655: a fuel-burning hvac a gas point serves is an appliance here too.
  const appliance = (o: ModelObject): o is FixtureObject | ServedHvac =>
    isFixture(o) || isFuelHvac(o) || isServedHvac(o);
  for (const f of after) {
    if (!appliance(f)) continue;
    const old = was.get(idKey(f.id));
    if (old === undefined || !appliance(old) || old.type !== f.type) continue;
    const moved =
      !pointsEqual(old.data.geometry.center, f.data.geometry.center) ||
      !sameAxis(old.data.geometry.axis, f.data.geometry.axis);
    if (!moved) continue;
    const ring = fixtureOutline(f.data);
    const utilities: UtilityToMove[] = [];
    const pointsToo = isFixture(f) || isFuelHvac(f);
    for (const u of after) {
      if (!pointsToo || !isUtilityPoint(u)) continue;
      const serves = u.data.attributes.servesObjectId;
      if (serves === null || idKey(serves) !== idKey(f.id)) continue;
      const prior = was.get(idKey(u.id));
      if (prior === undefined || !isUtilityPoint(prior)) continue;
      if (!pointsEqual(prior.data.geometry.point, u.data.geometry.point)) continue;
      utilities.push({
        pointId: u.id,
        kind: u.data.attributes.kind,
        distance: distanceToOutline(u.data.geometry.point, ring),
      });
    }
    for (const d of after) {
      if (d.type !== 'device' || d.data.attributes.kind !== 'disconnect') continue;
      const serves = d.data.attributes.servesObjectId;
      if (serves === undefined || serves === null || idKey(serves) !== idKey(f.id)) continue;
      const prior = was.get(idKey(d.id));
      if (prior === undefined || prior.type !== 'device') continue;
      // EZD-3013: the disconnect's plan point before and after (devicePlanPoint), worked out from its host.
      const was0 = devicePlanPoint(prior, before);
      const now = devicePlanPoint(d, after);
      if (was0 === null || now === null || !pointsEqual(was0, now)) continue;
      utilities.push({
        pointId: d.id,
        kind: 'disconnect',
        distance: distanceToOutline(now, ring),
      });
    }
    if (utilities.length > 0) out.push({ fixtureId: f.id, utilities });
  }
  return out;
}

function pointSegmentDistance(p: Point, line: WallLine): number {
  const length = wallLength(line);
  if (length === 0) return Math.hypot(p.x - line.start.x, p.y - line.start.y);
  const dx = (line.end.x - line.start.x) / length;
  const dy = (line.end.y - line.start.y) / length;
  const along = Math.min(
    length,
    Math.max(0, (p.x - line.start.x) * dx + (p.y - line.start.y) * dy),
  );
  return Math.hypot(p.x - (line.start.x + dx * along), p.y - (line.start.y + dy * along));
}

// Left or right of the wall walking start to end (wall.ts:12); a point on the line counts as left.
export function sideOfWall(wall: WallObject, p: Point): 'left' | 'right' {
  const { start, end } = wall.data.geometry;
  const cross = (end.x - start.x) * (p.y - start.y) - (end.y - start.y) * (p.x - start.x);
  return cross < 0 ? 'right' : 'left';
}

const positive = (v: number) => Number.isFinite(v) && v > 0;

// A new blocking on the nearest wall of `level` within `captureIn` of `at` (ties to the lower id), centred on the
// wall's line under the click and kept between the wall's corners; its side is the side of the wall the click is on.
// Null when the length or height is not above 0, no wall is near, or the blocking does not fit between corners.
export function placeBlocking(input: {
  at: Point;
  objects: readonly ModelObject[];
  level: string;
  captureIn: number;
  length: number;
  heightToCenter: number;
  status: ObjectStatus;
}): BlockingData | null {
  const { at, level, captureIn, length, heightToCenter } = input;
  if (!positive(length) || !positive(heightToCenter)) return null;
  if (!Number.isFinite(at.x) || !Number.isFinite(at.y) || !(captureIn >= 0)) return null;
  const walls = input.objects.filter((o): o is WallObject => o.type === 'wall');
  const near = walls
    .filter(
      (w) =>
        idKey(w.data.level) === idKey(level) &&
        wallLength(w.data.geometry) > COMPARISON_TOLERANCE_IN,
    )
    .map((w) => ({ w, dist: pointSegmentDistance(at, w.data.geometry) }))
    .filter((x) => x.dist <= captureIn)
    .sort((a, b) => a.dist - b.dist || (idKey(a.w.id) < idKey(b.w.id) ? -1 : 1));
  for (const { w } of near) {
    const data: BlockingData = {
      geometry: { center: { x: at.x, y: at.y }, hostWallId: w.id, axis: null },
      status: input.status,
      level,
      attributes: { length, heightToCenter, side: sideOfWall(w, at) },
    };
    const probe: BlockingObject = { id: w.id, type: 'blocking', data };
    const center = placeBlockingOnWall(probe, w, walls, at);
    if (center !== null) return { ...data, geometry: { ...data.geometry, center } };
  }
  return null;
}
