// EZD-632 (phase-06 EZD-632; 09c Code check engine, Code rules catalog; R26 R34; AC-EZD-632-1..4; vault/build/
// assumptions/EZD-630.md Settled rows for EZD-630 to EZD-639; vault/build/assumptions/EZD-632.md Settled and Open
// rows): catalog rules NE2-083 to NE2-116 (vault/spec/code-rules.json), NEC 210.23 to 210.63. 31 Automatic and 2 Needs
// data rules, each with its test and the numbers of the catalog's check text, and 1 Reminder with the trigger that
// makes it appear. Pure.
//
// Sections per edition come from the catalog's section_now (8th Edition with the 2020 NEC) and section_next (9th
// Edition with the 2023 NEC) columns, and the link from its url column. The catalog itself is never imported at run
// time (CLAUDE.md rule 11): ./nec-100-230-3.test.ts compares this table with it. NE2-083's section_now is "none in
// 2020", so it is registered for the 9th Edition only (Settled "Edition sentinels for NEC").
//
// Reminder trigger (Settled "Triggers"): NE2-090 appears once, on the first New circuit, when the project's dwelling
// type is two-family or townhouse.
// NE2-103 at the 9th Edition (Settled "NE2-103 and NE2-104 by edition": an island with no receptacle "gives the
// Checklist item ... and does not warn") is registered as a Reminder there, the EZD-616 "Automatic and Needs data
// rules that run as Checklist items" pattern (FBC_EC_AS_REMINDER): it appears on each kitchen island or peninsula
// with no receptacle serving it.
// Not checked (registered, never run, listed in the closing line; app/src/lib/code-check/not-checked/
// nec-100-230-3.ts; Settled "Triggers" and "Rules on things the model cannot draw"): NE2-107 (new-dwellings-only),
// NE2-112 (accessory buildings), NE2-113 (basements).
// EZD-670 (Q-0791; vault/build/assumptions/EZD-670.md Settled rows): NE2-108 runs on each Porch or lanai room and
// NE2-115 on each Foyer; NE2-092 to 096 also read Sunroom rooms, and at the 9th Edition leave out a Category I or II
// Sunroom (NE2-005).
import { fixtureOutline } from '../../../fixtures/fixtures';
import { fireplaceOutline } from '../../../fireplaces/fireplace-symbol';
import { countertopPieceAreaSqFt } from '../../../countertops/piece';
import { deviceMountHeight } from '../../../electrical/device-place';
import { hostedFacts, type CounterRun } from '../../hosted-facts';
import { pointInRing } from '../../../rooms/area';
import { WIRE_SIZES, sunroomCategory, type ModelDocument, type ModelObject, type ObjectType, type Point } from '../../../schema';
import type { CodeRule, RuleContext, RuleOutcome, RuleSet, RuleType } from '../../engine';
import { alterationScope, type AlterationScope } from '../../scope';
import { reach } from '../nec-100-230-2/rules';
import {
  circuitOf,
  codeValue,
  deviceRooms,
  distanceToOutline,
  isBathroom,
  isDeviceOf,
  isFixtureOf,
  devicePoint,
  isKitchen,
  isLaundry,
  isNew,
  isReceptacle,
  isSwitch,
  live,
  numberOf,
  roomFixtures,
  sameId,
  sameLevel,
  strictlyInside,
  textOf,
  tol,
  type Circuit,
  type Device,
  type Room,
  DEDICATED_RECEPTACLE,
  FLOOR_RECEPTACLE,
  is240Receptacle,
  receptacleWithout,
} from '../nec-240-410-3/nec';
import {
  bareCabinets,
  cabinetPlans,
  covers,
  cutoutOutline,
  distanceToSegment,
  farthest,
  inSpace,
  makeLine,
  merge,
  minRect,
  outerEnd,
  overhangNear,
  project,
  shadow,
  spacesOf,
  subtract,
  type Interval,
  type Line,
  type Piece,
} from './geometry';
import { insideOrOnEdge, porchAlongDwelling, roomAreaExactSqFt } from './porch-foyer';

export const FBC8 = 'fbc8_nec2020';
export const FBC9 = 'fbc9_nec2023';

// ---------------------------------------------------------------------------------------------------------------
// The catalog's numbers (check text of each rule, and the Settled rows that give the fixtures).

export const NEC_100_230_3_NUMBERS = {
  // NE2-083: the 10 A branch circuit of the 2023 NEC.
  tenAmp: 10,
  // NE2-085: a cord-and-plug appliance at most 80 percent of the circuit (12 A on 15 A, 16 A on 20 A).
  cordShare: 0.8,
  // NE2-086: fastened-in-place equipment at most 50 percent (7.5 A on 15 A, 10 A on 20 A).
  fastenedShare: 0.5,
  // NE2-087: on a 30 A circuit any one plug-in appliance at most 24 A.
  thirtyAmpCord: 24,
  // NE2-089: the summary table's smallest copper wire for each multi-outlet rating (10 A, at the 2023 NEC only).
  tableWire: { 10: '14', 15: '14', 20: '12', 30: '10', 40: '8', 50: '6' } as Readonly<Record<number, string>>,
  // NE2-091, NE2-109: within 6 ft of the appliance.
  applianceReach: 72,
  // NE2-092: receptacles more than 5 ft 6 in. above the floor do not count.
  maxCountingHeight: 66,
  // NE2-093: no point along the floor line more than 6 ft from a receptacle.
  wallSpacing: 72,
  // NE2-094: wall space is a wall 2 ft or more wide.
  minWallSpace: 24,
  // NE2-095: a floor receptacle counts within 18 in. of the wall.
  floorReach: 18,
  // NE2-100: countertops 12 in. or wider.
  minCounterDepth: 12,
  // NE2-101: no point along the countertop wall line more than 24 in. from a receptacle.
  counterSpacing: 24,
  // NE2-102: behind a sink, range or cooktop, 12 in. (straight) or 18 in. (corner).
  behindStraight: 12,
  behindCorner: 18,
  // NE2-103 (2020): one receptacle for the first 9 sq ft or fraction, one more per further 18 sq ft or fraction; a
  // peninsula's within 2 ft of its outer end.
  islandFirstSqFt: 9,
  islandNextSqFt: 18,
  peninsulaEnd: 24,
  // NE2-104 (NEC 2020 and NEC 2023, both editions): on or above the top, not more than 20 in. above it.
  aboveTop: 20,
  // NE2-104 (NEC 2020 only; NEC 2023 removed the below-counter option): not more than 12 in. below the top.
  belowTop: 12,
  // NE2-104 (NEC 2020 only): below the top only where the top overhangs its base by 6 in. or less.
  maxOverhang: 6,
  // NE2-106: within 3 ft of the outside edge of each basin.
  basinReach: 36,
  // NE2-114: a hallway 10 ft or more long.
  hallwayLength: 120,
  // NE2-116: within 25 ft of the equipment.
  hvacReach: 300,
  // NE2-108: not more than 6 ft 6 in. above the porch's walking surface.
  porchHeight: 78,
  // NE2-115: foyers larger than 60 sq ft; each wall space 3 ft or more wide.
  foyerArea: 60,
  foyerWallSpace: 36,
} as const;
const N = NEC_100_230_3_NUMBERS;

// A receptacle on the wall line behind a countertop: its point within this of the line (the 12 in. EZD-630, 631 and
// 636 use for a receptacle serving a countertop).
const COUNTER_WALL_REACH_IN = 12;
// A receptacle on an island or peninsula: in its top or on its cabinet side, within this of its outline in plan.
const ISLAND_REACH_IN = 3;
// A receptacle behind an appliance (EZD-630 NE2-012, EZD-631 NE2-079): within this of its outline.
const BEHIND_REACH_IN = 6;
// A door or cabinet breaks the room's wall line when it lies within this of it (a door's middle in the wall).
const DOOR_REACH_IN = 12;
const NEAR_WALL_IN = 3;

// The names a cannot-check result gives: the inspector's own field labels, so the two read alike.
export const NEC_100_230_3_NEED = {
  circuit: 'Circuit',
  room_type: 'Room type',
  vehicle_bays: 'Vehicle bays',
  wire: 'Wire',
  ampacity: 'Wire ampacity (Table 310.16)',
  nameplate_amps: 'Nameplate amperes',
  // EZD-670 (Settled "NE2-108 within 4 in."): a porch with no edge along a wall of another room is not tested.
  porch_along_dwelling: 'Porch drawn along a wall of the house',
} as const;
type NeedKey = keyof typeof NEC_100_230_3_NEED;
const missing = (key: NeedKey): RuleOutcome => ({ status: 'missing', need: NEC_100_230_3_NEED[key] });
const pass: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });
const round = (n: number) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------------------------------------------------------
// The catalog's columns for the range.

type Meta = { type: RuleType; now: string; next: string; url: string | null };
const A: RuleType = 'automatic';
const D: RuleType = 'needs_data';
const R: RuleType = 'reminder';
const ECMAG_210 = 'https://www.ecmag.com/magazine/articles/article-detail/codes-standards-code-focus-article-210-branch-circuits';
const HOLT_210_52 = 'https://www.mikeholt.com/files/PDF/23_UNEC1_210.52.pdf';
const m = (type: RuleType, now: string, next: string, url: string | null = null): Meta => ({ type, now, next, url });

export const NEC_100_230_3_META: Readonly<Record<string, Meta>> = {
  'NE2-083': m(A, 'none in 2020', '210.23(A)', 'https://captaincode2023.leviton.com/node/313'),
  'NE2-084': m(A, '210.23(A)', '210.23(B)', ECMAG_210),
  'NE2-085': m(D, '210.23(A)(1)', '210.23(B)(1)', ECMAG_210),
  'NE2-086': m(D, '210.23(A)(2)', '210.23(B)(2)', ECMAG_210),
  'NE2-087': m(A, '210.23(B)', '210.23(C)'),
  'NE2-088': m(A, '210.23(C)', '210.23(D)'),
  'NE2-089': m(A, '210.24', '210.24', 'https://captaincode2023.leviton.com/node/313'),
  'NE2-090': m(R, '210.25', '210.25'),
  'NE2-091': m(A, '210.50(C)', '210.50(C)'),
  'NE2-092': m(A, '210.52 (intro)', '210.52 (intro)', HOLT_210_52),
  'NE2-093': m(A, '210.52(A)(1)', '210.52(A)(1)', HOLT_210_52),
  'NE2-094': m(A, '210.52(A)(2)', '210.52(A)(2)', HOLT_210_52),
  'NE2-095': m(A, '210.52(A)(3)', '210.52(A)(3)', HOLT_210_52),
  'NE2-096': m(A, '210.52(A)(4)', '210.52(A)(4)', HOLT_210_52),
  'NE2-097': m(A, '210.52(B)(1)', '210.52(B)(1)', HOLT_210_52),
  'NE2-098': m(A, '210.52(B)(2)', '210.52(B)(2)', HOLT_210_52),
  'NE2-099': m(A, '210.52(B)(3)', '210.52(B)(3)', HOLT_210_52),
  'NE2-100': m(A, '210.52(C)', '210.52(C)', 'https://captaincode2020.leviton.com/node/145'),
  'NE2-101': m(A, '210.52(C)(1)', '210.52(C)(1)', HOLT_210_52),
  'NE2-102': m(A, '210.52(C)(1) Exception', '210.52(C)(1) Exception', HOLT_210_52),
  'NE2-103': m(A, '210.52(C)(2)(a),(b)', '210.52(C)(2)', 'https://captaincode2023.leviton.com/node/314'),
  'NE2-104': m(A, '210.52(C)(3)', '210.52(C)(3)', 'https://captaincode2023.leviton.com/node/314'),
  'NE2-105': m(A, '210.52(C)(3) last paragraph', '210.52(C)(3) last paragraph', HOLT_210_52),
  'NE2-106': m(A, '210.52(D)', '210.52(D)', HOLT_210_52),
  'NE2-107': m(A, '210.52(E)(1)', '210.52(E)(1)', HOLT_210_52),
  'NE2-108': m(A, '210.52(E)(3)', '210.52(E)(3)', 'https://captaincode2020.leviton.com/node/157'),
  'NE2-109': m(A, '210.52(F)', '210.52(F)', HOLT_210_52),
  'NE2-110': m(A, '210.52(G)', '210.52(G)', 'https://captaincode2023.leviton.com/node/373'),
  'NE2-111': m(A, '210.52(G)(1)', '210.52(G)(1)', HOLT_210_52),
  'NE2-112': m(A, '210.52(G)(2)', '210.52(G)(2)', HOLT_210_52),
  'NE2-113': m(A, '210.52(G)(3)', '210.52(G)(3)', HOLT_210_52),
  'NE2-114': m(A, '210.52(H)', '210.52(H)', HOLT_210_52),
  'NE2-115': m(A, '210.52(I)', '210.52(I)', HOLT_210_52),
  'NE2-116': m(A, '210.63(A)', '210.63(A)', 'https://mikeholt.com/files/PDF/23_CC_210.8.pdf'),
};

/** Not in the 2020 NEC (section_now "none in 2020"): registered for the 9th Edition only. */
export const NINTH_EDITION_ONLY: ReadonlySet<string> = new Set(['NE2-083']);

/** Registered as a Reminder (Checklist item) at the 9th Edition, though the catalog types it Automatic. */
export const NINTH_EDITION_REMINDER: ReadonlySet<string> = new Set(['NE2-103']);

/** Registered, never run: the model cannot draw their object, or new dwellings only (the closing line). */
export const NOT_CHECKED_IDS: readonly string[] = ['NE2-107', 'NE2-112', 'NE2-113'];

// ---------------------------------------------------------------------------------------------------------------
// Model readings.

type Hvac = Extract<ModelObject, { type: 'hvac' }>;
type UtilityPoint = Extract<ModelObject, { type: 'utility_point' }>;
type Fixture = Extract<ModelObject, { type: 'fixture' }>;

const isCircuit = (o: ModelObject): o is Circuit => o.type === 'circuit';
const isDevice = (o: ModelObject): o is Device => o.type === 'device';
const isLight = isDeviceOf(new Set(['recessed_light', 'ceiling_fan']));
// EZD-3120 (AC-EZD-3120-3): a 125 V duplex, with the GFCI receptacle type (EZD-3009), which before was a duplex with
// protection 'gfci'.
const isDuplex = isDeviceOf(new Set(['receptacle_duplex', 'receptacle_gfci']));
// EZD-2243 (vault/build/assumptions/EZD-2243.md): the floor receptacle, a 125 V general-use receptacle, joins the duplex
// where the check text names floor receptacles: the wall spacing (NE2-095: it counts within 18 in. of the wall, which
// exclusion's floor reach already reads), the small-appliance receptacles and circuits (NE2-097 "all wall, floor and
// countertop receptacles", NE2-098) and the garage bays (NE2-110, 111). It stays out of the countertop, basin and
// over-counter sets (NE2-100 to 106: on, above or in the surface, or on a wall or cabinet by the basin). The
// dedicated receptacle an appliance creates is for that appliance: the required receptacles are in addition to it
// (NE2-105, NE2-110), so it is left out of the required-receptacle rules and stays another outlet on a circuit that
// may serve only them (NE2-084 bathroom part, NE2-098); it is read where the text is about any receptacle or the
// appliance's own (NE2-083, 085 to 087, 091, 109).
const isDuplexOrFloor = isDeviceOf(new Set(['receptacle_duplex', 'receptacle_gfci', FLOOR_RECEPTACLE]));
const notDedicated = receptacleWithout(DEDICATED_RECEPTACLE);
const onWallOrCounter = receptacleWithout(DEDICATED_RECEPTACLE, FLOOR_RECEPTACLE);
const isElectricPoint = (o: ModelObject): o is UtilityPoint => o.type === 'utility_point' && o.data.attributes.kind === 'electric';
const isPiece = (o: ModelObject): o is Piece => o.type === 'countertop_piece';

const LAUNDRY_KINDS: ReadonlySet<string> = new Set(['washer', 'dryer']);
// NE2-085: cord-and-plug appliances not fastened in place.
const PLUG_IN_KINDS: ReadonlySet<string> = new Set(['refrigerator', 'washer']);
// NE2-086: fastened-in-place equipment the model draws (bath heater-fans are not a fixture kind). EZD-667 (Q-0791;
// vault/build/assumptions/EZD-667.md Settled "NE2-086 values"): a microwave is fastened in place when its Mount is Over
// the range, Built-in or Drawer; a Countertop one, or one with no mount given, is not.
const FASTENED_KINDS: ReadonlySet<string> = new Set(['disposal', 'dishwasher', 'hood']);
const FASTENED_MICROWAVE_MOUNTS: ReadonlySet<string> = new Set(['over_range', 'built_in', 'drawer']);
const isFastened = (o: ModelObject): o is Fixture => {
  if (o.type !== 'fixture') return false;
  const { kind, mount } = o.data.attributes;
  return FASTENED_KINDS.has(kind) || (kind === 'microwave' && FASTENED_MICROWAVE_MOUNTS.has(mount ?? ''));
};
// NE2-087 (as EZD-631's NE2-079): the appliances that plug into a receptacle behind them.
const CORD_KINDS: ReadonlySet<string> = new Set(['refrigerator', 'dishwasher', 'disposal', 'washer', 'dryer', 'range', 'cooktop', 'hood']);
// NE2-091: the appliances a receptacle is installed for. EZD-667 (Q-0791; phase-58 EZD-667 "NE2-091 ... microwave"):
// and the microwave, unless its Connection is Hard-wired (it has no receptacle).
const APPLIANCE_RECEPTACLE_KINDS: ReadonlySet<string> = new Set(['washer', 'refrigerator', 'range', 'microwave']);
// NE2-094: stationary appliances break the wall line.
const STATIONARY_KINDS: ReadonlySet<string> = new Set(['range', 'refrigerator', 'washer', 'dryer', 'water_heater', 'dishwasher']);
// NE2-101: sinks, ranges, cooktops and refrigerators break the countertop run.
const COUNTER_BREAK_KINDS: ReadonlySet<string> = new Set(['range', 'cooktop', 'refrigerator', 'sink']);
// NE2-110: equipment a garage receptacle may be for.
const GARAGE_EQUIPMENT_KINDS: ReadonlySet<string> = new Set(['water_heater', 'refrigerator', 'washer', 'dryer']);

// EZD-3013: a wall or run-side device's height is its host's (deviceMountHeight).
const heightOf = (d: Device): number | null => numberOf(deviceMountHeight(d));
const onCircuit = (o: { data: { attributes: { circuit?: string | null } } }, c: Circuit) => {
  const id = o.data.attributes.circuit;
  return id !== undefined && id !== null && sameId(id, c.id);
};
const circuitById = (model: ModelDocument, id: string | null | undefined): Circuit | null =>
  id === undefined || id === null ? null : (model.objects.find((o): o is Circuit => isCircuit(o) && sameId(o.id, id)) ?? null);

/** The live outlets on a circuit: its devices other than switches, and the electric points on it. */
function outletsOf(model: ModelDocument, c: Circuit): { devices: Device[]; points: UtilityPoint[] } {
  const devices: Device[] = [];
  const points: UtilityPoint[] = [];
  for (const o of model.objects) {
    if (!live(o)) continue;
    if (isDevice(o) && !isSwitch(o) && onCircuit(o, c)) devices.push(o);
    else if (isElectricPoint(o) && onCircuit(o, c)) points.push(o);
  }
  return { devices, points };
}
const outletCount = (model: ModelDocument, c: Circuit) => {
  const { devices, points } = outletsOf(model, c);
  return devices.length + points.length;
};

/** A circuit in the work: New, or with a New outlet on it. */
function circuitInWork(model: ModelDocument, c: Circuit): boolean {
  if (isNew(c)) return true;
  const { devices, points } = outletsOf(model, c);
  return devices.some(isNew) || points.some(isNew);
}
const liveCircuitInWork = (o: ModelObject, ctx: RuleContext): o is Circuit => isCircuit(o) && live(o) && circuitInWork(ctx.model, o);
const breakerOf = (c: Circuit) => c.data.attributes.breaker;
const onePole = (c: Circuit) => c.data.attributes.poles === 1;

/** The object an electric point serves. */
const servedBy = (model: ModelDocument, p: UtilityPoint): ModelObject | null => {
  const id = p.data.attributes.servesObjectId;
  return id === null ? null : (model.objects.find((o) => sameId(o.id, id)) ?? null);
};
/** The electric utility point that serves an object (EZD-630 Settled "Which circuit an appliance is on"). */
const pointServing = (model: ModelDocument, o: ModelObject): UtilityPoint | null =>
  model.objects.find(
    (u): u is UtilityPoint =>
      isElectricPoint(u) && live(u) && u.data.attributes.servesObjectId !== null && sameId(u.data.attributes.servesObjectId, o.id),
  ) ?? null;

/** An appliance's amperes (EZD-630 Settled "Nameplate values"): its electric point's, else the typed nameplate. */
const applianceAmps = (model: ModelDocument, f: ModelObject): number | null =>
  numberOf(pointServing(model, f)?.data.attributes.amps) ?? numberOf(codeValue(f, 'nameplate_amps'));

/** The fixtures of the kinds whose outline lies within BEHIND_REACH_IN of the device. */
const behind = (model: ModelDocument, d: Device, kinds: ReadonlySet<string>): Fixture[] => {
  const p = devicePoint(model, d);
  if (p === null) return [];
  return model.objects.filter(
    (o): o is Fixture =>
      isFixtureOf(kinds)(o) && live(o) && sameLevel(o, d) && distanceToOutline(p, fixtureOutline(o.data)) <= BEHIND_REACH_IN + tol,
  );
};

const inRoom = (model: ModelDocument, d: Device, room: Room) => deviceRooms(model, d).some((r) => sameId(r.id, room.id));
const receptaclesIn = (model: ModelDocument, room: Room, pick: (d: Device) => boolean = isReceptacle) =>
  model.objects.filter((o): o is Device => isDevice(o) && live(o) && pick(o) && inRoom(model, o, room));

const scopes = new WeakMap<ModelDocument, AlterationScope>();
/** The engine's own reading of what the remodel alters (EZD-611a). */
function altered(model: ModelDocument, o: ModelObject): boolean {
  let s = scopes.get(model);
  if (s === undefined) {
    s = alterationScope(model);
    scopes.set(model, s);
  }
  return s.isAltered(o);
}

const centroid = (pts: readonly Point[]): Point => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

// ---------------------------------------------------------------------------------------------------------------
// Countertops (Settled "NE2-092 to 105 receptacle placement").

/** The room a countertop piece stands in: the one holding the middle of its outline. */
function pieceRoom(model: ModelDocument, piece: Piece): Room | null {
  const c = centroid(piece.data.geometry.outline);
  return (
    model.objects.find(
      (o): o is Room => o.type === 'room' && live(o) && sameLevel(o, piece) && pointInRing(c, o.data.geometry.boundary),
    ) ?? null
  );
}
/** A kitchen or dining countertop (Settled "Rooms the NEC names": Dining is a Living type). */
const kitchenPiece = (model: ModelDocument, piece: Piece) => {
  const r = pieceRoom(model, piece);
  return r !== null && (isKitchen(model, r) || r.data.attributes.roomType === 'living');
};
// EZD-3115: the countertop rules (NE2-100 to 106) read a piece's kind, top, wall lines and depth, and a receptacle's
// place and height, from the hosted facts (code-check/hosted-facts.ts), worked out once per model.
const pieceFacts = (model: ModelDocument, piece: Piece) => hostedFacts(model).piece(piece);
const pieceDepth = (model: ModelDocument, piece: Piece) => pieceFacts(model, piece).depth;
const placeOf = (model: ModelDocument, d: Device) => hostedFacts(model).device(d).point;
const heightAt = (model: ModelDocument, d: Device): number | null => numberOf(hostedFacts(model).device(d).height);

type Serving = { piece: Piece; line: number | null; s: number };

/**
 * How a receptacle serves a piece: on its wall line (within 12 in. of it, at most 20 in. above the top), or on an
 * island or peninsula (in its top or on its cabinet side; below the top only at the 8th Edition, within 12 in. where
 * the top overhangs 6 in. or less). A receptacle with no height is taken as placed to serve the top it is beside.
 */
function servesPiece(model: ModelDocument, d: Device, piece: Piece, edition: string): Serving | null {
  if (!live(piece) || !sameLevel(piece, d)) return null;
  const p = placeOf(model, d);
  if (p === null) return null;
  const h = heightAt(model, d);
  const pf = pieceFacts(model, piece);
  const top = pf.top;
  const aboveOk = h === null || (h >= top - tol && h <= top + N.aboveTop + tol);
  const kind = pf.kind;
  if (kind !== 'wall') {
    if (distanceToOutline(p, piece.data.geometry.outline) > ISLAND_REACH_IN + tol) return null;
    if (aboveOk) return { piece, line: null, s: 0 };
    if (h !== null && h < top - tol && edition !== FBC9 && top - h <= N.belowTop + tol && overhangNear(piece, p) <= N.maxOverhang + tol)
      return { piece, line: null, s: 0 };
    return null;
  }
  if (!aboveOk) return null;
  const lines = pf.lines;
  let best: Serving | null = null;
  let bd = Infinity;
  lines.forEach((l, i) => {
    const pr = project(l, p);
    if (pr.dist <= COUNTER_WALL_REACH_IN + tol && pr.dist < bd) {
      bd = pr.dist;
      best = { piece, line: i, s: pr.s };
    }
  });
  if (best === null && strictlyInside(p, piece.data.geometry.outline)) return { piece, line: null, s: 0 };
  return best;
}

const piecesOn = (model: ModelDocument, self: ModelObject) =>
  model.objects.filter((o): o is Piece => isPiece(o) && live(o) && sameLevel(o, self));

/** The receptacle serves some countertop on its floor (NE2-096: it does not count toward the wall spacing). */
const servesAnyCounter = (model: ModelDocument, d: Device, edition: string) =>
  piecesOn(model, d).some((p) => servesPiece(model, d, p, edition) !== null);

/** The 125 V receptacles serving a piece. */
const servingReceptacles = (model: ModelDocument, piece: Piece, edition: string): (Serving & { d: Device })[] =>
  model.objects.flatMap((o) => {
    if (!isDuplex(o) || !live(o)) return [];
    const s = servesPiece(model, o, piece, edition);
    return s === null ? [] : [{ ...s, d: o }];
  });

/** A countertop's wall line breaks (NE2-101): its sink and cooktop cutouts and the ranges, cooktops, sinks and
 * refrigerators standing in it. */
function counterBreaks(model: ModelDocument, piece: Piece, line: Line): Interval[] {
  const near = pieceDepth(model, piece) + NEAR_WALL_IN;
  const out: Interval[] = [];
  for (const c of piece.data.attributes.cutouts ?? []) out.push(...shadow(line, cutoutOutline(c), near));
  // EZD-3115: the sink bases and range spaces of the hosted counter runs under the piece break it too.
  for (const run of hostedFacts(model).counterRuns) {
    if (!sameId(run.level, piece.data.level)) continue;
    for (const b of run.breaks) {
      if (b.kind === 'end' || b.outline.length === 0) continue;
      if (distanceToOutline(centroid(b.outline), piece.data.geometry.outline) > 2 + tol) continue;
      out.push(...shadow(line, b.outline, near));
    }
  }
  for (const o of model.objects) {
    if (!isFixtureOf(COUNTER_BREAK_KINDS)(o) || !live(o) || !sameLevel(o, piece)) continue;
    const outline = fixtureOutline(o.data);
    if (distanceToOutline(o.data.geometry.center, piece.data.geometry.outline) > 2 + tol) continue;
    out.push(...shadow(line, outline, near));
  }
  return merge(out);
}

/** NE2-101: the farthest a point of a countertop's wall line stands from a receptacle serving it (0: none needed). */
function counterSpacing(model: ModelDocument, piece: Piece, edition: string): number {
  const recs = servingReceptacles(model, piece, edition);
  let worst = 0;
  pieceFacts(model, piece).lines.forEach((line, i) => {
    const spaces = subtract([[0, line.length]], counterBreaks(model, piece, line));
    for (const sp of spaces) {
      if (sp[1] - sp[0] < N.minCounterDepth - tol) continue;
      const at = recs.filter((r) => r.line === i && r.s >= sp[0] - tol && r.s <= sp[1] + tol).map((r) => r.s);
      worst = Math.max(worst, farthest([sp], at));
    }
  });
  return worst;
}

/** NE2-102 and 105: the space behind each sink or cooktop cutout set back 12 in. (18 in. at a corner) or more. */
function behindCutouts(model: ModelDocument, piece: Piece, edition: string, countBlocked: boolean): { worst: number; depth: number } {
  const lines = pieceFacts(model, piece).lines;
  const recs = servingReceptacles(model, piece, edition);
  let worst = 0;
  let depthAt = 0;
  for (const c of piece.data.attributes.cutouts ?? []) {
    const outline = cutoutOutline(c);
    let li = -1;
    let depth = Infinity;
    let seg = 0;
    lines.forEach((l, i) => {
      for (const p of outline) {
        const pr = project(l, p);
        if (pr.dist < depth) {
          depth = pr.dist;
          li = i;
          seg = pr.seg;
        }
      }
    });
    const line = lines[li];
    if (line === undefined) continue;
    const a = line.pts[seg]!;
    const b = line.pts[seg + 1] ?? a;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    const skew = Math.min(Math.abs(u.x * c.axis.x + u.y * c.axis.y), Math.abs(u.x * c.axis.y - u.y * c.axis.x));
    const threshold = skew > 0.2 ? N.behindCorner : N.behindStraight;
    if (depth < threshold - tol) continue;
    const span = merge(shadow(line, outline, depth + Math.max(c.width, c.depth) + NEAR_WALL_IN));
    const at = recs.filter((r) => r.line === li && (countBlocked || !covers(span, r.s))).map((r) => r.s);
    const w = farthest(span, at);
    if (w > worst) {
      worst = w;
      depthAt = depth;
    }
  }
  return { worst, depth: depthAt };
}

/** NE2-103: the receptacles an island or peninsula needs at the 2020 NEC, by its area. */
const islandNeeds = (piece: Piece) => {
  const area = countertopPieceAreaSqFt(piece.data);
  return 1 + Math.max(0, Math.ceil((area - N.islandFirstSqFt - 1e-6) / N.islandNextSqFt));
};

const pieceApplies = (o: ModelObject, ctx: RuleContext): o is Piece =>
  isPiece(o) && live(o) && altered(ctx.model, o) && kitchenPiece(ctx.model, o) && pieceDepth(ctx.model, o) >= N.minCounterDepth - tol;

// ---------------------------------------------------------------------------------------------------------------
// The room's wall line (NE2-092 to 096).

/**
 * Whether the 6 ft rule applies: Kitchen, Living, Bedroom and (EZD-670) Sunroom; null when the room's type is not set
 * (Other or none). At the 9th Edition a Category I or II Sunroom needs no receptacles (NE2-005).
 */
function spacingRoom(model: ModelDocument, room: Room, edition: string): boolean | null {
  if (isKitchen(model, room)) return true;
  const t = room.data.attributes.roomType;
  if (t === 'living' || t === 'bedroom') return true;
  if (t === 'sunroom') {
    const cat = sunroomCategory(room.data.attributes);
    return !(edition === FBC9 && (cat === 'i' || cat === 'ii'));
  }
  if (t === null || t === 'other') return isBathroom(model, room) || isLaundry(model, room) ? false : null;
  return false;
}

type RoomLineReading = {
  line: Line;
  spaces: { from: number; to: number }[];
  closed: boolean;
  counter: Interval[];
};

// EZD-670 (Settled "NE2-115 wall space and area"): for a foyer a window whose sill height is 0 (a door-side window to
// the floor) breaks the line too.
const floorWindow = (o: ModelObject) =>
  o.type === 'opening' && o.data.attributes.kind === 'window' && (o.data.attributes as { sillHeight?: number }).sillHeight === 0;

function roomLine(model: ModelDocument, room: Room, floorWindows = false): RoomLineReading {
  const line = makeLine(room.data.geometry.boundary, true);
  const raw: Interval[] = [];
  for (const o of model.objects) {
    if (!live(o) || !sameLevel(o, room)) continue;
    if (
      o.type === 'opening' &&
      (o.data.attributes.kind === 'door' || o.data.attributes.kind === 'garage_door' || (floorWindows && floorWindow(o)))
    ) {
      const pr = project(line, o.data.geometry.center);
      if (pr.dist <= DOOR_REACH_IN + tol) raw.push([pr.s - o.data.attributes.width / 2, pr.s + o.data.attributes.width / 2]);
    } else if (isFixtureOf(STATIONARY_KINDS)(o)) {
      if (piecesOn(model, room).some((p) => pointInRing(o.data.geometry.center, p.data.geometry.outline))) continue;
      raw.push(...shadow(line, fixtureOutline(o.data), NEAR_WALL_IN));
    } else if (o.type === 'fireplace') {
      // EZD-654 (Settled "NE2-094 (a fireplace breaks wall space)"): a fireplace breaks the line at its outline (EZD-653).
      raw.push(...shadow(line, fireplaceOutline(o), NEAR_WALL_IN));
    }
  }
  for (const outline of bareCabinets(model, room)) raw.push(...shadow(line, outline, NEAR_WALL_IN));
  const counter: Interval[] = [];
  for (const piece of piecesOn(model, room)) {
    for (const cl of pieceFacts(model, piece).lines) {
      for (let i = 0; i + 1 < cl.pts.length; i++) counter.push(...shadow(line, [cl.pts[i]!, cl.pts[i + 1]!], NEAR_WALL_IN));
    }
  }
  const { spaces, closed } = spacesOf(line.length, raw);
  const L = line.length;
  return { line, spaces, closed, counter: merge([...counter, ...counter.map(([a, b]) => [a + L, b + L] as const)]) };
}

type Exclusion = 'high' | 'far' | 'counter';
type SpacingOpts = { count?: Exclusion; noBreaks?: boolean };

/** Why a receptacle does not count toward the wall spacing (NE2-092, 095, 096), or null when it counts. */
function exclusion(model: ModelDocument, d: Device, room: Room, line: Line, edition: string): Exclusion | null {
  const h = heightOf(d);
  if (h !== null && h > N.maxCountingHeight + tol) return 'high';
  const p = devicePoint(model, d);
  // EZD-3013: a receptacle with no place does not count toward the spacing.
  if (p === null) return 'far';
  if (h !== null) {
    const inBox = cabinetPlans(model).some(
      (c) => sameId(c.level, d.data.level) && strictlyInside(p, c.outline) && h >= c.bottom - tol && h <= c.top + tol,
    );
    if (inBox) return 'high';
  }
  if (pointInRing(p, room.data.geometry.boundary) && project(line, p).dist > N.floorReach + tol)
    return 'far';
  if (servesAnyCounter(model, d, edition)) return 'counter';
  return null;
}

const spacingMemo = new WeakMap<ModelDocument, Map<string, number>>();
/** The farthest point of the room's wall space from a counted receptacle, along the floor line (0: none needed). */
function wallSpacing(model: ModelDocument, room: Room, edition: string, opts: SpacingOpts = {}): number {
  let memo = spacingMemo.get(model);
  if (memo === undefined) {
    memo = new Map();
    spacingMemo.set(model, memo);
  }
  const key = `${room.id}\u0000${edition}\u0000${opts.count ?? ''}\u0000${opts.noBreaks ? 1 : 0}`;
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  const r = roomLine(model, room);
  const L = r.line.length;
  const at: number[] = [];
  for (const d of receptaclesIn(model, room, isDuplexOrFloor)) {
    const ex = exclusion(model, d, room, r.line, edition);
    const p = devicePoint(model, d);
    if (p !== null && (ex === null || ex === opts.count)) at.push(project(r.line, p).s);
  }
  const required: Interval[] = [];
  let worst = 0;
  for (const sp of r.spaces) {
    if (sp.to - sp.from < N.minWallSpace - tol) continue;
    const need = subtract([[sp.from, sp.to]], r.counter);
    if (opts.noBreaks) {
      for (const [a, b] of need) {
        if (b <= L) required.push([a, b]);
        else if (a >= L) required.push([a - L, b - L]);
        else required.push([a, L], [0, b - L]);
      }
      continue;
    }
    const pos = at.map((s) => inSpace(sp, s, L)).filter((x): x is number => x !== null);
    worst = Math.max(worst, r.closed ? farthest(need, pos, L) : farthest(need, pos));
  }
  if (opts.noBreaks) worst = farthest(merge(required), at, L);
  memo.set(key, worst);
  return worst;
}

const spacingOk = (w: number) => w <= N.wallSpacing + tol;

/** The clause that leaves the room's wall spacing short: a receptacle class not counted, or a break (NE2-094). */
function spacingCause(model: ModelDocument, room: Room, edition: string): { base: number; causes: Set<string> } {
  const base = wallSpacing(model, room, edition);
  const causes = new Set<string>();
  if (spacingOk(base)) return { base, causes };
  if (spacingOk(wallSpacing(model, room, edition, { count: 'high' }))) causes.add('NE2-092');
  if (spacingOk(wallSpacing(model, room, edition, { noBreaks: true }))) causes.add('NE2-094');
  if (spacingOk(wallSpacing(model, room, edition, { count: 'far' }))) causes.add('NE2-095');
  if (spacingOk(wallSpacing(model, room, edition, { count: 'counter' }))) causes.add('NE2-096');
  return { base, causes };
}

/** A failure with the distance found and the one the rule allows, when there is a finite one to show. */
const measuredFail = (measure: string, found: number, allowed: number): RuleOutcome =>
  fail(Number.isFinite(found) ? { measure, measured: round(found), required: allowed } : { measure });
const spacingValues = (base: number) => measuredFail('wall_spacing', base, N.wallSpacing);

const spacingRule = (id: string) =>
  rule({
    id,
    appliesTo: ROOM,
    when: (o, ctx) => o.type === 'room' && live(o) && altered(ctx.model, o) && spacingRoom(ctx.model, o, ctx.edition) === true,
    test: (o, ctx) => {
      const { base, causes } = spacingCause(ctx.model, o as Room, ctx.edition);
      return causes.has(id) ? spacingValues(base) : pass;
    },
  });

// NE2-093: the room's wall spacing is short and no single clause (092, 094, 095, 096) explains it.
function wallSpacingRule(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const room = o as Room;
  const applies = spacingRoom(ctx.model, room, ctx.edition);
  if (applies === null) return missing('room_type');
  const { base, causes } = spacingCause(ctx.model, room, ctx.edition);
  if (spacingOk(base) || causes.size > 0) return pass;
  return spacingValues(base);
}

// ---------------------------------------------------------------------------------------------------------------
// Circuit loads (NE2-083 to 089).

// NE2-083 (9th): a 10 A circuit supplies lighting, exhaust fans and a gas fireplace only: no receptacle, no laundry
// equipment, and a fixed appliance only as its one outlet (an individual circuit).
function tenAmp(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const c = o as Circuit;
  const { devices, points } = outletsOf(ctx.model, c);
  if (devices.some(isReceptacle)) return fail({ measure: 'ten_amp', load: 'receptacle' });
  const served = points.map((p) => servedBy(ctx.model, p));
  if (served.some((s) => s !== null && isFixtureOf(LAUNDRY_KINDS)(s))) return fail({ measure: 'ten_amp', load: 'laundry' });
  const appliances = served.filter((s) => s !== null && s.type === 'fixture');
  if (appliances.length > 0 && devices.length + points.length > 1) return fail({ measure: 'ten_amp', load: 'appliance' });
  return pass;
}

// NE2-084 (on the circuit; EZD-631's NE2-064 and 065 read the room): a 15 or 20 A circuit feeding a bathroom
// receptacle serves only bathroom receptacles, or only that bathroom's outlets; one feeding a laundry area's
// receptacles has no other outlet, unless another circuit serves that laundry area alone. The small-appliance part
// is NE2-098's.
function circuitUse(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const model = ctx.model;
  const c = o as Circuit;
  const { devices, points } = outletsOf(model, c);
  const roomsOf = (d: Device) => deviceRooms(model, d);
  const bathRecs = devices.filter((d) => notDedicated(d) && roomsOf(d).some((r) => isBathroom(model, r)));
  if (bathRecs.length > 0) {
    const bathsOnly = points.length === 0 && devices.every((d) => notDedicated(d) && roomsOf(d).some((r) => isBathroom(model, r)));
    const bath = roomsOf(bathRecs[0]!).find((r) => isBathroom(model, r))!;
    const thisBath = points.length === 0 && devices.every((d) => (notDedicated(d) || isLight(d)) && inRoom(model, d, bath));
    if (!bathsOnly && !thisBath) return fail({ measure: 'bath_circuit' });
  }
  // EZD-2243 (vault/build/assumptions/EZD-2243.md): a dedicated receptacle on a 2-pole circuit (the dryer's 240 V
  // receptacle placing it creates) is not a laundry receptacle: NE2-064's laundry circuit is 20 A, 120 V even with a
  // 240 V unit. The 240 V receptacle kind is read as before (AC-EZD-2243-3).
  const laundryRec = (d: Device) => isReceptacle(d) && !(d.data.attributes.kind === DEDICATED_RECEPTACLE && is240Receptacle(model, d));
  const laundry = devices.filter(laundryRec).flatMap(roomsOf).find((r) => isLaundry(model, r));
  if (laundry !== undefined) {
    const clean = (k: Circuit) => {
      const out = outletsOf(model, k);
      return out.points.length === 0 && out.devices.every((d) => laundryRec(d) && inRoom(model, d, laundry));
    };
    if (!clean(c)) {
      const others = receptaclesIn(model, laundry, laundryRec)
        .map((d) => circuitOf(model, d))
        .filter((k): k is Circuit => k !== null && !sameId(k.id, c.id));
      if (!others.some(clean)) return fail({ measure: 'laundry_circuit' });
    }
  }
  return pass;
}

// NE2-085 (Needs data, nameplate amperes): a plug-in appliance on a shared 15 or 20 A circuit at most 80 percent of
// its rating.
function applianceCircuit(model: ModelDocument, f: Fixture): Circuit | null {
  const p = pointServing(model, f);
  const byPoint = circuitById(model, p?.data.attributes.circuit);
  if (byPoint !== null) return byPoint;
  for (const d of model.objects) {
    if (!isReceptacle(d) || !live(d) || !sameLevel(d, f)) continue;
    const at = devicePoint(model, d);
    if (at === null || distanceToOutline(at, fixtureOutline(f.data)) > BEHIND_REACH_IN + tol) continue;
    const c = circuitOf(model, d);
    if (c !== null) return c;
  }
  return null;
}
const sharedSmall = (model: ModelDocument, c: Circuit) =>
  onePole(c) && (breakerOf(c) === 15 || breakerOf(c) === 20) && !c.data.attributes.dedicated && outletCount(model, c) > 1;
function cordShare(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const f = o as Fixture;
  const c = applianceCircuit(ctx.model, f) as Circuit;
  const amps = applianceAmps(ctx.model, f);
  if (amps === null) return missing('nameplate_amps');
  const max = breakerOf(c) * N.cordShare;
  return amps <= max + tol ? pass : fail({ measure: 'cord_share', appliance: amps, max: round(max) });
}
const cordShareApplies = (o: ModelObject, ctx: RuleContext) => {
  if (!isFixtureOf(PLUG_IN_KINDS)(o) || !live(o)) return false;
  const c = applianceCircuit(ctx.model, o);
  if (c === null || !sharedSmall(ctx.model, c)) return false;
  const p = pointServing(ctx.model, o);
  return isNew(o) || isNew(c) || (p !== null && isNew(p));
};

// NE2-086 (Needs data): fastened-in-place equipment on a circuit that also feeds lighting or receptacles totals at most
// 50 percent of its rating.
const fastenedOn = (model: ModelDocument, c: Circuit): Fixture[] =>
  outletsOf(model, c)
    .points.map((p) => servedBy(model, p))
    .filter((s): s is Fixture => s !== null && isFastened(s) && live(s));
function fastenedShare(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const c = o as Circuit;
  let total = 0;
  for (const f of fastenedOn(ctx.model, c)) {
    const a = applianceAmps(ctx.model, f);
    if (a === null) return missing('nameplate_amps');
    total += a;
  }
  const max = breakerOf(c) * N.fastenedShare;
  return total <= max + tol ? pass : fail({ measure: 'fastened_share', total: round(total), max: round(max) });
}
// EZD-667: the circuit is also in the work when a New fastened microwave is on it (on an existing circuit and point).
const fastenedApplies = (o: ModelObject, ctx: RuleContext) => {
  if (!isCircuit(o) || !live(o) || !onePole(o) || (breakerOf(o) !== 15 && breakerOf(o) !== 20)) return false;
  const fastened = fastenedOn(ctx.model, o);
  if (fastened.length === 0) return false;
  if (!circuitInWork(ctx.model, o) && !fastened.some((f) => f.data.attributes.kind === 'microwave' && isNew(f))) return false;
  return outletsOf(ctx.model, o).devices.some((d) => isLight(d) || isReceptacle(d));
};

// NE2-087: a 30 A circuit supplies no lighting, and any one plug-in appliance on it at most 24 A.
function thirtyAmp(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const { devices } = outletsOf(ctx.model, o as Circuit);
  if (devices.some(isLight)) return fail({ measure: 'lighting' });
  for (const d of devices.filter(isReceptacle)) {
    for (const f of behind(ctx.model, d, CORD_KINDS)) {
      const a = applianceAmps(ctx.model, f);
      if (a !== null && a > N.thirtyAmpCord + tol) return fail({ measure: 'cord_load', appliance: a, max: N.thirtyAmpCord });
    }
  }
  return pass;
}
// NE2-088: a 40 or 50 A circuit supplies no lighting.
const noLighting = (o: ModelObject, ctx: RuleContext): RuleOutcome =>
  outletsOf(ctx.model, o as Circuit).devices.some(isLight) ? fail({ measure: 'lighting' }) : pass;

// NE2-089: a multi-outlet circuit's wire is at least the summary table's for its rating (14 AWG on 15 A, 12 on 20 A,
// 10 on 30 A, 8 on 40 A, 6 on 50 A; 14 AWG on 10 A at the 2023 NEC). The table's receptacle ratings are NE2-080's.
function tableWire(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const c = o as Circuit;
  const breaker = breakerOf(c);
  if (breaker === N.tenAmp && ctx.edition !== FBC9) return pass;
  const need = N.tableWire[breaker];
  if (need === undefined) return pass;
  const wire = c.data.attributes.wire;
  if (wire === undefined) return missing('wire');
  if ((c.data.attributes.material ?? 'copper') !== 'copper') return missing('ampacity');
  const sizes = WIRE_SIZES as readonly string[];
  return sizes.indexOf(wire) >= sizes.indexOf(need) ? pass : fail({ measure: 'wire_breaker', wire, breaker, table: need });
}

// ---------------------------------------------------------------------------------------------------------------
// Receptacles for appliances and rooms (NE2-091, 097 to 099, 106, 109 to 111, 114, 116).

// NE2-091: an appliance's receptacle within 6 ft (EZD-630 Settled "Distances within 6 ft"). An appliance served by an
// electric point has its outlet there. A washer in a laundry area is NE2-109's.
function applianceReceptacle(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const f = o as Fixture;
  if (pointServing(ctx.model, f) !== null) return pass;
  const outline = fixtureOutline(f.data);
  let best = Infinity;
  for (const d of ctx.model.objects) {
    if (!isReceptacle(d) || !live(d) || !sameLevel(d, f)) continue;
    best = Math.min(best, reach(ctx.model, d, ctx.edition, [outline]));
  }
  if (best <= N.applianceReach + tol) return pass;
  return measuredFail('appliance_receptacle', best, N.applianceReach);
}
const inLaundryArea = (model: ModelDocument, f: Fixture) =>
  model.objects.some((r) => r.type === 'room' && live(r) && isLaundry(model, r) && roomFixtures(model, r).some((x) => sameId(x.id, f.id)));
const applianceApplies = (o: ModelObject, ctx: RuleContext) =>
  isFixtureOf(APPLIANCE_RECEPTACLE_KINDS)(o) &&
  live(o) &&
  isNew(o) &&
  !(o.data.attributes.kind === 'washer' && inLaundryArea(ctx.model, o)) &&
  !(o.data.attributes.kind === 'microwave' && o.data.attributes.connection === 'hardwired');

// NE2-097: each kitchen receptacle on a 20 A small-appliance circuit, or on an individual circuit (the refrigerator
// exception, 15 A or more).
function smallApplianceReceptacle(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const c = circuitOf(ctx.model, d);
  if (c === null) return missing('circuit');
  if (onePole(c) && breakerOf(c) === 20) return pass;
  if (c.data.attributes.dedicated && breakerOf(c) >= 15 && outletCount(ctx.model, c) === 1) return pass;
  return fail({ measure: 'small_appliance', breaker: breakerOf(c) });
}
const kitchenReceptacle = (o: ModelObject, ctx: RuleContext) => {
  if (!isDuplexOrFloor(o) || !live(o)) return false;
  if (!deviceRooms(ctx.model, o).some((r) => isKitchen(ctx.model, r))) return false;
  const c = circuitOf(ctx.model, o);
  return isNew(o) || (c !== null && isNew(c));
};

// NE2-098: a small-appliance circuit (a 20 A circuit feeding a kitchen receptacle) has no other outlets: no lights,
// no hardwired appliances, no receptacle outside the kitchen and dining rooms (Settled: a Living room may share it).
const smallApplianceCircuit = (model: ModelDocument, c: Circuit) =>
  onePole(c) &&
  breakerOf(c) === 20 &&
  !c.data.attributes.dedicated &&
  outletsOf(model, c).devices.some((d) => isDuplexOrFloor(d) && deviceRooms(model, d).some((r) => isKitchen(model, r)));
function smallApplianceOnly(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const { devices, points } = outletsOf(ctx.model, o as Circuit);
  if (points.length > 0) return fail({ measure: 'other_outlet' });
  for (const d of devices) {
    if (!notDedicated(d)) return fail({ measure: 'other_outlet' });
    const ok = deviceRooms(ctx.model, d).some((r) => isKitchen(ctx.model, r) || r.data.attributes.roomType === 'living');
    if (!ok) return fail({ measure: 'other_outlet' });
  }
  return pass;
}

// NE2-099: a kitchen's countertop receptacles on two or more circuits, none of them also feeding another kitchen.
function counterCircuits(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const model = ctx.model;
  const room = o as Room;
  const pieces = piecesOn(model, room).filter((p) => {
    const r = pieceRoom(model, p);
    return r !== null && sameId(r.id, room.id);
  });
  const recs = new Map<string, Device>();
  for (const p of pieces) for (const s of servingReceptacles(model, p, ctx.edition)) recs.set(s.d.id.toLowerCase(), s.d);
  if (recs.size === 0) return pass;
  const circuits = new Map<string, Circuit>();
  for (const d of recs.values()) {
    const c = circuitOf(model, d);
    if (c === null) return missing('circuit');
    circuits.set(c.id.toLowerCase(), c);
  }
  if (circuits.size < 2) return fail({ measure: 'countertop_circuits', circuits: circuits.size });
  for (const c of circuits.values()) {
    const other = outletsOf(model, c).devices.some((d) =>
      deviceRooms(model, d).some((r) => !sameId(r.id, room.id) && isKitchen(model, r)),
    );
    if (other) return fail({ measure: 'other_kitchen' });
  }
  return pass;
}

// NE2-106: a receptacle within 3 ft of the outside edge of each basin (straight).
function basinReceptacle(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const f = o as Fixture;
  const outline = fixtureOutline(f.data);
  let best = Infinity;
  for (const d of ctx.model.objects) {
    if (!isDuplex(d) || !live(d) || !sameLevel(d, f)) continue;
    const p = placeOf(ctx.model, d);
    if (p !== null) best = Math.min(best, distanceToOutline(p, outline));
  }
  if (best <= N.basinReach + tol) return pass;
  return measuredFail('basin_receptacle', best, N.basinReach);
}
const basinApplies = (o: ModelObject, ctx: RuleContext) => {
  if (o.type !== 'fixture' || !live(o) || !altered(ctx.model, o)) return false;
  const k = o.data.attributes.kind;
  if (k !== 'lavatory' && k !== 'sink') return false;
  return ctx.model.objects.some(
    (r) => r.type === 'room' && live(r) && isBathroom(ctx.model, r) && roomFixtures(ctx.model, r).some((x) => sameId(x.id, o.id)),
  );
};

// NE2-109: a receptacle in the laundry area: within 6 ft of the washer or dryer, or in the room when none is drawn.
function laundryReceptacle(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const room = o as Room;
  const equipment = roomFixtures(ctx.model, room).filter(isFixtureOf(LAUNDRY_KINDS));
  if (equipment.length === 0) return receptaclesIn(ctx.model, room).length > 0 ? pass : fail({ measure: 'laundry_receptacle' });
  const outlines = equipment.map((f) => fixtureOutline((f as Fixture).data));
  for (const d of ctx.model.objects) {
    if (!isReceptacle(d) || !live(d) || !sameLevel(d, room)) continue;
    if (reach(ctx.model, d, ctx.edition, outlines) <= N.applianceReach + tol) return pass;
  }
  return fail({ measure: 'laundry_receptacle' });
}

// NE2-110 and 111: a garage's general receptacles at 66 in. or less, at least one per vehicle bay; a receptacle
// for specific equipment (within 6 in. of a water heater, refrigerator or freezer, washer or dryer, or on an
// individual circuit) is in addition to them. NE2-110 fails when only those leave the garage short.
function garageCount(model: ModelDocument, room: Room): { general: number; equipment: number } {
  let general = 0;
  let equipment = 0;
  for (const d of receptaclesIn(model, room, isDuplexOrFloor)) {
    const h = heightOf(d);
    if (h !== null && h > N.maxCountingHeight + tol) continue;
    const c = circuitOf(model, d);
    const forEquipment = behind(model, d, GARAGE_EQUIPMENT_KINDS).length > 0 || (c !== null && c.data.attributes.dedicated);
    if (forEquipment) equipment += 1;
    else general += 1;
  }
  return { general, equipment };
}
const baysOf = (room: Room) => numberOf(codeValue(room, 'vehicle_bays'));
function garageEquipment(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const bays = baysOf(o as Room);
  if (bays === null) return pass;
  const { general, equipment } = garageCount(ctx.model, o as Room);
  return general < bays && general + equipment >= bays ? fail({ measure: 'bay_receptacles', receptacles: general, bays }) : pass;
}
function garageBays(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const bays = baysOf(o as Room);
  if (bays === null) return missing('vehicle_bays');
  const { general, equipment } = garageCount(ctx.model, o as Room);
  return general < bays && general + equipment < bays ? fail({ measure: 'bay_receptacles', receptacles: general, bays }) : pass;
}

// NE2-114: a hallway whose length (the longer side of its minimum bounding rectangle) is 10 ft or more has a receptacle.
function hallwayReceptacle(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const room = o as Room;
  const { long } = minRect(room.data.geometry.boundary);
  if (long < N.hallwayLength - tol) return pass;
  return receptaclesIn(ctx.model, room, notDedicated).length > 0 ? pass : fail({ measure: 'hallway', length: round(long) });
}

// NE2-108 (EZD-670): a porch within 4 in. of the dwelling (an edge along a wall that bounds another room) has a
// receptacle inside or on the edge of its outline not more than 6 ft 6 in. above its floor (the room's floorLevel). A
// receptacle with no height is taken as placed within reach. A porch along no such wall is not tested and says so.
function porchReceptacle(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const room = o as Room;
  if (!porchAlongDwelling(ctx.model, room)) return missing('porch_along_dwelling');
  const floor = room.data.attributes.floorLevel;
  const ok = ctx.model.objects.some((d) => {
    if (!isDevice(d) || !notDedicated(d) || !live(d) || !sameLevel(d, room)) return false;
    const p = devicePoint(ctx.model, d);
    if (p === null || !insideOrOnEdge(p, room)) return false;
    const h = heightOf(d);
    return h === null || h - floor <= N.porchHeight + tol;
  });
  return ok ? pass : fail({ measure: 'porch_receptacle' });
}

// NE2-115 (EZD-670): a foyer larger than 60 sq ft has a receptacle in each wall space 3 ft or more wide. Doorways and
// windows to the floor (sill height 0) break the wall line (a Foyer-typed room is never part of a hallway).
function foyerReceptacles(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const room = o as Room;
  if (roomAreaExactSqFt(room) <= N.foyerArea + tol / 144) return pass;
  const r = roomLine(ctx.model, room, true);
  const L = r.line.length;
  const at = receptaclesIn(ctx.model, room, onWallOrCounter).flatMap((d) => {
    const p = devicePoint(ctx.model, d);
    return p === null ? [] : [project(r.line, p).s];
  });
  const bare = r.spaces.filter((sp) => sp.to - sp.from >= N.foyerWallSpace - tol && !at.some((s) => inSpace(sp, s, L) !== null));
  if (bare.length === 0) return pass;
  return fail({ measure: 'foyer_wall_space', spaces: bare.length, width: round(Math.max(...bare.map((sp) => sp.to - sp.from))) });
}

// NE2-116: a receptacle on the same floor within a straight 25 ft of each New air handler, condenser or (EZD-656) gas
// furnace. An attic unit
// (Equipment location attic; the attic is not drawn) is a Checklist item (EZD-630 not-drawn row).
function hvacReceptacle(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const h = o as Hvac;
  if (textOf(codeValue(h, 'equipment_location')) === 'attic') return fail({ measure: 'attic' });
  const outline = fixtureOutline(h.data);
  let best = Infinity;
  for (const d of ctx.model.objects) {
    if (!notDedicated(d) || !live(d) || !sameLevel(d, h)) continue;
    const p = devicePoint(ctx.model, d);
    if (p !== null) best = Math.min(best, distanceToOutline(p, outline));
  }
  if (best <= N.hvacReach + tol) return pass;
  return measuredFail('service_receptacle', best, N.hvacReach);
}

// ---------------------------------------------------------------------------------------------------------------
// Countertop rules (NE2-100 to 105).

// NE2-100: a kitchen or dining countertop 12 in. or deeper has a receptacle serving it (at the 9th Edition an island
// or peninsula may have none: NE2-103).
function counterHasReceptacle(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const piece = o as Piece;
  if (ctx.edition === FBC9 && pieceFacts(ctx.model, piece).kind !== 'wall') return pass;
  return servingReceptacles(ctx.model, piece, ctx.edition).length > 0 ? pass : fail({ measure: 'no_receptacle' });
}

// NE2-101: along a wall countertop's wall line no point more than 24 in. from a receptacle; sinks, ranges, cooktops
// and refrigerators break it. A piece with no receptacle at all is NE2-100's.
function counterSpacingRule(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const piece = o as Piece;
  if (servingReceptacles(ctx.model, piece, ctx.edition).length === 0) return pass;
  const w = counterSpacing(ctx.model, piece, ctx.edition);
  if (w <= N.counterSpacing + tol) return pass;
  return measuredFail('countertop_spacing', w, N.counterSpacing);
}

// NE2-102: the space behind a sink or cooktop set 12 in. (straight) or 18 in. (corner) or more from the wall counts as
// countertop; NE2-105 takes the case where only a receptacle directly behind it (not readily accessible) is there.
function behindRule(id: 'NE2-102' | 'NE2-105') {
  return (o: ModelObject, ctx: RuleContext): RuleOutcome => {
    const piece = o as Piece;
    const strict = behindCutouts(ctx.model, piece, ctx.edition, false);
    if (strict.worst <= N.counterSpacing + tol) return pass;
    const blockedOk = behindCutouts(ctx.model, piece, ctx.edition, true).worst <= N.counterSpacing + tol;
    if ((id === 'NE2-105') !== blockedOk) return pass;
    return fail({ measure: id === 'NE2-105' ? 'blocked' : 'behind_cutout', depth: round(strict.depth) });
  };
}

// NE2-103 (2020): an island or peninsula has one receptacle for the first 9 sq ft or fraction and one more per further
// 18 sq ft or fraction, and a peninsula one within 2 ft of its outer end. One with none is NE2-100's.
function islandCount(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const piece = o as Piece;
  const recs = servingReceptacles(ctx.model, piece, ctx.edition);
  if (recs.length === 0) return pass;
  const needs = islandNeeds(piece);
  if (recs.length < needs) return fail({ measure: 'island_count', receptacles: recs.length, needs });
  if (pieceFacts(ctx.model, piece).kind === 'peninsula') {
    const end = outerEnd(piece);
    const near = (r: (typeof recs)[number]) => {
      const p = placeOf(ctx.model, r.d);
      return p !== null && end !== null && distanceToSegment(p, end[0], end[1]) <= N.peninsulaEnd + tol;
    };
    if (end !== null && !recs.some(near))
      return fail({ measure: 'peninsula_end' });
  }
  return pass;
}
const islandApplies = (o: ModelObject, ctx: RuleContext) => pieceApplies(o, ctx) && pieceFacts(ctx.model, o).kind !== 'wall';
// NE2-103 (2023): the Checklist item on an island or peninsula with no receptacle.
const islandWithout = (o: ModelObject, ctx: RuleContext) =>
  islandApplies(o, ctx) && servingReceptacles(ctx.model, o as Piece, ctx.edition).length === 0;

// NE2-104: a receptacle on the side of an island or peninsula below its top: at the 8th Edition not more than 12 in.
// below where the top overhangs 6 in. or less; at the 9th none may serve it.
function belowTop(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const h = heightAt(ctx.model, d) as number;
  for (const piece of islandsBeside(ctx.model, d)) {
    const top = pieceFacts(ctx.model, piece).top;
    if (h >= top - tol) continue;
    const below = round(top - h);
    if (ctx.edition === FBC9) return fail({ measure: 'below_top', below });
    const p = placeOf(ctx.model, d);
    if (top - h > N.belowTop + tol || (p !== null && overhangNear(piece, p) > N.maxOverhang + tol)) return fail({ measure: 'below_top', below });
  }
  return pass;
}
const islandsBeside = (model: ModelDocument, d: Device) => {
  const at = placeOf(model, d);
  if (at === null) return [];
  return piecesOn(model, d).filter(
    (p) => pieceFacts(model, p).kind !== 'wall' && kitchenPiece(model, p) && distanceToOutline(at, p.data.geometry.outline) <= ISLAND_REACH_IN + tol,
  );
};
const islandBelowApplies = (o: ModelObject, ctx: RuleContext) => {
  if (!onWallOrCounter(o) || !isNew(o)) return false;
  const h = heightAt(ctx.model, o);
  return h !== null && islandsBeside(ctx.model, o).some((p) => h < pieceFacts(ctx.model, p).top - tol);
};

// EZD-3118 (2.5D build spec "Device mounting defaults": "Changing a counter height later does not move receptacles.
// Instead, a code check flags any receptacle now outside the rule"; vault/build/assumptions/EZD-3118.md): a New 125 V
// receptacle hosted on a wall face, in a kitchen or dining room, whose offset falls within a counter run on that face
// (code-check/hosted-facts.ts, EZD-3115) is tested by its stored height against the run's current top (the cabinet
// height rules, EZD-3017). Only NE2-104's limits: on or above the top and not more than 20 in. above it; at the 8th
// Edition (NEC 2020) also not more than 12 in. below where the top overhangs its base 6 in. or less; at the 9th (NEC
// 2023) never below. The check only reads: the receptacle stays where it is.
function wallRunOf(model: ModelDocument, d: Device): { run: CounterRun; h: number } | null {
  const f = hostedFacts(model).device(d);
  const run = f.counterRun;
  const h = numberOf(f.height);
  if (f.host !== 'wall' || run === null || run.host.kind !== 'wall' || h === null) return null;
  return { run, h };
}
const wallRunApplies = (o: ModelObject, ctx: RuleContext): boolean =>
  isDuplex(o) &&
  live(o) &&
  isNew(o) &&
  wallRunOf(ctx.model, o) !== null &&
  deviceRooms(ctx.model, o).some((r) => isKitchen(ctx.model, r) || r.data.attributes.roomType === 'living');
function wallRunTest(d: Device, ctx: RuleContext): RuleOutcome {
  const { run, h } = wallRunOf(ctx.model, d)!;
  const top = run.top;
  if (h > top + N.aboveTop + tol) return fail({ measure: 'above_top', above: round(h - top) });
  if (h >= top - tol) return pass;
  const below = round(top - h);
  if (ctx.edition === FBC9) return fail({ measure: 'below_top', below });
  if (top - h > N.belowTop + tol || run.overhang > N.maxOverhang + tol) return fail({ measure: 'below_top', below });
  return pass;
}

const belowTopApplies = (o: ModelObject, ctx: RuleContext) => wallRunApplies(o, ctx) || islandBelowApplies(o, ctx);
const countertopReceptacle = (o: ModelObject, ctx: RuleContext): RuleOutcome =>
  wallRunApplies(o, ctx) ? wallRunTest(o as Device, ctx) : belowTop(o, ctx);

// ---------------------------------------------------------------------------------------------------------------
// Rule building.

type Spec = {
  id: string;
  appliesTo: readonly ObjectType[];
  when?: CodeRule['when'];
  test?: CodeRule['test'];
  replaces?: CodeRule['replaces'];
  type?: RuleType;
};

function rule(s: Spec): CodeRule {
  const meta = NEC_100_230_3_META[s.id];
  if (meta === undefined) throw new Error(`EZD-632: ${s.id} is not in the range`);
  const r: CodeRule = {
    id: s.id,
    code: 'NEC',
    type: s.type ?? meta.type,
    trigger: s.id === 'NE2-107' ? 'new_dwellings_only' : 'new_work',
    sections: { [FBC8]: meta.now, [FBC9]: meta.next },
    url: meta.url,
    appliesTo: s.appliesTo,
  };
  if (s.when) r.when = s.when;
  if (s.test) r.test = s.test;
  if (s.replaces) r.replaces = s.replaces;
  return r;
}

// Per-model memo of the first object that meets a once-only Reminder's trigger.
const firsts = new WeakMap<ModelDocument, Map<string, string | null>>();
function firstOf(key: string, pred: (o: ModelObject, ctx: RuleContext) => boolean) {
  return (o: ModelObject, ctx: RuleContext): boolean => {
    let byKey = firsts.get(ctx.model);
    if (byKey === undefined) {
      byKey = new Map();
      firsts.set(ctx.model, byKey);
    }
    const k = `${key}\u0000${ctx.edition}`;
    if (!byKey.has(k)) byKey.set(k, ctx.model.objects.find((x) => live(x) && pred(x, ctx))?.id ?? null);
    const id = byKey.get(k);
    return id !== null && id !== undefined && sameId(id, o.id);
  };
}

/** A rule whose object the model does not draw: registered, never run, listed as not checked. */
const notChecked = (id: string) => rule({ id, appliesTo: [], test: () => pass });

const CIRCUIT: readonly ObjectType[] = ['circuit'];
const ROOM: readonly ObjectType[] = ['room'];
const DEVICE: readonly ObjectType[] = ['device'];
const PIECE: readonly ObjectType[] = ['countertop_piece'];
const circuitRule = (id: string, amps: (c: Circuit) => boolean, test: CodeRule['test'], extra: Partial<Spec> = {}) =>
  rule({ id, appliesTo: CIRCUIT, when: (o, ctx) => liveCircuitInWork(o, ctx) && amps(o), test, ...extra });
const roomRule = (id: string, cls: (model: ModelDocument, r: Room) => boolean, test: CodeRule['test']) =>
  rule({ id, appliesTo: ROOM, when: (o, ctx) => o.type === 'room' && live(o) && altered(ctx.model, o) && cls(ctx.model, o), test });
const pieceRule = (id: string, test: CodeRule['test'], applies: CodeRule['when'] = pieceApplies) =>
  rule({ id, appliesTo: PIECE, when: applies, test });

const RULES_COMMON: readonly CodeRule[] = [
  circuitRule('NE2-083', (c) => breakerOf(c) === N.tenAmp, tenAmp),
  circuitRule('NE2-084', (c) => onePole(c) && (breakerOf(c) === 15 || breakerOf(c) === 20), circuitUse),
  rule({ id: 'NE2-085', appliesTo: ['fixture'], when: cordShareApplies, test: cordShare }),
  rule({ id: 'NE2-086', appliesTo: CIRCUIT, when: fastenedApplies, test: fastenedShare }),
  circuitRule('NE2-087', (c) => breakerOf(c) === 30, thirtyAmp),
  circuitRule('NE2-088', (c) => breakerOf(c) === 40 || breakerOf(c) === 50, noLighting),
  rule({
    id: 'NE2-089',
    appliesTo: CIRCUIT,
    when: (o, ctx) => liveCircuitInWork(o, ctx) && outletCount(ctx.model, o as Circuit) >= 2,
    test: tableWire,
    // Wire against breaker (EZD-630 Settled "One result for one defect"): NE2-016 and NE2-071 lead; after NE2-089 come
    // NE3-002, 058 and 099.
    replaces: [{ ruleId: 'NE3-002', measure: 'wire_breaker' }, { ruleId: 'NE3-058' }, { ruleId: 'NE3-099' }],
  }),
  rule({
    id: 'NE2-090',
    appliesTo: CIRCUIT,
    when: (o, ctx) => {
      const t = ctx.project.dwelling_type;
      return (t === 'two_family' || t === 'townhouse') && firstOf('NE2-090', (x) => isCircuit(x) && isNew(x))(o, ctx);
    },
  }),
  rule({ id: 'NE2-091', appliesTo: ['fixture'], when: applianceApplies, test: applianceReceptacle }),
  spacingRule('NE2-092'),
  rule({
    id: 'NE2-093',
    appliesTo: ROOM,
    when: (o, ctx) => o.type === 'room' && live(o) && altered(ctx.model, o) && spacingRoom(ctx.model, o, ctx.edition) !== false,
    test: wallSpacingRule,
  }),
  spacingRule('NE2-094'),
  spacingRule('NE2-095'),
  spacingRule('NE2-096'),
  rule({ id: 'NE2-097', appliesTo: DEVICE, when: kitchenReceptacle, test: smallApplianceReceptacle }),
  rule({
    id: 'NE2-098',
    appliesTo: CIRCUIT,
    when: (o, ctx) => liveCircuitInWork(o, ctx) && smallApplianceCircuit(ctx.model, o),
    test: smallApplianceOnly,
  }),
  roomRule('NE2-099', isKitchen, counterCircuits),
  pieceRule('NE2-100', counterHasReceptacle),
  pieceRule('NE2-101', counterSpacingRule, (o, ctx) => pieceApplies(o, ctx) && pieceFacts(ctx.model, o as Piece).kind === 'wall'),
  pieceRule('NE2-102', behindRule('NE2-102')),
];

const RULES_TAIL: readonly CodeRule[] = [
  rule({ id: 'NE2-104', appliesTo: DEVICE, when: belowTopApplies, test: countertopReceptacle }),
  pieceRule('NE2-105', behindRule('NE2-105')),
  rule({ id: 'NE2-106', appliesTo: ['fixture'], when: basinApplies, test: basinReceptacle }),
  notChecked('NE2-107'),
  roomRule('NE2-108', (_m, r) => r.data.attributes.roomType === 'porch_lanai', porchReceptacle),
  roomRule('NE2-109', isLaundry, laundryReceptacle),
  roomRule('NE2-110', (_m, r) => r.data.attributes.roomType === 'garage', garageEquipment),
  roomRule('NE2-111', (_m, r) => r.data.attributes.roomType === 'garage', garageBays),
  notChecked('NE2-112'),
  notChecked('NE2-113'),
  roomRule('NE2-114', (_m, r) => r.data.attributes.roomType === 'hallway', hallwayReceptacle),
  roomRule('NE2-115', (_m, r) => r.data.attributes.roomType === 'foyer', foyerReceptacles),
  rule({
    id: 'NE2-116',
    appliesTo: ['hvac'],
    // EZD-656 (Q-0789; phase-57 "Widens to gas furnaces"): and each New gas furnace.
    when: (o) =>
      o.type === 'hvac' &&
      isNew(o) &&
      (o.data.attributes.kind === 'air_handler' ||
        o.data.attributes.kind === 'condenser' ||
        o.data.attributes.kind === 'gas_furnace'),
    test: hvacReceptacle,
  }),
];

const ISLAND_8 = pieceRule('NE2-103', islandCount, islandApplies);
const ISLAND_9 = rule({ id: 'NE2-103', appliesTo: PIECE, when: islandWithout, type: R });

const RULES_8: readonly CodeRule[] = [...RULES_COMMON.filter((r) => !NINTH_EDITION_ONLY.has(r.id)), ISLAND_8, ...RULES_TAIL];
const RULES_9: readonly CodeRule[] = [...RULES_COMMON, ISLAND_9, ...RULES_TAIL];

/** Every rule NE2-083 to NE2-116, as registered for the 9th Edition. */
export const NEC_100_230_3_RULES: readonly CodeRule[] = RULES_9;

/** The rules of one edition: the 8th leaves out NE2-083 and checks NE2-103 by area. */
export const necRules100230Part3 = (edition: string): readonly CodeRule[] => (edition === FBC9 ? RULES_9 : RULES_8);

/** The rule sets NE2-083 to NE2-116 for each edition given (all NEC). */
export function necRuleSets100230Part3(editions: readonly string[]): RuleSet[] {
  return editions.map((edition) => ({ code: 'NEC', edition, rules: necRules100230Part3(edition) }));
}
