// EZD-638 (phase-06 EZD-638; 09c Code check engine, Code rules catalog; R26 R34; AC-EZD-638-1..4; vault/build/
// assumptions/EZD-630.md Settled rows for EZD-630 to EZD-639; assumptions/EZD-638.md Settled and Open rows): catalog
// rules NE4-007 to NE4-062 (vault/spec/code-rules.json): NEC Art. 220 load-calc reminders, Art. 422 appliances, 424
// fixed electric space heating, 430 motors and 440.4(B) / 440.8 air conditioning. 11 Automatic and 19 Needs data rules,
// each with its test and the numbers of the catalog's check text and notes, and 26 Reminders, each with the trigger
// that makes it appear. Pure.
//
// Sections per edition come from the catalog's section_now (8th Edition with the 2020 NEC) and section_next (9th
// Edition with the 2023 NEC) columns, and the link from its url column. The catalog itself is never imported at run
// time (CLAUDE.md rule 11): ./nec-422-820-1.test.ts compares this table with it. NE4-030, NE4-055 and NE4-062 are new
// in the 2023 NEC, so they are registered for the 9th Edition only (Settled "Edition sentinels for NEC").
//
// Which circuit an appliance or HVAC unit is on: the circuit of the electric utility point that serves it (Settled
// "Which circuit an appliance or HVAC unit is on"); none gives cannot-check "Electric point". Its nameplate current:
// the point's amps, else the typed Nameplate amperes, else Nameplate watts over volts; none gives cannot-check
// "Nameplate amps" (Settled "Nameplate values for the Needs data rules").
//
// Reminder triggers (Settled "Reminder triggers for NEC"; each appears once, on the first object in model order that
// meets it; the list is also an Open row of assumptions/EZD-638.md):
//   NE4-007, 009, 060 (load calculation): a panel with a New load in its load calc, a New panel, or a load calc whose
//     case is Service upgrade. NE4-008: a panel whose load calc holds a New EV charger load, or (EZD-672, Q-0791) a
//     New EV charger drawn.
//   NE4-010: a New motor or refrigeration appliance (disposal, dishwasher, washer, dryer, refrigerator, hood) or a New
//     air handler or condenser. NE4-013: a New appliance. NE4-017: a New range or cooktop. NE4-019: a New water
//     heater. NE4-023: a New dishwasher, disposal, hood or water heater. NE4-027: a New cooktop or wall oven (EZD-667).
//   NE4-031 to 034: a New ceiling fan. NE4-035, 041, 042: a New appliance, air handler or condenser. NE4-036: a New
//     exhaust fan. NE4-040: a New range. NE4-050: a New air handler. NE4-058, 059: a New disposal that is not
//     cord-connected (a hard-wired motor).
// Not checked (registered, never run, listed in the closing line; app/src/lib/code-check/not-checked/
// nec-422-820-1.ts; Settled "Rules on things the model cannot draw"): NE4-022 (central vacuum), 026 (trash
// compactor), 044 to 047 and 049 (fixed electric space heaters), 051 to 056 (heating cables and mats), 057 (hard-wired
// motors other than appliances; needs-fields.ts NOT_DRAWN).
import { fixtureOutline } from '../../../fixtures/fixtures';
import type { ModelDocument, ModelObject, ObjectType, Point } from '../../../schema';
import type { CodeRule, RuleContext, RuleOutcome, RuleSet, RuleTrigger, RuleType } from '../../engine';
import { NEC_100_230_1_NUMBERS } from '../nec-100-230-1/rules';
import { panelFrame } from '../nec-100-230-1/panel';
import { disconnectInSight } from '../nec-422-820-2/disconnect';
import {
  alongOutline,
  codeValue,
  distanceToOutline,
  isFixtureOf,
  devicePoint,
  isNew,
  isReceptacle,
  live,
  nearest,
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
} from '../nec-240-410-3/nec';

export const FBC8 = 'fbc8_nec2020';
export const FBC9 = 'fbc9_nec2023';

// ---------------------------------------------------------------------------------------------------------------
// The catalog's numbers (check text and notes of each rule).

export const NEC_422_820_1_NUMBERS = {
  // NE4-015 (210.23): a cord-and-plug appliance not fastened in place at most 80 percent of a 15 or 20 A circuit with
  // other loads; fastened-in-place equipment at most 50 percent when the circuit also supplies lighting or receptacles.
  sharedCordPct: 0.8,
  sharedFastenedPct: 0.5,
  sharedCircuitAmps: [15, 20] as readonly number[],
  // NE4-018 (422.11(E)): 20 A at most for an appliance of 13.3 A or less; 150 percent of rated current above that,
  // with the next standard size up allowed.
  smallApplianceAmps: 13.3,
  smallApplianceBreaker: 20,
  largeAppliancePct: 1.5,
  // NE3-003 (240.6(A)): the standard breaker sizes; the 2023 NEC adds 10 A.
  standardBreakers: [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200, 225, 250, 300, 350, 400] as readonly number[],
  standardBreakers2023Extra: 10,
  // NE4-021 (422.13): a storage water heater is a continuous load, 125 percent of its nameplate current.
  continuousPct: 1.25,
  // NE4-024 (422.16(B)(1)): a disposer cord is 36 in. at most.
  disposerCordMaxIn: 36,
  // NE4-030 and NE4-062: the tub and shower zone, 3 ft horizontally (Settled "Tub and shower zone").
  tubZoneIn: 36,
  // NE4-037, 038, 048 (110.25): within sight is visible and not more than 50 ft.
  inSightIn: 600,
  // NE4-061 (334.80): NM cable at its 60 C ampacity (NE2-016's pairs).
  ampacity60: NEC_100_230_1_NUMBERS.ampacity60,
} as const;
const N = NEC_422_820_1_NUMBERS;

// A wall receptacle behind an appliance has its point in the wall, at most this far behind the appliance's back
// (nec-240-410-3/nec.ts WALL_DEVICE_REACH_IN): it counts as in the appliance's bay (assumptions/EZD-638.md).
const BAY_BACK_REACH_IN = 3;

// The names a cannot-check result gives: the inspector's own field labels (en.ts office.code_object.field.*,
// office.device.blade_span) and the texts of the Settled rows ("Nameplate amps", "Electric point").
export const NEC_422_820_1_NEED = {
  electric_point: 'Electric point',
  circuit: 'Circuit',
  nameplate: 'Nameplate amps',
  max_breaker: 'Nameplate maximum breaker',
  gfci_location: 'GFCI device location',
  cord_connected: 'Cord-connected',
  fan_rated_box: 'Fan-rated box',
  blade_span: 'Blade span',
  disconnect_method: 'Disconnect method',
  panel_position: 'Panel position',
  accessible: 'Receptacle is accessible',
  mca: 'Minimum circuit ampacity (MCA)',
  mocp: 'Maximum overcurrent protection (MOCP)',
  wire: 'Wire',
  ampacity: 'Wire ampacity (Table 310.16)',
} as const;
type NeedKey = keyof typeof NEC_422_820_1_NEED;
const missing = (key: NeedKey): RuleOutcome => ({ status: 'missing', need: NEC_422_820_1_NEED[key] });
const pass: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });

// ---------------------------------------------------------------------------------------------------------------
// The catalog's columns for the range.

type Meta = { type: RuleType; now: string; next: string; url: string | null };
const A: RuleType = 'automatic';
const D: RuleType = 'needs_data';
const R: RuleType = 'reminder';
const ECM_APPL = 'https://ecmweb.com/national-electrical-code/code-basics/article/20903437/understanding-requirements-for-appliances';
const ECM_DISC = 'https://ecmweb.com/national-electrical-code/qa/article/21123327/code-qa-appliance-disconnecting-means';
const ECM_424 = 'https://www.ecmweb.com/national-electrical-code/article/20900735/article-424-fixed-electric-space-heating-equipment';
const EXAM_430 =
  'https://open-exam-prep.com/study-guides/id-electrician/motors-motor-circuits-controllers/motor-disconnects-controllers-multimotor-feeders';
const LEV_2023_319 = 'https://captaincode2023.leviton.com/node/319';
const LEV_2020_262 = 'https://captaincode2020.leviton.com/node/262';
const m = (type: RuleType, now: string, url: string | null = null, next = now): Meta => ({ type, now, next, url });

export const NEC_422_820_1_META: Readonly<Record<string, Meta>> = {
  'NE4-007': m(R, '220.42, Table 220.42', 'https://open-exam-prep.com/study-guides/ak-electrician/ch08/ch08-sec03', '220.45, Table 220.45'),
  'NE4-008': m(R, '220.57', LEV_2023_319),
  'NE4-009': m(R, '220.53', LEV_2023_319),
  'NE4-010': m(R, '422.3', ECM_APPL),
  'NE4-011': m(A, '422.5(A)', 'https://captaincode2020.leviton.com/node/261'),
  'NE4-012': m(D, '422.5(B)', ECM_APPL),
  'NE4-013': m(R, '422.6', ECM_APPL),
  'NE4-014': m(D, '422.10(A)', ECM_APPL),
  'NE4-015': m(D, '422.10(B)', ECM_APPL),
  'NE4-016': m(D, '422.11(A)', ECM_APPL),
  'NE4-017': m(R, '422.11(B)'),
  'NE4-018': m(D, '422.11(E)', ECM_APPL),
  'NE4-019': m(R, '422.11(F)'),
  'NE4-020': m(A, '422.12', ECM_APPL),
  'NE4-021': m(D, '422.13', ECM_APPL),
  'NE4-022': m(D, '422.15', ECM_APPL),
  'NE4-023': m(R, '422.16(A)', 'https://www.engproducts.com/product-resources/nec-references/power-appliance-cords-nec-code'),
  'NE4-024': m(D, '422.16(B)(1)', ECM_APPL),
  'NE4-025': m(A, '422.16(B)(2)', LEV_2020_262),
  'NE4-026': m(D, '422.16(B)(2)', LEV_2020_262),
  'NE4-027': m(R, '422.16(B)(3)', ECM_APPL),
  'NE4-028': m(A, '422.16(B)(4)', 'https://captaincode2020.leviton.com/node/263'),
  'NE4-029': m(
    D,
    '422.18',
    'https://expertce.com/courses/electricians-guide-for-nec-2023/lessons/how-are-2023-nec-rules-for-ceiling-fan-installation-in-bathrooms-different/',
    '422.18(A)',
  ),
  'NE4-030': m(A, '422.18(B)', 'https://captaincode2023.leviton.com/node/344'),
  'NE4-031': m(R, '422.19'),
  'NE4-032': m(R, '422.20'),
  'NE4-033': m(R, '422.21'),
  'NE4-034': m(R, '422.22'),
  'NE4-035': m(R, '422.30', ECM_DISC),
  'NE4-036': m(R, '422.31(A)', ECM_DISC),
  'NE4-037': m(D, '422.31(B)', ECM_DISC),
  'NE4-038': m(D, '422.31(C)', ECM_DISC),
  'NE4-039': m(D, '422.33(A)', ECM_DISC),
  'NE4-040': m(R, '422.33(B)', ECM_DISC),
  'NE4-041': m(R, '422.34'),
  'NE4-042': m(R, '422.35'),
  'NE4-043': m(D, '422.60, 422.62'),
  'NE4-044': m(A, '424.4(A)', ECM_424),
  'NE4-045': m(D, '424.4(B)', ECM_424),
  'NE4-046': m(A, '424.9'),
  'NE4-047': m(D, '424.12(B)', ECM_424, '424.12(B), 110.3(B)'),
  'NE4-048': m(
    D,
    '424.19',
    'https://www.ecmweb.com/national-electrical-code/qa/article/21133120/code-qa-disconnect-rules-for-fixed-electric-space-heating-equipment',
  ),
  'NE4-049': m(R, '424.20', ECM_424),
  'NE4-050': m(R, '424.22(B)', ECM_424),
  'NE4-051': m(R, '424.38, 424.39'),
  'NE4-052': m(A, '424.44(E)', 'https://www.ecmweb.com/national-electrical-code/qa/article/21213948/code-qa-protection-of-electric-heating-cables'),
  'NE4-053': m(A, '424.45(E)'),
  'NE4-054': m(R, '424.47'),
  'NE4-055': m(R, '424.48', 'https://captaincode2023.leviton.com/node/345'),
  'NE4-056': m(A, '424.99(B)(5)'),
  'NE4-057': m(D, '430.102(B)', EXAM_430),
  'NE4-058': m(R, '430.109, 430.110', EXAM_430),
  'NE4-059': m(R, '430.22', EXAM_430),
  'NE4-060': m(R, '430.24', EXAM_430),
  'NE4-061': m(
    D,
    '440.4(B)',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21139531/a-c-and-refrigeration-equipment',
    '440.4(B), 110.3(B)',
  ),
  'NE4-062': m(A, '440.8', 'https://www.ecmweb.com/national-electrical-code/code-basics/article/55252750/nec-requirements-for-ac-and-refrigeration-equipment'),
};

/** New in the 2023 NEC / 9th Edition: registered for the 9th Edition only. */
export const NINTH_EDITION_ONLY: ReadonlySet<string> = new Set(['NE4-030', 'NE4-055', 'NE4-062']);

/** Registered, never run: the model cannot draw their object (listed in the closing "not checked" line). */
export const NOT_CHECKED_IDS: readonly string[] = [
  'NE4-022',
  'NE4-026',
  'NE4-044',
  'NE4-045',
  'NE4-046',
  'NE4-047',
  'NE4-049',
  'NE4-051',
  'NE4-052',
  'NE4-053',
  'NE4-054',
  'NE4-055',
  'NE4-056',
  'NE4-057',
];

// ---------------------------------------------------------------------------------------------------------------
// Model readings.

type Fixture = Extract<ModelObject, { type: 'fixture' }>;
type Hvac = Extract<ModelObject, { type: 'hvac' }>;
type Panel = Extract<ModelObject, { type: 'panel' }>;
type UtilityPoint = Extract<ModelObject, { type: 'utility_point' }>;

const kinds = (...k: string[]): ReadonlySet<string> => new Set(k);
const APPLIANCE_KINDS = kinds('cooktop', 'range', 'hood', 'refrigerator', 'dishwasher', 'disposal', 'washer', 'dryer', 'water_heater');
// Fastened in place (NE4-015): the built-in appliances. A refrigerator, washer or dryer is cord-and-plug, not fastened.
const FASTENED_KINDS = kinds('cooktop', 'range', 'hood', 'dishwasher', 'disposal', 'water_heater');
// NE4-014: household ranges and cooking appliances may be sized by Table 220.55 (the load calculation), not here.
const COOKING_KINDS = kinds('cooktop', 'range');
// NE4-018: the single non-motor appliances the model draws. EZD-667 (Q-0791): and the wall oven (its applies_to).
const NON_MOTOR_KINDS = kinds('water_heater', 'range', 'cooktop', 'wall_oven');
const MOTOR_KINDS = kinds('disposal', 'dishwasher', 'washer', 'dryer', 'refrigerator', 'hood');
// NE4-039: the appliances a receptacle can sit behind (cord-connected appliances of its applies_to).
const CORD_KINDS = kinds('dishwasher', 'disposal', 'hood', 'refrigerator', 'washer', 'dryer', 'range');
const LIGHT_KINDS = kinds('recessed_light', 'ceiling_fan');

const isAppliance = isFixtureOf(APPLIANCE_KINDS);
const fixtureKind = (k: string) => (o: ModelObject): o is Fixture => isFixtureOf(kinds(k))(o);
const isDishwasher = fixtureKind('dishwasher');
const isDisposal = fixtureKind('disposal');
const isHood = fixtureKind('hood');
// EZD-667 (Q-0791; phase-58 EZD-667; assumptions/EZD-667.md): the microwave and wall oven by their Mount and Connection
// (schema/fixture.ts). Connection Hard-wired is permanently connected; Cord and plug, or not given, may plug in.
const isMicrowave = fixtureKind('microwave');
const isWallOven = fixtureKind('wall_oven');
const connectionOf = (o: ModelObject) => (o.type === 'fixture' ? (o.data.attributes.connection ?? null) : null);
const isOverRangeMicrowave = (o: ModelObject): o is Fixture => isMicrowave(o) && o.data.attributes.mount === 'over_range';
// NE4-028: an Over the range microwave that is not hard-wired plugs into a receptacle in its bay, as a hood does.
const isCordOverRangeMicrowave = (o: ModelObject): o is Fixture => isOverRangeMicrowave(o) && connectionOf(o) !== 'hardwired';
// NE4-037: a wall oven not set Cord and plug, and a microwave set Hard-wired.
const isPermanentOvenOrMicrowave = (o: ModelObject) =>
  (isWallOven(o) && connectionOf(o) !== 'cord') || (isMicrowave(o) && connectionOf(o) === 'hardwired');
const isHvacOf = (...k: string[]) => (o: ModelObject): o is Hvac => o.type === 'hvac' && k.includes(o.data.attributes.kind);
const isAirHandler = isHvacOf('air_handler');
const isAcUnit = isHvacOf('air_handler', 'condenser');
const isFan = (o: ModelObject): o is Device => o.type === 'device' && o.data.attributes.kind === 'ceiling_fan';
const isCircuit = (o: ModelObject): o is Circuit => o.type === 'circuit';
const isPanel = (o: ModelObject): o is Panel => o.type === 'panel';

/** The live electric utility point that serves the appliance or HVAC unit. */
function pointServing(model: ModelDocument, o: ModelObject): UtilityPoint | null {
  return (
    model.objects.find(
      (u): u is UtilityPoint =>
        u.type === 'utility_point' &&
        live(u) &&
        u.data.attributes.kind === 'electric' &&
        u.data.attributes.servesObjectId !== null &&
        sameId(u.data.attributes.servesObjectId, o.id),
    ) ?? null
  );
}

const circuitById = (model: ModelDocument, id: string | null | undefined): Circuit | null =>
  id == null ? null : (model.objects.find((x): x is Circuit => isCircuit(x) && sameId(x.id, id)) ?? null);

/** The nameplate current: the electric point's amps, else Nameplate amperes, else Nameplate watts over volts. */
function nameplateAmps(o: ModelObject, point: UtilityPoint | null): number | null {
  if (point !== null && point.data.attributes.amps !== null) return point.data.attributes.amps;
  const amps = numberOf(codeValue(o, 'nameplate_amps'));
  if (amps !== null) return amps;
  const watts = numberOf(codeValue(o, 'nameplate_watts'));
  const volts = numberOf(codeValue(o, 'nameplate_volts'));
  return watts !== null && volts !== null && volts > 0 ? watts / volts : null;
}

/** What else a circuit feeds besides one utility point: live devices on it and other live electric points on it. */
function othersOn(model: ModelDocument, c: Circuit, self: UtilityPoint | Device): ModelObject[] {
  return model.objects.filter((x) => {
    if (!live(x) || sameId(x.id, self.id)) return false;
    if (x.type === 'device') return x.data.attributes.circuit != null && sameId(x.data.attributes.circuit, c.id);
    if (x.type === 'utility_point') return x.data.attributes.kind === 'electric' && x.data.attributes.circuit != null && sameId(x.data.attributes.circuit, c.id);
    return false;
  });
}

type Supply = { point: UtilityPoint; circuit: Circuit; amps: number };
/** The appliance's nameplate current, electric point and circuit, or the first of them missing (in that order). */
function supplyOf(o: ModelObject, ctx: RuleContext): Supply | RuleOutcome {
  const point = pointServing(ctx.model, o);
  const amps = nameplateAmps(o, point);
  if (amps === null) return missing('nameplate');
  if (point === null) return missing('electric_point');
  const circuit = circuitById(ctx.model, point.data.attributes.circuit);
  if (circuit === null) return missing('circuit');
  return { point, circuit, amps };
}
const isSupply = (s: Supply | RuleOutcome): s is Supply => 'circuit' in s;

// The bay of a fixture: its outline, reaching BAY_BACK_REACH_IN past its back into the wall. The depth runs to the
// left of the axis and the front faces the other way (schema/fixture.ts), so the back is on the left.
function inBay(f: Fixture, p: Point): boolean {
  const { center: c, axis: a } = f.data.geometry;
  const n = { x: -a.y, y: a.x };
  const u = (p.x - c.x) * a.x + (p.y - c.y) * a.y;
  const v = (p.x - c.x) * n.x + (p.y - c.y) * n.y;
  const hw = f.data.attributes.width / 2;
  const hd = f.data.attributes.depth / 2;
  return Math.abs(u) <= hw + tol && v >= -hd - tol && v <= hd + BAY_BACK_REACH_IN + tol;
}
// EZD-3013: a device's place is worked out from its host; one with no place is in no bay.
const deviceInBay = (model: ModelDocument, f: Fixture, d: Device): boolean => {
  const p = devicePoint(model, d);
  return p !== null && inBay(f, p);
};
const receptaclesInBay = (model: ModelDocument, f: Fixture): Device[] =>
  model.objects.filter((o): o is Device => isReceptacle(o) && live(o) && sameLevel(o, f) && deviceInBay(model, f, o));

/**
 * The other loads on an appliance's circuit: othersOn without the appliance's own supply, which is its electric point
 * and, for a cord-connected appliance, the receptacle in its own bay that it plugs into.
 */
function otherLoads(model: ModelDocument, c: Circuit, appliance: ModelObject, self: UtilityPoint | Device): ModelObject[] {
  return othersOn(model, c, self).filter((x) => {
    if (x.type === 'utility_point') return !(x.data.attributes.servesObjectId !== null && sameId(x.data.attributes.servesObjectId, appliance.id));
    if (appliance.type === 'fixture' && isReceptacle(x)) return !(sameLevel(x, appliance) && deviceInBay(model, appliance, x));
    return true;
  });
}

// An appliance rule's trigger: the New appliance, or a New receptacle in its bay.
const bayInWork = (model: ModelDocument, f: Fixture) => isNew(f) || receptaclesInBay(model, f).some(isNew);

const hasGfci = (p: unknown) => p === 'gfci' || p === 'dual';

// ---------------------------------------------------------------------------------------------------------------
// Rule building.

type Spec = {
  id: string;
  appliesTo: readonly ObjectType[];
  when?: CodeRule['when'];
  test?: CodeRule['test'];
  replaces?: CodeRule['replaces'];
};

function rule(s: Spec): CodeRule {
  const meta = NEC_422_820_1_META[s.id];
  if (meta === undefined) throw new Error(`EZD-638: ${s.id} is not in the range`);
  const trigger: RuleTrigger = 'new_work';
  const r: CodeRule = {
    id: s.id,
    code: 'NEC',
    type: meta.type,
    trigger,
    sections: { [FBC8]: meta.now, [FBC9]: meta.next },
    url: meta.url,
    appliesTo: s.appliesTo,
  };
  if (s.when) r.when = s.when;
  if (s.test) r.test = s.test;
  if (s.replaces) r.replaces = s.replaces;
  return r;
}

// Per-model memo of the first object that meets each once-only Reminder's trigger.
const firsts = new WeakMap<ModelDocument, Map<string, string | null>>();
function firstOf(key: string, pred: (o: ModelObject, model: ModelDocument) => boolean) {
  return (o: ModelObject, ctx: RuleContext): boolean => {
    let byKey = firsts.get(ctx.model);
    if (byKey === undefined) {
      byKey = new Map();
      firsts.set(ctx.model, byKey);
    }
    if (!byKey.has(key)) byKey.set(key, ctx.model.objects.find((x) => live(x) && pred(x, ctx.model))?.id ?? null);
    const id = byKey.get(key);
    return id !== null && id !== undefined && sameId(id, o.id);
  };
}

/** A Reminder shown once, on the first object `pred` picks. */
const once = (id: string, appliesTo: readonly ObjectType[], pred: (o: ModelObject, model: ModelDocument) => boolean) =>
  rule({ id, appliesTo, when: firstOf(id, pred) });

/** A rule whose object the model cannot draw: registered, never run, listed as not checked. */
const notChecked = (id: string) => {
  const meta = NEC_422_820_1_META[id];
  // An Automatic or Needs data rule must carry a test to be registered; it never runs (it applies to nothing).
  return meta?.type === 'reminder' ? rule({ id, appliesTo: [] }) : rule({ id, appliesTo: [], test: () => pass });
};

// ---------------------------------------------------------------------------------------------------------------
// Load calculation Reminders (NE4-007 to 009, 060).

const newLoads = (p: Panel) => (p.data.attributes.loadCalc?.loads ?? []).filter((l) => l.existing !== true);
const loadCalcInWork = (o: ModelObject) =>
  isPanel(o) && (isNew(o) || newLoads(o).length > 0 || o.data.attributes.loadCalc?.case === 'service_upgrade');
const evLoad = (o: ModelObject) => isPanel(o) && newLoads(o).some((l) => l.kind === 'ev_charger');
// EZD-672 (phase-58 EZD-672 "NE4-008 ... also appear with a New EV charger"): or a live New EV charger device.
const newEvCharger = (o: ModelObject) =>
  o.type === 'device' && o.data.attributes.kind === 'ev_charger' && isNew(o) && live(o);
const evLoadOrCharger = (o: ModelObject) => evLoad(o) || newEvCharger(o);

// ---------------------------------------------------------------------------------------------------------------
// GFCI (NE4-011, 012).

// NE4-011: a New dishwasher needs GFCI from its electric point (its protection, or its circuit's). In the GFCI group
// (Settled "One result for one defect"), after NE2-043 to 047, which replace it by measure gfci.
function dishwasherGfci(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const point = pointServing(ctx.model, o);
  if (point === null) return missing('electric_point');
  if (hasGfci(point.data.attributes.protection)) return pass;
  const c = circuitById(ctx.model, point.data.attributes.circuit);
  return c !== null && hasGfci(c.data.attributes.protection) ? pass : fail({ measure: 'gfci' });
}

// NE4-012: the dishwasher's GFCI device must be readily accessible, so not a receptacle hidden behind it: a New
// receptacle in a dishwasher's bay (or any receptacle there beside a New dishwasher) whose GFCI device location is
// Receptacle warns; Breaker or Dead front passes. Its value: the receptacle's own, else its circuit's, else the
// dishwasher's. On the receptacle, so NE2-012 (the "GFCI device readily accessible" group's first id) replaces it on the
// same object by measure gfci_accessible.
const dishwasherBehind = (model: ModelDocument, d: Device): Fixture | null =>
  model.objects.find((f): f is Fixture => isDishwasher(f) && live(f) && sameLevel(f, d) && deviceInBay(model, f, d)) ?? null;
function dishwasherGfciPlace(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const c = circuitById(ctx.model, d.data.attributes.circuit);
  const dw = dishwasherBehind(ctx.model, d);
  const where =
    textOf(codeValue(d, 'gfci_location')) ??
    (c === null ? null : textOf(codeValue(c, 'gfci_location'))) ??
    (dw === null ? null : textOf(codeValue(dw, 'gfci_location')));
  if (where === null) return missing('gfci_location');
  return where === 'receptacle' ? fail({ measure: 'gfci_accessible' }) : pass;
}

// ---------------------------------------------------------------------------------------------------------------
// Circuit ratings (NE4-014 to 016, 018, 021, 043).

// NE4-014: an appliance alone on its circuit: the breaker at least the marked rating. The continuous 125 percent case
// is NE4-021's (the storage water heater, the one continuous non-motor appliance the model draws).
function individualRating(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const s = supplyOf(o, ctx);
  if (!isSupply(s)) return s;
  if (otherLoads(ctx.model, s.circuit, o, s.point).length > 0) return pass;
  const breaker = s.circuit.data.attributes.breaker;
  return breaker >= s.amps - tol ? pass : fail({ measure: 'circuit_rating', breaker, amps: s.amps });
}

// NE4-015: an appliance on a 15 or 20 A circuit with other loads.
function sharedRating(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const s = supplyOf(o, ctx);
  if (!isSupply(s)) return s;
  const others = otherLoads(ctx.model, s.circuit, o, s.point);
  const breaker = s.circuit.data.attributes.breaker;
  if (others.length === 0 || !N.sharedCircuitAmps.includes(breaker)) return pass;
  let pct: number = N.sharedCordPct;
  if (FASTENED_KINDS.has((o as Fixture).data.attributes.kind)) {
    const lightsOrReceptacles = others.some((x) => x.type === 'device' && (isReceptacle(x) || LIGHT_KINDS.has((x as Device).data.attributes.kind)));
    if (!lightsOrReceptacles) return pass;
    pct = N.sharedFastenedPct;
  }
  const limit = breaker * pct;
  return s.amps <= limit + tol ? pass : fail({ measure: 'shared_circuit', amps: s.amps, limit });
}

// NE4-016: the breaker not over the marked maximum. Fails with measure max_breaker, as NE4-018 does when the marked
// maximum is what it exceeds (one result for one defect).
function markedMaximum(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const max = numberOf(codeValue(o, 'max_breaker'));
  if (max === null) return missing('max_breaker');
  const point = pointServing(ctx.model, o);
  if (point === null) return missing('electric_point');
  const c = circuitById(ctx.model, point.data.attributes.circuit);
  if (c === null) return missing('circuit');
  const breaker = c.data.attributes.breaker;
  return breaker <= max ? pass : fail({ measure: 'max_breaker', breaker, max });
}

const standardSizes = (edition: string) =>
  edition === FBC9 ? [N.standardBreakers2023Extra, ...N.standardBreakers] : N.standardBreakers;

/** NE4-018: the largest breaker allowed for a single non-motor appliance with no marked maximum. */
export function nonMotorMaxBreaker(amps: number, edition: string): number | null {
  if (amps <= N.smallApplianceAmps + tol) return N.smallApplianceBreaker;
  const needed = amps * N.largeAppliancePct;
  return standardSizes(edition).find((s) => s >= needed - tol) ?? null;
}

function nonMotorBreaker(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const s = supplyOf(o, ctx);
  if (!isSupply(s)) return s;
  const breaker = s.circuit.data.attributes.breaker;
  const marked = numberOf(codeValue(o, 'max_breaker'));
  if (marked !== null) return breaker <= marked ? pass : fail({ measure: 'max_breaker', breaker, max: marked });
  const max = nonMotorMaxBreaker(s.amps, ctx.edition);
  if (max === null) return pass;
  return breaker <= max ? pass : fail({ measure: 'non_motor_breaker', breaker, max });
}

// NE4-021: a storage water heater is continuous: the breaker, and the wire when set, at least 125 percent of its
// nameplate current (60 C copper pairs, NE2-016; aluminum or a size past them names Table 310.16).
function continuousHeater(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const s = supplyOf(o, ctx);
  if (!isSupply(s)) return s;
  const required = Math.round(s.amps * N.continuousPct * 100) / 100;
  const breaker = s.circuit.data.attributes.breaker;
  if (breaker < required - tol) return fail({ measure: 'continuous', breaker, required });
  const wire = s.circuit.data.attributes.wire;
  if (wire === undefined) return pass;
  if ((s.circuit.data.attributes.material ?? 'copper') !== 'copper') return missing('ampacity');
  const ampacity = N.ampacity60[wire];
  if (ampacity === undefined) return missing('ampacity');
  return ampacity >= required - tol ? pass : fail({ measure: 'continuous', wire, ampacity, required });
}

// NE4-043: circuits sized from the nameplate: the breaker at least the nameplate current. NE4-014 (an appliance alone on
// its circuit) replaces it by measure circuit_rating.
function nameplateSized(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const s = supplyOf(o, ctx);
  if (!isSupply(s)) return s;
  const breaker = s.circuit.data.attributes.breaker;
  return breaker >= s.amps - tol ? pass : fail({ measure: 'circuit_rating', breaker, amps: s.amps });
}

// ---------------------------------------------------------------------------------------------------------------
// Individual circuits and cords (NE4-020, 024, 025, 028, 039).

// NE4-020 (Settled "NE4-020, 025, 028"): the air handler's circuit serves no other device or point except a condenser.
function centralHeatingCircuit(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const point = pointServing(ctx.model, o);
  if (point === null) return missing('electric_point');
  const c = circuitById(ctx.model, point.data.attributes.circuit);
  if (c === null) return missing('circuit');
  const others = othersOn(ctx.model, c, point).filter((x) => {
    if (x.type !== 'utility_point') return true;
    const serves = x.data.attributes.servesObjectId;
    const served = serves === null ? undefined : ctx.model.objects.find((y) => sameId(y.id, serves));
    return !(served !== undefined && isHvacOf('condenser')(served));
  });
  return others.length === 0 ? pass : fail({ measure: 'individual_circuit', others: others.length });
}

// NE4-024: a cord-connected disposer reaches a receptacle with its 36 in. cord.
function disposerCord(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const f = o as Fixture;
  const cord = yesNo(f, 'cord_connected');
  if (cord === null) return missing('cord_connected');
  if (!cord) return pass;
  const outline = fixtureOutline(f.data);
  const reach = ctx.model.objects.some(
    (d) => {
      if (!isReceptacle(d) || !live(d) || !sameLevel(d, f)) return false;
      const p = devicePoint(ctx.model, d);
      return p !== null && distanceToOutline(p, outline) <= N.disposerCordMaxIn + tol;
    },
  );
  return reach ? pass : fail({ measure: 'cord_length' });
}

// NE4-025 (Settled "NE4-020, 025, 028"): a receptacle in the dishwasher's bay warns; one in the cabinet beside passes.
const dishwasherReceptacle = (o: ModelObject, ctx: RuleContext): RuleOutcome =>
  receptaclesInBay(ctx.model, o as Fixture).length > 0 ? fail({ measure: 'receptacle_behind' }) : pass;

// NE4-028 (Settled "NE4-020, 025, 028"; EZD-667: the same for an Over the range microwave that is not hard-wired):
// a receptacle inside or above the hood's outline is the only device on its
// circuit. The hood's own electric point on that circuit is the hood itself, not another load. A hood with no
// receptacle there is hard-wired and passes.
function hoodReceptacle(o: ModelObject, ctx: RuleContext): RuleOutcome {
  for (const r of receptaclesInBay(ctx.model, o as Fixture)) {
    const c = circuitById(ctx.model, r.data.attributes.circuit);
    if (c === null) return missing('circuit');
    if (otherLoads(ctx.model, c, o, r).length > 0) return fail({ measure: 'individual_circuit' });
  }
  return pass;
}

// NE4-039: a receptacle behind a cord-connected appliance is its disconnect only when it is accessible.
// EZD-667 (Q-0791): and a microwave that is not hard-wired.
const behindAppliance = (model: ModelDocument, d: Device) =>
  model.objects.some(
    (f) =>
      (isFixtureOf(CORD_KINDS)(f) || (isMicrowave(f) && connectionOf(f) !== 'hardwired')) &&
      live(f) &&
      sameLevel(f, d) &&
      deviceInBay(model, f as Fixture, d),
  );
function receptacleAccessible(o: ModelObject): RuleOutcome {
  const v = yesNo(o, 'accessible');
  if (v === null) return missing('accessible');
  return v ? pass : fail({ measure: 'accessible' });
}

// ---------------------------------------------------------------------------------------------------------------
// Fans and the tub zone (NE4-029, 030, 062).

function fanBox(o: ModelObject): RuleOutcome {
  const v = yesNo(o, 'fan_rated_box');
  if (v === null) return missing('fan_rated_box');
  return v ? pass : fail({ measure: 'fan_box' });
}

// The outlines of the tubs, prefab showers and tile showers that share a room with a point: the zone is a bathroom's
// (Settled "NE4-030 and NE4-062": "inside a Bath's tub zone"), so a tub through a wall or a unit outdoors is not in it.
const TUB_SHOWER_KINDS = kinds('tub', 'shower_prefab');
function tubShowersInRoomOf(model: ModelDocument, self: ModelObject, p: Point): Point[][] {
  const out: Point[][] = [];
  const seen = new Set<string>();
  for (const room of roomsAt(model, p, self)) {
    for (const o of roomFixtures(model, room)) {
      if (seen.has(o.id)) continue;
      seen.add(o.id);
      if (isFixtureOf(TUB_SHOWER_KINDS)(o)) out.push(fixtureOutline(o.data));
      else if (o.type === 'tile_shower') out.push([...o.data.geometry.footprint]);
    }
  }
  return out;
}

// NE4-030 (Settled "Tub and shower zone", "NE4-030 and NE4-062"): the fan's blade circle (center plus half its Blade
// span) reaches within 36 in. of a tub, prefab shower or tile shower outline in the fan's room. The zone's top is taken
// at the ceiling.
function fanTubZone(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const f = o as Device;
  const span = (f.data.attributes as { bladeSpan?: number | null }).bladeSpan;
  // The room is looked at first: a fan in a room with no tub or shower passes whether or not its Blade span is set.
  const at = devicePoint(ctx.model, f);
  if (at === null) return pass;
  const outlines = tubShowersInRoomOf(ctx.model, f, at);
  if (outlines.length === 0) return pass;
  if (typeof span !== 'number') return missing('blade_span');
  const gap = nearest(at, outlines) - span / 2;
  return gap <= N.tubZoneIn + tol ? fail({ measure: 'tub_zone' }) : pass;
}

// NE4-062: an air handler or condenser whose outline comes within 36 in. of a tub or shower outline in its own room
// (the room holding its center); a unit in no room (outdoors) passes.
function acTubZone(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const outlines = tubShowersInRoomOf(ctx.model, o, (o as Hvac).data.geometry.center);
  if (outlines.length === 0) return pass;
  const unit = fixtureOutline((o as Hvac).data);
  let gap = nearest(unit[0] as Point, outlines);
  for (const p of alongOutline(unit)) gap = Math.min(gap, nearest(p, outlines));
  for (const t of outlines) for (const p of alongOutline(t)) gap = Math.min(gap, distanceToOutline(p, unit));
  return gap <= N.tubZoneIn + tol ? fail({ measure: 'tub_zone' }) : pass;
}

// ---------------------------------------------------------------------------------------------------------------
// Disconnects (NE4-037, 038, 048) and the A/C nameplate (NE4-061).

// EZD-669 (Q-0791): a unit that a disconnect serves within sight (../nec-422-820-2/disconnect.ts) passes, with no
// Disconnect method typed; otherwise the rules run as built.
// Disconnect method In-sight panel holds when the panel of the unit's circuit is placed on the unit's floor within
// 50 ft of it; Cord and plug is not a disconnect for a hard-wired unit (`hardWired`, the air handler's heat strips).
function disconnect(hardWired: boolean) {
  return (o: ModelObject, ctx: RuleContext): RuleOutcome => {
    if (disconnectInSight(ctx.model, o) !== null) return pass;
    const method = textOf(codeValue(o, 'disconnect_method'));
    if (method === null) return missing('disconnect_method');
    if (method === 'cord_and_plug') return hardWired ? fail({ measure: 'disconnect', method }) : pass;
    if (method !== 'in_sight_panel') return pass;
    const point = pointServing(ctx.model, o);
    if (point === null) return missing('electric_point');
    const c = circuitById(ctx.model, point.data.attributes.circuit);
    if (c === null) return missing('circuit');
    const p = ctx.model.objects.find((x): x is Panel => isPanel(x) && sameId(x.id, c.data.attributes.panel));
    if (p === undefined) return missing('panel_position');
    // A panel on another floor is out of sight wherever it is placed.
    if (!sameLevel(p, o)) return fail({ measure: 'disconnect', method });
    if (panelFrame(ctx.model, p) === null) return missing('panel_position');
    const center = (o as Fixture | Hvac).data.geometry.center;
    const d = Math.hypot(p.data.geometry.point.x - center.x, p.data.geometry.point.y - center.y);
    return d <= N.inSightIn + tol ? pass : fail({ measure: 'disconnect', method });
  };
}

// NE4-061 (Settled "NE4-048 and NE4-061 on HVAC"): breaker over MOCP warns; wire ampacity (60 C pairs) under MCA warns.
function acNameplate(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const mca = numberOf(codeValue(o, 'mca'));
  if (mca === null) return missing('mca');
  const mocp = numberOf(codeValue(o, 'mocp'));
  if (mocp === null) return missing('mocp');
  const point = pointServing(ctx.model, o);
  if (point === null) return missing('electric_point');
  const c = circuitById(ctx.model, point.data.attributes.circuit);
  if (c === null) return missing('circuit');
  const breaker = c.data.attributes.breaker;
  if (breaker > mocp + tol) return fail({ measure: 'nameplate', breaker, mocp });
  const wire = c.data.attributes.wire;
  if (wire === undefined) return missing('wire');
  if ((c.data.attributes.material ?? 'copper') !== 'copper') return missing('ampacity');
  const ampacity = N.ampacity60[wire];
  if (ampacity === undefined) return missing('ampacity');
  return ampacity >= mca - tol ? pass : fail({ measure: 'nameplate', wire, ampacity, mca });
}

// ---------------------------------------------------------------------------------------------------------------
// The rules, in catalog order.

const FIXTURE: readonly ObjectType[] = ['fixture'];
const HVAC: readonly ObjectType[] = ['hvac'];
const DEVICE: readonly ObjectType[] = ['device'];
const PANEL: readonly ObjectType[] = ['panel'];
const APPLIANCE_OR_HVAC: readonly ObjectType[] = ['fixture', 'hvac'];

const newOf = (pred: (o: ModelObject) => boolean) => (o: ModelObject) => isNew(o) && pred(o);
const newKind = (...k: string[]) => newOf(isFixtureOf(kinds(...k)));
const newAppliance = newOf(isAppliance);
const newApplianceOrAc = newOf((o) => isAppliance(o) || isAcUnit(o));
const newFan = newOf(isFan);
const hardWiredDisposal = (o: ModelObject) => isDisposal(o) && isNew(o) && yesNo(o, 'cord_connected') === false;

const RULES_ALL: readonly CodeRule[] = [
  once('NE4-007', PANEL, loadCalcInWork),
  once('NE4-008', ['panel', 'device'], evLoadOrCharger),
  once('NE4-009', PANEL, loadCalcInWork),
  once('NE4-010', APPLIANCE_OR_HVAC, newOf((o) => isFixtureOf(MOTOR_KINDS)(o) || isAcUnit(o))),
  rule({ id: 'NE4-011', appliesTo: FIXTURE, when: newKind('dishwasher'), test: dishwasherGfci }),
  rule({
    id: 'NE4-012',
    appliesTo: DEVICE,
    when: (o, ctx) => {
      if (!isReceptacle(o) || !live(o)) return false;
      const dw = dishwasherBehind(ctx.model, o);
      return dw !== null && (isNew(o) || isNew(dw));
    },
    test: dishwasherGfciPlace,
  }),
  once('NE4-013', FIXTURE, newAppliance),
  rule({
    id: 'NE4-014',
    appliesTo: FIXTURE,
    when: newOf((o) => isAppliance(o) && !COOKING_KINDS.has((o as Fixture).data.attributes.kind)),
    test: individualRating,
    replaces: [{ ruleId: 'NE4-043', measure: 'circuit_rating' }],
  }),
  rule({ id: 'NE4-015', appliesTo: FIXTURE, when: newAppliance, test: sharedRating }),
  rule({
    id: 'NE4-016',
    appliesTo: FIXTURE,
    when: newAppliance,
    test: markedMaximum,
    replaces: [{ ruleId: 'NE4-018', measure: 'max_breaker' }],
  }),
  once('NE4-017', FIXTURE, newKind('range', 'cooktop')),
  rule({ id: 'NE4-018', appliesTo: FIXTURE, when: newOf(isFixtureOf(NON_MOTOR_KINDS)), test: nonMotorBreaker }),
  once('NE4-019', FIXTURE, newKind('water_heater')),
  rule({ id: 'NE4-020', appliesTo: HVAC, when: newOf(isAirHandler), test: centralHeatingCircuit }),
  rule({ id: 'NE4-021', appliesTo: FIXTURE, when: newKind('water_heater'), test: continuousHeater }),
  notChecked('NE4-022'),
  once('NE4-023', FIXTURE, newKind('dishwasher', 'disposal', 'hood', 'water_heater')),
  rule({ id: 'NE4-024', appliesTo: FIXTURE, when: newKind('disposal'), test: disposerCord }),
  rule({ id: 'NE4-025', appliesTo: FIXTURE, when: (o, ctx) => isDishwasher(o) && bayInWork(ctx.model, o), test: dishwasherReceptacle }),
  notChecked('NE4-026'),
  once('NE4-027', FIXTURE, newKind('cooktop', 'wall_oven')),
  rule({
    id: 'NE4-028',
    appliesTo: FIXTURE,
    when: (o, ctx) => (isHood(o) || (isCordOverRangeMicrowave(o) && live(o))) && bayInWork(ctx.model, o as Fixture),
    test: hoodReceptacle,
  }),
  rule({ id: 'NE4-029', appliesTo: DEVICE, when: newFan, test: fanBox }),
  rule({ id: 'NE4-030', appliesTo: DEVICE, when: newFan, test: fanTubZone }),
  once('NE4-031', DEVICE, newFan),
  once('NE4-032', DEVICE, newFan),
  once('NE4-033', DEVICE, newFan),
  once('NE4-034', DEVICE, newFan),
  once('NE4-035', APPLIANCE_OR_HVAC, newApplianceOrAc),
  once('NE4-036', HVAC, newOf(isHvacOf('exhaust_fan'))),
  rule({
    id: 'NE4-037',
    appliesTo: FIXTURE,
    when: (o) =>
      isNew(o) &&
      (isFixtureOf(kinds('water_heater', 'cooktop'))(o) ||
        (isDishwasher(o) && yesNo(o, 'cord_connected') === false) ||
        isPermanentOvenOrMicrowave(o)),
    test: disconnect(false),
  }),
  rule({ id: 'NE4-038', appliesTo: FIXTURE, when: hardWiredDisposal, test: disconnect(false) }),
  rule({
    id: 'NE4-039',
    appliesTo: DEVICE,
    when: (o, ctx) => isReceptacle(o) && isNew(o) && behindAppliance(ctx.model, o),
    test: receptacleAccessible,
  }),
  once('NE4-040', FIXTURE, newKind('range')),
  once('NE4-041', APPLIANCE_OR_HVAC, newApplianceOrAc),
  once('NE4-042', APPLIANCE_OR_HVAC, newApplianceOrAc),
  rule({ id: 'NE4-043', appliesTo: FIXTURE, when: newAppliance, test: nameplateSized }),
  notChecked('NE4-044'),
  notChecked('NE4-045'),
  notChecked('NE4-046'),
  notChecked('NE4-047'),
  rule({ id: 'NE4-048', appliesTo: HVAC, when: newOf(isAirHandler), test: disconnect(true) }),
  notChecked('NE4-049'),
  once('NE4-050', HVAC, newOf(isAirHandler)),
  notChecked('NE4-051'),
  notChecked('NE4-052'),
  notChecked('NE4-053'),
  notChecked('NE4-054'),
  notChecked('NE4-055'),
  notChecked('NE4-056'),
  notChecked('NE4-057'),
  once('NE4-058', FIXTURE, hardWiredDisposal),
  once('NE4-059', FIXTURE, hardWiredDisposal),
  once('NE4-060', PANEL, loadCalcInWork),
  rule({ id: 'NE4-061', appliesTo: HVAC, when: newOf(isAcUnit), test: acNameplate }),
  rule({ id: 'NE4-062', appliesTo: HVAC, when: newOf(isAcUnit), test: acTubZone }),
];

/** Every rule NE4-007 to NE4-062, as registered for the 9th Edition. */
export const NEC_422_820_1_RULES: readonly CodeRule[] = RULES_ALL;

/** The rules of one edition: the 8th leaves out the 9th-Edition-only ids. */
export const necRules422820Part1 = (edition: string): readonly CodeRule[] =>
  edition === FBC9 ? RULES_ALL : RULES_ALL.filter((r) => !NINTH_EDITION_ONLY.has(r.id));

/** The rule sets NE4-007 to NE4-062 for each edition given (all NEC). */
export function necRuleSets422820Part1(editions: readonly string[]): RuleSet[] {
  return editions.map((edition) => ({ code: 'NEC', edition, rules: necRules422820Part1(edition) }));
}

// Exposed for the tests: the bay reading the receptacle rules share.
export { inBay as applianceBay };
