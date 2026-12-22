// EZD-611c (phase-06 EZD-611c; 09c Code check engine, Code rules catalog; R26 R34; vault/build/assumptions/EZD-611b.md
// Settled rows, vault/build/assumptions/EZD-611c.md): Florida Building Code, Residential, Chapter 3, catalog rules
// R3-046 to R3-078 (vault/spec/code-rules.json): 18 Automatic and 9 Needs data rules, each with its test and the numbers
// of the catalog's check text, and 6 Reminders. One rule set per edition, the 8th (section_now) and the 9th
// (section_next). Every rule starts not yet verified (R19). The catalog is never imported at run time (CLAUDE.md rule
// 11): the metadata below is copied from it, and fbc-residential-ch3b-rules.test.ts compares the two.
//
// Built the way EZD-611b built R3-001 to R3-045 (fbc-residential-ch3-rules.ts, whose helpers this file reuses): a value
// not set is never a pass and is named in the words of its field, on the object that holds it; a room with no type is
// asked for its type only when it is in the work and the answer would change the result. Rules whose object cannot be
// drawn yet, and Reminders whose trigger is not in the model, never run (Settled rows 5 and 6; FBC_R_CH3_2_NOT_CHECKED).
import {
  alongStair,
  beamBoxes,
  beamLayout,
  ceilingHeightAt,
  ceilingSurface,
  doorSymbol,
  fixtureOutline,
  liveStairs,
  outlineAreaSqIn,
  pointInRing,
  roomCeilingRecord,
  roomPlateHeight,
  stairOutline,
  stairWalkingHeight,
  TUB_SHOWER_HEAD_REACH_IN,
  type CeilingSurface,
  type CodeRule,
  type ModelObject,
  type Point,
  type RoomType,
  type RuleContext,
  type RuleSet,
  type RuleTrigger,
  type RuleType,
} from '@ezdraft/geometry';
import {
  BATH_CLEARANCE_RULES,
  BATH_CLEARANCE_RULE_IDS as BC,
  BATH_CLEARANCES_PROJECT_KEY,
} from '@ezdraft/geometry/checks';
import type { CodeEdition } from '../code-edition/editions';
import {
  FBC_R_CODE,
  NEVER,
  PASS,
  fail,
  hasType,
  isDoor,
  isWindow,
  ix,
  located,
  missing,
  missingAt,
  once,
  projectMissing,
  projectNumber,
  projectText,
  sameId,
  type Outcome,
  type RuleBody,
} from './fbc-residential-ch3-rules';
import { GUARD_RAMP_LOFT_BODIES } from './guard-ramp-loft-rules';
import {
  codeNumber,
  codeText,
  firstMatch,
  floorAreaSqFt,
  isAnchorRoom,
  isDemo,
  isNew,
  isRoomTypeKnown,
  kindOf,
  projectValue,
  roomTypeOf,
  type OpeningObject,
  type RoomObject,
  type WallObject,
} from './model-index';
import { FBC_R_CH3_2_NOT_CHECKED } from './not-checked';
import { EXTERIOR_LIGHT_BODY } from './stair-rules';
import { planWindowFaces, windowFaces } from './porch-sunroom-foyer-rules';
import { SKYLIGHT_R3_074 } from './skylight-rules';
import { GARAGE_DOOR_R3_078 } from './garage-door-rules';
import { CARPORT_R3_076, isSaunaRoom } from './carport-sauna-rules';

const URL_8 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-3-building-planning';

type Meta = { type: RuleType; trigger: RuleTrigger; now: string; next: string; url: string };
const m = (type: RuleType, trigger: RuleTrigger, now: string, next: string): Meta => ({
  type,
  trigger,
  now,
  next,
  url: URL_8,
});

// Copied from the catalog (type, trigger, section_now, section_next, url).
export const FBC_R_CH3_2_META: Readonly<Record<string, Meta>> = {
  'R3-046': m('reminder', 'new_work', 'R303.8', 'R303.8'),
  'R3-047': m('needs_data', 'new_work', 'R303.9', 'R303.1.1'),
  'R3-048': m('reminder', 'change_of_use', 'R303.10', 'R303.9'),
  'R3-049': m('automatic', 'new_work', 'R304.1', 'R304.1'),
  'R3-050': m('automatic', 'new_work', 'R304.2', 'R304.2'),
  'R3-051': m('automatic', 'new_work', 'R304.3', 'R304.3'),
  'R3-052': m('automatic', 'new_work', 'R305.1', 'R305.1'),
  'R3-053': m('automatic', 'new_work', 'R305.1', 'R305.1'),
  'R3-054': m('automatic', 'new_work', 'R305.1', 'R305.1'),
  'R3-055': m('automatic', 'new_work', 'R305.1', 'R305.1'),
  'R3-056': m('automatic', 'new_work', 'R305.1', 'R305.1'),
  'R3-057': m('automatic', 'whole_dwelling', 'R306.1', 'R306.1'),
  'R3-058': m('automatic', 'whole_dwelling', 'R306.2', 'R306.2'),
  'R3-059': m('needs_data', 'new_work', 'R306.3', 'R306.3'),
  'R3-060': m('automatic', 'new_work', 'R306.4', 'R306.4'),
  'R3-061': m('automatic', 'new_work', 'R307.1', 'R307.1'),
  'R3-062': m('needs_data', 'new_work', 'R307.2', 'R307.2'),
  'R3-063': m('reminder', 'new_work', 'R308.1', 'R308.1'),
  'R3-064': m('needs_data', 'new_work', 'R308.2', 'R308.2'),
  'R3-065': m('needs_data', 'new_work', 'R308.3', 'R308.3'),
  'R3-066': m('automatic', 'new_work', 'R308.4.1', 'R308.4.1'),
  'R3-067': m('automatic', 'new_work', 'R308.4.2', 'R308.4.2'),
  'R3-068': m('automatic', 'new_work', 'R308.4.3', 'R308.4.3'),
  'R3-069': m('needs_data', 'new_work', 'R308.4.4', 'R308.4.4'),
  'R3-070': m('automatic', 'new_work', 'R308.4.5', 'R308.4.5'),
  'R3-071': m('automatic', 'new_work', 'R308.4.6', 'R308.4.6'),
  'R3-072': m('automatic', 'new_work', 'R308.4.7', 'R308.4.7'),
  'R3-073': m('reminder', 'new_work', 'R308.5', 'R308.5'),
  'R3-074': m('needs_data', 'new_work', 'R308.6', 'R308.6'),
  'R3-075': m('reminder', 'new_work', 'R309.1', 'R309.1'),
  'R3-076': m('needs_data', 'change_of_use', 'R309.2', 'R309.2'),
  'R3-077': m('needs_data', 'change_of_use', 'R309.3', 'R309.3'),
  'R3-078': m('reminder', 'new_work', 'R309.4', 'R309.4'),
};

export { FBC_R_CH3_2_NOT_CHECKED };

// The values a rule names when it cannot check: the inspector's and project settings' own field words (en catalog
// office.code_object.field.* and office.code_project.field.*). Room type and Ceiling height are not Code fields: the
// room's own type and its ceiling heights (assumptions EZD-611c).
export const FBC_R_CH3_2_NEED = {
  roomType: 'Room type',
  ceilingHeight: 'Ceiling height',
  windowFaces: 'Window faces',
  porchOpenPercent: 'Porch open area',
  sewerOrSeptic: 'Sewer or septic',
  waterSupply: 'Water supply',
  finishMaterial: 'Wall finish material',
  finishHeight: 'Wall finish height',
  slatThickness: 'Jalousie slat thickness',
  slatLength: 'Jalousie slat length',
  glazedArea: 'Glazed area',
  glazingType: 'Glazing type',
  glazingCategory: 'Glazing category',
  floodZone: 'Flood zone',
  baseFloodElevation: 'Base flood elevation',
  floorElevation: 'Floor elevation',
} as const;
const NEED = FBC_R_CH3_2_NEED;

// Numbers from the catalog's check text (inches unless named otherwise).
export const FBC_R_CH3_2_NUMBERS = {
  porchOpenPercent: 65, // R3-047: a roofed porch at least 65 percent open
  sunroomOpenPercent: 40, // R3-047 (8th Edition): a sunroom or patio cover more than 40 percent open
  minRoomSqFt: 70, // R3-049, R3-051, R3-054: 70 sq ft
  minRoomDimension: 84, // R3-050: no horizontal dimension under 7 ft
  slopedMin: 60, // R3-051, R3-054: 5 ft under a sloped ceiling
  habitableCeiling: 84, // R3-051, R3-052, R3-054: 7 ft
  bathCeiling: 80, // R3-053, R3-055: 6 ft 8 in.
  showerHeadArea: 30, // R3-055: over a 30 in. x 30 in. area at the showerhead
  slopedHighShare: 0.5, // R3-054: 50 percent of the required floor area at 7 ft
  beamMin: 78, // R3-056: beams down to 6 ft 6 in. (78 in.) ...
  beamClear: 36, // ... when at least 36 in. apart, clear
  finishHeight: 72, // R3-062: the nonabsorbent surface at least 6 ft above the floor
  slatThickness: 3 / 16, // R3-064: slats at least 3/16 in. ...
  slatLength: 48, // ... and not longer than 48 in.
  categoryOneSqFt: 9, // R3-065: Category I only for lites of 9 sq ft or less
  nextToDoor: 24, // R3-067: within 24 in. of the door
  nextToDoorSill: 60, // R3-067: bottom edge less than 60 in. above the floor
  closetDepth: 36, // R3-067: a closet or storage 3 ft or less deep is excepted
  largePaneSqFt: 9, // R3-068: pane larger than 9 sq ft ...
  largePaneBottom: 18, // ... bottom edge less than 18 in. ...
  largePaneTop: 36, // ... top edge more than 36 in.
  wetSill: 60, // R3-070: bottom edge less than 60 in. above the standing surface ...
  wetReach: 60, // ... within 60 in. horizontally of the tub or shower
  // EZD-646: glazing at stairs.
  stairSill: 36, // R3-071: bottom edge less than 36 in. above the adjacent walking surface ...
  stairReach: 36, // ... unless the glass is 36 in. or more horizontally from it
  landingSill: 36, // R3-072: glass less than 36 in. above the landing ...
  landingReach: 60, // ... within a 60 in. horizontal arc of the bottom tread nosing
} as const;
const N = FBC_R_CH3_2_NUMBERS;

// R3-061 (Settled row 1): 15 in. side, 30 in. center to center, 21 in. in front of a water closet or lavatory, 24 in. in
// front of a shower opening, measured as EZD-228's company rules measure them.
export const R3_061_CLEARANCES = { side: 15, centerToCenter: 30, front: 21, showerFront: 24 } as const;

const lower = (id: string) => id.toLowerCase();
const SQ_IN = 144;
const tol = 1e-6;
const r16 = (n: number) => Math.round(n * 16) / 16;
const r2 = (n: number) => Math.round(n * 100) / 100;

type Fixture = Extract<ModelObject, { type: 'fixture' }>;
type TileShower = Extract<ModelObject, { type: 'tile_shower' }>;
type Soffit = Extract<ModelObject, { type: 'soffit' }>;
type Beam = Extract<ModelObject, { type: 'beam' }>;

const isFixtureKind = (o: ModelObject, ...kinds: string[]): o is Fixture =>
  o.type === 'fixture' && kinds.includes(kindOf(o) ?? '');
const sameLevel = (a: ModelObject, b: ModelObject) =>
  lower((a.data as { level: string }).level) === lower((b.data as { level: string }).level);

// ---------------------------------------------------------------------------------------------------------------
// Plane geometry.

function centroid(ring: readonly Point[]): Point {
  const n = ring.length || 1;
  return { x: ring.reduce((s, p) => s + p.x, 0) / n, y: ring.reduce((s, p) => s + p.y, 0) / n };
}

// The part of a ring where f(p) <= 0 (f linear): Sutherland-Hodgman against one half-plane.
function clipHalf(ring: readonly Point[], f: (p: Point) => number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i] as Point;
    const b = ring[(i + 1) % ring.length] as Point;
    const fa = f(a);
    const fb = f(b);
    if (fa <= 0) out.push(a);
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) {
      const t = fa / (fa - fb);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

const ringArea = (ring: readonly Point[]) => (ring.length < 3 ? 0 : outlineAreaSqIn(ring));

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(c, d, a) * side(c, d, b) < 0 && side(a, b, c) * side(a, b, d) < 0;
}

// Two outlines overlap: one's center lies in the other, or their edges cross.
function overlaps(a: readonly Point[], b: readonly Point[]): boolean {
  if (pointInRing(centroid(a), b) || pointInRing(centroid(b), a)) return true;
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++)
      if (
        segmentsCross(a[i] as Point, a[(i + 1) % a.length] as Point, b[j] as Point, b[(j + 1) % b.length] as Point)
      )
        return true;
  return false;
}

function pointSegmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  if (segmentsCross(a, b, c, d)) return 0;
  return Math.min(
    pointSegmentDistance(a, c, d),
    pointSegmentDistance(b, c, d),
    pointSegmentDistance(c, a, b),
    pointSegmentDistance(d, a, b),
  );
}

// Plan distance from a segment to an outline (0 when the segment reaches inside it).
function segmentToOutline(a: Point, b: Point, ring: readonly Point[]): number {
  if (pointInRing(a, ring) || pointInRing(b, ring)) return 0;
  let best = Infinity;
  for (let i = 0; i < ring.length; i++)
    best = Math.min(best, segmentDistance(a, b, ring[i] as Point, ring[(i + 1) % ring.length] as Point));
  return best;
}

/**
 * R3-050: a room's least horizontal dimension: from the middle of each outline edge, straight across the room to the
 * outline on the other side; the shortest. A rectangle gives its short side; an L gives the width of its narrower leg.
 */
export function leastRoomDimension(ring: readonly Point[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i] as Point;
    const b = ring[(i + 1) % ring.length] as Point;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) continue;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let n = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
    if (!pointInRing({ x: mid.x + n.x * 0.5, y: mid.y + n.y * 0.5 }, ring)) n = { x: -n.x, y: -n.y };
    for (let j = 0; j < ring.length; j++) {
      if (j === i) continue;
      const c = ring[j] as Point;
      const d = ring[(j + 1) % ring.length] as Point;
      const ex = d.x - c.x;
      const ey = d.y - c.y;
      const den = n.x * ey - n.y * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((c.x - mid.x) * ey - (c.y - mid.y) * ex) / den;
      const s = ((c.x - mid.x) * n.y - (c.y - mid.y) * n.x) / den;
      if (t > tol && s >= -tol && s <= 1 + tol) best = Math.min(best, t);
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------------
// Ceilings (R3-051 to R3-056). Heights are inches above the room's finished floor.

const liveWalls = (ctx: RuleContext) =>
  ctx.model.objects.filter((o): o is WallObject => o.type === 'wall' && !isDemo(o));

/**
 * The room's ceiling surface as the 3D view and the ceiling tag read it, or null when no height is known: no wall
 * heights stored and no wall drawn along the room (a default height would be a silent pass).
 */
export function roomCeiling(room: RoomObject, ctx: RuleContext): CeilingSurface | null {
  const walls = liveWalls(ctx);
  const surface = ceilingSurface(room, walls);
  const points = room.data.attributes.ceiling?.heightsBy === 'point' ? room.data.attributes.ceiling.pointHeights : [];
  if (roomPlateHeight(room, walls) === null && !(surface.kind === 'sloped' && points.length > 0)) return null;
  return surface;
}

// The soffits on a room's ceiling: same floor, their middle inside the room.
const soffitsIn = (room: RoomObject, ctx: RuleContext): Soffit[] =>
  ctx.model.objects.filter(
    (o): o is Soffit =>
      o.type === 'soffit' &&
      !isDemo(o) &&
      sameLevel(o, room) &&
      pointInRing(centroid(o.data.geometry.boundary), room.data.geometry.boundary),
  );

const soffitBottom = (s: Soffit, surface: CeilingSurface) => surface.low - s.data.attributes.dropHeight;

// The floor area (sq in) under a ceiling at least `h` high. A sloped ceiling falls in a straight line from the ridge
// to the low edge on each side, so the part at least `h` high is a band along the ridge line.
export function areaAtLeast(ring: readonly Point[], s: CeilingSurface, h: number): number {
  const all = ringArea(ring);
  if (s.kind === 'flat') return s.low >= h - tol ? all : 0;
  if (h <= s.low + tol) return all;
  if (h > s.ridge + tol) return 0;
  const k = (s.ridge - h) / (s.ridge - s.low);
  const d = (p: Point) => p.x * s.normal.x + p.y * s.normal.y - s.at;
  const band = clipHalf(
    clipHalf(ring, (p) => d(p) - k * s.hi),
    (p) => k * s.lo - d(p),
  );
  return ringArea(band);
}

// The lowest ceiling height over an outline: the ceiling (lowest at a corner, as it falls in straight lines) and any
// soffit over it.
function lowestOver(outline: readonly Point[], room: RoomObject, s: CeilingSurface, ctx: RuleContext): number {
  let low = Math.min(...outline.map((p) => ceilingHeightAt(s, p)));
  for (const so of soffitsIn(room, ctx))
    if (overlaps(outline, so.data.geometry.boundary)) low = Math.min(low, soffitBottom(so, s));
  return low;
}

// ---------------------------------------------------------------------------------------------------------------
// Room types. A room whose type is known is checked when its type is one the rule names; a room with no type (or
// Other, Q-0762) only when it is in the work, and it is asked for its type only when it would fail as one of them.

const HABITABLE_NOT_KITCHEN: readonly RoomType[] = ['bedroom', 'living'];
const HABITABLE: readonly RoomType[] = ['bedroom', 'living', 'kitchen'];
const HABITABLE_AND_HALL: readonly RoomType[] = ['bedroom', 'living', 'kitchen', 'hallway'];
const BATH_AND_LAUNDRY: readonly RoomType[] = ['bath', 'laundry'];

const roomOfTypes =
  (types: readonly RoomType[], askUntyped = true) =>
  (o: ModelObject, ctx: RuleContext): o is RoomObject => {
    if (o.type !== 'room') return false;
    if (isRoomTypeKnown(o)) return types.includes(roomTypeOf(o) as RoomType);
    return askUntyped && ix(ctx).scope.isAltered(o);
  };

const askType = (room: RoomObject, r: Outcome): Outcome =>
  !isRoomTypeKnown(room) && r.status === 'fail' ? missing(NEED.roomType) : r;

// R3-049: floor area at least 70 sq ft (habitable rooms but kitchens).
function minArea(o: ModelObject): Outcome {
  const room = o as RoomObject;
  const area = floorAreaSqFt(room);
  return askType(room, area >= N.minRoomSqFt - tol ? PASS : fail({ areaSqFt: r2(area), requiredSqFt: N.minRoomSqFt }));
}

// R3-050: no horizontal dimension under 7 ft.
function minDimension(o: ModelObject): Outcome {
  const room = o as RoomObject;
  const least = leastRoomDimension(room.data.geometry.boundary);
  return askType(
    room,
    least >= N.minRoomDimension - tol ? PASS : fail({ measured: r16(least), required: N.minRoomDimension }),
  );
}

const isSloped = (room: RoomObject, ctx: RuleContext) => roomCeiling(room, ctx)?.kind === 'sloped';

// R3-051: the floor area under a sloped ceiling lower than 5 ft, or under a soffit (a furred ceiling) lower than 7 ft,
// does not count toward the 70 sq ft.
function countedArea(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  const s = roomCeiling(room, ctx);
  if (s === null) return missing(NEED.ceilingHeight);
  const ring = room.data.geometry.boundary;
  let counted = areaAtLeast(ring, s, N.slopedMin);
  for (const so of soffitsIn(room, ctx))
    if (soffitBottom(so, s) < N.habitableCeiling - tol) counted -= ringArea(so.data.geometry.boundary);
  const sqFt = Math.max(0, counted) / SQ_IN;
  return askType(room, sqFt >= N.minRoomSqFt - tol ? PASS : fail({ countedSqFt: r2(sqFt), requiredSqFt: N.minRoomSqFt }));
}

const countedAreaApplies = (o: ModelObject, ctx: RuleContext) =>
  roomOfTypes(HABITABLE_NOT_KITCHEN)(o, ctx) && (isSloped(o, ctx) || soffitsIn(o, ctx).length > 0);

// R3-052 and R3-053: the ceiling height (a flat ceiling, and every soffit) at least 7 ft, or 6 ft 8 in. in a bath or
// laundry. A sloped ceiling is R3-054's; beams are R3-056's.
const ceilingHeight =
  (required: number) =>
  (o: ModelObject, ctx: RuleContext): Outcome => {
    const room = o as RoomObject;
    const s = roomCeiling(room, ctx);
    if (s === null) return missing(NEED.ceilingHeight);
    const heights = soffitsIn(room, ctx).map((so) => soffitBottom(so, s));
    if (s.kind === 'flat') heights.push(s.low);
    if (heights.length === 0) return PASS;
    const low = Math.min(...heights);
    return askType(room, low >= required - tol ? PASS : fail({ measured: r16(low), required }));
  };

// R3-054: a sloped ceiling: the required floor area at least 5 ft high everywhere, and half of it at least 7 ft. The
// required floor area is 70 sq ft in a bedroom or living room; a kitchen or hallway has no minimum, so its whole floor.
function slopedCeiling(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  const s = roomCeiling(room, ctx);
  if (s === null) return missing(NEED.ceilingHeight);
  const ring = room.data.geometry.boundary;
  const type = roomTypeOf(room);
  const required =
    type === 'kitchen' || type === 'hallway' ? ringArea(ring) / SQ_IN : (N.minRoomSqFt as number);
  const at5 = areaAtLeast(ring, s, N.slopedMin) / SQ_IN;
  const at7 = areaAtLeast(ring, s, N.habitableCeiling) / SQ_IN;
  const ok = at5 >= required - 1e-4 && at7 >= N.slopedHighShare * required - 1e-4;
  return askType(
    room,
    ok ? PASS : fail({ at5ftSqFt: r2(at5), at7ftSqFt: r2(at7), requiredSqFt: r2(required) }),
  );
}

// R3-055: a shower, or a tub with a shower head, has 6 ft 8 in. "over a 30 in. x 30 in. area at the showerhead"
// (EZD-3119, overriding EZD-611c's whole-footprint row): each shower head drawn at it gets that square, on the shower
// side of the head, and the lowest ceiling over it is measured; a shower with no head drawn keeps the whole-footprint
// test (the lowest ceiling point over it).
const headsAt = (place: ModelObject, ctx: RuleContext): Fixture[] => {
  const outline = footprintOf(place);
  return ctx.model.objects.filter(
    (o): o is Fixture =>
      isFixtureKind(o, 'shower_head') &&
      !isDemo(o) &&
      sameLevel(o, place) &&
      (pointInRing(o.data.geometry.center, outline) ||
        Math.min(
          ...outline.map((p, i) =>
            pointSegmentDistance(o.data.geometry.center, p, outline[(i + 1) % outline.length] as Point),
          ),
        ) <=
          TUB_SHOWER_HEAD_REACH_IN + tol),
  );
};
const isShowerPlace = (o: ModelObject, ctx: RuleContext): boolean =>
  o.type === 'tile_shower' ||
  isFixtureKind(o, 'shower_prefab') ||
  (isFixtureKind(o, 'tub') && headsAt(o, ctx).length > 0);
const footprintOf = (o: ModelObject): Point[] =>
  o.type === 'tile_shower' ? [...(o as TileShower).data.geometry.footprint] : fixtureOutline((o as Fixture).data);

/**
 * The 30 in. x 30 in. area at a shower head (assumptions EZD-3119): set against the footprint edge nearest the head,
 * 30 in. along it centered on the head (slid along the edge to stay on it when the edge is at least 30 in. long), and
 * 30 in. deep toward the shower's middle.
 */
export function showerHeadArea(head: Point, footprint: readonly Point[]): Point[] {
  const size = N.showerHeadArea;
  let best = { a: footprint[0] as Point, b: footprint[1 % footprint.length] as Point, d: Infinity };
  footprint.forEach((a, i) => {
    const b = footprint[(i + 1) % footprint.length] as Point;
    const d = pointSegmentDistance(head, a, b);
    if (d < best.d - tol) best = { a, b, d };
  });
  const { a, b } = best;
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const t = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
  const mid = centroid(footprint);
  let n = { x: -t.y, y: t.x };
  if ((mid.x - a.x) * n.x + (mid.y - a.y) * n.y < 0) n = { x: -n.x, y: -n.y };
  const along = (head.x - a.x) * t.x + (head.y - a.y) * t.y;
  const s0 = L >= size ? Math.min(L - size, Math.max(0, along - size / 2)) : along - size / 2;
  const at = (u: number, v: number): Point => ({ x: a.x + t.x * u + n.x * v, y: a.y + t.y * u + n.y * v });
  return [at(s0, 0), at(s0 + size, 0), at(s0 + size, size), at(s0, size)];
}

// The lowest ceiling over an area, from the room's one ceiling record (EZD-3010): the flat, tray or vaulted surface
// (lowest at a corner; a tray only rises inside its inset) and each soffit over the area. Demolished soffits are gone.
function lowestUnderRecord(area: readonly Point[], room: RoomObject, s: CeilingSurface, ctx: RuleContext): number {
  const record = roomCeilingRecord(
    room,
    ctx.model.objects.filter((o) => !isDemo(o)),
  );
  let low = Math.min(...area.map((p) => ceilingHeightAt(s, p)));
  for (const so of record.soffits) if (overlaps(area, so.outline)) low = Math.min(low, so.underside);
  return low;
}

function showerHeadroom(o: ModelObject, ctx: RuleContext): Outcome {
  const room = ix(ctx).roomsOf(o)[0];
  if (room === undefined) return PASS;
  const s = roomCeiling(room, ctx);
  if (s === null) return missingAt(NEED.ceilingHeight, room);
  const footprint = footprintOf(o);
  const heads = headsAt(o, ctx);
  const low =
    heads.length === 0
      ? lowestOver(footprint, room, s, ctx)
      : Math.min(
          ...heads.map((h) => lowestUnderRecord(showerHeadArea(h.data.geometry.center, footprint), room, s, ctx)),
        );
  return low >= N.bathCeiling - tol ? PASS : fail({ measured: r16(low), required: N.bathCeiling });
}

// R3-056: beams in habitable space: their bottom at least 78 in. above the floor, and below 7 ft only where they are at
// least 36 in. apart, clear. A lone beam has no neighbor to be apart from.
const beamRoom = (beam: Beam, ctx: RuleContext): RoomObject | undefined =>
  ix(ctx).rooms.find((r) => lower(r.id) === lower(beam.data.geometry.roomId) && !isDemo(r));

function beamHeadroom(o: ModelObject, ctx: RuleContext): Outcome {
  const beam = o as Beam;
  const room = beamRoom(beam, ctx);
  if (room === undefined) return PASS;
  if (beam.data.attributes.placement !== 'level_in_vault' && roomCeiling(room, ctx) === null)
    return missingAt(NEED.ceilingHeight, room);
  const boxes = beamBoxes(beam.data, room, liveWalls(ctx));
  if (boxes.length === 0) return PASS;
  const bottom = Math.min(...boxes.flatMap((b) => b.slice(0, 4).map((c) => c[2])));
  const layout = beamLayout(beam.data, room.data);
  const clear = layout.count > 1 ? layout.spacing - beam.data.attributes.width : Infinity;
  let r: Outcome = PASS;
  if (bottom < N.beamMin - tol) r = fail({ measured: r16(bottom), required: N.beamMin });
  else if (bottom < N.habitableCeiling - tol && clear < N.beamClear - tol)
    r = fail({ measured: r16(bottom), clearSpacing: r16(clear), requiredClear: N.beamClear });
  return !isRoomTypeKnown(room) && r.status === 'fail' ? missingAt(NEED.roomType, room) : r;
}

const beamApplies = (o: ModelObject, ctx: RuleContext) => {
  if (o.type !== 'beam') return false;
  const room = beamRoom(o, ctx);
  return room !== undefined && roomOfTypes(HABITABLE_AND_HALL)(room, ctx);
};

// ---------------------------------------------------------------------------------------------------------------
// Whole dwelling (R3-057, R3-058; assumptions EZD-611b "R3-057 and R3-058"): run only when the work demolishes a
// toilet, lavatory, tub or shower (R3-057) or a kitchen sink (R3-058); reported once, on the anchor room.

const BATH_KINDS = ['toilet', 'lavatory', 'tub', 'shower_prefab'];
const live = (o: ModelObject) => !isDemo(o);

const demolishes = (ctx: RuleContext, pred: (o: ModelObject) => boolean) =>
  ctx.model.objects.some((o) => isDemo(o) && pred(o));

function bathroomFixtures(_o: ModelObject, ctx: RuleContext): Outcome {
  const objects = ctx.model.objects.filter(live);
  const missingKinds: string[] = [];
  if (!objects.some((o) => isFixtureKind(o, 'toilet'))) missingKinds.push('toilet');
  if (!objects.some((o) => isFixtureKind(o, 'lavatory'))) missingKinds.push('lavatory');
  if (!objects.some((o) => isFixtureKind(o, 'tub', 'shower_prefab') || o.type === 'tile_shower'))
    missingKinds.push('tub_or_shower');
  return missingKinds.length === 0 ? PASS : fail({ missing: missingKinds.join(',') });
}

function kitchenSink(_o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  const sinks = ctx.model.objects.filter((o) => live(o) && isFixtureKind(o, 'sink'));
  if (sinks.some((s) => hasType(index.roomsOf(s), 'kitchen'))) return PASS;
  // A sink in a room whose type is not known may be the kitchen's.
  for (const s of sinks) {
    const unknown = index.roomsOf(s).find((r) => !isRoomTypeKnown(r));
    if (unknown !== undefined) return missingAt(NEED.roomType, unknown);
  }
  return fail({ missing: 'kitchen_sink' });
}

// ---------------------------------------------------------------------------------------------------------------
// Plumbing (R3-059 to R3-062).

const PLUMBING_KINDS = ['toilet', 'lavatory', 'tub', 'shower_prefab', 'sink', 'washer', 'dishwasher'];
const isNewPlumbing = (o: ModelObject) =>
  isNew(o) && (o.type === 'tile_shower' || isFixtureKind(o, ...PLUMBING_KINDS));

// R3-059: the fixtures drain to a sewer or an approved onsite system. Sewer passes; septic warns (on septic an added
// bedroom or fixture needs the system evaluated first: catalog note). Once, on the first new plumbing fixture; the
// project value, when not set, on the anchor room.
function sewerOrSeptic(_o: ModelObject, ctx: RuleContext): Outcome {
  const v = projectText(ctx, 'sewer_or_septic');
  if (v === undefined) return projectMissing(ctx, NEED.sewerOrSeptic);
  return v === 'septic' ? fail({ system: v }) : PASS;
}

// R3-060: a kitchen sink, lavatory, tub, shower or washer has hot and cold water: the water utility points that serve
// it include a Hot and a Cold one. A point whose Water supply is not set is asked about, on the point.
const HOT_COLD_KINDS = ['lavatory', 'tub', 'shower_prefab', 'sink', 'washer'];
function hotAndCold(o: ModelObject, ctx: RuleContext): Outcome {
  const points = ctx.model.objects.filter(
    (p): p is Extract<ModelObject, { type: 'utility_point' }> =>
      p.type === 'utility_point' &&
      live(p) &&
      p.data.attributes.kind === 'water' &&
      p.data.attributes.servesObjectId !== null &&
      lower(p.data.attributes.servesObjectId) === lower(o.id),
  );
  const supplies = new Set(points.map((p) => codeText(p, 'water_supply')));
  const hot = supplies.has('hot');
  const cold = supplies.has('cold');
  if (hot && cold) return PASS;
  const unset = points.find((p) => codeText(p, 'water_supply') === undefined);
  if (unset !== undefined) return missingAt(NEED.waterSupply, unset);
  return fail({ hot, cold });
}

// R3-061: fixture clearances at the catalog's numbers, measured as EZD-228 measures them; the first short measure is
// reported, and its EZD-228 result on the same fixture is dropped (assumptions EZD-228 "Double results").
const BC_BY_ID = new Map(BATH_CLEARANCE_RULES.map((r) => [r.id, r]));
function fixtureClearances(o: ModelObject, ctx: RuleContext): Outcome {
  const at: RuleContext = {
    ...ctx,
    project: { ...ctx.project, [BATH_CLEARANCES_PROJECT_KEY]: { ...R3_061_CLEARANCES } },
  };
  const ids = o.type === 'tile_shower' || isFixtureKind(o, 'shower_prefab') ? [BC.showerFront] : [BC.side, BC.centerToCenter, BC.front];
  for (const id of ids) {
    const rule = BC_BY_ID.get(id);
    if (rule?.test === undefined || (rule.when !== undefined && !rule.when(o, at))) continue;
    const r = rule.test(o, at);
    if (r.status === 'fail') return r;
  }
  return PASS;
}

// R3-062: a shower or a tub with a shower head has a nonabsorbent wall finish at least 6 ft high. Any material entered
// is taken as the finish the user chose (the field is free text).
function showerFinish(o: ModelObject): Outcome {
  if (codeText(o, 'shower_finish_material') === undefined) return missing(NEED.finishMaterial);
  const h = codeNumber(o, 'shower_finish_height');
  if (h === undefined) return missing(NEED.finishHeight);
  return h >= N.finishHeight - tol ? PASS : fail({ measured: h, required: N.finishHeight });
}

// ---------------------------------------------------------------------------------------------------------------
// Glazing (R3-063 to R3-070). Checked on New windows and doors: the work's glass.

// An opening's ends on the plan: along its host wall (or its own axis) about its center.
function openingEnds(o: OpeningObject, ctx: RuleContext): [Point, Point] {
  const host = ix(ctx).wall(o.data.geometry.hostWallId);
  let u = o.data.geometry.axis ?? { x: 1, y: 0 };
  if (host !== undefined) {
    const { start, end } = host.data.geometry;
    const len = Math.hypot(end.x - start.x, end.y - start.y) || 1;
    u = { x: (end.x - start.x) / len, y: (end.y - start.y) / len };
  }
  const c = o.data.geometry.center;
  const h = o.data.attributes.width / 2;
  return [
    { x: c.x - u.x * h, y: c.y - u.y * h },
    { x: c.x + u.x * h, y: c.y + u.y * h },
  ];
}

const sill = (o: OpeningObject) => o.data.attributes.sillHeight;
const safetyGlazed = (type: string | undefined) => type === 'tempered' || type === 'laminated';

// Each hazardous-location test answers: the glass is in that location (true), is not (false), or cannot be told yet
// because a value is not set (a need).
type Hazard = boolean | { need: string };

// R3-066: a door with glass. Its Glazed area tells (a door often has none; no default, Settled row 3).
function doorHazard(o: OpeningObject): Hazard {
  if (!isDoor(o)) return false;
  const glazed = codeNumber(o, 'glazed_area');
  if (glazed === undefined) return { need: NEED.glazedArea };
  return glazed > 0;
}

// A door to a closet or storage room 3 ft or less deep (R3-067 exception).
const isShallowCloset = (door: OpeningObject, ctx: RuleContext) =>
  ix(ctx)
    .roomsOfOpening(door)
    .some(
      (r) => roomTypeOf(r) === 'closet' && leastRoomDimension(r.data.geometry.boundary) <= N.closetDepth + tol,
    );

// R3-067: a window whose glass bottom is under 60 in., within 24 in. of either side of a door in the plane of the
// closed door (same wall), or on a wall at an angle to the door within 24 in. of the hinge side of a door that swings
// toward it.
function nextToDoorHazard(o: OpeningObject, ctx: RuleContext): Hazard {
  if (!isWindow(o) || sill(o) >= N.nextToDoorSill - tol) return false;
  const index = ix(ctx);
  const [wa, wb] = openingEnds(o, ctx);
  const host = index.wall(o.data.geometry.hostWallId);
  for (const d of ctx.model.objects) {
    if (!isDoor(d) || isDemo(d) || sameId(d, o) || !sameLevel(d, o) || isShallowCloset(d, ctx)) continue;
    const dHost = index.wall(d.data.geometry.hostWallId);
    if (host !== undefined && dHost !== undefined && sameId(host, dHost)) {
      const tw = index.alongWall(o);
      const td = index.alongWall(d);
      if (tw === null || td === null) continue;
      const gap = Math.abs(tw - td) - (o.data.attributes.width + d.data.attributes.width) / 2;
      if (gap <= N.nextToDoor + tol) return true;
      continue;
    }
    if (dHost === undefined || host === undefined) continue;
    const u = (w: WallObject) => {
      const { start, end } = w.data.geometry;
      const len = Math.hypot(end.x - start.x, end.y - start.y) || 1;
      return { x: (end.x - start.x) / len, y: (end.y - start.y) / len };
    };
    const hu = u(host);
    const du = u(dHost);
    if (Math.abs(hu.x * du.y - hu.y * du.x) < 0.02) continue; // parallel walls: not at an angle
    const sym = doorSymbol(d, dHost);
    if (sym === null) continue;
    // The door swings toward the window's side of the door's wall.
    const n = { x: -du.y, y: du.x };
    const side = (p: Point) => (p.x - sym.hinge.x) * n.x + (p.y - sym.hinge.y) * n.y;
    const towards = side(sym.leafEnd) * side(o.data.geometry.center) > 0;
    if (towards && pointSegmentDistance(sym.hinge, wa, wb) <= N.nextToDoor + tol) return true;
  }
  return false;
}

// R3-068: a window pane over 9 sq ft with its bottom under 18 in. and its top over 36 in. (a walking surface within 36
// in. is taken as given: every drawn room has a floor).
function largePaneHazard(o: OpeningObject): Hazard {
  if (!isWindow(o)) return false;
  const bottom = sill(o);
  const top = bottom + o.data.attributes.height;
  if (bottom >= N.largePaneBottom - tol || top <= N.largePaneTop + tol) return false;
  const glazed = codeNumber(o, 'glazed_area');
  if (glazed === undefined) return { need: NEED.glazedArea };
  return glazed > N.largePaneSqFt + tol;
}

// R3-070: glass whose bottom is under 60 in. and within 60 in. horizontally of a tub or shower in the room it opens
// into. A door's glass counts when its Glazed area is above zero.
// EZD-651 (Q-0789): widened to saunas. Glass in a wall of a Sauna room is at the sauna's edge (within the 60 in.).
// EZD-660 (Q-0789; phase-57 EZD-660 "widens R3-070 to spas and pools"): and glass within 60 in. horizontally of the
// water's edge (the inside wall) of a live pool or spa on its level, in any room or none: an outdoor pool is in no room.
function wetHazard(o: OpeningObject, ctx: RuleContext): Hazard {
  if (sill(o) >= N.wetSill - tol) return false;
  const index = ix(ctx);
  const rooms = index.roomsOfOpening(o);
  const [a, b] = openingEnds(o, ctx);
  const near =
    rooms.some(isSaunaRoom) ||
    ctx.model.objects.some(
      (x) =>
        x.type === 'pool' &&
        live(x) &&
        sameLevel(x, o) &&
        segmentToOutline(a, b, x.data.geometry.boundary) <= N.wetReach + tol,
    ) ||
    ctx.model.objects.some(
      // EZD-664: the type first, as a floor, sheet set or detail has no level.
      (x) =>
        (x.type === 'tile_shower' || isFixtureKind(x, 'tub', 'shower_prefab')) &&
        live(x) &&
        sameLevel(x, o) &&
        index.roomsOf(x).some((r) => rooms.some((y) => sameId(r, y))) &&
        segmentToOutline(a, b, footprintOf(x)) <= N.wetReach + tol,
    );
  if (!near) return false;
  if (isDoor(o)) {
    const glazed = codeNumber(o, 'glazed_area');
    if (glazed === undefined) return { need: NEED.glazedArea };
    return glazed > 0;
  }
  return true;
}

const isNewOpening = (o: ModelObject): o is OpeningObject => o.type === 'opening' && isNew(o);

// EZD-646 (Settled "Glazing beside and below a stair (R3-071, R3-072)"; Open rows "R3-071 and R3-072 openings" and
// "R3-072 arc"): a window on the floor of a live stair. Its line on the plan is its ends along its wall.
// R3-071: glass less than 36 in. horizontally from the stair outline whose bottom edge is less than 36 in. above the
// walking surface beside it: the sill height less the height of the tread nearest the window's middle along the flight.
function stairSideHazard(o: OpeningObject, ctx: RuleContext): Hazard {
  if (!isWindow(o)) return false;
  const [a, b] = openingEnds(o, ctx);
  return liveStairs(ctx.model).some((stair) => {
    if (!sameLevel(stair, o)) return false;
    if (segmentToOutline(a, b, stairOutline(stair)) >= N.stairReach - tol) return false;
    return sill(o) - stairWalkingHeight(stair, o.data.geometry.center) < N.stairSill - tol;
  });
}

// R3-072: glass less than 36 in. above the bottom landing (the stair's floor) and within 60 in. of the bottom tread
// nosing on the landing side of it (the arc of less than 180 degrees is the half-plane in front of the nosing).
function stairLandingHazard(o: OpeningObject, ctx: RuleContext): Hazard {
  if (!isWindow(o) || sill(o) >= N.landingSill - tol) return false;
  const [a, b] = openingEnds(o, ctx);
  return liveStairs(ctx.model).some((stair) => {
    if (!sameLevel(stair, o)) return false;
    const sa = alongStair(stair, a);
    const sb = alongStair(stair, b);
    if (sa > tol && sb > tol) return false;
    // The part of the window line on the landing side of the nosing.
    const cut = (p: Point, q: Point, sp: number, sq: number): Point =>
      sp <= tol ? p : { x: q.x + ((p.x - q.x) * sq) / (sq - sp), y: q.y + ((p.y - q.y) * sq) / (sq - sp) };
    const [na, nb] = stairOutline(stair);
    const from = cut(a, b, sa, sb);
    const to = cut(b, a, sb, sa);
    return segmentDistance(from, to, na, nb) <= N.landingReach + tol;
  });
}

// An opening in a hazardous location: the rule's own test, then safety glazing (tempered or laminated).
const safetyGlazing =
  (hazard: (o: OpeningObject, ctx: RuleContext) => Hazard) =>
  (o: ModelObject, ctx: RuleContext): Outcome => {
    const h = hazard(o as OpeningObject, ctx);
    if (h === false) return PASS;
    if (h !== true) return missing(h.need);
    const type = codeText(o, 'glazing_type');
    if (type === undefined) return missing(NEED.glazingType);
    return safetyGlazed(type) ? PASS : fail({ glazingType: type });
  };

const HAZARDS = [doorHazard, nextToDoorHazard, largePaneHazard, wetHazard] as const;
const isHazardous = (o: ModelObject, ctx: RuleContext): boolean =>
  isNewOpening(o) && HAZARDS.some((h) => h(o, ctx) === true);

// R3-065: safety glazing of Category II; Category I only for lites of 9 sq ft or less in doors and next to doors (never
// at a tub or shower). Annealed glass is the R3-066 to R3-070 warning, so this rule reads tempered or laminated glass.
function glazingCategory(o: ModelObject, ctx: RuleContext): Outcome {
  const opening = o as OpeningObject;
  const type = codeText(o, 'glazing_type');
  if (type === undefined) return missing(NEED.glazingType);
  if (!safetyGlazed(type)) return PASS;
  const category = codeText(o, 'glazing_category');
  if (category === undefined) return missing(NEED.glazingCategory);
  if (category !== 'category_i') return PASS;
  if (wetHazard(opening, ctx) === true) return fail({ category, location: 'wet' });
  if (doorHazard(opening) !== true && nextToDoorHazard(opening, ctx) !== true)
    return fail({ category, location: 'window' });
  const glazed = codeNumber(o, 'glazed_area');
  if (glazed === undefined) return missing(NEED.glazedArea);
  return glazed > N.categoryOneSqFt + tol ? fail({ category, glazedSqFt: glazed, maxSqFt: N.categoryOneSqFt }) : PASS;
}

// R3-064: jalousie slats at least 3/16 in. thick and at most 48 in. long. Any jalousie window (existing or new).
function jalousie(o: ModelObject): Outcome {
  const t = codeNumber(o, 'jalousie_slat_thickness');
  if (t === undefined) return missing(NEED.slatThickness);
  if (t < N.slatThickness - tol) return fail({ thickness: t, required: N.slatThickness });
  const l = codeNumber(o, 'jalousie_slat_length');
  if (l === undefined) return missing(NEED.slatLength);
  return l > N.slatLength + tol ? fail({ length: l, max: N.slatLength }) : PASS;
}

// R3-047: a new outer window of a habitable room opens onto open air. A roofed porch at least 65 percent open passes;
// a sunroom passes in the 9th Edition, and in the 8th when more than 40 percent open; an enclosed porch fails.
// EZD-670 (Q-0791): what the window faces is read from a Porch or lanai or Sunroom room along its wall when there is one
// (./porch-sunroom-foyer-rules.ts); how open that space is stays typed.
function facesOpenAir(o: ModelObject, ctx: RuleContext): Outcome {
  const faces = windowFaces(o as OpeningObject, ctx);
  if (faces === undefined) return missing(NEED.windowFaces);
  if (faces === 'open_yard') return PASS;
  if (faces === 'enclosed_porch') return fail({ faces });
  if (faces === 'sunroom' && ctx.edition === 'fbc9_nec2023') return PASS;
  const open = codeNumber(o, 'porch_open_percent');
  if (open === undefined) return missing(NEED.porchOpenPercent);
  if (faces === 'roofed_porch')
    return open >= N.porchOpenPercent - tol ? PASS : fail({ faces, openPercent: open, required: N.porchOpenPercent });
  return open > N.sunroomOpenPercent + tol ? PASS : fail({ faces, openPercent: open, required: N.sunroomOpenPercent });
}

const facesOpenAirApplies = (o: ModelObject, ctx: RuleContext) =>
  isWindow(o) &&
  isNew(o) &&
  // EZD-670: or a window onto a Porch or lanai or Sunroom room.
  (ix(ctx).isExteriorOpening(o) || planWindowFaces(o as OpeningObject, ctx) !== undefined) &&
  ix(ctx)
    .roomsOfOpening(o)
    .some((r) => isRoomTypeKnown(r) && HABITABLE.includes(roomTypeOf(r) as RoomType));

// ---------------------------------------------------------------------------------------------------------------
// Garage in a flood hazard area (R3-077): a garage in the work whose floor is below the base flood elevation is for
// parking, access and storage only, with flood openings, and may not become living space.
// EZD-651 (Q-0789; Settled "R3-076 and R3-077 triggers"): widened to Carport rooms, and, its catalog trigger being
// change-of-use, run only when the project's change of use is yes.
const floodParkingApplies = (o: ModelObject, ctx: RuleContext) =>
  o.type === 'room' &&
  (roomTypeOf(o) === 'garage' || roomTypeOf(o) === 'carport') &&
  projectValue(ctx, 'change_of_use') === true &&
  ix(ctx).scope.isAltered(o);
function garageFlood(o: ModelObject, ctx: RuleContext): Outcome {
  const zone = projectText(ctx, 'flood_zone');
  if (zone === undefined) return projectMissing(ctx, NEED.floodZone);
  if (zone === 'x') return PASS;
  const bfe = projectNumber(ctx, 'base_flood_elevation');
  if (bfe === undefined) return projectMissing(ctx, NEED.baseFloodElevation);
  const floor = codeNumber(o, 'floor_elevation');
  if (floor === undefined) return missing(NEED.floorElevation);
  return floor < bfe ? fail({ floorFt: floor, baseFloodFt: bfe }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------

const BODIES: Readonly<Record<string, RuleBody>> = {
  // EZD-646: a New exterior stair (./stair-rules.ts).
  'R3-046': EXTERIOR_LIGHT_BODY,
  'R3-047': located('R3-047', ['opening'], facesOpenAirApplies, facesOpenAir),
  'R3-048': {
    appliesTo: ['room'],
    when: (o, ctx) => projectValue(ctx, 'change_of_use') === true && isAnchorRoom(o, ctx),
  },
  'R3-049': located('R3-049', ['room'], roomOfTypes(HABITABLE_NOT_KITCHEN), minArea),
  'R3-050': located('R3-050', ['room'], roomOfTypes(HABITABLE_NOT_KITCHEN), minDimension),
  'R3-051': located('R3-051', ['room'], countedAreaApplies, countedArea),
  'R3-052': located('R3-052', ['room'], roomOfTypes(HABITABLE_AND_HALL), ceilingHeight(N.habitableCeiling)),
  'R3-053': located('R3-053', ['room'], roomOfTypes(BATH_AND_LAUNDRY, false), ceilingHeight(N.bathCeiling)),
  'R3-054': located(
    'R3-054',
    ['room'],
    (o, ctx) => roomOfTypes(HABITABLE_AND_HALL)(o, ctx) && isSloped(o, ctx),
    slopedCeiling,
  ),
  'R3-055': located('R3-055', ['fixture', 'tile_shower', 'room'], isShowerPlace, showerHeadroom),
  'R3-056': located('R3-056', ['beam', 'room'], beamApplies, beamHeadroom),
  'R3-057': located(
    'R3-057',
    ['room'],
    (o, ctx) => isAnchorRoom(o, ctx) && demolishes(ctx, (x) => x.type === 'tile_shower' || isFixtureKind(x, ...BATH_KINDS)),
    bathroomFixtures,
  ),
  'R3-058': located(
    'R3-058',
    ['room'],
    (o, ctx) => isAnchorRoom(o, ctx) && demolishes(ctx, (x) => isFixtureKind(x, 'sink')),
    kitchenSink,
  ),
  'R3-059': located(
    'R3-059',
    ['fixture', 'tile_shower', 'room'],
    firstMatch('R3-059', isNewPlumbing),
    sewerOrSeptic,
  ),
  'R3-060': located(
    'R3-060',
    ['fixture', 'utility_point'],
    (o) => isNew(o) && isFixtureKind(o, ...HOT_COLD_KINDS),
    hotAndCold,
  ),
  'R3-061': {
    appliesTo: ['fixture', 'tile_shower'],
    when: (o) => o.type === 'tile_shower' || isFixtureKind(o, 'toilet', 'lavatory', 'shower_prefab'),
    test: fixtureClearances,
  },
  'R3-062': {
    appliesTo: ['fixture', 'tile_shower'],
    when: (o, ctx) => isNew(o) && isShowerPlace(o, ctx),
    test: showerFinish,
  },
  'R3-063': once('R3-063', ['opening'], (o, index) => isHazardous(o, { model: index.model, edition: '', project: {} })),
  'R3-064': {
    appliesTo: ['opening'],
    when: (o) => isWindow(o) && codeText(o, 'window_type') === 'jalousie',
    test: jalousie,
  },
  'R3-065': { appliesTo: ['opening'], when: isHazardous, test: glazingCategory },
  'R3-066': { appliesTo: ['opening'], when: (o) => isNewOpening(o) && isDoor(o), test: safetyGlazing(doorHazard) },
  'R3-067': { appliesTo: ['opening'], when: (o) => isNewOpening(o) && isWindow(o), test: safetyGlazing(nextToDoorHazard) },
  'R3-068': { appliesTo: ['opening'], when: (o) => isNewOpening(o) && isWindow(o), test: safetyGlazing(largePaneHazard) },
  'R3-069': GUARD_RAMP_LOFT_BODIES['R3-069'] as RuleBody, // EZD-648: a New guard with glass infill
  'R3-070': { appliesTo: ['opening'], when: isNewOpening, test: safetyGlazing(wetHazard) },
  'R3-071': { appliesTo: ['opening'], when: (o) => isNewOpening(o) && isWindow(o), test: safetyGlazing(stairSideHazard) },
  'R3-072': {
    appliesTo: ['opening'],
    when: (o) => isNewOpening(o) && isWindow(o),
    test: safetyGlazing(stairLandingHazard),
  },
  'R3-073': NEVER,
  'R3-074': SKYLIGHT_R3_074 as RuleBody, // EZD-649: on the skylight (./skylight-rules.ts)
  'R3-075': NEVER,
  'R3-076': CARPORT_R3_076 as RuleBody, // EZD-651: on the Carport room (./carport-sauna-rules.ts)
  'R3-077': located('R3-077', ['room'], floodParkingApplies, garageFlood),
  'R3-078': GARAGE_DOOR_R3_078 as RuleBody, // EZD-650: a New garage door with an opener (./garage-door-rules.ts)
};

// R3-061 stands in for EZD-228's company rules at the code minimum (assumptions EZD-228 "Double results").
const R3_061_REPLACES: NonNullable<CodeRule['replaces']> = [
  { ruleId: BC.side, measure: 'side' },
  { ruleId: BC.centerToCenter, measure: 'center_to_center' },
  { ruleId: BC.front, measure: 'front' },
  { ruleId: BC.showerFront, measure: 'front' },
];

export const FBC_R_CH3_2_RULES: readonly CodeRule[] = Object.entries(FBC_R_CH3_2_META).map(([id, meta]) => {
  const rule: CodeRule = {
    id,
    code: FBC_R_CODE,
    type: meta.type,
    trigger: meta.trigger,
    sections: { fbc8_nec2020: meta.now, fbc9_nec2023: meta.next },
    url: meta.url,
    ...(BODIES[id] as RuleBody),
  };
  if (id === 'R3-061') rule.replaces = R3_061_REPLACES;
  return rule;
});

/** The Chapter 3 (2 of 4) rule set for each edition given. */
export function fbcResidentialCh3bRuleSets(editions: readonly CodeEdition[]): RuleSet[] {
  return editions.map((edition) => ({
    code: FBC_R_CODE,
    edition,
    rules: FBC_R_CH3_2_RULES.filter((r) => r.sections[edition] !== undefined),
  }));
}
