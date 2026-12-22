// EZD-634 (phase-06 EZD-634 "Catalog rules NE3-001 to NE3-056 ... 8 Automatic and 9 Needs data rules, each a check
// function registered for its code and edition with the test and numbers in the catalog's check text; 39 Reminder
// rules, each with the trigger that makes it appear"; 09c Code check engine, Code rules catalog; R26 R34;
// AC-EZD-634-1..4; vault/build/assumptions/EZD-630.md Settled rows for EZD-630 to EZD-639; vault/build/assumptions/
// EZD-634.md): NEC Art. 240-310 rules NE3-001 to NE3-056: overcurrent protection, grounding and bonding, wiring
// methods and conductors. Pure.
//
// Sections per edition come from the catalog's section_now (8th Edition with the 2020 NEC) and section_next (9th
// Edition with the 2023 NEC) columns, the link from its url column. The catalog itself is never imported at run time
// (CLAUDE.md rule 11): ./nec-240-410-1.test.ts compares this table with it. No id of the range is new in 2023, so one
// list serves both editions; NE3-002, 003 and 011 differ by edition inside their tests.
//
// Checklist items that carry numbers (Settled EZD-634 rows; NE2-019 and NE3-081 precedent): NE3-024, NE3-027 (metal
// pipe), NE3-031 (over 30 A) and NE3-056 (attic over 86 F) give a result with the size or temperature in its values, so
// the Check panel line can show it (office.check_detail.ne3_0xx.fail). A size outside the transcribed rows gives
// cannot-check naming the table (EZD-630 Settled "Tables the catalog does not transcribe").
//
// Reminder triggers (EZD-630 row "Reminder triggers for NEC"; once = on the first object in model order):
//   Panel (a New panel, or one with a New circuit): NE3-009, 013, 014 each such panel; NE3-006 and NE3-035 each such
//     subpanel; NE3-008 each such panel when the project is two-family or a townhouse.
//   Service (a New main panel, or its Service upgrade or Like-for-like replacement case): NE3-015, 017, 019, 020, 021,
//     022, 023, 025, 026.
//   Circuit: NE3-001, 004, 029, 038 once, a New circuit.
//   Wiring: NE3-030, 039, 040, 042, 048, 052 once, a New device or New circuit.
//   Box: NE3-033, 037, 050, 051 once, a New device.
//   NE3-028: once, a gas utility point, when the project has electrical new work.
//   NE3-032: once, a New device on an Existing circuit, or a New receptacle with Replacement yes.
//   NE3-036: once, a New receptacle on a circuit wired in EMT or MC cable (a metal box, as NE3-126).
//   NE3-044: once, a New device on a wall whose Masonry wall value is yes.
//   NE3-045: once, a New circuit in EMT or PVC conduit with 4 AWG or larger wire.
//   NE3-046, 054: once, a New circuit in EMT or PVC conduit with a device outdoors or in a wet location.
//   NE3-049: once, a New circuit with Shared neutral yes or Shares a neutral with set (as NE2-038).
//   NE3-053: once, a New device or New circuit, when the model holds a return or an air handler.
// Not checked (registered, never run, listed in the closing line; app/src/lib/code-check/not-checked/
// nec-240-410-1.ts): NE3-018 (detached building), NE3-043 (metal-corrugated roof decking is not drawn). NE3-012 runs on
// the stair since EZD-646.
import { stairOutline } from '../../../fixtures/stair-drawing';
import { pointInRing } from '../../../rooms/area';
import type { ModelDocument, ModelObject, ObjectType, Point } from '../../../schema';
import { WIRE_SIZES, type WireSize } from '../../../schema/electrical';
import type { CodeRule, RuleContext, RuleOutcome, RuleSet, RuleType } from '../../engine';
import { liveStairs } from '../../stair-area';
import { panelFrame, type Panel } from '../nec-100-230-1/panel';
import {
  NEC_100_230_4_NUMBERS,
  conductorSize,
  isMainPanel,
  isSubpanel,
  panelInWork,
  serviceWork,
} from '../nec-100-230-4/rules';
import {
  circuitOf,
  codeValue,
  deviceLocation,
  deviceRooms,
  isBathroom,
  isDeviceOf,
  isNew,
  devicePoint,
  isReceptacle,
  live,
  numberOf,
  sameId,
  sameLevel,
  textOf,
  yesNo,
  type Circuit,
  type Device,
  type Room,
} from '../nec-240-410-3/nec';

export const FBC8 = 'fbc8_nec2020';
export const FBC9 = 'fbc9_nec2023';

// ---------------------------------------------------------------------------------------------------------------
// The catalog's numbers (check text of each rule).

export const NEC_240_410_1_NUMBERS = {
  // NE3-002: copper 14 AWG 15 A, 12 AWG 20 A, 10 AWG 30 A; aluminum 12 AWG 15 A, 10 AWG 25 A; 2023 adds 14 AWG
  // copper-clad aluminum at 10 A (aluminum here: the wire material has no copper-clad choice).
  smallConductorMax: {
    copper: { '14': 15, '12': 20, '10': 30 },
    aluminum: { '12': 15, '10': 25 },
  } as Readonly<Record<'copper' | 'aluminum', Readonly<Record<string, number>>>>,
  aluminum14At2023: 10,
  // NE3-003: the standard ratings; 2023 adds 10 A.
  standardRatings: [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200, 225, 250, 300, 350, 400],
  standardRating2023: 10,
  // NE3-007: center of the highest breaker handle at most 6 ft 7 in. above the floor.
  topHandleMax: 79,
  // NE3-024 (Table 250.66 rows the check text gives): 100 A needs 8 AWG Cu, 200 A needs 4 AWG Cu.
  gec: { 100: '8', 200: '4' } as Readonly<Record<number, string>>,
  // NE3-027 (Table 250.102(C)(1) row the check text gives): 200 A service needs 4 AWG Cu.
  waterBond: { 200: '4' } as Readonly<Record<number, string>>,
  // NE3-031 (Table 250.122 by breaker): 30 A or less passes (the NM ground is built in, its note; Settled EZD-634);
  // up to 60 A 10 AWG, up to 100 A 8 AWG, up to 200 A 6 AWG.
  egcBuiltInMax: 30,
  egc: [
    [60, '10'],
    [100, '8'],
    [200, '6'],
  ] as readonly (readonly [number, string])[],
  // NE3-056: ambient correction above 86 F.
  ambientBase: 86,
  // NE3-045: raceways with 4 AWG or larger conductors need a bushing.
  bushingFrom: '4' as WireSize,
} as const;
const N = NEC_240_410_1_NUMBERS;

// The names a cannot-check result gives: the inspector's own field labels (en.ts office.code_object.field.*,
// office.code_project.field.*, office.electrical.*) and the tables the catalog does not transcribe.
export const NEC_240_410_1_NEED = {
  wire: 'Wire',
  table_310_16: 'Wire ampacity (Table 310.16)',
  shared_neutral: 'Shared neutral (multiwire)',
  handle_tie: '2-pole or handle-tied breaker',
  panel_position: 'Panel position',
  top_handle_height: 'Top breaker handle height',
  panel_role: 'Panel role',
  neutral_isolated: 'Neutral isolated',
  separate_building: 'In a separate building',
  service_size: 'Service size',
  table_250_66: 'Table 250.66',
  water_pipe_material: 'Water pipe material',
  table_250_102: 'Table 250.102(C)(1)',
  table_250_122: 'Table 250.122',
  electric_point: 'Electric point',
  circuit: 'Circuit',
  existing_three_wire: 'Existing 3-wire range or dryer circuit',
  framing_material: 'Framing material',
  service_conductors: 'Service conductors',
  service_conductor_material: 'Service conductor material',
  table_310_12: 'Table 310.12',
  runs_through_attic: 'Runs through attic',
  design_ambient_temp: 'Design ambient temperature',
} as const;
type NeedKey = keyof typeof NEC_240_410_1_NEED;
const missing = (key: NeedKey): RuleOutcome => ({ status: 'missing', need: NEC_240_410_1_NEED[key] });
const pass: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });

// ---------------------------------------------------------------------------------------------------------------
// The catalog's columns for the range (type, section_now, section_next, url).

type Meta = { type: RuleType; now: string; next: string; url: string | null };
const A: RuleType = 'automatic';
const D: RuleType = 'needs_data';
const R: RuleType = 'reminder';
const LEV = 'https://captaincode2023.leviton.com/code-articles';
const ECM_SW = 'https://ecmweb.com/national-electrical-code/code-basics/article/21265031/nec-requirements-for-switches';
const ECM_REC = 'https://www.ecmweb.com/national-electrical-code/code-basics/article/55379610/nec-requirements-for-receptacles';
const OHIO = 'https://www.tradesmance.com/ohio-electrical-continuing-education/oh-2023-nec-changes-part-2-course';
const ST_PAUL =
  'https://www.stpaul.gov/sites/default/files/2023-06/DSI.Bldg_Electrical_Checklist%20Dwelling%20Unit%20Rough%20In.pdf';
const PDH = 'https://discountpdh.com/wp-content/themes/discountpdh/pdf-course/summary-of-nec-code-changes-2023-chapter-3-and-4.pdf';
const m = (type: RuleType, now: string, url: string | null = null, next = now): Meta => ({ type, now, next, url });

export const NEC_240_410_1_META: Readonly<Record<string, Meta>> = {
  'NE3-001': m(R, '240.4(B)'),
  'NE3-002': m(A, '240.4(D)(3),(5),(7)', LEV, '240.4(D)'),
  'NE3-003': m(A, '240.6(A)'),
  'NE3-004': m(R, '240.15(A)'),
  'NE3-005': m(D, '240.15(B)'),
  'NE3-006': m(R, '240.21'),
  'NE3-007': m(D, '240.24(A)', ECM_SW),
  'NE3-008': m(R, '240.24(B)'),
  'NE3-009': m(R, '240.24(C)'),
  'NE3-010': m(A, '240.24(D)'),
  'NE3-011': m(A, '240.24(E)'),
  'NE3-012': m(A, '240.24(F)'),
  'NE3-013': m(R, '240.81', ECM_SW),
  'NE3-014': m(R, '240.83'),
  'NE3-015': m(R, '250.24(A)'),
  'NE3-016': m(D, '250.24(A)(5)'),
  'NE3-017': m(R, '250.24(B), 250.28'),
  'NE3-018': m(D, '250.32'),
  'NE3-019': m(R, '250.50'),
  'NE3-020': m(R, '250.52(A)'),
  'NE3-021': m(R, '250.53(A)(2),(3)'),
  'NE3-022': m(R, '250.53(D)(2)'),
  'NE3-023': m(R, '250.64'),
  'NE3-024': m(A, '250.66'),
  'NE3-025': m(R, '250.68'),
  'NE3-026': m(R, '250.94'),
  'NE3-027': m(D, '250.104(A)(1)'),
  'NE3-028': m(R, '250.104(B)'),
  'NE3-029': m(R, '250.118', ECM_REC),
  'NE3-030': m(R, '250.119'),
  'NE3-031': m(A, '250.122'),
  'NE3-032': m(R, '250.130(C)', OHIO),
  'NE3-033': m(R, '250.134', ST_PAUL),
  'NE3-034': m(D, '250.140'),
  'NE3-035': m(R, '250.142(B)'),
  'NE3-036': m(R, '250.146', ECM_REC),
  'NE3-037': m(R, '250.148', ST_PAUL),
  'NE3-038': m(R, '300.3(B)'),
  'NE3-039': m(R, '300.4(A)(1)', ST_PAUL),
  'NE3-040': m(R, '300.4(A)(2)'),
  'NE3-041': m(D, '300.4(B)'),
  'NE3-042': m(R, '300.4(D)', ST_PAUL),
  'NE3-043': m(R, '300.4(E)', PDH),
  'NE3-044': m(R, '300.4(F)'),
  'NE3-045': m(R, '300.4(G)', PDH),
  'NE3-046': m(R, '300.9'),
  'NE3-047': m(D, '300.11(A),(B)'),
  'NE3-048': m(R, '300.12'),
  'NE3-049': m(R, '300.13(B)'),
  'NE3-050': m(R, '300.14', ST_PAUL),
  'NE3-051': m(R, '300.15'),
  'NE3-052': m(R, '300.21'),
  'NE3-053': m(R, '300.22(B),(C)', ST_PAUL),
  'NE3-054': m(R, '310.10(C)'),
  'NE3-055': m(A, '310.12'),
  'NE3-056': m(D, '310.15(B)'),
};

/** Registered, never run: the model cannot draw their object or trigger (listed in the closing "not checked" line). */
export const NOT_CHECKED_IDS: readonly string[] = ['NE3-018', 'NE3-043'];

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
  const meta = NEC_240_410_1_META[s.id];
  if (meta === undefined) throw new Error(`EZD-634: ${s.id} is not in the range`);
  const r: CodeRule = {
    id: s.id,
    code: 'NEC',
    type: meta.type,
    trigger: 'new_work',
    sections: { [FBC8]: meta.now, [FBC9]: meta.next },
    url: meta.url,
    appliesTo: s.appliesTo,
  };
  if (s.when) r.when = s.when;
  if (s.test) r.test = s.test;
  if (s.replaces) r.replaces = s.replaces;
  return r;
}

/** A rule whose object or trigger the model does not hold: registered, never run, listed as not checked. */
const notChecked = (id: string) =>
  NEC_240_410_1_META[id]?.type === 'reminder' ? rule({ id, appliesTo: [] }) : rule({ id, appliesTo: [], test: () => pass });

// Per-model memo of the first object that meets each once-only Reminder's trigger.
const firsts = new WeakMap<ModelDocument, Map<string, string | null>>();
function firstOf(key: string, pred: (o: ModelObject, ctx: RuleContext) => boolean) {
  return (o: ModelObject, ctx: RuleContext): boolean => {
    let byKey = firsts.get(ctx.model);
    if (byKey === undefined) {
      byKey = new Map();
      firsts.set(ctx.model, byKey);
    }
    if (!byKey.has(key)) byKey.set(key, ctx.model.objects.find((x) => live(x) && pred(x, ctx))?.id ?? null);
    const id = byKey.get(key);
    return id !== null && id !== undefined && sameId(id, o.id);
  };
}

/** A Reminder once, on the first object `pred` picks. */
const once = (id: string, appliesTo: readonly ObjectType[], pred: (o: ModelObject, ctx: RuleContext) => boolean) =>
  rule({ id, appliesTo, when: firstOf(id, pred) });
/** A Reminder on each object `pred` picks. */
const each = (id: string, appliesTo: readonly ObjectType[], pred: (o: ModelObject, ctx: RuleContext) => boolean) =>
  rule({ id, appliesTo, when: pred });

// ---------------------------------------------------------------------------------------------------------------
// Model readings.

type Fixture = Extract<ModelObject, { type: 'fixture' }>;
type Wall = Extract<ModelObject, { type: 'wall' }>;
type UtilityPoint = Extract<ModelObject, { type: 'utility_point' }>;

const PANEL: readonly ObjectType[] = ['panel'];
const CIRCUIT: readonly ObjectType[] = ['circuit'];
const DEVICE: readonly ObjectType[] = ['device'];
const WIRING: readonly ObjectType[] = ['device', 'circuit'];

const isCircuit = (o: ModelObject): o is Circuit => o.type === 'circuit';
const isDevice = (o: ModelObject): o is Device => o.type === 'device';
const newCircuit = (o: ModelObject): o is Circuit => isCircuit(o) && isNew(o);
const newDevice = (o: ModelObject): o is Device => isDevice(o) && isNew(o);
const newWiring = (o: ModelObject) => newCircuit(o) || newDevice(o);

const wiringMethod = (c: Circuit) => textOf(codeValue(c, 'wiring_method'));
const RACEWAYS: readonly string[] = ['emt', 'pvc_conduit'];
const inRaceway = (c: Circuit) => RACEWAYS.includes(wiringMethod(c) ?? '');
const sizeRank = (s: string) => WIRE_SIZES.indexOf(s as WireSize);

const devicesOn = (model: ModelDocument, c: Circuit): Device[] =>
  model.objects.filter(
    (o): o is Device => isDevice(o) && live(o) && o.data.attributes.circuit != null && sameId(o.data.attributes.circuit, c.id),
  );

/** Multiwire, as NE2-036 to 038 read it: Shared neutral yes, or Shares a neutral with typed. */
const multiwire = (c: Circuit) =>
  yesNo(c, 'shared_neutral') === true || textOf(codeValue(c, 'shares_neutral_with')) !== null;

/** Any electrical new work: a New panel, circuit or device. */
const electricalWork = (model: ModelDocument) =>
  model.objects.some((o) => (o.type === 'panel' || isCircuit(o) || isDevice(o)) && isNew(o));

// A device is on a wall when its point lies within the wall's thickness of its line (plus 1 in., as a panel).
const WALL_REACH_IN = 1;
function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
const thicknessOf = (w: Wall): number => {
  const t = (w.data.attributes as { thickness?: unknown }).thickness;
  return typeof t === 'number' && Number.isFinite(t) ? t : 0;
};
export function onWall(model: ModelDocument, w: Wall, d: Device): boolean {
  if (!sameLevel(w, d)) return false;
  // EZD-3013: the device's place is worked out from its host; one with no place is on no wall.
  const p = devicePoint(model, d);
  if (p === null) return false;
  return distanceToSegment(p, w.data.geometry.start, w.data.geometry.end) <= thicknessOf(w) + WALL_REACH_IN;
}
const wallsOf = (model: ModelDocument, d: Device): Wall[] =>
  model.objects.filter((o): o is Wall => o.type === 'wall' && live(o) && onWall(model, o, d));

/** The electric utility point serving a fixture (EZD-630 Settled "Which circuit an appliance or HVAC unit is on"). */
const electricPointOf = (model: ModelDocument, f: ModelObject): UtilityPoint | null =>
  model.objects.find(
    (u): u is UtilityPoint =>
      u.type === 'utility_point' &&
      live(u) &&
      u.data.attributes.kind === 'electric' &&
      u.data.attributes.servesObjectId !== null &&
      sameId(u.data.attributes.servesObjectId, f.id),
  ) ?? null;
const circuitById = (model: ModelDocument, id: string | null | undefined): Circuit | null =>
  id == null ? null : (model.objects.find((o): o is Circuit => isCircuit(o) && sameId(o.id, id)) ?? null);

// ---------------------------------------------------------------------------------------------------------------
// Overcurrent protection (NE3-002, 003, 005, 007, 010, 011).

// NE3-002: a circuit's breaker against the small-conductor limit for its wire size and material. Sizes the check text
// does not list pass (NE3-058 and NE3-099 hold them); 14 AWG aluminum has a limit only at 2023 (10 A), else
// cannot-check naming Table 310.16 (EZD-630 Settled "Wire size and material").
function smallConductor(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const c = o as Circuit;
  const wire = c.data.attributes.wire;
  if (wire === undefined) return missing('wire');
  const material = c.data.attributes.material === 'aluminum' ? 'aluminum' : 'copper';
  let max = N.smallConductorMax[material][wire];
  if (material === 'aluminum' && wire === '14') {
    if (ctx.edition !== FBC9) return missing('table_310_16');
    max = N.aluminum14At2023;
  }
  if (max === undefined) return pass;
  const breaker = c.data.attributes.breaker;
  return breaker <= max ? pass : fail({ measure: 'wire_breaker', wire, material, breaker, max });
}

// NE3-003: a breaker of a standard rating; 10 A is standard at 2023 only. A circuit's breaker, and a panel's main.
const standardRatings = (edition: string): readonly number[] =>
  edition === FBC9 ? [N.standardRating2023, ...N.standardRatings] : N.standardRatings;
function standardRating(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const amps = o.type === 'circuit' ? o.data.attributes.breaker : o.type === 'panel' ? o.data.attributes.mainBreaker : null;
  if (amps === null) return pass;
  return standardRatings(ctx.edition).includes(amps) ? pass : fail({ measure: 'standard_rating', breaker: amps });
}

// NE3-005 (as NE2-037): a 240 V circuit is 2-pole; a multiwire one on a 1-pole breaker needs a handle tie.
function handleTie(o: ModelObject): RuleOutcome {
  const c = o as Circuit;
  if (c.data.attributes.poles === 2) return pass;
  const shared = textOf(codeValue(c, 'shares_neutral_with')) !== null ? true : yesNo(c, 'shared_neutral');
  if (shared === null) return missing('shared_neutral');
  if (!shared) return pass;
  const tie = yesNo(c, 'handle_tie');
  if (tie === null) return missing('handle_tie');
  return tie ? pass : fail({ measure: 'handle_tie' });
}

// NE3-007: the top breaker handle at most 6 ft 7 in. A panel not on a wall is asked to be placed first (EZD-630
// Settled "Panel position").
function topHandle(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const p = o as Panel;
  if (panelFrame(ctx.model, p) === null) return missing('panel_position');
  const h = numberOf(codeValue(p, 'top_handle_height'));
  if (h === null) return missing('top_handle_height');
  return h <= N.topHandleMax ? pass : fail({ measure: 'top_handle_height', height: h, max: N.topHandleMax });
}

// NE3-010 and NE3-011 (Settled EZD-634 "NE3-010, 011, 012 panel location"): the room the panel's face looks into.
// NE3-010: a Closet or storage room (EZD-630 Settled: the stricter reading). NE3-011: a bathroom by its fixtures (the
// NE2-006 class), the dwelling rule the same at both editions.
function panelRoom(test: (model: ModelDocument, room: Room) => boolean, measure: string) {
  return (o: ModelObject, ctx: RuleContext): RuleOutcome => {
    const frame = panelFrame(ctx.model, o as Panel);
    if (frame === null) return missing('panel_position');
    if (frame.room === null) return pass;
    return test(ctx.model, frame.room) ? fail({ measure }) : pass;
  };
}
// NE3-012 (EZD-646; vault/build/assumptions/EZD-646.md Settled "Other rules that name stairs"): a panel over the steps
// of a stairway: its point, or the point just in front of its face, inside a live stair's outline on its floor.
const PANEL_FRONT_PROBE_IN = 1;
function overSteps(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const panel = o as Panel;
  const frame = panelFrame(ctx.model, panel);
  const probes: Point[] = [panel.data.geometry.point];
  if (frame !== null)
    probes.push({
      x: frame.face.x + frame.front.x * PANEL_FRONT_PROBE_IN,
      y: frame.face.y + frame.front.y * PANEL_FRONT_PROBE_IN,
    });
  const level = panel.data.level.toLowerCase();
  const over = liveStairs(ctx.model).some(
    (s) => s.data.level.toLowerCase() === level && probes.some((p) => pointInRing(p, stairOutline(s))),
  );
  return over ? fail({ measure: 'over_steps' }) : pass;
}
const inCloset = panelRoom((_m, room) => room.data.attributes.roomType === 'closet', 'closet');
const inBathroom = panelRoom((model, room) => isBathroom(model, room), 'bathroom');

// ---------------------------------------------------------------------------------------------------------------
// Grounding and bonding (NE3-016, 024, 027, 031, 034).

// NE3-016: past the service disconnect, the neutral is isolated. The role is the typed Panel role; else a subpanel is
// one, and a main panel is service equipment unless an outdoor emergency disconnect stands ahead of it (its note:
// 230.85 makes the old main panel a subpanel), read from the project's Outdoor emergency disconnect (NE2-159).
function panelRole(o: Panel, ctx: RuleContext): 'service' | 'subpanel' | null {
  const typed = textOf(codeValue(o, 'panel_role'));
  if (typed === 'service' || typed === 'subpanel') return typed;
  if (isSubpanel(o)) return 'subpanel';
  const ed = ctx.project.emergency_disconnect;
  if (ed === 'none') return 'service';
  if (ed === 'outdoor_main_breaker' || ed === 'outdoor_disconnect_switch') return 'subpanel';
  return null;
}
function neutralIsolated(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const p = o as Panel;
  const role = panelRole(p, ctx);
  if (role === null) return missing('panel_role');
  if (role === 'service') return pass;
  const isolated = yesNo(p, 'neutral_isolated');
  if (isolated === null) return missing('neutral_isolated');
  return isolated ? pass : fail({ measure: 'neutral_isolated' });
}

// NE3-024 (Settled EZD-634): a Checklist item with the electrode conductor size for the service.
function electrodeConductor(o: ModelObject): RuleOutcome {
  const s = (o as Panel).data.attributes.serviceSize;
  if (s === null) return missing('service_size');
  const n = N.gec[s];
  if (n === undefined) return missing('table_250_66');
  return fail({ measure: 'gec', n, s });
}

// NE3-027 (Settled EZD-634): plastic water piping passes; metal gives the bonding jumper size for the service.
const METAL_PIPE: readonly string[] = ['copper', 'galvanized'];
function waterBond(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const material = textOf(ctx.project.water_pipe_material);
  if (material === null) return missing('water_pipe_material');
  if (!METAL_PIPE.includes(material)) return pass;
  const s = (o as Panel).data.attributes.serviceSize;
  if (s === null) return missing('service_size');
  const n = N.waterBond[s];
  if (n === undefined) return missing('table_250_102');
  return fail({ measure: 'water_bond', n, s });
}

// NE3-031 (Settled EZD-634): 30 A or less passes; above, a Checklist item with the equipment ground size.
function equipmentGround(o: ModelObject): RuleOutcome {
  const b = (o as Circuit).data.attributes.breaker;
  if (b <= N.egcBuiltInMax) return pass;
  const row = N.egc.find(([max]) => b <= max);
  if (row === undefined) return missing('table_250_122');
  return fail({ measure: 'egc', n: row[1], b });
}

// NE3-034: a New range, cooktop or dryer, or one on a New circuit, needs a 4-wire circuit. Its circuit is its electric
// point's (EZD-630 Settled). The value lives on the circuit, so the circuit is asked; a New appliance with no electric
// point, or a point with no circuit, is told so on the appliance (as NE2-059). An existing 3-wire circuit warns, since a
// new or relocated appliance outlet is new circuit work (its note); the user may accept it with a note.
// EZD-667 (Q-0791; phase-58 EZD-667 "NE3-034 (EZD-634; wall oven)"): and the wall oven (its applies_to "oven").
const FOUR_WIRE_KINDS: ReadonlySet<string> = new Set(['range', 'cooktop', 'dryer', 'wall_oven']);
const isFourWireAppliance = (o: ModelObject): o is Fixture => o.type === 'fixture' && FOUR_WIRE_KINDS.has(o.data.attributes.kind);
/** The live ranges, cooktops and dryers whose electric point is on the circuit. */
const appliancesOn = (model: ModelDocument, c: Circuit): Fixture[] =>
  model.objects.filter((f): f is Fixture => {
    if (!isFourWireAppliance(f) || !live(f)) return false;
    const id = electricPointOf(model, f)?.data.attributes.circuit;
    return id != null && sameId(id, c.id);
  });
function fourWireApplies(o: ModelObject, ctx: RuleContext): boolean {
  if (!live(o)) return false;
  if (isFourWireAppliance(o)) return isNew(o) && circuitById(ctx.model, electricPointOf(ctx.model, o)?.data.attributes.circuit) === null;
  if (!isCircuit(o)) return false;
  const served = appliancesOn(ctx.model, o);
  return served.length > 0 && (isNew(o) || served.some(isNew));
}
function fourWire(o: ModelObject, ctx: RuleContext): RuleOutcome {
  if (o.type === 'fixture') return electricPointOf(ctx.model, o) === null ? missing('electric_point') : missing('circuit');
  const three = yesNo(o, 'existing_three_wire');
  if (three === null) return missing('existing_three_wire');
  return three ? fail({ measure: 'four_wire' }) : pass;
}

// ---------------------------------------------------------------------------------------------------------------
// Wiring (NE3-041, 047) and conductors (NE3-055, 056).

// NE3-041: a wall holding a New device is asked its framing; metal studs need bushings and plates (a Checklist item).
const wallWithNewDevice = (o: ModelObject, ctx: RuleContext): boolean =>
  o.type === 'wall' && live(o) && ctx.model.objects.some((d) => newDevice(d) && onWall(ctx.model, o, d));
function metalStuds(o: ModelObject): RuleOutcome {
  const f = textOf(codeValue(o, 'framing_material'));
  if (f === null) return missing('framing_material');
  return f === 'metal' ? fail({ measure: 'metal_studs' }) : pass;
}

// NE3-047: a New ceiling light or fan in a room with an ACT grid (its needs value is the model's ACT grid) needs
// independent support wires; elsewhere it passes. The value is the drawing's, so it is never missing.
const CEILING_DEVICES: ReadonlySet<string> = new Set(['recessed_light', 'ceiling_fan']);
const isCeilingDevice = isDeviceOf(CEILING_DEVICES);
const actRoomIds = (model: ModelDocument): Set<string> =>
  new Set(
    model.objects
      .filter((o): o is Extract<ModelObject, { type: 'act_grid' }> => o.type === 'act_grid' && live(o))
      .map((g) => g.data.geometry.roomId.toLowerCase()),
  );
function actSupport(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const ids = actRoomIds(ctx.model);
  const inGrid = deviceRooms(ctx.model, o as Device).some((r) => ids.has(r.id.toLowerCase()));
  return inGrid ? fail({ measure: 'act_support' }) : pass;
}

// NE3-055 (Settled EZD-634): the main panel's typed Service conductors against the 83 percent rows for its rating,
// read as NE2-160 reads it (Main breaker, else Service size), so the two rules of one result never disagree. NE2-160
// leads the service conductors group and drops this result when both fail.
function serviceConductors(o: ModelObject): RuleOutcome {
  const p = o as Panel;
  const s = p.data.attributes.mainBreaker ?? p.data.attributes.serviceSize;
  if (s === null) return missing('service_size');
  const size = conductorSize(codeValue(p, 'service_conductors'));
  if (size === null) return missing('service_conductors');
  const material = textOf(codeValue(p, 'service_conductor_material'));
  if (material !== 'copper' && material !== 'aluminum') return missing('service_conductor_material');
  const required = NEC_100_230_4_NUMBERS.serviceConductors[material][s];
  if (required === undefined) return missing('table_310_12');
  return sizeRank(size) >= sizeRank(required)
    ? pass
    : fail({ measure: 'service_conductors', size, required, material, service: s });
}

// NE3-056 (EZD-630 Settled: a Checklist item once its values are typed): a New circuit through the attic above 86 F
// needs its ampacity corrected; Table 310.15(B)(1) is not transcribed, so the result names the temperature only.
function ambient(o: ModelObject): RuleOutcome {
  const attic = yesNo(o, 'runs_through_attic');
  if (attic === null) return missing('runs_through_attic');
  if (!attic) return pass;
  const t = numberOf(codeValue(o, 'design_ambient_temp'));
  if (t === null) return missing('design_ambient_temp');
  return t > N.ambientBase ? fail({ measure: 'ambient', t }) : pass;
}

// ---------------------------------------------------------------------------------------------------------------
// The rules.

const inWork = (o: ModelObject, ctx: RuleContext) => panelInWork(ctx.model, o);
const subInWork = (o: ModelObject, ctx: RuleContext) => isSubpanel(o) && panelInWork(ctx.model, o);
// NE3-024 (Settled EZD-634 "for a New or upgraded service"): a New main panel or its Service upgrade case.
const newOrUpgradedService = (o: ModelObject) =>
  isMainPanel(o) && live(o) && (isNew(o) || o.data.attributes.loadCalc?.case === 'service_upgrade');
const service = (id: string) => each(id, PANEL, (o) => serviceWork(o));
const twoUnit = (ctx: RuleContext) => ctx.project.dwelling_type === 'two_family' || ctx.project.dwelling_type === 'townhouse';
const outdoorOrWet = (model: ModelDocument, d: Device) => deviceLocation(model, d) === 'wet';
const raceOutdoors = (o: ModelObject, ctx: RuleContext) =>
  newCircuit(o) && inRaceway(o) && devicesOn(ctx.model, o).some((d) => outdoorOrWet(ctx.model, d));
const HVAC_AIR: ReadonlySet<string> = new Set(['return', 'air_handler']);
const holdsAirSpace = (model: ModelDocument) =>
  model.objects.some(
    (o) =>
      live(o) &&
      ((o.type === 'hvac' && HVAC_AIR.has(o.data.attributes.kind)) || (o.type === 'duct_run' && o.data.attributes.kind === 'return')),
  );

const RULES_ALL: readonly CodeRule[] = [
  once('NE3-001', CIRCUIT, newCircuit),
  rule({
    id: 'NE3-002',
    appliesTo: CIRCUIT,
    when: newCircuit,
    test: smallConductor,
    // Wire against breaker (EZD-630 Settled "One result for one defect"): after NE2-016, 071, 073, 089, NE3-002 leads
    // NE3-058 and NE3-099.
    replaces: [{ ruleId: 'NE3-058' }, { ruleId: 'NE3-099' }],
  }),
  rule({ id: 'NE3-003', appliesTo: ['circuit', 'panel'], when: (o, ctx) => newCircuit(o) || inWork(o, ctx), test: standardRating }),
  once('NE3-004', CIRCUIT, newCircuit),
  rule({ id: 'NE3-005', appliesTo: CIRCUIT, when: newCircuit, test: handleTie }),
  each('NE3-006', PANEL, subInWork),
  rule({ id: 'NE3-007', appliesTo: PANEL, when: inWork, test: topHandle }),
  each('NE3-008', PANEL, (o, ctx) => twoUnit(ctx) && inWork(o, ctx)),
  each('NE3-009', PANEL, inWork),
  rule({ id: 'NE3-010', appliesTo: PANEL, when: inWork, test: inCloset }),
  rule({ id: 'NE3-011', appliesTo: PANEL, when: inWork, test: inBathroom }),
  rule({ id: 'NE3-012', appliesTo: PANEL, when: inWork, test: overSteps }),
  each('NE3-013', PANEL, inWork),
  each('NE3-014', PANEL, inWork),
  service('NE3-015'),
  rule({ id: 'NE3-016', appliesTo: PANEL, when: inWork, test: neutralIsolated }),
  service('NE3-017'),
  notChecked('NE3-018'),
  service('NE3-019'),
  service('NE3-020'),
  service('NE3-021'),
  service('NE3-022'),
  service('NE3-023'),
  rule({ id: 'NE3-024', appliesTo: PANEL, when: newOrUpgradedService, test: electrodeConductor }),
  service('NE3-025'),
  service('NE3-026'),
  // "Service upgrade or panel change", as NE3-019: service work, not a main panel that only gains a New circuit.
  rule({ id: 'NE3-027', appliesTo: PANEL, when: (o) => serviceWork(o), test: waterBond }),
  once(
    'NE3-028',
    ['utility_point'],
    (o, ctx) => o.type === 'utility_point' && o.data.attributes.kind === 'gas' && electricalWork(ctx.model),
  ),
  once('NE3-029', CIRCUIT, newCircuit),
  once('NE3-030', WIRING, newWiring),
  rule({ id: 'NE3-031', appliesTo: CIRCUIT, when: newCircuit, test: equipmentGround }),
  once('NE3-032', DEVICE, (o, ctx) => {
    if (!newDevice(o)) return false;
    if (isReceptacle(o) && yesNo(o, 'replacement') === true) return true;
    const c = circuitOf(ctx.model, o);
    return c !== null && (c.data as { status?: unknown }).status === 'existing';
  }),
  once('NE3-033', DEVICE, newDevice),
  rule({ id: 'NE3-034', appliesTo: ['fixture', 'circuit'], when: fourWireApplies, test: fourWire }),
  each('NE3-035', PANEL, subInWork),
  once('NE3-036', DEVICE, (o, ctx) => {
    if (!newDevice(o) || !isReceptacle(o)) return false;
    const c = circuitOf(ctx.model, o);
    return c !== null && ['emt', 'mc_cable'].includes(wiringMethod(c) ?? '');
  }),
  once('NE3-037', DEVICE, newDevice),
  once('NE3-038', CIRCUIT, newCircuit),
  once('NE3-039', WIRING, newWiring),
  once('NE3-040', WIRING, newWiring),
  rule({ id: 'NE3-041', appliesTo: ['wall'], when: wallWithNewDevice, test: metalStuds }),
  once('NE3-042', WIRING, newWiring),
  notChecked('NE3-043'),
  once('NE3-044', DEVICE, (o, ctx) => newDevice(o) && wallsOf(ctx.model, o).some((w) => yesNo(w, 'masonry_wall') === true)),
  once('NE3-045', CIRCUIT, (o) => {
    if (!newCircuit(o) || !inRaceway(o)) return false;
    const wire = o.data.attributes.wire;
    return wire !== undefined && sizeRank(wire) >= sizeRank(N.bushingFrom);
  }),
  once('NE3-046', CIRCUIT, raceOutdoors),
  rule({ id: 'NE3-047', appliesTo: DEVICE, when: (o) => isCeilingDevice(o) && isNew(o), test: actSupport }),
  once('NE3-048', WIRING, newWiring),
  once('NE3-049', CIRCUIT, (o) => newCircuit(o) && multiwire(o)),
  once('NE3-050', DEVICE, newDevice),
  once('NE3-051', DEVICE, newDevice),
  once('NE3-052', WIRING, newWiring),
  once('NE3-053', WIRING, (o, ctx) => newWiring(o) && holdsAirSpace(ctx.model)),
  once('NE3-054', CIRCUIT, raceOutdoors),
  rule({
    id: 'NE3-055',
    appliesTo: PANEL,
    when: (o, ctx) => isMainPanel(o) && (inWork(o, ctx) || serviceWork(o)),
    test: serviceConductors,
  }),
  rule({ id: 'NE3-056', appliesTo: CIRCUIT, when: newCircuit, test: ambient }),
];

/** Every rule NE3-001 to NE3-056, as registered for both editions. */
export const NEC_240_410_1_RULES: readonly CodeRule[] = RULES_ALL;

/** The NEC rule set NE3-001 to NE3-056 for each edition given. */
export function necRuleSets240410Part1(editions: readonly string[]): RuleSet[] {
  return editions.map((edition) => ({ code: 'NEC', edition, rules: RULES_ALL }));
}
