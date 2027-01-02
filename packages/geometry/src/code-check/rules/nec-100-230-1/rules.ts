// EZD-630 (phase-06 EZD-630; 09c Code check engine, Code rules catalog; R26 R34; AC-EZD-630-1..4; vault/build/
// assumptions/EZD-630.md Settled rows for EZD-630 to EZD-639 and for EZD-630, and its Open rows): catalog rules
// NE2-001 to NE2-047 (vault/spec/code-rules.json): NEC Art. 100 to 210.8(A)(3) and the Florida amendments before them.
// 18 Automatic and 10 Needs data rules, each with its test and the numbers of the catalog's check text, and 19
// Reminders, each with the trigger that makes it appear. Pure.
//
// Sections per edition come from the catalog's section_now (8th Edition with the 2020 NEC) and section_next (9th
// Edition with the 2023 NEC) columns, the code volume from its code column (NE2-001 to 003 and 005 are FBC-R, NE2-004
// FBC-B) and the link from its url column. The catalog itself is never imported at run time (CLAUDE.md rule 11):
// ./nec-100-230-1.test.ts compares this table with it. NE2-005 and NE2-024 are new in the 9th Edition (2023 NEC), so
// they are registered for the 9th only (Settled "Edition sentinels for NEC").
//
// Reminder triggers (Settled "Reminder triggers for NEC"; once = on the first object in model order that meets it):
//   NE2-001 (whole dwelling), 002: a New device, circuit or panel.
//   NE2-009 (whole dwelling): the same, when the project's dwelling type is two-family or townhouse.
//   NE2-013: a New device, panel, appliance or HVAC unit. NE2-015: a New device or panel. NE2-017: a New panel,
//     circuit or device.
//   NE2-018, 024 (9th), 026, 030 (panel Reminders): a New panel, or a panel with a New circuit on it.
//   NE2-029: such a panel placed on an outside face (no room in front of it). NE2-031: such a panel facing a Garage
//   or, EZD-651 (Q-0789; its applies_to "garages, carports"), a Carport.
//   NE2-033, 034: a New circuit. NE2-035: a New receptacle or light.
//   NE2-038, 039 (multiwire): a circuit with Shared neutral yes or Shares a neutral with set.
// Not checked (registered, never run, listed in the closing line; app/src/lib/code-check/not-checked/
// nec-100-230-1.ts): NE2-004 (buildings other than one- and two-family), NE2-040 (one voltage system is all the model
// holds).
// EZD-670 (Q-0791; vault/build/assumptions/EZD-670.md): NE2-005 runs (9th Edition only) on each Sunroom room in the
// alteration scope and asks for its Sunroom category; the exemption it states is read by NE2-092 to 096
// (../nec-100-230-3). A receptacle in a Porch or lanai room is outdoors for NE2-047.
import { fixtureOutline } from '../../../fixtures/fixtures';
import { pointInRing } from '../../../rooms/area';
import type { ModelDocument, ModelObject, ObjectType, Point } from '../../../schema';
import type { CodeRule, RuleContext, RuleOutcome, RuleSet, RuleTrigger, RuleType } from '../../engine';
import { alterationScope, type AlterationScope } from '../../scope';
import { sunroomCategory } from '../../../schema';
import {
  circuitOf,
  codeValue,
  deviceRooms,
  gfciProtected,
  isBathroom,
  isFixtureOf,
  isKitchen,
  isLaundry,
  isNew,
  devicePoint,
  isReceptacle,
  isSwitch,
  live,
  numberOf,
  outdoorsIn,
  sameId,
  sameLevel,
  switchLeg,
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
import {
  HEIGHT_EXCEPTION_AMPS,
  WORKING_HEIGHT_IN,
  dedicatedSpaceIntruders,
  floorObstacles,
  frontBox,
  lowestOver,
  panelDepth,
  panelFrame,
  panelWidth,
  wallPieces,
  workingSpaceClear,
  workingWindow,
  type Obstacle,
  type Panel,
} from './panel';

export const FBC8 = 'fbc8_nec2020';
export const FBC9 = 'fbc9_nec2023';

// ---------------------------------------------------------------------------------------------------------------
// The catalog's numbers (check text and notes of each rule).

export const NEC_100_230_1_NUMBERS = {
  // NE2-016 note: the 60 C copper ampacities, 14 AWG 15 A, 12 AWG 20 A, 10 AWG 30 A, 8 AWG 40 A, 6 AWG 55 A.
  ampacity60: { '14': 15, '12': 20, '10': 30, '8': 40, '6': 55 } as Readonly<Record<string, number>>,
  // NE2-043 (and the 210.8 locations it measures for): 6 ft.
  gfciReachIn: 72,
  // NE2-011: kitchen work surfaces 12 in. or wider get the countertop receptacle rules.
  countertopMinIn: 12,
  // NE2-020 to 022 (./panel.ts): 36 in. deep, 30 in. wide, 6 ft 6 in. high; the 200 A existing-panel exception.
  workingHeightIn: WORKING_HEIGHT_IN,
  heightExceptionAmps: HEIGHT_EXCEPTION_AMPS,
} as const;
const N = NEC_100_230_1_NUMBERS;

// A receptacle serves a countertop when its point lies within this of the piece's outline (as EZD-636 reads NE2-050).
const COUNTERTOP_REACH_IN = 12;
// A receptacle is behind an appliance when its point lies within this of the appliance's outline (the appliance's
// back sits at the wall face and the box is in the wall; EZD-635's cover reach).
const BEHIND_REACH_IN = 6;

// The names a cannot-check result gives: the inspector's own field labels (en.ts office.code_object.field.*,
// office.electrical.circuit.wire_label, office.left_panel.field.room_type), so the two read alike; and the cannot-
// check texts of the Settled rows.
export const NEC_100_230_1_NEED = {
  listed_hvac: 'Listed HVAC equipment',
  electric_point: 'Electric point',
  sunroom_category: 'Sunroom category',
  room_type: 'Room type',
  surface_type: 'Surface',
  gfci_location: 'GFCI device location',
  available_fault_current: 'Available fault current',
  short_circuit_rating: 'Short-circuit rating',
  wire: 'Wire',
  ampacity: 'Wire ampacity (Table 310.16)',
  panel_position: 'Panel position',
  ceiling_height: 'Ceiling height',
  panel_width: 'Panel width',
  panel_depth: 'Panel depth',
  equipment_location: 'Equipment location',
  location_class: 'Location',
  enclosure_type: 'Enclosure type',
  shared_neutral: 'Shared neutral (multiwire)',
  shares_neutral_with: 'Shares a neutral with',
  handle_tie: '2-pole or handle-tied breaker',
  two_circuits: 'Fed by two circuits',
} as const;
type NeedKey = keyof typeof NEC_100_230_1_NEED;
const missing = (key: NeedKey): RuleOutcome => ({ status: 'missing', need: NEC_100_230_1_NEED[key] });
const pass: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });

// ---------------------------------------------------------------------------------------------------------------
// The catalog's columns for the range.

type Meta = { code: string; type: RuleType; trigger: RuleTrigger; now: string; next: string; url: string | null };
const A: RuleType = 'automatic';
const D: RuleType = 'needs_data';
const R: RuleType = 'reminder';
const ICC_R = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-34-general-requirements';
const ECM_CLEAR = 'https://www.ecmweb.com/national-electrical-code/code-basics/article/21259374/nec-requirements-for-working-clearances';
const HOLT_GFCI = 'https://mikeholt.com/files/PDF/23_CC_210.8.pdf';
const HOLT_210_52 = 'https://www.mikeholt.com/files/PDF/23_UNEC1_210.52.pdf';
const m = (type: RuleType, now: string, url: string | null = null, code = 'NEC', trigger: RuleTrigger = 'new_work'): Meta => ({
  code,
  type,
  trigger,
  now,
  next: now,
  url,
});

export const NEC_100_230_1_META: Readonly<Record<string, Meta>> = {
  'NE2-001': m(R, 'E3401.1', ICC_R, 'FBC-R', 'whole_dwelling'),
  'NE2-002': m(R, 'E3401.4', ICC_R, 'FBC-R'),
  'NE2-003': m(D, 'E3408.1', ICC_R, 'FBC-R'),
  'NE2-004': m(R, '2701.1', 'https://codes.iccsafe.org/content/FLBC2023P1/chapter-27-electrical', 'FBC-B', 'whole_dwelling'),
  'NE2-005': m(
    D,
    'R301.2.1.1.1',
    'https://www.floridabuilding.org/fbc/thecode/2026_Code_Development/Analysis_Code_Changes/Analysis_of_changes_9th_Edition-2026-FBC-Residential.pdf',
    'FBC-R',
  ),
  'NE2-006': m(A, '100 (Bathroom)'),
  'NE2-007': m(A, '100 (Kitchen)'),
  'NE2-008': m(A, '100 (Habitable Room)', null, 'NEC', 'change_of_use'),
  'NE2-009': m(R, '100 (Dwelling Unit)', null, 'NEC', 'whole_dwelling'),
  'NE2-010': m(A, '100 (Laundry Area)', HOLT_210_52),
  'NE2-011': m(D, '100 (Countertop)', HOLT_210_52),
  'NE2-012': m(D, '100 (Readily Accessible)', HOLT_GFCI),
  'NE2-013': m(R, '110.3(B)'),
  'NE2-014': m(D, '110.9 / 110.10'),
  'NE2-015': m(R, '110.12'),
  'NE2-016': m(A, '110.14(C)'),
  'NE2-017': m(R, '110.14(D)'),
  'NE2-018': m(R, '110.21(B) / 110.22(A)', 'https://captaincode2020.leviton.com/node/155'),
  'NE2-019': m(A, '110.26', 'https://captaincode2023.leviton.com/node/301'),
  'NE2-020': m(A, '110.26(A)(1)', ECM_CLEAR),
  'NE2-021': m(A, '110.26(A)(2)', ECM_CLEAR),
  'NE2-022': m(A, '110.26(A)(3)', ECM_CLEAR),
  'NE2-023': m(D, '110.26(A)(4)', ECM_CLEAR),
  'NE2-024': m(R, '110.26(A)(6)'),
  'NE2-025': m(A, '110.26(B)', ECM_CLEAR),
  'NE2-026': m(R, '110.26(C)(1)', ECM_CLEAR),
  'NE2-027': m(A, '110.26(D)', ECM_CLEAR),
  'NE2-028': m(A, '110.26(E)(1)', ECM_CLEAR),
  'NE2-029': m(R, '110.26(E)(2)', ECM_CLEAR),
  'NE2-030': m(R, '110.27(A)'),
  'NE2-031': m(R, '110.27(B)'),
  'NE2-032': m(D, '110.28'),
  'NE2-033': m(R, '200.4(B)'),
  'NE2-034': m(R, '200.6 / 200.7'),
  'NE2-035': m(R, '200.11'),
  'NE2-036': m(A, '210.4(A)'),
  'NE2-037': m(D, '210.4(B)'),
  'NE2-038': m(R, '210.4(C)'),
  'NE2-039': m(R, '210.4(D)'),
  'NE2-040': m(R, '210.5(C)'),
  'NE2-041': m(D, '210.7'),
  'NE2-042': m(D, '210.8 (intro)', HOLT_GFCI),
  'NE2-043': m(A, '210.8 (intro)', HOLT_GFCI),
  'NE2-044': m(A, '210.8(A)', 'https://captaincode2020.leviton.com/node/119'),
  'NE2-045': m(A, '210.8(A)(1)', HOLT_GFCI),
  'NE2-046': m(A, '210.8(A)(2)', HOLT_GFCI),
  'NE2-047': m(A, '210.8(A)(3)', HOLT_GFCI),
};

/** New in the 2023 NEC / 9th Edition: registered for the 9th Edition only. */
export const NINTH_EDITION_ONLY: ReadonlySet<string> = new Set(['NE2-005', 'NE2-024']);

/** Registered, never run: the model cannot draw their object or trigger (listed in the closing "not checked" line). */
export const NOT_CHECKED_IDS: readonly string[] = ['NE2-004', 'NE2-040'];

const sectionOf = (id: string) => `${id} ${NEC_100_230_1_META[id]?.now ?? ''}`.trim();

// ---------------------------------------------------------------------------------------------------------------
// Model readings.

type Hvac = Extract<ModelObject, { type: 'hvac' }>;
type UtilityPoint = Extract<ModelObject, { type: 'utility_point' }>;

const isPanel = (o: ModelObject): o is Panel => o.type === 'panel';
const isCircuit = (o: ModelObject): o is Circuit => o.type === 'circuit';
const isDevice = (o: ModelObject): o is Device => o.type === 'device';
const LIGHT_KINDS: ReadonlySet<string> = new Set(['recessed_light', 'ceiling_fan']);
const isLight = (o: ModelObject): o is Device => isDevice(o) && LIGHT_KINDS.has(o.data.attributes.kind);
const APPLIANCE_KINDS: ReadonlySet<string> = new Set([
  'cooktop',
  'range',
  'hood',
  'refrigerator',
  'dishwasher',
  'disposal',
  'washer',
  'dryer',
  'water_heater',
]);
// The appliances a receptacle can hide behind (NE2-012's examples: refrigerator, dishwasher, washer; and the range,
// dryer and disposal NE2-042 names).
const HIDING_KINDS: ReadonlySet<string> = new Set(['refrigerator', 'dishwasher', 'washer', 'dryer', 'range', 'disposal']);
const SINK_KINDS: ReadonlySet<string> = new Set(['sink', 'lavatory']);
const TUB_SHOWER_KINDS: ReadonlySet<string> = new Set(['tub', 'shower_prefab']);

const isElectricalWork = (o: ModelObject) => isNew(o) && (isDevice(o) || isCircuit(o) || isPanel(o));
const circuitsOf = (model: ModelDocument, p: Panel) =>
  model.objects.filter((o): o is Circuit => isCircuit(o) && live(o) && sameId(o.data.attributes.panel, p.id));
// A panel Reminder's trigger: a New panel, or a New circuit on it.
const panelInWork = (o: ModelObject, model: ModelDocument): o is Panel =>
  isPanel(o) && (isNew(o) || circuitsOf(model, o).some(isNew));
const multiwire = (o: ModelObject) =>
  isCircuit(o) && (yesNo(o, 'shared_neutral') === true || textOf(codeValue(o, 'shares_neutral_with')) !== null);

/** The room a fixture, HVAC unit or point is in: the room holding its center; null outdoors. */
const roomHolding = (model: ModelDocument, self: ModelObject, p: Point): Room | null =>
  model.objects.find(
    (o): o is Room => o.type === 'room' && live(o) && sameLevel(o, self) && pointInRing(p, o.data.geometry.boundary),
  ) ?? null;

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

function rule(s: Spec): CodeRule {
  const meta = NEC_100_230_1_META[s.id];
  if (meta === undefined) throw new Error(`EZD-630: ${s.id} is not in the range`);
  const r: CodeRule = {
    id: s.id,
    code: meta.code,
    type: meta.type,
    trigger: meta.trigger,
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

/** A rule whose object or trigger the model does not hold: registered, never run, listed as not checked. */
const notChecked = (id: string, test?: CodeRule['test']) => rule(test ? { id, appliesTo: [], test } : { id, appliesTo: [] });

// ---------------------------------------------------------------------------------------------------------------
// NE2-006, 007, 008, 010: the NEC room classes (Settled "Definitions NE2-006, 007, 008, 010"). The result is an
// information note where the fixtures make a room a class its type does not say.

const classNote = (cls: string, holds: (model: ModelDocument, r: Room) => boolean, typed: string) =>
  (o: ModelObject, ctx: RuleContext): RuleOutcome => {
    const r = o as Room;
    return r.data.attributes.roomType !== typed && holds(ctx.model, r) ? fail({ class: cls }) : pass;
  };

// NE2-008 (change of use only): a room whose type is not set (or Other) cannot be told habitable or not.
function habitable(o: ModelObject): RuleOutcome {
  const t = (o as Room).data.attributes.roomType;
  return t === null || t === 'other' ? missing('room_type') : pass;
}

// ---------------------------------------------------------------------------------------------------------------
// GFCI (NE2-003, 043 to 047). One result for one defect (Settled "One result for one defect"): the GFCI group is
// listed under its first failing id in catalog order; the result names the later ones, and drops theirs.

const GFCI_GROUP_LATER = [
  'NE2-048',
  'NE2-049',
  'NE2-050',
  'NE2-051',
  'NE2-052',
  'NE2-053',
  'NE2-054',
  'NE2-055',
  'NE2-056',
  'NE2-059',
  'NE2-060',
  'NE2-061',
  'NE4-011',
  'NE4-094',
  'NE4-099',
];
const MINE_GFCI = ['NE2-043', 'NE2-044', 'NE2-045', 'NE2-046', 'NE2-047'];
// Rules after `id` in the group: this slot's own (their failures carry measure gfci), NE3-138 (built by EZD-636; its
// failure has no measure) and the later tickets' ids (held to measure gfci).
function gfciReplaces(id: string): CodeRule['replaces'] {
  const mine = MINE_GFCI.slice(MINE_GFCI.indexOf(id) + 1).map((ruleId) => ({ ruleId, measure: 'gfci' }));
  return [...mine, ...GFCI_GROUP_LATER.map((ruleId) => ({ ruleId, measure: 'gfci' })), { ruleId: 'NE3-138' }];
}

// Segment a-b crosses the inside of a convex outline over more than a hair (Cyrus-Beck).
function crosses(a: Point, b: Point, poly: readonly Point[]): boolean {
  const c = { x: poly.reduce((s, p) => s + p.x, 0) / poly.length, y: poly.reduce((s, p) => s + p.y, 0) / poly.length };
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

const distanceTo = (p: Point, outline: readonly Point[]) => {
  const q = closestOn(p, outline);
  return Math.hypot(q.x - p.x, q.y - p.y);
};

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

/**
 * NE2-043 (Settled "Distances within 6 ft"): the shortest cord path from the receptacle to the nearest sink, tub or
 * shower outline on its floor. The path crosses no wall but through a door opening, and at the 9th Edition (2023
 * NEC) also a window opening; it goes straight, or by way of one such opening. Height is not counted.
 */
export function cordPath(model: ModelDocument, d: Device, edition: string): number {
  const windowsOpen = edition === FBC9;
  const a = devicePoint(model, d);
  // EZD-3013: a device with no place has no cord path.
  if (a === null) return Infinity;
  const pieces: Point[][] = [];
  for (const w of model.objects) {
    if (w.type !== 'wall' || !live(w) || !sameLevel(w, d)) continue;
    // The receptacle's own wall (its point lies in it) does not block its cord.
    for (const p of wallPieces(w, model.objects, windowsOpen)) if (!pointInRing(a, p)) pieces.push(p);
  }
  const clear = (p: Point, q: Point) => !pieces.some((piece) => crosses(p, q, piece));
  const targets: Point[][] = [];
  const vias: Point[] = [];
  for (const o of model.objects) {
    if (!live(o) || !sameLevel(o, d)) continue;
    if (isFixtureOf(SINK_KINDS)(o) || isFixtureOf(TUB_SHOWER_KINDS)(o)) targets.push(fixtureOutline(o.data));
    else if (o.type === 'tile_shower') targets.push([...o.data.geometry.footprint]);
    else if (o.type === 'opening' && (o.data.attributes.kind === 'door' || (windowsOpen && o.data.attributes.kind === 'window')))
      vias.push(o.data.geometry.center);
  }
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

/** The GFCI rules of this slot (in catalog order) whose location holds for the receptacle. */
function gfciReasons(model: ModelDocument, d: Device, edition: string): string[] {
  const out: string[] = [];
  const rooms = deviceRooms(model, d);
  if (cordPath(model, d, edition) <= N.gfciReachIn + tol) out.push('NE2-043');
  // EZD-2243: and a dedicated receptacle on a 2-pole circuit (the range or dryer receptacle the check text names).
  if (is240Receptacle(model, d) && inGfciLocation(model, d, edition)) out.push('NE2-044');
  if (rooms.some((r) => isBathroom(model, r))) out.push('NE2-045');
  if (rooms.some((r) => r.data.attributes.roomType === 'garage')) out.push('NE2-046');
  if (outdoorsIn(rooms)) out.push('NE2-047'); // EZD-670: a Porch or lanai room is outdoors.
  return out;
}

const gfciRule = (id: string) =>
  rule({
    id,
    appliesTo: ['device'],
    when: (o) => isReceptacle(o) && live(o),
    test: (o, ctx) => {
      const d = o as Device;
      const reasons = gfciReasons(ctx.model, d, ctx.edition);
      if (!reasons.includes(id) || gfciProtected(ctx.model, d)) return pass;
      const later = reasons.slice(reasons.indexOf(id) + 1);
      return fail(later.length > 0 ? { measure: 'gfci', also: later.map(sectionOf).join(', ') } : { measure: 'gfci' });
    },
    replaces: gfciReplaces(id),
  });

// NE2-003 (Florida E3408.1): a New outdoor condenser or heat pump outlet needs GFCI unless the unit is listed HVAC
// equipment. Its GFCI comes from the electric point that serves it (its protection, or its circuit's).
const hasGfci = (p: unknown) => p === 'gfci' || p === 'dual';
function outdoorHvacGfci(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const listed = yesNo(o, 'listed_hvac');
  if (listed === null) return missing('listed_hvac');
  if (listed) return pass;
  const point = ctx.model.objects.find(
    (u): u is UtilityPoint =>
      u.type === 'utility_point' &&
      live(u) &&
      u.data.attributes.kind === 'electric' &&
      u.data.attributes.servesObjectId !== null &&
      sameId(u.data.attributes.servesObjectId, o.id),
  );
  if (point === undefined) return missing('electric_point');
  if (hasGfci(point.data.attributes.protection)) return pass;
  const cid = point.data.attributes.circuit;
  const c = cid == null ? undefined : ctx.model.objects.find((x): x is Circuit => isCircuit(x) && sameId(x.id, cid));
  return c !== undefined && hasGfci(c.data.attributes.protection) ? pass : fail({ measure: 'gfci' });
}
const isOutdoorCondenser = (o: ModelObject, ctx: RuleContext) =>
  o.type === 'hvac' && isNew(o) && o.data.attributes.kind === 'condenser' && roomHolding(ctx.model, o, (o as Hvac).data.geometry.center) === null;

// NE2-012 and NE2-042 (Settled "One result for one defect": GFCI device readily accessible, NE2-012 first): a New
// receptacle behind an appliance that is GFCI protected or in a GFCI location. The GFCI device must not be that
// receptacle: GFCI device location receptacle warns; breaker or dead front passes.
function hiddenBehindAppliance(model: ModelDocument, d: Device): boolean {
  const p = devicePoint(model, d);
  if (p === null) return false;
  return model.objects.some((o) => {
    if (!isFixtureOf(HIDING_KINDS)(o) || !live(o) || !sameLevel(o, d)) return false;
    return distanceTo(p, fixtureOutline(o.data)) <= BEHIND_REACH_IN + tol;
  });
}
const accessibleApplies = (o: ModelObject, ctx: RuleContext) =>
  isReceptacle(o) &&
  isNew(o) &&
  hiddenBehindAppliance(ctx.model, o) &&
  (gfciProtected(ctx.model, o) || inGfciLocation(ctx.model, o, ctx.edition));
function gfciAccessible(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const c = circuitOf(ctx.model, d);
  const where = textOf(codeValue(d, 'gfci_location')) ?? (c === null ? null : textOf(codeValue(c, 'gfci_location')));
  if (where === null) return missing('gfci_location');
  return where === 'receptacle' ? fail({ measure: 'gfci_accessible' }) : pass;
}

// ---------------------------------------------------------------------------------------------------------------
// NE2-011: a receptacle on a countertop. Surface none beside a kitchen countertop 12 in. or wider warns: both kinds of
// surface get the countertop receptacle rules there.

// The narrowest width of an outline (the least, over its edges, of its extent across that edge).
function narrowest(outline: readonly Point[]): number {
  let least = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i] as Point;
    const b = outline[(i + 1) % outline.length] as Point;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len <= tol) continue;
    const n = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
    const ds = outline.map((p) => (p.x - a.x) * n.x + (p.y - a.y) * n.y);
    least = Math.min(least, Math.max(...ds) - Math.min(...ds));
  }
  return least;
}
const countertopsBeside = (model: ModelDocument, d: Device) => {
  const p = devicePoint(model, d);
  return model.objects.filter(
    (o): o is Extract<ModelObject, { type: 'countertop_piece' }> =>
      o.type === 'countertop_piece' &&
      live(o) &&
      sameLevel(o, d) &&
      p !== null &&
      distanceTo(p, o.data.geometry.outline) <= COUNTERTOP_REACH_IN + tol,
  );
};
function surface(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const v = textOf(codeValue(d, 'surface_type'));
  if (v === null) return missing('surface_type');
  if (v !== 'none') return pass;
  const inKitchen = deviceRooms(ctx.model, d).some((r) => isKitchen(ctx.model, r));
  const wide = countertopsBeside(ctx.model, d).some((t) => narrowest(t.data.geometry.outline) >= N.countertopMinIn - tol);
  return inKitchen && wide ? fail({ measure: 'surface', surface: v }) : pass;
}

// ---------------------------------------------------------------------------------------------------------------
// NE2-014: the panel's short-circuit rating at least the available fault current.
function interrupting(o: ModelObject): RuleOutcome {
  const fault = numberOf(codeValue(o, 'available_fault_current'));
  if (fault === null) return missing('available_fault_current');
  const rating = numberOf(codeValue(o, 'short_circuit_rating'));
  if (rating === null) return missing('short_circuit_rating');
  return rating >= fault - tol ? pass : fail({ rating, fault });
}

// NE2-016 (Settled "NE2-016 termination rating"): the 60 C column for every circuit; aluminum and sizes past the
// transcribed rows name Table 310.16.
function termination(o: ModelObject): RuleOutcome {
  const c = o as Circuit;
  const wire = c.data.attributes.wire;
  if (wire === undefined) return missing('wire');
  if ((c.data.attributes.material ?? 'copper') !== 'copper') return missing('ampacity');
  const amps = N.ampacity60[wire];
  if (amps === undefined) return missing('ampacity');
  const breaker = c.data.attributes.breaker;
  return breaker <= amps ? pass : fail({ measure: 'wire_breaker', wire, breaker, ampacity: amps });
}

// ---------------------------------------------------------------------------------------------------------------
// Panels (NE2-019 to 028, 032). Not placed: cannot check, "Panel not placed on the plan" (Settled "Panel position").

const panelApplies = (o: ModelObject, ctx: RuleContext) => isPanel(o) && (isNew(o) || panelFrame(ctx.model, o) !== null);

type Part = 'NE2-020' | 'NE2-021' | 'NE2-022' | 'NE2-025';
const COUNTS: Readonly<Record<'NE2-020' | 'NE2-021' | 'NE2-025', (o: Obstacle) => boolean>> = {
  // NE2-020: nothing may stand in the depth.
  'NE2-020': () => true,
  // NE2-021: the width, between walls (an alcove).
  'NE2-021': (o) => o.kind === 'wall',
  // NE2-025: no storage (cabinets, countertops, a laundry appliance).
  'NE2-025': (o) => o.kind === 'storage',
};

function partOutcome(part: Part, p: Panel, ctx: RuleContext): RuleOutcome {
  const frame = panelFrame(ctx.model, p);
  if (frame === null) return missing('panel_position');
  if (part === 'NE2-022') {
    if (frame.room === null) return pass;
    const amps = p.data.attributes.mainBreaker ?? p.data.attributes.serviceSize;
    if (p.data.status === 'existing' && amps !== null && amps <= N.heightExceptionAmps) return pass;
    const low = lowestOver(ctx.model, frame.room, frame, workingWindow(p, frame));
    if (low === null) return missing('ceiling_height');
    return low >= N.workingHeightIn - tol ? pass : fail({ measure: 'working_space', height: Math.round(low * 100) / 100 });
  }
  const clear = workingSpaceClear(p, frame, floorObstacles(ctx.model, p, frame), COUNTS[part]);
  return clear ? pass : fail({ measure: 'working_space' });
}

const workingRule = (id: Part) =>
  rule({
    id,
    appliesTo: ['panel'],
    when: panelApplies,
    test: (o, ctx) => {
      const r = partOutcome(id, o as Panel, ctx);
      if (id !== 'NE2-020' || r.status !== 'fail') return r;
      // One result per panel: NE2-020 names the other parts that fail.
      const others = (['NE2-021', 'NE2-022', 'NE2-025'] as const).filter((x) => partOutcome(x, o as Panel, ctx).status === 'fail');
      return others.length > 0 ? fail({ ...r.values, also: others.map(sectionOf).join(', ') }) : r;
    },
    ...(id === 'NE2-020'
      ? {
          replaces: [
            { ruleId: 'NE2-021', measure: 'working_space' },
            { ruleId: 'NE2-022', measure: 'working_space' },
            { ruleId: 'NE2-025', measure: 'working_space' },
          ],
        }
      : {}),
  });

// NE2-019 (Settled row "NE2-020 to 022 and 025": the panel door is not modeled): a Checklist item on a placed New panel.
const doorPath = (o: ModelObject, ctx: RuleContext): RuleOutcome =>
  panelFrame(ctx.model, o as Panel) === null ? missing('panel_position') : fail({ measure: 'door_path' });

// NE2-027 (Settled "NE2-027 light at the panel"): an indoor panel's room has a light on a switch leg.
function panelLight(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const frame = panelFrame(ctx.model, o as Panel);
  if (frame === null) return missing('panel_position');
  const room = frame.room;
  if (room === null) return pass;
  const switched = new Set<string>();
  for (const s of ctx.model.objects) {
    if (!isSwitch(s) || !live(s)) continue;
    for (const l of switchLeg(ctx.model, s)?.devices ?? []) switched.add(l.id.toLowerCase());
  }
  const lit = ctx.model.objects.some(
    (l) =>
      isLight(l) &&
      live(l) &&
      switched.has(l.id.toLowerCase()) &&
      deviceRooms(ctx.model, l).some((r) => sameId(r.id, room.id)),
  );
  return lit ? pass : fail({ measure: 'light' });
}

// NE2-028 (Settled "NE2-028 dedicated space"): the panel's width by depth in front of its face, floor to ceiling.
function dedicatedSpace(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const p = o as Panel;
  const frame = panelFrame(ctx.model, p);
  if (frame === null) return missing('panel_position');
  if (frame.room === null) return pass;
  const w = panelWidth(p);
  if (w === null) return missing('panel_width');
  const d = panelDepth(p);
  if (d === null) return missing('panel_depth');
  const intruders = dedicatedSpaceIntruders(ctx.model, p, frame, frontBox(frame, w, d));
  return intruders.length === 0 ? pass : fail({ measure: 'dedicated_space', objects: intruders.length });
}

// NE2-032: a New panel in a damp or wet location needs a Type 3R enclosure. Its location: its own value; else, placed,
// its room's (dry when not set), or wet outdoors.
function enclosure(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const p = o as Panel;
  let where = textOf(codeValue(p, 'location_class'));
  if (where === null) {
    const frame = panelFrame(ctx.model, p);
    if (frame === null) return missing('location_class');
    // EZD-670 (Q-0791): a Porch or lanai room with no Location typed is damp.
    where =
      frame.room === null
        ? 'wet'
        : (textOf(codeValue(frame.room, 'location_class')) ?? (frame.room.data.attributes.roomType === 'porch_lanai' ? 'damp' : 'dry'));
  }
  if (where === 'dry') return pass;
  const type = textOf(codeValue(p, 'enclosure_type'));
  if (type === null) return missing('enclosure_type');
  return type === 'nema_1' ? fail({ location: where, enclosure: type }) : pass;
}

// NE2-023: an air handler above a ceiling or in a crawl space needs the limited-access opening (a Checklist item).
function limitedAccess(o: ModelObject): RuleOutcome {
  const where = textOf(codeValue(o, 'equipment_location'));
  if (where === null) return missing('equipment_location');
  return where === 'above_ceiling' || where === 'crawl_space' ? fail({ measure: 'limited_access', location: where }) : pass;
}

// ---------------------------------------------------------------------------------------------------------------
// Multiwire circuits (NE2-036, 037) and two circuits on one yoke (NE2-041).

// Spaces n and n + 2 on one side are the two poles of a 2-pole breaker (EZD-604), so the bus legs alternate by row:
// spaces 1 and 2 are row 0, 3 and 4 row 1, and so on.
const legOf = (space: number) => Math.floor((space - 1) / 2) % 2;

function partnerOf(model: ModelDocument, c: Circuit, typed: string): Circuit | null {
  const want = typed.trim().toLowerCase();
  const others = model.objects.filter((o): o is Circuit => isCircuit(o) && live(o) && !sameId(o.id, c.id));
  const byName = others.find((o) => o.data.attributes.name.trim().toLowerCase() === want);
  if (byName !== undefined) return byName;
  if (/^\d+$/.test(want)) {
    const space = Number(want);
    return others.find((o) => sameId(o.data.attributes.panel, c.data.attributes.panel) && o.data.attributes.space === space) ?? null;
  }
  return null;
}

// NE2-036 (Settled "NE2-036 multiwire source and legs"): both circuits on one panel, on opposite legs.
function multiwireSource(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const c = o as Circuit;
  if (c.data.attributes.poles === 2) return pass;
  const typed = textOf(codeValue(c, 'shares_neutral_with'));
  if (typed === null) return missing('shares_neutral_with');
  const partner = partnerOf(ctx.model, c, typed);
  if (partner === null) return missing('shares_neutral_with');
  if (!sameId(partner.data.attributes.panel, c.data.attributes.panel)) return fail({ measure: 'multiwire', reason: 'panel' });
  return legOf(partner.data.attributes.space) !== legOf(c.data.attributes.space) ? pass : fail({ measure: 'multiwire', reason: 'leg' });
}

// NE2-037: a New multiwire circuit opens all its hots at once: a 2-pole breaker or a handle tie.
function handleTie(o: ModelObject): RuleOutcome {
  const c = o as Circuit;
  const shared = textOf(codeValue(c, 'shares_neutral_with')) !== null ? true : yesNo(c, 'shared_neutral');
  if (shared === null) return missing('shared_neutral');
  if (!shared || c.data.attributes.poles === 2) return pass;
  const tie = yesNo(c, 'handle_tie');
  if (tie === null) return missing('handle_tie');
  return tie ? pass : fail({ measure: 'handle_tie' });
}

// NE2-041: a New receptacle fed by two circuits: its circuit is 2-pole or handle-tied.
function twoCircuits(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const two = yesNo(d, 'two_circuits');
  if (two === null) return missing('two_circuits');
  if (!two) return pass;
  const c = circuitOf(ctx.model, d);
  if (c !== null && c.data.attributes.poles === 2) return pass;
  const tie = c === null ? null : yesNo(c, 'handle_tie');
  if (tie === null) return missing('handle_tie');
  return tie ? pass : fail({ measure: 'handle_tie' });
}

// NE2-005 (9th Edition; EZD-670): a Sunroom room in the alteration scope; its Sunroom category (the room's own value,
// schema/room.ts sunroomCategory) is asked, and with it set the rule passes (the exemption is NE2-092 to 096's).
const scopes = new WeakMap<ModelDocument, AlterationScope>();
function altered(model: ModelDocument, o: ModelObject): boolean {
  let s = scopes.get(model);
  if (s === undefined) {
    s = alterationScope(model);
    scopes.set(model, s);
  }
  return s.isAltered(o);
}
const sunroomInWork = (o: ModelObject, ctx: RuleContext) =>
  o.type === 'room' && live(o) && o.data.attributes.roomType === 'sunroom' && altered(ctx.model, o);
const sunroomCategoryGiven = (o: ModelObject): RuleOutcome =>
  o.type === 'room' && sunroomCategory(o.data.attributes) !== null ? pass : missing('sunroom_category');

// ---------------------------------------------------------------------------------------------------------------
// The rules, in catalog order.

const DEVICE: readonly ObjectType[] = ['device'];
const PANEL: readonly ObjectType[] = ['panel'];
const CIRCUIT: readonly ObjectType[] = ['circuit'];
const ELECTRICAL: readonly ObjectType[] = ['device', 'circuit', 'panel'];
const isAppliance = (o: ModelObject) => isFixtureOf(APPLIANCE_KINDS)(o);

const counterKinds = receptacleWithout(DEDICATED_RECEPTACLE, FLOOR_RECEPTACLE);

const RULES_ALL: readonly CodeRule[] = [
  once('NE2-001', ELECTRICAL, isElectricalWork),
  once('NE2-002', ELECTRICAL, isElectricalWork),
  rule({ id: 'NE2-003', appliesTo: ['hvac'], when: isOutdoorCondenser, test: outdoorHvacGfci, replaces: gfciReplaces('NE2-003') }),
  notChecked('NE2-004'),
  rule({ id: 'NE2-005', appliesTo: ['room'], when: sunroomInWork, test: sunroomCategoryGiven }),
  rule({ id: 'NE2-006', appliesTo: ['room'], test: classNote('bathroom', isBathroom, 'bath'), severity: 'note' }),
  rule({ id: 'NE2-007', appliesTo: ['room'], test: classNote('kitchen', isKitchen, 'kitchen'), severity: 'note' }),
  rule({ id: 'NE2-008', appliesTo: ['room'], when: (_o, ctx) => ctx.project.change_of_use === true, test: habitable }),
  rule({
    id: 'NE2-009',
    appliesTo: ELECTRICAL,
    when: (o, ctx) => {
      const t = ctx.project.dwelling_type;
      return (t === 'two_family' || t === 'townhouse') && firstOf('NE2-009', isElectricalWork)(o, ctx);
    },
  }),
  rule({ id: 'NE2-010', appliesTo: ['room'], test: classNote('laundry area', isLaundry, 'laundry'), severity: 'note' }),
  rule({
    id: 'NE2-011',
    appliesTo: DEVICE,
    // EZD-2243: which surfaces get the countertop receptacle rules; a dedicated receptacle serves one appliance and a
    // floor receptacle is in the floor, so neither is asked (NE2-105, NE2-104).
    when: (o, ctx) => counterKinds(o) && isNew(o) && countertopsBeside(ctx.model, o).length > 0,
    test: surface,
  }),
  rule({
    id: 'NE2-012',
    appliesTo: DEVICE,
    when: accessibleApplies,
    test: gfciAccessible,
    replaces: [
      { ruleId: 'NE2-042', measure: 'gfci_accessible' },
      { ruleId: 'NE4-012', measure: 'gfci_accessible' },
    ],
  }),
  once('NE2-013', ['device', 'panel', 'fixture', 'hvac'], (o) => isNew(o) && (isDevice(o) || isPanel(o) || isAppliance(o) || o.type === 'hvac')),
  rule({ id: 'NE2-014', appliesTo: PANEL, when: (o) => isPanel(o) && isNew(o), test: interrupting }),
  once('NE2-015', ['device', 'panel'], (o) => isNew(o) && (isDevice(o) || isPanel(o))),
  rule({
    id: 'NE2-016',
    appliesTo: CIRCUIT,
    when: (o) => isCircuit(o) && (isNew(o) || o.data.attributes.wire !== undefined),
    test: termination,
    // Wire against breaker (Settled "One result for one defect"): NE2-016 first. NE3-058 and NE3-099 (EZD-635) fail
    // only on that, with no measure; the later tickets' ids are held to measure wire_breaker.
    replaces: [
      { ruleId: 'NE2-071', measure: 'wire_breaker' },
      { ruleId: 'NE2-073', measure: 'wire_breaker' },
      { ruleId: 'NE2-089', measure: 'wire_breaker' },
      { ruleId: 'NE3-002', measure: 'wire_breaker' },
      { ruleId: 'NE3-058' },
      { ruleId: 'NE3-099' },
    ],
  }),
  once('NE2-017', ELECTRICAL, isElectricalWork),
  once('NE2-018', PANEL, panelInWork),
  rule({ id: 'NE2-019', appliesTo: PANEL, when: (o) => isPanel(o) && isNew(o), test: doorPath }),
  workingRule('NE2-020'),
  workingRule('NE2-021'),
  workingRule('NE2-022'),
  rule({
    id: 'NE2-023',
    appliesTo: ['hvac'],
    when: (o) => o.type === 'hvac' && isNew(o) && o.data.attributes.kind === 'air_handler',
    test: limitedAccess,
  }),
  once('NE2-024', PANEL, panelInWork),
  workingRule('NE2-025'),
  once('NE2-026', PANEL, panelInWork),
  rule({ id: 'NE2-027', appliesTo: PANEL, when: panelApplies, test: panelLight }),
  rule({ id: 'NE2-028', appliesTo: PANEL, when: panelApplies, test: dedicatedSpace }),
  once('NE2-029', PANEL, (o, model) => panelInWork(o, model) && panelFrame(model, o) !== null && panelFrame(model, o)?.room === null),
  once('NE2-030', PANEL, panelInWork),
  once('NE2-031', PANEL, (o, model) => {
    const roomType = panelInWork(o, model) ? panelFrame(model, o)?.room?.data.attributes.roomType : undefined;
    return roomType === 'garage' || roomType === 'carport';
  }),
  rule({ id: 'NE2-032', appliesTo: PANEL, when: (o) => isPanel(o) && isNew(o), test: enclosure }),
  once('NE2-033', CIRCUIT, (o) => isCircuit(o) && isNew(o)),
  once('NE2-034', CIRCUIT, (o) => isCircuit(o) && isNew(o)),
  once('NE2-035', DEVICE, (o) => isNew(o) && (isReceptacle(o) || isLight(o))),
  rule({ id: 'NE2-036', appliesTo: CIRCUIT, when: (o) => live(o) && multiwire(o), test: multiwireSource }),
  rule({ id: 'NE2-037', appliesTo: CIRCUIT, when: (o) => isCircuit(o) && isNew(o), test: handleTie }),
  once('NE2-038', CIRCUIT, multiwire),
  once('NE2-039', CIRCUIT, multiwire),
  notChecked('NE2-040'),
  rule({ id: 'NE2-041', appliesTo: DEVICE, when: (o) => isReceptacle(o) && isNew(o), test: twoCircuits }),
  rule({ id: 'NE2-042', appliesTo: DEVICE, when: accessibleApplies, test: gfciAccessible }),
  gfciRule('NE2-043'),
  gfciRule('NE2-044'),
  gfciRule('NE2-045'),
  gfciRule('NE2-046'),
  gfciRule('NE2-047'),
];

/** Every rule NE2-001 to NE2-047, as registered for the 9th Edition. */
export const NEC_100_230_1_RULES: readonly CodeRule[] = RULES_ALL;

/** The rules of one edition: the 8th leaves out the 9th-Edition-only ids. */
export const necRules100230Part1 = (edition: string): readonly CodeRule[] =>
  edition === FBC9 ? RULES_ALL : RULES_ALL.filter((r) => !NINTH_EDITION_ONLY.has(r.id));

/** The rule sets NE2-001 to NE2-047 for each edition given: one per code volume (NEC, FBC-R, FBC-B). */
export function necRuleSets100230Part1(editions: readonly string[]): RuleSet[] {
  return editions.flatMap((edition) => {
    const rules = necRules100230Part1(edition);
    const codes = [...new Set(rules.map((r) => r.code))];
    return codes.map((code) => ({ code, edition, rules: rules.filter((r) => r.code === code) }));
  });
}
