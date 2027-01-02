// EZD-631 (phase-06 EZD-631; 09c Code check engine, Code rules catalog; R26 R34; AC-EZD-631-1..4; vault/build/
// assumptions/EZD-630.md Settled rows for EZD-630 to EZD-639; vault/build/assumptions/EZD-631.md Settled and Open
// rows): catalog rules NE2-048 to NE2-082 (vault/spec/code-rules.json), NEC 210.8(A)(4) to 210.22. 26 Automatic and 6
// Needs data rules, each with its test and the numbers of the catalog's check text, and 3 Reminders, each with the
// trigger that makes it appear. Pure.
//
// Sections per edition come from the catalog's section_now (8th Edition with the 2020 NEC) and section_next (9th
// Edition with the 2023 NEC) columns, and the link from its url column. The catalog itself is never imported at run
// time (CLAUDE.md rule 11): ./nec-100-230-2.test.ts compares this table with it. NE2-051's section_now is "none in
// 2020", so it is registered for the 9th Edition only (Settled "Edition sentinels for NEC").
//
// Reminder triggers (Settled "Reminder triggers for NEC"; once = on the first object in model order that meets it):
//   NE2-057: a New receptacle in a GFCI location (the exceptions are about which of those receptacles need none).
//   NE2-062 (panel Reminder): a New panel, or a panel with a New circuit on it.
//   NE2-081: a New 240 V receptacle in a kitchen or behind a range (a range receptacle).
// Not checked (registered, never run, listed in the closing line; app/src/lib/code-check/not-checked/
// nec-100-230-2.ts; Settled "Rules on things the model cannot draw"): NE2-048 and NE2-058 (crawl spaces), NE2-049
// (basements), NE2-053 (boathouses). NE2-059's sump pump part is not a drawn kind either; EZD-667 (Q-0791) turns on its
// microwave and wall oven parts.
import { fixtureOutline } from '../../../fixtures/fixtures';
import { pointInRing } from '../../../rooms/area';
import { generalCircuitAmps, voltageDrop } from '../../../rules/voltage-drop';
import type { ModelDocument, ModelObject, ObjectType, Point } from '../../../schema';
import type { CodeRule, RuleContext, RuleOutcome, RuleSet, RuleTrigger, RuleType } from '../../engine';
import { hostedFacts, type DeviceFacts } from '../../hosted-facts';
import { wallPieces } from '../nec-100-230-1/panel';
import {
  circuitOf,
  codeValue,
  deviceLocation,
  deviceRooms,
  outdoorsIn,
  gfciProtected,
  isBathroom,
  isDeviceOf,
  isFixtureOf,
  isKitchen,
  isLaundry,
  isNew,
  isReceptacle,
  devicePoint,
  isSwitch,
  live,
  numberOf,
  roomFixtures,
  roomsAt,
  sameId,
  sameLevel,
  textOf,
  tol,
  yesNo,
  type Circuit,
  type Device,
  type Room,
  DEDICATED_RECEPTACLE,
  FLOOR_RECEPTACLE,
  is240Receptacle,
  receptacleWithout,
} from '../nec-240-410-3/nec';
import { inGfciLocation } from '../nec-240-410-3/rules';

export const FBC8 = 'fbc8_nec2020';
export const FBC9 = 'fbc9_nec2023';

// ---------------------------------------------------------------------------------------------------------------
// The catalog's numbers (check text and notes of each rule, and the Settled rows that give the fixtures).

export const NEC_100_230_2_NUMBERS = {
  // NE2-050 (8th), 052, 054: 6 ft.
  gfciReachIn: 72,
  // NE2-060 (210.63): the service receptacle within 25 ft of the equipment.
  serviceReachIn: 300,
  // NE2-059 (9th): appliances rated 60 A or less. NE2-061: outlets on circuits of 50 A or less.
  applianceMaxAmps: 60,
  outdoorMaxAmps: 50,
  // NE2-063 to 066: 20 A circuits.
  requiredCircuitAmps: 20,
  // NE2-068: 15 and 20 A circuits; the 2023 NEC adds 10 A.
  afciAmps8: [15, 20] as readonly number[],
  afciAmps9: [10, 15, 20] as readonly number[],
  // NE2-070: standard multi-outlet ratings; the 2023 NEC adds 10 A.
  standardAmps8: [15, 20, 30, 40, 50] as readonly number[],
  standardAmps9: [10, 15, 20, 30, 40, 50] as readonly number[],
  // NE2-069 exception: an extension of not more than 6 ft.
  extensionFt: 6,
  // NE2-071 check text (14 AWG on 15 A, 12 AWG on 20 A, 10 AWG on 30 A) with NE2-016's 60 C note (8 AWG 40 A, 6 AWG
  // 55 A); the rest of Table 310.16 is not transcribed (Settled "Tables the catalog does not transcribe").
  ampacity: { '14': 15, '12': 20, '10': 30, '8': 40, '6': 55 } as Readonly<Record<string, number>>,
  // NE2-072: the 3 percent branch-circuit recommendation.
  voltageDropPercent: 3,
  // NE2-074: a range of 8.75 kW or more needs a 40 A circuit.
  rangeWatts: 8750,
  rangeCircuitAmps: 40,
  // NE2-077: lampholders on circuits over 20 A.
  lampholderAmps: 20,
  // NE2-079: Table 210.21(B)(2), the most cord-and-plug load on one receptacle by its rating.
  cordMaxAmps: { 15: 12, 20: 16, 30: 24 } as Readonly<Record<number, number>>,
  // NE2-080: Table 210.21(B)(3), the receptacle ratings each circuit rating takes.
  receptacleByCircuit: { 15: [15], 20: [15, 20], 30: [30], 40: [40, 50], 50: [50] } as Readonly<Record<number, readonly number[]>>,
  // Circuit voltage (EZD-610): 120 V on a 1-pole circuit, 240 V on a 2-pole one.
  volts1: 120,
  volts2: 240,
} as const;
const N = NEC_100_230_2_NUMBERS;

// A receptacle serves a countertop when its point lies within this of the piece's outline (EZD-636's reading of
// NE2-050, also used by EZD-630's NE2-011).
const COUNTERTOP_REACH_IN = 12;
// A receptacle is behind an appliance when its point lies within this of the appliance's outline (EZD-630 NE2-012).
const BEHIND_REACH_IN = 6;

// The names a cannot-check result gives: the inspector's own field labels (en.ts office.code_object.field.*,
// office.electrical.*), so the two read alike.
export const NEC_100_230_2_NEED = {
  location_class: 'Location',
  listed_hvac: 'Listed HVAC equipment',
  electric_point: 'Electric point',
  circuit: 'Circuit',
  room_type: 'Room type',
  vehicle_bays: 'Vehicle bays',
  circuit_extended: 'Existing circuit extended',
  extension_length: 'Extension length',
  wire: 'Wire',
  ampacity: 'Wire ampacity (Table 310.16)',
  receptacle_config: 'Single or duplex',
  receptacle_amps: 'Receptacle rating',
  nameplate_amps: 'Nameplate amperes',
} as const;
type NeedKey = keyof typeof NEC_100_230_2_NEED;
const missing = (key: NeedKey): RuleOutcome => ({ status: 'missing', need: NEC_100_230_2_NEED[key] });
const pass: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });

// ---------------------------------------------------------------------------------------------------------------
// The catalog's columns for the range.

type Meta = { type: RuleType; now: string; next: string; url: string | null };
const A: RuleType = 'automatic';
const D: RuleType = 'needs_data';
const R: RuleType = 'reminder';
const HOLT_GFCI = 'https://mikeholt.com/files/PDF/23_CC_210.8.pdf';
const ECM_CIRCUITS =
  'https://www.ecmweb.com/national-electrical-code/qa/article/20901729/code-qa-additional-branch-circuit-requirements-for-dwelling-units';
const HOLT_AFCI = 'https://www.mikeholt.com/files/PDF/23_CC_210.12.pdf';
const ECMAG_210 = 'https://www.ecmag.com/magazine/articles/article-detail/codes-standards-code-focus-article-210-branch-circuits';
const m = (type: RuleType, now: string, next: string, url: string | null = null): Meta => ({ type, now, next, url });

export const NEC_100_230_2_META: Readonly<Record<string, Meta>> = {
  'NE2-048': m(A, '210.8(A)(4)', '210.8(A)(4)', HOLT_GFCI),
  'NE2-049': m(A, '210.8(A)(5)', '210.8(A)(5)', HOLT_GFCI),
  'NE2-050': m(A, '210.8(A)(6)', '210.8(A)(6)', 'https://captaincode2023.leviton.com/node/303'),
  'NE2-051': m(A, 'none in 2020', '210.8(A)(7)', HOLT_GFCI),
  'NE2-052': m(A, '210.8(A)(7)', '210.8(A)(8)', HOLT_GFCI),
  'NE2-053': m(A, '210.8(A)(8)', '210.8(A)(9)', HOLT_GFCI),
  'NE2-054': m(A, '210.8(A)(9)', '210.8(A)(10)', HOLT_GFCI),
  'NE2-055': m(A, '210.8(A)(10)', '210.8(A)(11)', HOLT_GFCI),
  'NE2-056': m(D, '210.8(A)(11)', '210.8(A)(12)', HOLT_GFCI),
  'NE2-057': m(R, '210.8(A) exceptions to (3), (5), and (1)-(10)', '210.8(A) Exceptions', HOLT_GFCI),
  'NE2-058': m(A, '210.8(C)', '210.8(C)', HOLT_GFCI),
  'NE2-059': m(A, '210.8(D) with 422.5(A)', '210.8(D)', 'https://captaincode2023.leviton.com/node/308'),
  'NE2-060': m(A, '210.8(E)', '210.8(E)', HOLT_GFCI),
  'NE2-061': m(D, '210.8(F)', '210.8(F)', 'https://captaincode2023.leviton.com/node/309'),
  'NE2-062': m(R, '210.11(A),(B)', '210.11(A),(B)'),
  'NE2-063': m(A, '210.11(C)(1)', '210.11(C)(1)', ECM_CIRCUITS),
  'NE2-064': m(A, '210.11(C)(2)', '210.11(C)(2)', ECM_CIRCUITS),
  'NE2-065': m(A, '210.11(C)(3)', '210.11(C)(3)', ECM_CIRCUITS),
  'NE2-066': m(A, '210.11(C)(4)', '210.11(C)(4)', 'https://captaincode2023.leviton.com/node/310'),
  'NE2-067': m(D, '210.12(A)(1)-(6)', '210.12(A)', HOLT_AFCI),
  'NE2-068': m(A, '210.12(A)', '210.12(B)', HOLT_AFCI),
  'NE2-069': m(D, '210.12(D)', '210.12(E)', HOLT_AFCI),
  'NE2-070': m(A, '210.3', '210.18'),
  'NE2-071': m(A, '210.19(A)(1)', '210.19(A)'),
  'NE2-072': m(A, '210.19(A) Informational Note No. 3 / No. 4', '210.19 Informational Note'),
  'NE2-073': m(A, '210.19(A)(2)', '210.19(A)(2)'),
  'NE2-074': m(A, '210.19(A)(3)', '210.19(C)'),
  'NE2-075': m(A, '210.19(A)(4)', '210.19(D)'),
  'NE2-076': m(A, '210.20(A)', '210.20(A)'),
  'NE2-077': m(A, '210.21(A)', '210.21(A)'),
  'NE2-078': m(D, '210.21(B)(1)', '210.21(B)(1)', ECMAG_210),
  'NE2-079': m(D, '210.21(B)(2)', '210.21(B)(2)', ECMAG_210),
  'NE2-080': m(A, '210.21(B)(3)', '210.21(B)(3)', ECMAG_210),
  'NE2-081': m(R, '210.21(B)(4)', '210.21(B)(4)'),
  'NE2-082': m(A, '210.22', '210.22'),
};

/** Not in the 2020 NEC (section_now "none in 2020"): registered for the 9th Edition only. */
export const NINTH_EDITION_ONLY: ReadonlySet<string> = new Set(['NE2-051']);

/** Registered, never run: the model cannot draw their object (listed in the closing "not checked" line). */
export const NOT_CHECKED_IDS: readonly string[] = ['NE2-048', 'NE2-049', 'NE2-053', 'NE2-058'];

const sectionOf = (id: string, edition: string) => {
  const meta = NEC_100_230_2_META[id];
  return `${id} ${meta === undefined ? '' : edition === FBC9 ? meta.next : meta.now}`.trim();
};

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
// EZD-2243 (vault/build/assumptions/EZD-2243.md): the floor receptacle is a 125 V general-use receptacle, read as the
// duplex where the check text names floor receptacles (NE2-063 with NE2-097 "all wall, floor and countertop
// receptacles") and for its rating (NE2-079, 080). The dedicated receptacle an appliance creates serves that one
// appliance: out of the required-receptacle circuits of bathrooms and garages (NE2-065, 066, whose other outlets it
// stays), out of the small-appliance circuits (NE2-097's individual-circuit exception) and not the HVAC service
// receptacle (NE2-060). A 125 V one is a laundry receptacle (NE2-064, the washer receptacle).
// The duplex set of EZD-3120 (duplex and GFCI receptacle) with the floor receptacle.
const isDuplexOrFloor = isDeviceOf(new Set(['receptacle_duplex', 'receptacle_gfci', FLOOR_RECEPTACLE]));
const notDedicated = receptacleWithout(DEDICATED_RECEPTACLE);
const isLaundryReceptacle = (model: ModelDocument, d: Device) =>
  d.data.attributes.kind === DEDICATED_RECEPTACLE ? !is240Receptacle(model, d) : isDuplexOrFloor(d);
const isElectricPoint = (o: ModelObject): o is UtilityPoint => o.type === 'utility_point' && o.data.attributes.kind === 'electric';

const SINK_KINDS: ReadonlySet<string> = new Set(['sink', 'lavatory']);
const TUB_SHOWER_KINDS: ReadonlySet<string> = new Set(['tub', 'shower_prefab']);
// NE2-051: the permanent provisions for food or beverage preparation or cooking the model draws.
const PREP_KINDS: ReadonlySet<string> = new Set(['cooktop', 'range', 'refrigerator', 'dishwasher', 'disposal']);
// NE2-059: the appliances by edition (Settled "NE2-050 and NE2-059 by edition"); sump pumps are not a drawn kind.
// EZD-667 (Q-0791): the 2023 list's microwave oven and wall-mounted oven, at the 9th Edition only.
const GFCI_APPLIANCES_9: ReadonlySet<string> = new Set(['dishwasher', 'range', 'cooktop', 'dryer', 'microwave', 'wall_oven']);
const GFCI_APPLIANCES_8: ReadonlySet<string> = new Set(['dishwasher']);
// NE2-079: the appliances that plug into a receptacle behind them.
const CORD_APPLIANCES: ReadonlySet<string> = new Set(['refrigerator', 'dishwasher', 'disposal', 'washer', 'dryer', 'range', 'cooktop', 'hood']);
// NE2-068 room types (Settled "NE2-063 to 066 and 068 required circuits"): Kitchen, Living, Bedroom, Closet or
// storage, Hallway, Laundry. Bath and Garage are not; Other or no type cannot be told. EZD-670 (Q-0791; assumptions
// EZD-670 Settled "NE2-068 for Foyer"): and Sunroom (named) and Foyer (read as "hallways ... and similar").
const AFCI_TYPES: ReadonlySet<string> = new Set(['kitchen', 'living', 'bedroom', 'closet', 'hallway', 'laundry', 'sunroom', 'foyer']);

const hasGfci = (p: unknown) => p === 'gfci' || p === 'dual';
const hasAfci = (p: unknown) => p === 'afci' || p === 'dual';
const onCircuit = (o: { data: { attributes: { circuit?: string | null } } }, c: Circuit) => {
  const id = o.data.attributes.circuit;
  return id !== undefined && id !== null && sameId(id, c.id);
};

/** The live outlets on a circuit: its devices and the electric points (hardwired appliances) on it. */
function outletsOf(model: ModelDocument, c: Circuit): { devices: Device[]; points: UtilityPoint[] } {
  const devices: Device[] = [];
  const points: UtilityPoint[] = [];
  for (const o of model.objects) {
    if (!live(o)) continue;
    if (isDevice(o) && onCircuit(o, c)) devices.push(o);
    else if (isElectricPoint(o) && onCircuit(o, c)) points.push(o);
  }
  return { devices, points };
}
const outletCount = (model: ModelDocument, c: Circuit) => {
  const { devices, points } = outletsOf(model, c);
  return devices.length + points.length;
};
const receptaclesOn = (model: ModelDocument, c: Circuit) => outletsOf(model, c).devices.filter(isReceptacle);

/** A circuit in the work: New, or with a New outlet on it. */
function circuitInWork(model: ModelDocument, c: Circuit): boolean {
  if (isNew(c)) return true;
  const { devices, points } = outletsOf(model, c);
  return devices.some(isNew) || points.some(isNew);
}
const liveCircuitInWork = (o: ModelObject, ctx: RuleContext): o is Circuit =>
  isCircuit(o) && live(o) && circuitInWork(ctx.model, o);

const circuitById = (model: ModelDocument, id: string | null | undefined): Circuit | null =>
  id === undefined || id === null ? null : (model.objects.find((o): o is Circuit => isCircuit(o) && sameId(o.id, id)) ?? null);

/** The electric (or gas) utility point that serves an object (EZD-630 Settled "Which circuit an appliance is on"). */
const pointServing = (model: ModelDocument, o: ModelObject, kind: 'electric' | 'gas'): UtilityPoint | null =>
  model.objects.find(
    (u): u is UtilityPoint =>
      u.type === 'utility_point' &&
      live(u) &&
      u.data.attributes.kind === kind &&
      u.data.attributes.servesObjectId !== null &&
      sameId(u.data.attributes.servesObjectId, o.id),
  ) ?? null;

/** GFCI from an electric point: its own protection, or its circuit's (a GFCI breaker). */
const pointGfci = (model: ModelDocument, p: UtilityPoint) =>
  hasGfci(p.data.attributes.protection) || hasGfci(circuitById(model, p.data.attributes.circuit)?.data.attributes.protection);

/** A circuit's volts: 240 V on a 2-pole circuit, else 120 V (EZD-610). */
const voltsOf = (c: Circuit) => (c.data.attributes.poles === 2 ? N.volts2 : N.volts1);
/** A circuit's load in amperes: its load VA over its volts (Settled "NE2-074, 076, 082 loads"). */
const loadAmps = (c: Circuit) => c.data.attributes.load / voltsOf(c);
const round2 = (n: number) => Math.round(n * 100) / 100;

const receptacleAmpsTyped = (d: Device): number | null => {
  const v = textOf(codeValue(d, 'receptacle_amps'));
  const amps: Readonly<Record<string, number>> = { a15: 15, a20: 20, a30: 30, a50: 50 };
  return v === null ? null : (amps[v] ?? null);
};

const centroid = (pts: readonly Point[]): Point => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

function distanceTo(p: Point, outline: readonly Point[]): number {
  const q = closestOn(p, outline);
  return Math.hypot(q.x - p.x, q.y - p.y);
}

function closestOn(p: Point, outline: readonly Point[]): Point {
  if (pointInRing(p, outline)) return p;
  let best = outline[0] as Point;
  let bd = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i] as Point;
    const b = outline[(i + 1) % outline.length] as Point;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    const q = { x: a.x + t * dx, y: a.y + t * dy };
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bd) {
      bd = d;
      best = q;
    }
  }
  return best;
}

// Segment a-b crosses the inside of a convex outline over more than a hair (Cyrus-Beck), as EZD-630's NE2-043 path.
function crosses(a: Point, b: Point, poly: readonly Point[]): boolean {
  const c = centroid(poly);
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i] as Point;
    const q = poly[(i + 1) % poly.length] as Point;
    let n = { x: -(q.y - p.y), y: q.x - p.x };
    if (n.x * (c.x - p.x) + n.y * (c.y - p.y) < 0) n = { x: -n.x, y: -n.y };
    const fa = n.x * (a.x - p.x) + n.y * (a.y - p.y);
    const fb = n.x * (b.x - p.x) + n.y * (b.y - p.y);
    if (fa < 0 && fb < 0) return false;
    if (fa >= 0 && fb >= 0) continue;
    const t = fa / (fa - fb);
    if (fa < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 >= t1) return false;
  }
  return (t1 - t0) * Math.hypot(b.x - a.x, b.y - a.y) > 0.01;
}

/**
 * Settled "Distances within 6 ft" (NE2-050 at 8th, 052, 054): the shortest horizontal path from the receptacle to
 * the nearest of the outlines on its floor. The path crosses no wall but through a door opening, and at the 9th
 * Edition also a window opening; it goes straight, or by way of one such opening. Height is not counted.
 */
export function reach(model: ModelDocument, d: Device, edition: string, targets: readonly (readonly Point[])[]): number {
  if (targets.length === 0) return Infinity;
  const windowsOpen = edition === FBC9;
  const a = hostedFacts(model).device(d).point;
  // EZD-3013: a device with no place reaches nothing.
  if (a === null) return Infinity;
  const pieces: Point[][] = [];
  const vias: Point[] = [];
  for (const o of model.objects) {
    if (!live(o) || !sameLevel(o, d)) continue;
    if (o.type === 'wall') {
      // The receptacle's own wall (its point lies in it) does not block its cord.
      for (const p of wallPieces(o, model.objects, windowsOpen)) if (!pointInRing(a, p)) pieces.push(p);
    } else if (o.type === 'opening' && (o.data.attributes.kind === 'door' || (windowsOpen && o.data.attributes.kind === 'window'))) {
      vias.push(o.data.geometry.center);
    }
  }
  const clear = (p: Point, q: Point) => !pieces.some((piece) => crosses(p, q, piece));
  let best = Infinity;
  for (const t of targets) {
    const b = closestOn(a, t);
    if (clear(a, b)) best = Math.min(best, Math.hypot(b.x - a.x, b.y - a.y));
    for (const v of vias) {
      const legA = Math.hypot(v.x - a.x, v.y - a.y);
      if (legA >= best || !clear(a, v)) continue;
      const c = closestOn(v, t);
      if (clear(v, c)) best = Math.min(best, legA + Math.hypot(c.x - v.x, c.y - v.y));
    }
  }
  return best;
}

const outlinesOf = (model: ModelDocument, self: ModelObject, pick: (o: ModelObject) => boolean): Point[][] => {
  const out: Point[][] = [];
  for (const o of model.objects) {
    if (!live(o) || !sameLevel(o, self) || !pick(o)) continue;
    if (o.type === 'fixture') out.push(fixtureOutline(o.data));
    else if (o.type === 'tile_shower') out.push([...o.data.geometry.footprint]);
  }
  return out;
};
const sinkOutlines = (model: ModelDocument, d: Device) => outlinesOf(model, d, isFixtureOf(SINK_KINDS));
const tubShowerOutlines = (model: ModelDocument, d: Device) =>
  outlinesOf(model, d, (o) => isFixtureOf(TUB_SHOWER_KINDS)(o) || o.type === 'tile_shower');

// EZD-3115: a receptacle serves the countertop when the hosted facts put it on a counter run (its wall face, its
// offset inside the run, from the top to 20 in. above it as NE2-104 reads "on or above") or on a side of an island
// or peninsula run, or when its place is within reach of a piece.
const ABOVE_TOP_IN = 20;
const onCounterRun = (facts: DeviceFacts) => {
  const run = facts.counterRun;
  if (run === null) return false;
  const h = facts.height;
  return h === null || (h >= run.top - tol && h <= run.top + ABOVE_TOP_IN + tol);
};
const countertopsBeside = (model: ModelDocument, d: Device) => {
  const facts = hostedFacts(model).device(d);
  if (onCounterRun(facts) || facts.island !== null) return true;
  const p = facts.point;
  return (
    p !== null &&
    model.objects.some(
      (o) =>
        o.type === 'countertop_piece' &&
        live(o) &&
        sameLevel(o, d) &&
        distanceTo(p, o.data.geometry.outline) <= COUNTERTOP_REACH_IN + tol,
    )
  );
};

const behind = (model: ModelDocument, d: Device, kinds: ReadonlySet<string>): Fixture[] => {
  const p = devicePoint(model, d);
  if (p === null) return [];
  return model.objects.filter(
    (o): o is Fixture =>
      isFixtureOf(kinds)(o) &&
      live(o) &&
      sameLevel(o, d) &&
      distanceTo(p, fixtureOutline(o.data)) <= BEHIND_REACH_IN + tol,
  );
};

// NE2-051: a room that is not a kitchen but holds a sink and a permanent provision for food or beverage preparation
// or cooking: a countertop whose middle lies in it, or a cooking or food appliance (a wet bar, a butler pantry).
function prepArea(model: ModelDocument, room: Room): boolean {
  if (isKitchen(model, room)) return false;
  const fixtures = roomFixtures(model, room);
  if (!fixtures.some(isFixtureOf(new Set(['sink'])))) return false;
  if (fixtures.some(isFixtureOf(PREP_KINDS))) return true;
  return model.objects.some(
    (o) =>
      o.type === 'countertop_piece' &&
      live(o) &&
      sameLevel(o, room) &&
      pointInRing(centroid(o.data.geometry.outline), room.data.geometry.boundary),
  );
}

// NE2-060 (210.63): the service receptacle of an air handler or condenser is the receptacle on its floor nearest to
// it, within 25 ft (straight).
function servesHvac(model: ModelDocument, d: Device): Hvac | null {
  for (const h of model.objects) {
    if (h.type !== 'hvac' || !live(h) || !sameLevel(h, d)) continue;
    if (h.data.attributes.kind !== 'air_handler' && h.data.attributes.kind !== 'condenser') continue;
    const outline = fixtureOutline(h.data);
    let nearest: Device | null = null;
    let nd = Infinity;
    for (const o of model.objects) {
      if (!notDedicated(o) || !live(o) || !sameLevel(o, h)) continue;
      const p = devicePoint(model, o);
      if (p === null) continue;
      const dist = distanceTo(p, outline);
      if (dist < nd - tol) {
        nd = dist;
        nearest = o;
      }
    }
    if (nearest !== null && nd <= N.serviceReachIn + tol && sameId(nearest.id, d.id)) return h;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Rule building.

type Spec = {
  id: string;
  appliesTo: readonly ObjectType[];
  when?: CodeRule['when'];
  test?: CodeRule['test'];
  replaces?: CodeRule['replaces'];
  severity?: 'note';
};

const TRIGGER: RuleTrigger = 'new_work';

function rule(s: Spec): CodeRule {
  const meta = NEC_100_230_2_META[s.id];
  if (meta === undefined) throw new Error(`EZD-631: ${s.id} is not in the range`);
  const r: CodeRule = {
    id: s.id,
    code: 'NEC',
    type: meta.type,
    trigger: TRIGGER,
    sections: { [FBC8]: meta.now, [FBC9]: meta.next },
    url: meta.url,
    appliesTo: s.appliesTo,
  };
  if (s.when) r.when = s.when;
  if (s.test) r.test = s.test;
  if (s.replaces) r.replaces = s.replaces;
  if (s.severity) r.severity = s.severity;
  return r;
}

// Per-model memo of the first object that meets each once-only Reminder's trigger.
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

/** A Reminder shown once, on the first object `pred` picks. */
const once = (id: string, appliesTo: readonly ObjectType[], pred: (o: ModelObject, ctx: RuleContext) => boolean) =>
  rule({ id, appliesTo, when: firstOf(id, pred) });

/** A rule whose object the model does not draw: registered, never run, listed as not checked. */
const notChecked = (id: string) => rule({ id, appliesTo: [], test: () => pass });

// ---------------------------------------------------------------------------------------------------------------
// GFCI on receptacles (NE2-050 to 056, 060). One result for one defect (Settled "One result for one defect"): the
// GFCI group is listed under its first failing id in catalog order. EZD-630's NE2-003 and 043 to 047 come first and
// drop these by measure gfci; here each result names the later ids of this slot that also hold, and drops theirs.

const GFCI_MINE = ['NE2-050', 'NE2-051', 'NE2-052', 'NE2-054', 'NE2-055', 'NE2-056', 'NE2-059', 'NE2-060', 'NE2-061'];
const GFCI_LATER = ['NE4-011', 'NE4-094', 'NE4-099'];
function gfciReplaces(id: string): CodeRule['replaces'] {
  const mine = GFCI_MINE.slice(GFCI_MINE.indexOf(id) + 1).map((ruleId) => ({ ruleId, measure: 'gfci' }));
  // NE3-138 (EZD-636) fails with no measure.
  return [...mine, ...GFCI_LATER.map((ruleId) => ({ ruleId, measure: 'gfci' })), { ruleId: 'NE3-138' }];
}

type GfciReason = { id: string; holds: boolean | null };

/** The receptacle GFCI rules of this slot (catalog order), each true, false, or null when its value is not set. */
function receptacleGfci(model: ModelDocument, d: Device, edition: string): GfciReason[] {
  const rooms = deviceRooms(model, d);
  // EZD-670 (Settled "Ids that stay as built"): NE2-056 is for indoor rooms; a Porch or lanai room is outdoors.
  const indoors = !outdoorsIn(rooms);
  const kitchen = rooms.some((r) => isKitchen(model, r));
  const bathroom = rooms.some((r) => isBathroom(model, r));
  const sinkReach = () => reach(model, d, edition, sinkOutlines(model, d));
  const out: GfciReason[] = [];
  // NE2-050: at the 9th every kitchen receptacle; at the 8th those serving the countertop or within 6 ft of a sink.
  out.push({
    id: 'NE2-050',
    holds: kitchen && (edition === FBC9 || countertopsBeside(model, d) || sinkReach() <= N.gfciReachIn + tol),
  });
  if (edition === FBC9) out.push({ id: 'NE2-051', holds: rooms.some((r) => prepArea(model, r)) });
  out.push({ id: 'NE2-052', holds: sinkReach() <= N.gfciReachIn + tol });
  out.push({ id: 'NE2-054', holds: !bathroom && reach(model, d, edition, tubShowerOutlines(model, d)) <= N.gfciReachIn + tol });
  out.push({ id: 'NE2-055', holds: rooms.some((r) => isLaundry(model, r)) });
  // NE2-056 (Needs data): an indoor damp or wet location. Its value is asked only where a room could be one: a room
  // typed Other or not typed (a pool-equipment room, a mud room), unless the device or its room says.
  let damp: boolean | null = false;
  if (indoors) {
    const where = deviceLocation(model, d, true);
    if (where !== null) damp = where === 'damp' || where === 'wet';
    else damp = rooms.some((r) => r.data.attributes.roomType === null || r.data.attributes.roomType === 'other') ? null : false;
  }
  out.push({ id: 'NE2-056', holds: damp });
  out.push({ id: 'NE2-060', holds: servesHvac(model, d) !== null });
  return out;
}

const gfciReceptacleRule = (id: string, when: CodeRule['when'] = (o) => isReceptacle(o) && live(o)) =>
  rule({
    id,
    appliesTo: ['device'],
    when,
    test: (o, ctx) => {
      const d = o as Device;
      if (gfciProtected(ctx.model, d)) return pass;
      const reasons = receptacleGfci(ctx.model, d, ctx.edition);
      const i = reasons.findIndex((r) => r.id === id);
      const own = reasons[i];
      if (own === undefined || own.holds === false) return pass;
      if (own.holds === null) return missing('location_class');
      const later = reasons.slice(i + 1).filter((r) => r.holds === true).map((r) => sectionOf(r.id, ctx.edition));
      return fail(later.length > 0 ? { measure: 'gfci', also: later.join(', ') } : { measure: 'gfci' });
    },
    replaces: gfciReplaces(id),
  });

// NE2-059: the listed appliances' electric points need GFCI (Settled "NE2-050 and NE2-059 by edition"). An appliance
// served by a gas point and no electric point is not electric; with neither, its electric point is named.
function applianceGfci(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const point = pointServing(ctx.model, o, 'electric');
  if (point === null) return pointServing(ctx.model, o, 'gas') !== null ? pass : missing('electric_point');
  const amps = point.data.attributes.amps;
  if (ctx.edition === FBC9 && amps !== null && amps > N.applianceMaxAmps + tol) return pass;
  return pointGfci(ctx.model, point) ? pass : fail({ measure: 'gfci' });
}
const gfciAppliance = (o: ModelObject, ctx: RuleContext) => {
  if (o.type !== 'fixture' || !live(o)) return false;
  const kinds = ctx.edition === FBC9 ? GFCI_APPLIANCES_9 : GFCI_APPLIANCES_8;
  if (!kinds.has(o.data.attributes.kind)) return false;
  const point = pointServing(ctx.model, o, 'electric');
  return isNew(o) || (point !== null && isNew(point));
};

// NE2-061 (Needs data, listed HVAC equipment): an outdoor outlet on a circuit of 50 A or less needs GFCI. Outdoor
// receptacles are NE2-047's (EZD-630, first in the group); here the hardwired ones: an outdoor condenser (its electric
// point), unless listed HVAC equipment (Florida E3408.1), and an outdoor electric point serving anything else.
// EZD-670: a point in a Porch or lanai room is outdoors.
const outdoors = (model: ModelDocument, self: ModelObject, p: Point) => outdoorsIn(roomsAt(model, p, self));
// EZD-672 (Q-0791; Settled "NE2-061 needs value for a charger"): and a New Hard-wired EV charger outdoors, whose
// listed-HVAC value reads no, so it is asked nothing: on a circuit over 50 A it passes, else it needs GFCI (its own
// protection or its circuit's).
const isHardwiredCharger = (o: ModelObject): o is Device =>
  o.type === 'device' && o.data.attributes.kind === 'ev_charger' && o.data.attributes.connection === 'hardwired';
function outdoorOutlet(o: ModelObject, ctx: RuleContext): RuleOutcome {
  if (isHardwiredCharger(o)) {
    const c = circuitOf(ctx.model, o);
    if (c !== null && c.data.attributes.breaker > N.outdoorMaxAmps) return pass;
    return gfciProtected(ctx.model, o) ? pass : fail({ measure: 'gfci' });
  }
  let point: UtilityPoint | null;
  if (o.type === 'hvac') {
    const listed = yesNo(o, 'listed_hvac');
    if (listed === null) return missing('listed_hvac');
    if (listed) return pass;
    point = pointServing(ctx.model, o, 'electric');
    if (point === null) return missing('electric_point');
  } else {
    point = o as UtilityPoint;
  }
  const c = circuitById(ctx.model, point.data.attributes.circuit);
  if (c !== null && c.data.attributes.breaker > N.outdoorMaxAmps) return pass;
  return pointGfci(ctx.model, point) ? pass : fail({ measure: 'gfci' });
}
function outdoorOutletApplies(o: ModelObject, ctx: RuleContext): boolean {
  if (!live(o)) return false;
  if (isHardwiredCharger(o)) {
    const p = devicePoint(ctx.model, o);
    return isNew(o) && p !== null && outdoors(ctx.model, o, p);
  }
  if (o.type === 'hvac') {
    if (o.data.attributes.kind !== 'condenser' || !outdoors(ctx.model, o, o.data.geometry.center)) return false;
    const point = pointServing(ctx.model, o, 'electric');
    return isNew(o) || (point !== null && isNew(point));
  }
  if (!isElectricPoint(o) || !isNew(o) || !outdoors(ctx.model, o, o.data.geometry.point)) return false;
  const served = o.data.attributes.servesObjectId;
  const target = served === null ? undefined : ctx.model.objects.find((x) => sameId(x.id, served));
  return target?.type !== 'hvac';
}

// ---------------------------------------------------------------------------------------------------------------
// Required circuits (NE2-063 to 066; Settled "NE2-063 to 066 and 068 required circuits").

const inRoom = (model: ModelDocument, d: Device, room: Room) => deviceRooms(model, d).some((r) => sameId(r.id, room.id));
const pointInRoom = (model: ModelDocument, p: UtilityPoint, room: Room) =>
  roomsAt(model, p.data.geometry.point, p).some((r) => sameId(r.id, room.id));
const receptaclesIn = (model: ModelDocument, room: Room, pick: (d: Device) => boolean = isReceptacle) =>
  model.objects.filter((o): o is Device => isDevice(o) && live(o) && pick(o) && inRoom(model, o, room));
/** A room in the work for these rules: it holds a receptacle that is New or on a New circuit. */
const roomInWork = (model: ModelDocument, room: Room) =>
  receptaclesIn(model, room).some((d) => isNew(d) || (circuitOf(model, d) !== null && isNew(circuitOf(model, d) as Circuit)));

/** The circuits of the receptacles, or null when one has none. */
function circuitsOfAll(model: ModelDocument, list: readonly Device[]): Circuit[] | null {
  const out: Circuit[] = [];
  for (const d of list) {
    const c = circuitOf(model, d);
    if (c === null) return null;
    if (!out.some((x) => sameId(x.id, c.id))) out.push(c);
  }
  return out;
}
// A switch may be assigned to a circuit but is not an outlet, so the required-circuit rules (NE2-064 to 066) do not
// count it as another outlet on the circuit.
const outletsLessSwitches = (model: ModelDocument, c: Circuit) => {
  const { devices, points } = outletsOf(model, c);
  return { devices: devices.filter((d) => !isSwitch(d)), points };
};
const is20 = (c: Circuit) => c.data.attributes.breaker === N.requiredCircuitAmps && c.data.attributes.poles === 1;

// NE2-063: a Kitchen's receptacles on at least two 20 A circuits.
function smallAppliance(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const list = receptaclesIn(ctx.model, o as Room, isDuplexOrFloor);
  if (list.length === 0) return pass;
  const cs = circuitsOfAll(ctx.model, list);
  if (cs === null) return missing('circuit');
  const n = cs.filter(is20).length;
  return n >= 2 ? pass : fail({ measure: 'small_appliance', circuits: n });
}

// NE2-064: a 20 A circuit for the laundry receptacles with no outlet outside the laundry room and no light.
function laundryCircuit(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const room = o as Room;
  const list = receptaclesIn(ctx.model, room, (d) => isLaundryReceptacle(ctx.model, d));
  if (list.length === 0) return pass;
  const cs = circuitsOfAll(ctx.model, list);
  if (cs === null) return missing('circuit');
  const ok = cs.some((c) => {
    if (!is20(c)) return false;
    const { devices, points } = outletsLessSwitches(ctx.model, c);
    return devices.every((d) => isReceptacle(d) && inRoom(ctx.model, d, room)) && points.every((p) => pointInRoom(ctx.model, p, room));
  });
  return ok ? pass : fail({ measure: 'laundry_circuit' });
}

// NE2-065: each bathroom receptacle on a 20 A circuit that serves only bathroom receptacles (any baths), or only this
// bathroom's receptacles, lights and fans.
function bathCircuit(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const room = o as Room;
  const list = receptaclesIn(ctx.model, room, notDedicated);
  if (list.length === 0) return pass;
  const cs = circuitsOfAll(ctx.model, list);
  if (cs === null) return missing('circuit');
  const ok = (c: Circuit) => {
    if (!is20(c)) return false;
    const { devices, points } = outletsLessSwitches(ctx.model, c);
    if (points.length > 0) return false;
    const bathsOnly = devices.every((d) => notDedicated(d) && deviceRooms(ctx.model, d).some((r) => isBathroom(ctx.model, r)));
    const thisBath = devices.every((d) => (notDedicated(d) || isLight(d)) && inRoom(ctx.model, d, room));
    return bathsOnly || thisBath;
  };
  return cs.every(ok) ? pass : fail({ measure: 'bath_circuit' });
}

// NE2-066: a 20 A circuit for the garage receptacles with no other outlets but outdoor receptacles; at the 9th, in a
// garage of one vehicle bay, also the garage's other equipment.
function garageCircuit(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const room = o as Room;
  const list = receptaclesIn(ctx.model, room, notDedicated);
  if (list.length === 0) return pass;
  const cs = circuitsOfAll(ctx.model, list);
  if (cs === null) return missing('circuit');
  const outdoorReceptacle = (d: Device) => notDedicated(d) && outdoorsIn(deviceRooms(ctx.model, d));
  let singleBayWould = false;
  for (const c of cs.filter(is20)) {
    const { devices, points } = outletsLessSwitches(ctx.model, c);
    const strict = points.length === 0 && devices.every((d) => (notDedicated(d) && inRoom(ctx.model, d, room)) || outdoorReceptacle(d));
    if (strict) return pass;
    const relaxed =
      points.every((p) => pointInRoom(ctx.model, p, room)) &&
      devices.every((d) => inRoom(ctx.model, d, room) || outdoorReceptacle(d));
    if (relaxed) singleBayWould = true;
  }
  if (singleBayWould && ctx.edition === FBC9) {
    const bays = numberOf(codeValue(room, 'vehicle_bays'));
    if (bays === null) return missing('vehicle_bays');
    if (bays === 1) return pass;
  }
  return fail({ measure: 'garage_circuit' });
}

// ---------------------------------------------------------------------------------------------------------------
// AFCI (NE2-067 to 069). One result for one defect: NE2-067 first, then 068 and 069 (and NE3-139 on a receptacle).

/** NE2-068: true when the circuit needs AFCI, false when not, null when a room it serves has no type. */
function afciNeeded(model: ModelDocument, c: Circuit, edition: string): boolean | null {
  const amps = edition === FBC9 ? N.afciAmps9 : N.afciAmps8;
  if (c.data.attributes.poles !== 1 || !amps.includes(c.data.attributes.breaker)) return false;
  const { devices, points } = outletsOf(model, c);
  const rooms = [
    ...devices.flatMap((d) => deviceRooms(model, d)),
    ...points.flatMap((p) => roomsAt(model, p.data.geometry.point, p)),
  ];
  let unknown = false;
  for (const r of rooms) {
    const t = r.data.attributes.roomType;
    if ((t !== null && AFCI_TYPES.has(t)) || isKitchen(model, r) || isLaundry(model, r)) return true;
    if ((t === null || t === 'other') && !isBathroom(model, r)) unknown = true;
  }
  return unknown ? null : false;
}

/** AFCI protected: the circuit's breaker, or an outlet branch-circuit AFCI on it (Settled "GFCI and AFCI protection"). */
function circuitAfci(model: ModelDocument, c: Circuit): boolean {
  if (hasAfci(c.data.attributes.protection)) return true;
  const { devices, points } = outletsOf(model, c);
  return devices.some((d) => hasAfci(d.data.attributes.protection)) || points.some((p) => hasAfci(p.data.attributes.protection));
}

const AFCI_REPLACES = (from: 'NE2-067' | 'NE2-068'): CodeRule['replaces'] => [
  ...(from === 'NE2-067' ? [{ ruleId: 'NE2-068', measure: 'afci' }] : []),
  { ruleId: 'NE2-069', measure: 'afci' },
  { ruleId: 'NE3-139' },
];

// NE2-067 (Needs data: the circuit's protection, which reads none when empty): a circuit that needs AFCI has it.
const afciMeans = (o: ModelObject, ctx: RuleContext): RuleOutcome =>
  circuitAfci(ctx.model, o as Circuit) ? pass : fail({ measure: 'afci' });

// NE2-068: the rooms; a circuit serving a room with no type cannot be told.
function afciRooms(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const c = o as Circuit;
  const need = afciNeeded(ctx.model, c, ctx.edition);
  if (need === false) return pass;
  if (need === null) return missing('room_type');
  return circuitAfci(ctx.model, c) ? pass : fail({ measure: 'afci' });
}

// NE2-069: an Existing circuit in an AFCI room that is extended or modified needs AFCI, unless extended by not more
// than 6 ft with no outlet added.
function afciExtended(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const c = o as Circuit;
  if (circuitAfci(ctx.model, c)) return pass;
  const extended = yesNo(c, 'circuit_extended');
  const { devices, points } = outletsOf(ctx.model, c);
  const added = devices.some(isNew) || points.some(isNew);
  if (extended === null) return missing('circuit_extended');
  if (!extended) return pass;
  const length = numberOf(codeValue(c, 'extension_length'));
  if (length === null) return missing('extension_length');
  if (length <= N.extensionFt + tol && !added) return pass;
  return fail({ measure: 'afci', length });
}
const afciExtendedApplies = (o: ModelObject, ctx: RuleContext) => {
  if (!isCircuit(o) || !live(o) || o.data.status !== 'existing') return false;
  if (afciNeeded(ctx.model, o, ctx.edition) !== true) return false;
  const { devices, points } = outletsOf(ctx.model, o);
  return devices.some(isNew) || points.some(isNew) || yesNo(o, 'circuit_extended') !== null;
};

// ---------------------------------------------------------------------------------------------------------------
// Ratings, conductors and loads (NE2-070 to 082).

// NE2-070: a circuit with more than one outlet is rated 15, 20, 30, 40 or 50 A (and 10 A at the 9th).
function standardRating(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const c = o as Circuit;
  if (outletCount(ctx.model, c) <= 1) return pass;
  const ok = (ctx.edition === FBC9 ? N.standardAmps9 : N.standardAmps8).includes(c.data.attributes.breaker);
  return ok ? pass : fail({ breaker: c.data.attributes.breaker });
}

/** The wire's ampacity from the transcribed rows, or the need to name. */
function ampacityOf(c: Circuit): number | RuleOutcome {
  const wire = c.data.attributes.wire;
  if (wire === undefined) return missing('wire');
  if ((c.data.attributes.material ?? 'copper') !== 'copper') return missing('ampacity');
  return N.ampacity[wire] ?? missing('ampacity');
}

// NE2-071 and NE2-073: the wire's ampacity at least the breaker (14 AWG on 15 A, 12 AWG on 20 A, 10 AWG on 30 A).
function wireForBreaker(o: ModelObject): RuleOutcome {
  const c = o as Circuit;
  const amp = ampacityOf(c);
  if (typeof amp !== 'number') return amp;
  const breaker = c.data.attributes.breaker;
  return breaker <= amp + tol ? pass : fail({ measure: 'wire_breaker', wire: c.data.attributes.wire ?? '', breaker, ampacity: amp });
}

// NE2-072 (advisory, an information note; EZD-639 row "NE4-135 voltage drop"): the 09b drop over 3 percent. A circuit
// named as a subpanel's Fed from circuit is NE2-128's (a feeder).
function feedsPanel(model: ModelDocument, c: Circuit): boolean {
  const name = c.data.attributes.name.trim().toLowerCase();
  return model.objects.some((p) => {
    if (p.type !== 'panel' || !live(p)) return false;
    const typed = textOf(codeValue(p, 'fed_from_circuit'))?.trim().toLowerCase();
    if (typed === undefined) return false;
    if (name !== '' && typed === name) return true;
    const parent = p.data.attributes.parentPanel;
    return /^\d+$/.test(typed) && Number(typed) === c.data.attributes.space && parent !== null && sameId(parent, c.data.attributes.panel);
  });
}
function voltageDropNote(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const c = o as Circuit;
  const wire = c.data.attributes.wire;
  if (wire === undefined) return missing('wire');
  const run = c.data.attributes.runLength as number;
  // EZD-610: a dedicated circuit uses its appliance's electric point amps and volts; else 80% of the breaker.
  const served = c.data.attributes.dedicated ? outletsOf(ctx.model, c).points.find((p) => p.data.attributes.amps !== null) : undefined;
  const amps = served?.data.attributes.amps ?? generalCircuitAmps(c.data.attributes.breaker);
  const volts = served?.data.attributes.volts ?? voltsOf(c);
  const { percent } = voltageDrop({ wire, material: c.data.attributes.material ?? 'copper', amps, runFt: run, volts });
  return percent > N.voltageDropPercent ? fail({ measure: 'voltage_drop', percent: Math.round(percent * 10) / 10 }) : pass;
}

// NE2-074 (Settled "NE2-074, 076, 082 loads"): a range of 8.75 kW or more (its electric point's volts times amps) on
// a circuit under 40 A.
function rangeCircuit(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const point = pointServing(ctx.model, o, 'electric');
  if (point === null) return pointServing(ctx.model, o, 'gas') !== null ? pass : missing('electric_point');
  const watts = (point.data.attributes.volts ?? 0) * (point.data.attributes.amps ?? 0);
  if (watts < N.rangeWatts - tol) return pass;
  const c = circuitById(ctx.model, point.data.attributes.circuit);
  if (c === null) return missing('circuit');
  return c.data.attributes.breaker >= N.rangeCircuitAmps ? pass : fail({ watts: round2(watts), breaker: c.data.attributes.breaker });
}

// NE2-075: at least 14 AWG copper (the smallest size the model offers) sized for the load: the load's amperes at most
// the wire's ampacity.
function wireForLoad(o: ModelObject): RuleOutcome {
  const c = o as Circuit;
  const amp = ampacityOf(c);
  if (typeof amp !== 'number') return amp;
  const load = loadAmps(c);
  return load <= amp + tol ? pass : fail({ measure: 'wire_load', load: round2(load), ampacity: amp });
}

// NE2-076 and NE2-082: the load's amperes at most the breaker.
function breakerForLoad(o: ModelObject): RuleOutcome {
  const c = o as Circuit;
  const load = loadAmps(c);
  return load <= c.data.attributes.breaker + tol ? pass : fail({ measure: 'breaker_load', load: round2(load), breaker: c.data.attributes.breaker });
}

// NE2-077: a light on a circuit over 20 A.
function lampholder(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const c = circuitOf(ctx.model, o as Device);
  if (c === null) return pass;
  return c.data.attributes.breaker > N.lampholderAmps ? fail({ breaker: c.data.attributes.breaker }) : pass;
}
const lightApplies = (o: ModelObject, ctx: RuleContext) => {
  if (!isLight(o) || !live(o)) return false;
  const c = circuitOf(ctx.model, o);
  return c !== null && (isNew(o) || isNew(c));
};

// NE2-078: a single receptacle on an individual (dedicated) circuit rated at least the circuit. One result with
// NE2-080 and EZD-636's NE3-132 (grouping row: receptacle rating, NE2-078 first).
function singleReceptacle(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const c = circuitOf(ctx.model, d) as Circuit;
  const config = textOf(codeValue(d, 'receptacle_config'));
  if (config === null) return missing('receptacle_config');
  if (config !== 'single') return pass;
  const amps = receptacleAmpsTyped(d);
  if (amps === null) return missing('receptacle_amps');
  const breaker = c.data.attributes.breaker;
  return amps >= breaker ? pass : fail({ measure: 'receptacle_rating', receptacle: amps, breaker });
}
const onDedicated = (o: ModelObject, ctx: RuleContext) => {
  if (!isReceptacle(o) || !isNew(o)) return false;
  const c = circuitOf(ctx.model, o);
  return c !== null && c.data.attributes.dedicated;
};
const onMultiReceptacle = (o: ModelObject, ctx: RuleContext) => {
  if (!isReceptacle(o) || !isNew(o)) return false;
  const c = circuitOf(ctx.model, o);
  return c !== null && receptaclesOn(ctx.model, c).length >= 2;
};

// A receptacle's rating: typed; else a duplex reads as 15 A (the common device; a typed 20 A changes it), and a 240 V
// receptacle names the value.
const ratingOf = (d: Device): number | null => receptacleAmpsTyped(d) ?? (isDuplexOrFloor(d) ? 15 : null);

// NE2-079 (Needs data, nameplate amperes; Settled "Nameplate values"): the appliance plugged in behind a receptacle on
// a multi-receptacle circuit draws at most 12 A on a 15 A receptacle, 16 A on 20 A, 24 A on 30 A.
function cordLoad(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const appliances = behind(ctx.model, d, CORD_APPLIANCES);
  let amps: number | null = null;
  for (const f of appliances) {
    const a = pointServing(ctx.model, f, 'electric')?.data.attributes.amps ?? numberOf(codeValue(f, 'nameplate_amps'));
    if (a === null || a === undefined) return missing('nameplate_amps');
    amps = Math.max(amps ?? 0, a);
  }
  if (amps === null) return pass;
  const rating = ratingOf(d);
  if (rating === null) return missing('receptacle_amps');
  const max = N.cordMaxAmps[rating];
  if (max === undefined) return pass;
  return amps <= max + tol ? pass : fail({ appliance: amps, max });
}

// NE2-080: on a circuit with two or more receptacles, the receptacle's rating fits the circuit's (Table 210.21(B)(3)).
function receptacleForCircuit(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const c = circuitOf(ctx.model, d) as Circuit;
  const allowed = N.receptacleByCircuit[c.data.attributes.breaker];
  if (allowed === undefined) return pass;
  const rating = ratingOf(d);
  if (rating === null) return missing('receptacle_amps');
  return allowed.includes(rating) ? pass : fail({ measure: 'receptacle_rating', receptacle: rating, breaker: c.data.attributes.breaker });
}

// ---------------------------------------------------------------------------------------------------------------
// Reminder triggers.

const isPanel = (o: ModelObject) => o.type === 'panel';
const panelInWork = (o: ModelObject, ctx: RuleContext) =>
  isPanel(o) &&
  (isNew(o) || ctx.model.objects.some((c) => isCircuit(c) && live(c) && isNew(c) && sameId(c.data.attributes.panel, o.id)));
const newGfciReceptacle = (o: ModelObject, ctx: RuleContext) => isReceptacle(o) && isNew(o) && inGfciLocation(ctx.model, o, ctx.edition);
const rangeReceptacle = (o: ModelObject, ctx: RuleContext) =>
  isReceptacle(o) &&
  is240Receptacle(ctx.model, o) &&
  isNew(o) &&
  (deviceRooms(ctx.model, o).some((r) => isKitchen(ctx.model, r)) || behind(ctx.model, o, new Set(['range'])).length > 0);

// ---------------------------------------------------------------------------------------------------------------
// The rules, in catalog order.

const DEVICE: readonly ObjectType[] = ['device'];
const CIRCUIT: readonly ObjectType[] = ['circuit'];
const ROOM: readonly ObjectType[] = ['room'];
const roomRule = (id: string, cls: (model: ModelDocument, r: Room) => boolean, test: CodeRule['test']) =>
  rule({
    id,
    appliesTo: ROOM,
    when: (o, ctx) => o.type === 'room' && live(o) && cls(ctx.model, o) && roomInWork(ctx.model, o),
    test,
  });
const circuitRule = (id: string, test: CodeRule['test'], extra?: Partial<Spec>) =>
  rule({ id, appliesTo: CIRCUIT, when: liveCircuitInWork, test, ...extra });

const RULES_ALL: readonly CodeRule[] = [
  notChecked('NE2-048'),
  notChecked('NE2-049'),
  gfciReceptacleRule('NE2-050'),
  gfciReceptacleRule('NE2-051'),
  gfciReceptacleRule('NE2-052'),
  notChecked('NE2-053'),
  gfciReceptacleRule('NE2-054'),
  gfciReceptacleRule('NE2-055'),
  gfciReceptacleRule('NE2-056', (o) => isReceptacle(o) && isNew(o)),
  once('NE2-057', DEVICE, newGfciReceptacle),
  notChecked('NE2-058'),
  rule({ id: 'NE2-059', appliesTo: ['fixture'], when: gfciAppliance, test: applianceGfci, replaces: gfciReplaces('NE2-059') }),
  gfciReceptacleRule('NE2-060', (o, ctx) => {
    if (!isReceptacle(o) || !live(o)) return false;
    const h = servesHvac(ctx.model, o);
    return h !== null && (isNew(o) || isNew(h));
  }),
  rule({ id: 'NE2-061', appliesTo: ['hvac', 'utility_point', 'device'], when: outdoorOutletApplies, test: outdoorOutlet, replaces: gfciReplaces('NE2-061') }),
  once('NE2-062', ['panel'], panelInWork),
  roomRule('NE2-063', isKitchen, smallAppliance),
  roomRule('NE2-064', isLaundry, laundryCircuit),
  roomRule('NE2-065', isBathroom, bathCircuit),
  roomRule('NE2-066', (_m, r) => r.data.attributes.roomType === 'garage', garageCircuit),
  rule({
    id: 'NE2-067',
    appliesTo: CIRCUIT,
    when: (o, ctx) => liveCircuitInWork(o, ctx) && afciNeeded(ctx.model, o, ctx.edition) === true,
    test: afciMeans,
    replaces: AFCI_REPLACES('NE2-067'),
  }),
  circuitRule('NE2-068', afciRooms, { replaces: AFCI_REPLACES('NE2-068') }),
  rule({ id: 'NE2-069', appliesTo: CIRCUIT, when: afciExtendedApplies, test: afciExtended }),
  circuitRule('NE2-070', standardRating),
  circuitRule('NE2-071', wireForBreaker, {
    // Wire against breaker (Settled "One result for one defect"): EZD-630's NE2-016 leads; after it NE2-071.
    replaces: [
      { ruleId: 'NE2-073', measure: 'wire_breaker' },
      { ruleId: 'NE2-089', measure: 'wire_breaker' },
      { ruleId: 'NE3-002', measure: 'wire_breaker' },
      { ruleId: 'NE3-058' },
      { ruleId: 'NE3-099' },
    ],
  }),
  rule({
    id: 'NE2-072',
    appliesTo: CIRCUIT,
    when: (o, ctx) => isCircuit(o) && live(o) && numberOf(o.data.attributes.runLength) !== null && !feedsPanel(ctx.model, o),
    test: voltageDropNote,
    replaces: [{ ruleId: 'NE4-135', measure: 'voltage_drop' }],
    severity: 'note',
  }),
  rule({
    id: 'NE2-073',
    appliesTo: CIRCUIT,
    when: (o, ctx) => liveCircuitInWork(o, ctx) && receptaclesOn(ctx.model, o).length >= 2,
    test: wireForBreaker,
  }),
  rule({
    id: 'NE2-074',
    appliesTo: ['fixture'],
    when: (o, ctx) => {
      if (!isFixtureOf(new Set(['range']))(o) || !live(o)) return false;
      const p = pointServing(ctx.model, o, 'electric');
      return isNew(o) || (p !== null && isNew(p));
    },
    test: rangeCircuit,
  }),
  circuitRule('NE2-075', wireForLoad),
  circuitRule('NE2-076', breakerForLoad, { replaces: [{ ruleId: 'NE2-082', measure: 'breaker_load' }] }),
  rule({ id: 'NE2-077', appliesTo: DEVICE, when: lightApplies, test: lampholder }),
  rule({
    id: 'NE2-078',
    appliesTo: DEVICE,
    when: onDedicated,
    test: singleReceptacle,
    replaces: [{ ruleId: 'NE2-080', measure: 'receptacle_rating' }, { ruleId: 'NE3-132' }],
  }),
  rule({
    id: 'NE2-079',
    appliesTo: DEVICE,
    when: (o, ctx) => onMultiReceptacle(o, ctx) && behind(ctx.model, o as Device, CORD_APPLIANCES).length > 0,
    test: cordLoad,
  }),
  rule({ id: 'NE2-080', appliesTo: DEVICE, when: onMultiReceptacle, test: receptacleForCircuit, replaces: [{ ruleId: 'NE3-132' }] }),
  once('NE2-081', DEVICE, rangeReceptacle),
  rule({
    id: 'NE2-082',
    appliesTo: CIRCUIT,
    when: (o, ctx) => liveCircuitInWork(o, ctx) && (o as Circuit).data.attributes.dedicated,
    test: breakerForLoad,
  }),
];

/** Every rule NE2-048 to NE2-082, as registered for the 9th Edition. */
export const NEC_100_230_2_RULES: readonly CodeRule[] = RULES_ALL;

/** The rules of one edition: the 8th leaves out the 9th-Edition-only ids. */
export const necRules100230Part2 = (edition: string): readonly CodeRule[] =>
  edition === FBC9 ? RULES_ALL : RULES_ALL.filter((r) => !NINTH_EDITION_ONLY.has(r.id));

/** The rule sets NE2-048 to NE2-082 for each edition given (all NEC). */
export function necRuleSets100230Part2(editions: readonly string[]): RuleSet[] {
  return editions.map((edition) => ({ code: 'NEC', edition, rules: necRules100230Part2(edition) }));
}
