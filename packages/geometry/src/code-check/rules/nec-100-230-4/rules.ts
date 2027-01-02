// EZD-633 (phase-06 EZD-633; 09c Code check engine, Code rules catalog; R26 R34; AC-EZD-633-1..4; vault/build/
// assumptions/EZD-630.md Settled rows for EZD-630 to EZD-639; vault/build/assumptions/EZD-633.md Settled and Open rows):
// catalog rules NE2-117 to NE2-161 (vault/spec/code-rules.json): NEC 210.63 to 230.91. 13 Automatic and 13 Needs data
// rules, each with its test and the numbers of the catalog's check text, and 19 Reminders, each with the trigger that
// makes it appear. Pure.
//
// Sections per edition come from the catalog's section_now (8th Edition, 2020 NEC) and section_next (9th Edition,
// 2023 NEC) columns and the link from its url column. The catalog itself is never imported at run time (CLAUDE.md rule
// 11): ./nec-100-230-4.test.ts compares this table with it. NE2-118, 131, 142 and 143 are new in the 2023 NEC
// (section_now "none in 2020"), so they are registered for the 9th Edition only (Settled "Edition sentinels for NEC").
//
// NE2-127, NE2-128 and NE2-157 read the load calculation, which the app works out exactly as E2.0 prints it
// (app/src/editor/electrical/existing-panel.ts), so their tests are app-side, in app/src/lib/code-check/rule-sets/
// nec-100-230-4.ts; this file gives them their catalog columns through `nec100230Part4Rule`.
//
// Reminder triggers (Settled "Reminder triggers for NEC"):
//   NE2-130 (panel Reminder, feeder): each subpanel that is New or has a New circuit on it.
//   NE2-132, 134, 135 (load calc Reminders): the first panel that is New, has a New load in its load calc (a load
//     marked existing: false) or has the Service upgrade case; NE2-134 only when the project's change of use is yes.
//   NE2-144 to 149, 153, 155, 158, 161 (service Reminders): each main panel that is New or has the Service upgrade or
//     Like-for-like panel replacement case. NE2-156 the same, when the project's dwelling type is two-family or
//     townhouse.
// Not checked (registered, never run, listed in the closing line; app/src/lib/code-check/not-checked/nec-100-230-4.ts):
// NE2-117 (buildings other than one- and two-family), NE2-136 to 141 (detached and accessory buildings are not drawn).
// EZD-646 (Q-0789): NE2-124 runs on the stair, and NE2-122 counts a stair as a stairway.
import { pointInRing } from '../../../rooms/area';
import type { ModelDocument, ModelObject, ObjectType, Point } from '../../../schema';
import { WIRE_SIZES, type WireSize } from '../../../schema/electrical';
import type { CodeRule, RuleContext, RuleOutcome, RuleSet, RuleTrigger, RuleType } from '../../engine';
import { alterationScope, type AlterationScope } from '../../scope';
import type { StairObject } from '../../../fixtures/stair-drawing';
import { inStairArea, isInteriorStair } from '../../stair-area';
import { panelFrame, type Panel } from '../nec-100-230-1/panel';
import {
  WALL_DEVICE_REACH_IN,
  codeValue,
  deviceRooms,
  isBathroom,
  isDeviceOf,
  isKitchen,
  isLaundry,
  isNew,
  isSwitch,
  devicePoint,
  live,
  numberOf,
  roomsAt,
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
  receptacleWithout,
} from '../nec-240-410-3/nec';

const notDedicated = receptacleWithout(DEDICATED_RECEPTACLE);

export const FBC8 = 'fbc8_nec2020';
export const FBC9 = 'fbc9_nec2023';

// ---------------------------------------------------------------------------------------------------------------
// The catalog's numbers (check text and notes of each rule).

export const NEC_100_230_4_NUMBERS = {
  // NE2-129: a 4-wire feeder (two hots, neutral, ground).
  feederConductors: 4,
  // NE2-131, 143, 150 (2023 NEC): a nominal discharge current rating of at least 10 kA.
  spdKa: 10,
  // NE2-154: one service disconnect, or two to six.
  maxServiceDisconnects: 6,
  // NE2-157: at least 100 A for a one-family dwelling.
  minServiceAmps: 100,
  // NE2-128: the recommended 3 percent feeder voltage drop.
  feederDropPercent: 3,
  // NE2-160 (NE3-055's check text, 310.12 at 83 percent): the smallest service conductor for each rating.
  serviceConductors: {
    copper: { 100: '4', 125: '2', 150: '1', 200: '2/0' },
    aluminum: { 100: '2', 125: '1/0', 150: '2/0', 200: '4/0' },
  } as Readonly<Record<'copper' | 'aluminum', Readonly<Record<number, WireSize>>>>,
  // NE2-127 (NE3-058's check text, the 60 C copper column): 14 AWG 15 A to 2 AWG 95 A.
  ampacity60: { '14': 15, '12': 20, '10': 30, '8': 40, '6': 55, '4': 70, '2': 95 } as Readonly<Record<string, number>>,
} as const;
const N = NEC_100_230_4_NUMBERS;

// The names a cannot-check result gives: the inspector's own field labels (en.ts office.code_object.field.*,
// office.code_project.field.*, office.electrical.existing.*), so the two read alike, and the Settled rows' texts.
export const NEC_100_230_4_NEED = {
  battery_control: 'Battery-powered control',
  control_type: 'Control type',
  dimmer_type: 'Dimmer type',
  feeder_conductors: 'Feeder conductors',
  neutral_isolated: 'Neutral isolated',
  spd: 'Surge protective device',
  spd_ka: 'SPD rating',
  nameplate_amps: 'Nameplate amperes',
  feeder_supplied: 'Dwelling is feeder-supplied',
  emergency_disconnect: 'Outdoor emergency disconnect',
  service_entry_distance: 'Service entry to main disconnect',
  service_disconnects: 'Service disconnects',
  panel_position: 'Panel position',
  main_breaker: 'Main breaker',
  service_size: 'Service size',
  service_conductors: 'Service conductors',
  service_conductor_material: 'Service conductor material',
  table_310_12: 'Table 310.12',
  load_calculation: 'Load calculation',
  fed_from_circuit: 'Fed from circuit',
  wire: 'Wire',
  ampacity: 'Wire ampacity (Table 310.16)',
} as const;
export type Nec4NeedKey = keyof typeof NEC_100_230_4_NEED;
export const missing4 = (key: Nec4NeedKey): RuleOutcome => ({ status: 'missing', need: NEC_100_230_4_NEED[key] });
const missing = missing4;
const pass: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });

// ---------------------------------------------------------------------------------------------------------------
// The catalog's columns for the range.

type Meta = { type: RuleType; trigger: RuleTrigger; now: string | null; next: string; url: string | null };
const A: RuleType = 'automatic';
const D: RuleType = 'needs_data';
const R: RuleType = 'reminder';
const LEV_315 = 'https://captaincode2023.leviton.com/node/315';
const LEV_316 = 'https://captaincode2023.leviton.com/node/316';
const LEV_318 = 'https://captaincode2023.leviton.com/node/318';
const ECM_225 =
  'https://www.ecmweb.com/national-electrical-code/code-basics/article/20896982/nec-rules-on-outside-branch-circuits-and-feeders';
const ECM_230 = 'https://www.ecmweb.com/national-electrical-code/code-basics/article/20904311/services-and-the-nec-part-2-of-2';
const m = (type: RuleType, now: string | null, url: string | null = null, next = now ?? '', trigger: RuleTrigger = 'new_work'): Meta => ({
  type,
  trigger,
  now,
  next,
  url,
});

export const NEC_100_230_4_META: Readonly<Record<string, Meta>> = {
  'NE2-117': m(R, '210.63(B)'),
  'NE2-118': m(D, null, LEV_315, '210.70 (intro)'),
  'NE2-119': m(A, '210.70(A)(1)', LEV_315),
  'NE2-120': m(A, '210.70(A)(1) Exception No. 1', LEV_315),
  'NE2-121': m(D, '210.70(A)(1) Exception No. 2', LEV_315),
  'NE2-122': m(A, '210.70(A)(2)(1)', LEV_316),
  'NE2-123': m(A, '210.70(A)(2)(2)', LEV_316),
  'NE2-124': m(A, '210.70(A)(2)(3)', LEV_316),
  'NE2-125': m(D, '210.70(A)(2)(4)', LEV_316),
  'NE2-126': m(
    A,
    '210.70(A)(3)',
    'https://www.ecmag.com/magazine/articles/article-detail/codes-standards-branch-circuits-required-lighting-outlets-part-viii',
    '210.70(C)',
  ),
  'NE2-127': m(A, '215.2(A)(1)'),
  'NE2-128': m(A, '215.2 Informational Note'),
  'NE2-129': m(D, '215.6'),
  'NE2-130': m(R, '215.9', 'https://captaincode2020.leviton.com/node/240'),
  'NE2-131': m(D, null, LEV_318, '215.18'),
  'NE2-132': m(R, '220.14(J)'),
  'NE2-133': m(D, '220.14(A)'),
  'NE2-134': m(R, '220.11', null, '220.5(C)', 'change_of_use'),
  'NE2-135': m(R, '220 Parts III-IV'),
  'NE2-136': m(A, '225.30', ECM_225),
  'NE2-137': m(D, '225.31 / 225.32', ECM_225),
  'NE2-138': m(R, '225.33', ECM_225),
  'NE2-139': m(R, '225.36', ECM_225),
  'NE2-140': m(A, '225.39', ECM_225),
  'NE2-141': m(R, '225.18 / 225.19', ECM_225),
  'NE2-142': m(D, null, 'https://captaincode2023.leviton.com/node/320', '225.41'),
  'NE2-143': m(D, null, LEV_318, '225.42'),
  'NE2-144': m(R, '230.2'),
  'NE2-145': m(R, '230.9'),
  'NE2-146': m(R, '230.24'),
  'NE2-147': m(R, '230.26 / 230.28'),
  'NE2-148': m(R, '230.54'),
  'NE2-149': m(R, '230.66'),
  'NE2-150': m(D, '230.67', 'https://captaincode2020.leviton.com/node/241'),
  'NE2-151': m(D, '230.70(A)(1)', ECM_230),
  'NE2-152': m(A, '230.70(A)(2)', ECM_230),
  'NE2-153': m(R, '230.70(B)', ECM_230),
  'NE2-154': m(D, '230.71', 'https://captaincode2020.leviton.com/node/244'),
  'NE2-155': m(R, '230.72(A)', ECM_230),
  'NE2-156': m(R, '230.72(C)', ECM_230),
  'NE2-157': m(A, '230.79(C)', ECM_230),
  'NE2-158': m(R, '230.82', ECM_230),
  'NE2-159': m(D, '230.85', 'https://captaincode2023.leviton.com/node/322'),
  'NE2-160': m(A, '230.90(A)', ECM_230),
  'NE2-161': m(R, '230.91', ECM_230),
};

/** New in the 2023 NEC / 9th Edition: registered for the 9th Edition only. */
export const NINTH_EDITION_ONLY: ReadonlySet<string> = new Set(['NE2-118', 'NE2-131', 'NE2-142', 'NE2-143']);

/** Registered, never run: the model cannot draw their object or trigger (listed in the closing "not checked" line). */
export const NOT_CHECKED_IDS: readonly string[] = [
  'NE2-117',
  'NE2-136',
  'NE2-137',
  'NE2-138',
  'NE2-139',
  'NE2-140',
  'NE2-141',
];

/** The rules whose test the app gives (they read the load calculation as E2.0 works it out). */
export const APP_RULE_IDS: readonly string[] = ['NE2-127', 'NE2-128', 'NE2-157'];

// ---------------------------------------------------------------------------------------------------------------
// Rule building.

export type Nec4RuleSpec = {
  id: string;
  appliesTo: readonly ObjectType[];
  when?: CodeRule['when'];
  test?: CodeRule['test'];
  replaces?: CodeRule['replaces'];
  severity?: 'note';
};

/** A rule of the range with its catalog columns (code NEC; sections by edition; link). */
export function nec100230Part4Rule(s: Nec4RuleSpec): CodeRule {
  const meta = NEC_100_230_4_META[s.id];
  if (meta === undefined) throw new Error(`EZD-633: ${s.id} is not in the range`);
  const r: CodeRule = {
    id: s.id,
    code: 'NEC',
    type: meta.type,
    trigger: meta.trigger,
    sections: meta.now === null ? { [FBC9]: meta.next } : { [FBC8]: meta.now, [FBC9]: meta.next },
    url: meta.url,
    appliesTo: s.appliesTo,
  };
  if (s.when) r.when = s.when;
  if (s.test) r.test = s.test;
  if (s.replaces) r.replaces = s.replaces;
  if (s.severity) r.severity = s.severity;
  return r;
}
const rule = nec100230Part4Rule;

/** A rule whose object or trigger the model does not hold: registered, never run, listed as not checked. */
const notChecked = (id: string) =>
  NEC_100_230_4_META[id]?.type === 'reminder'
    ? rule({ id, appliesTo: [] })
    : rule({ id, appliesTo: [], test: () => pass });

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

// ---------------------------------------------------------------------------------------------------------------
// Model readings.

type Hvac = Extract<ModelObject, { type: 'hvac' }>;
type Fixture = Extract<ModelObject, { type: 'fixture' }>;
type Opening = Extract<ModelObject, { type: 'opening' }>;
type Wall = Extract<ModelObject, { type: 'wall' }>;
type UtilityPoint = Extract<ModelObject, { type: 'utility_point' }>;

export const isPanel = (o: ModelObject): o is Panel => o.type === 'panel';
const isCircuit = (o: ModelObject): o is Circuit => o.type === 'circuit';
const isRoom = (o: ModelObject): o is Room => o.type === 'room';
const LIGHT_KINDS: ReadonlySet<string> = new Set(['recessed_light', 'ceiling_fan']);
const isLight = isDeviceOf(LIGHT_KINDS);
const isDimmer = isDeviceOf(new Set(['switch_dimmer']));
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

export const isMainPanel = (o: ModelObject): o is Panel => isPanel(o) && o.data.attributes.parentPanel === null;
export const isSubpanel = (o: ModelObject): o is Panel => isPanel(o) && o.data.attributes.parentPanel !== null;

const circuitsOf = (model: ModelDocument, p: Panel) =>
  model.objects.filter((o): o is Circuit => isCircuit(o) && live(o) && sameId(o.data.attributes.panel, p.id));
/** A panel in the work: New, or with a New circuit on it (Settled "Reminder triggers for NEC", panel Reminders). */
export const panelInWork = (model: ModelDocument, o: ModelObject): o is Panel =>
  isPanel(o) && live(o) && (isNew(o) || circuitsOf(model, o).some(isNew));
const caseOf = (p: Panel) => p.data.attributes.loadCalc?.case;
/** Service work: a New main panel, or the Service upgrade or Like-for-like panel replacement case on it. */
export const serviceWork = (o: ModelObject): o is Panel =>
  isMainPanel(o) && live(o) && (isNew(o) || caseOf(o) === 'service_upgrade' || caseOf(o) === 'like_for_like');
/** Load calc work: a New panel, a New load in its calc, or the Service upgrade case. */
const loadCalcWork = (o: ModelObject): o is Panel =>
  isPanel(o) &&
  live(o) &&
  (isNew(o) || (o.data.attributes.loadCalc?.loads ?? []).some((l) => l.existing === false) || caseOf(o) === 'service_upgrade');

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

// Switched lighting (Settled "NE2-119 to 126 lighting outlets"): a light in the switch leg of a live switch; a
// switched receptacle is a receptacle on the switch's zone, its point inside the zone outline or within
// WALL_DEVICE_REACH_IN of it (receptacles sit on the wall, at the room's edge).
type Switched = { lights: Set<string>; receptacles: Set<string> };
const switchedOf = new WeakMap<ModelDocument, Switched>();
function switched(model: ModelDocument): Switched {
  let s = switchedOf.get(model);
  if (s !== undefined) return s;
  s = { lights: new Set(), receptacles: new Set() };
  for (const sw of model.objects) {
    if (!isSwitch(sw) || !live(sw)) continue;
    const leg = switchLeg(model, sw);
    if (leg === null) continue;
    for (const l of leg.devices) s.lights.add(l.id.toLowerCase());
    const ring = leg.zone.data.geometry.boundary;
    for (const r of model.objects) {
      // EZD-2243: a dedicated receptacle serves its appliance, never the room's lighting (NE2-120's switched
      // receptacle); a floor receptacle may be switched, so it is read.
      if (!notDedicated(r) || !live(r) || !sameLevel(r, leg.zone)) continue;
      const p = devicePoint(model, r);
      if (p === null) continue;
      if (pointInRing(p, ring) || edgeDistance(p, ring) <= WALL_DEVICE_REACH_IN + tol) s.receptacles.add(r.id.toLowerCase());
    }
  }
  switchedOf.set(model, s);
  return s;
}

function edgeDistance(p: Point, ring: readonly Point[]): number {
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) d = Math.min(d, segmentDistance(p, ring[i] as Point, ring[(i + 1) % ring.length] as Point));
  return d;
}
function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

const inRoom = (model: ModelDocument, d: Device, room: Room) => deviceRooms(model, d).some((r) => sameId(r.id, room.id));
/** The room has a light on a switch leg. */
const switchedLightIn = (model: ModelDocument, room: Room) => {
  const s = switched(model);
  return model.objects.some((o) => isLight(o) && live(o) && s.lights.has(o.id.toLowerCase()) && inRoom(model, o, room));
};
/** The room has a switched receptacle. */
const switchedReceptacleIn = (model: ModelDocument, room: Room) => {
  const s = switched(model);
  return model.objects.some((o) => notDedicated(o) && live(o) && s.receptacles.has(o.id.toLowerCase()) && inRoom(model, o, room));
};

const isBath = (model: ModelDocument, r: Room) => r.data.attributes.roomType === 'bath' || isBathroom(model, r);
const HABITABLE: ReadonlySet<string> = new Set(['kitchen', 'living', 'bedroom']);
/** NE2-119's rooms: habitable rooms, kitchens and bathrooms (2023: and laundry areas). */
const lightRoom = (model: ModelDocument, r: Room, edition: string) =>
  HABITABLE.has(r.data.attributes.roomType ?? '') ||
  isKitchen(model, r) ||
  isBath(model, r) ||
  (edition === FBC9 && isLaundry(model, r));
/** NE2-120: the rooms where a switched receptacle may not stand in for the light. */
const noReceptacleStandIn = (model: ModelDocument, r: Room, edition: string) =>
  isKitchen(model, r) || isBath(model, r) || (edition === FBC9 && isLaundry(model, r));

const alteredRoom = (o: ModelObject, ctx: RuleContext): o is Room => isRoom(o) && live(o) && altered(ctx.model, o);

// NE2-119 (Settled "NE2-119 to 126"): a light on a switch leg in the room; a switched receptacle stands in except in
// a kitchen, bathroom (and, at the 9th Edition, a laundry area), where the result is NE2-120's.
function switchedLight(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const r = o as Room;
  if (switchedLightIn(ctx.model, r)) return pass;
  if (switchedReceptacleIn(ctx.model, r)) return pass;
  return fail({ measure: 'switched_light' });
}
// NE2-120: the room is lit only by a switched receptacle where one may not stand in.
function receptacleStandIn(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const r = o as Room;
  if (switchedLightIn(ctx.model, r)) return pass;
  return switchedReceptacleIn(ctx.model, r) ? fail({ measure: 'switched_receptacle' }) : pass;
}

// NE2-122: hallways and garages (attached; detached garages and accessory buildings are not drawn; stairs below) need
// a light on a switch leg.
const HALL_GARAGE: ReadonlySet<string> = new Set(['hallway', 'garage']);
const lightOnly = (o: ModelObject, ctx: RuleContext): RuleOutcome =>
  switchedLightIn(ctx.model, o as Room) ? pass : fail({ measure: 'switched_light' });

// EZD-646 (vault/build/assumptions/EZD-646.md Settled "Other rules that name stairs", "R3-045 and NE2-124 switches at
// top and bottom"): an interior stair that is New or in the work is a stairway. NE2-122: a light on a switch leg inside
// its outline or in the room holding it. NE2-124: with six or more risers, a wall switch in that room (the bottom
// floor level); floors are not linked, so the top switch is named in the result text, not tested.
const STAIR_SWITCH_RISERS = 6;
const stairInWork = (o: ModelObject, ctx: RuleContext): o is StairObject =>
  isInteriorStair(o) && altered(ctx.model, o);
const stairLight = (o: ModelObject, ctx: RuleContext): RuleOutcome => {
  const s = switched(ctx.model);
  const lit = ctx.model.objects.some(
    (d) => isLight(d) && live(d) && s.lights.has(d.id.toLowerCase()) && inStairArea(ctx.model, o as StairObject, d),
  );
  return lit ? pass : fail({ measure: 'switched_light' });
};
const stairSwitch = (o: ModelObject, ctx: RuleContext): RuleOutcome =>
  ctx.model.objects.some((d) => isSwitch(d) && live(d) && inStairArea(ctx.model, o as StairObject, d))
    ? pass
    : fail({ measure: 'switch', risers: (o as StairObject).data.attributes.riserCount });

// ---------------------------------------------------------------------------------------------------------------
// NE2-123: exterior doors on the lowest floor.

const wallById = (model: ModelDocument, id: string | null | undefined): Wall | null =>
  id === null || id === undefined ? null : (model.objects.find((o): o is Wall => o.type === 'wall' && sameId(o.id, id)) ?? null);
const SIDE_PROBE_IN = 6;

/** EZD-616 "Exterior wall": the wall's own value when set; else drawn rooms on one side only at the door. */
function exteriorDoor(model: ModelDocument, d: Opening): boolean {
  const w = wallById(model, d.data.geometry.hostWallId);
  if (w === null) return false;
  const flag = yesNo(w, 'exterior_wall');
  if (flag !== null) return flag;
  const { start, end } = w.data.geometry;
  const len = Math.hypot(end.x - start.x, end.y - start.y);
  if (len === 0) return false;
  const n = { x: -(end.y - start.y) / len, y: (end.x - start.x) / len };
  const c = d.data.geometry.center;
  const reach = w.data.attributes.thickness + SIDE_PROBE_IN;
  const roomsOnLevel = model.objects.filter((o): o is Room => isRoom(o) && live(o) && sameLevel(o, d));
  const sideHasRoom = (s: number) => {
    const p = { x: c.x + n.x * reach * s, y: c.y + n.y * reach * s };
    return roomsOnLevel.some((r) => pointInRing(p, r.data.geometry.boundary));
  };
  return !(sideHasRoom(1) && sideHasRoom(-1));
}

/** The lowest floor: the level whose rooms have the lowest floor level number. */
function onLowestFloor(model: ModelDocument, o: ModelObject): boolean {
  const rooms = model.objects.filter((x): x is Room => isRoom(x) && live(x));
  if (rooms.length === 0) return false;
  const lowest = Math.min(...rooms.map((r) => r.data.attributes.floorLevel));
  return rooms.some((r) => sameLevel(r, o) && r.data.attributes.floorLevel === lowest);
}

const exteriorDoorInWork = (o: ModelObject, ctx: RuleContext): o is Opening =>
  o.type === 'opening' &&
  live(o) &&
  o.data.attributes.kind === 'door' &&
  altered(ctx.model, o) &&
  exteriorDoor(ctx.model, o) &&
  onLowestFloor(ctx.model, o);

/** An exterior light: a light on the object's floor that lies in no room (nor within reach of one). */
const exteriorLight = (model: ModelDocument, l: ModelObject): l is Device => {
  if (!isLight(l) || !live(l)) return false;
  const p = devicePoint(model, l);
  return p !== null && roomsAt(model, p, l).length === 0;
};

// Settled "NE2-119 to 126": a light outside every room outline on the door's host wall (within the wall's thickness
// plus WALL_DEVICE_REACH_IN of its face line). Remote, central or automatic control is allowed, so any light counts.
function doorLight(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Opening;
  const w = wallById(ctx.model, d.data.geometry.hostWallId) as Wall;
  const reach = w.data.attributes.thickness + WALL_DEVICE_REACH_IN + tol;
  const lit = ctx.model.objects.some((l) => {
    if (!exteriorLight(ctx.model, l) || !sameLevel(l, d)) return false;
    const p = devicePoint(ctx.model, l);
    return p !== null && segmentDistance(p, w.data.geometry.start, w.data.geometry.end) <= reach;
  });
  return lit ? pass : fail({ measure: 'exterior_light' });
}

// ---------------------------------------------------------------------------------------------------------------
// NE2-118, 121, 125: switch Needs data rules, on New switches with a switch leg (they control lighting).

const switchWithLeg = (o: ModelObject, ctx: RuleContext): o is Device =>
  isSwitch(o) && isNew(o) && switchLeg(ctx.model, o) !== null;

// NE2-118 (2023): a battery-only control for required lighting.
function batteryControl(o: ModelObject): RuleOutcome {
  const v = yesNo(o, 'battery_control');
  if (v === null) return missing('battery_control');
  return v ? fail({ measure: 'battery_control' }) : pass;
}

// NE2-121: an occupancy sensor (automatic on) controls the lighting only in addition to a wall switch on the same
// zone; its manual override is not modeled. A switch or vacancy sensor (manual on) passes.
function sensorControl(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const v = textOf(codeValue(d, 'control_type'));
  if (v === null) return missing('control_type');
  if (v !== 'occupancy_sensor') return pass;
  const zone = d.data.attributes.zone as string;
  const other = ctx.model.objects.some(
    (s) =>
      isSwitch(s) &&
      live(s) &&
      !sameId(s.id, d.id) &&
      typeof s.data.attributes.zone === 'string' &&
      sameId(s.data.attributes.zone, zone) &&
      codeValue(s, 'control_type') !== 'occupancy_sensor',
  );
  return other ? pass : fail({ measure: 'occupancy_sensor' });
}

// NE2-125: a dimmer whose leg holds exterior-entrance lighting (stairs wait on EZD-646). A fan speed control cannot
// bring the lighting to full brightness; a lighting dimmer (LED, incandescent, universal) can.
const dimmerAtEntrance = (o: ModelObject, ctx: RuleContext): o is Device =>
  isDimmer(o) && isNew(o) && (switchLeg(ctx.model, o)?.devices ?? []).some((l) => exteriorLight(ctx.model, l));
function dimmerType(o: ModelObject): RuleOutcome {
  const v = textOf(codeValue(o, 'dimmer_type'));
  if (v === null) return missing('dimmer_type');
  return v === 'fan' ? fail({ measure: 'dimmer_type' }) : pass;
}

// ---------------------------------------------------------------------------------------------------------------
// NE2-126: light at equipment needing service.

const roomHolding = (model: ModelDocument, self: ModelObject, p: Point): Room | null =>
  model.objects.find((o): o is Room => isRoom(o) && live(o) && sameLevel(o, self) && pointInRing(p, o.data.geometry.boundary)) ??
  null;
const serviceEquipment = (o: ModelObject): o is Hvac | Fixture =>
  ((o.type === 'hvac' && o.data.attributes.kind === 'air_handler') ||
    (o.type === 'fixture' && o.data.attributes.kind === 'water_heater')) &&
  isNew(o);
function equipmentLight(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const u = o as Hvac | Fixture;
  // An attic unit (Equipment location attic; the attic is not drawn) is a Checklist item (EZD-630 not-drawn row).
  if (textOf(codeValue(u, 'equipment_location')) === 'attic') return fail({ measure: 'attic' });
  const room = roomHolding(ctx.model, u, u.data.geometry.center);
  if (room === null) return pass;
  // A switched receptacle does not satisfy this.
  return switchedLightIn(ctx.model, room) ? pass : fail({ measure: 'switched_light' });
}

// ---------------------------------------------------------------------------------------------------------------
// Feeders and services.

const spdType = (p: Panel) => textOf(codeValue(p, 'spd'));

// NE2-129: a 4-wire feeder with the neutral isolated at the subpanel.
function feederGround(o: ModelObject): RuleOutcome {
  const p = o as Panel;
  const count = numberOf(codeValue(p, 'feeder_conductors'));
  if (count === null) return missing('feeder_conductors');
  const isolated = yesNo(p, 'neutral_isolated');
  if (isolated === null) return missing('neutral_isolated');
  if (count < N.feederConductors) return fail({ measure: 'feeder_conductors', count });
  return isolated ? pass : fail({ measure: 'neutral_isolated' });
}

// NE2-131, 143, 150: a Type 1 or Type 2 SPD; at the 2023 NEC (and always for 131 and 143) rated 10 kA or more.
function surge(withRating: (edition: string) => boolean) {
  return (o: ModelObject, ctx: RuleContext): RuleOutcome => {
    const p = o as Panel;
    const t = spdType(p);
    if (t === null) return missing('spd');
    if (t === 'none') return fail({ measure: 'spd' });
    if (!withRating(ctx.edition)) return pass;
    const ka = numberOf(codeValue(p, 'spd_ka'));
    if (ka === null) return missing('spd_ka');
    return ka >= N.spdKa - tol ? pass : fail({ measure: 'spd_ka', ka });
  };
}
// NE2-143 names only the SPD (needs "SPD shown (yes/no)").
function surgeShown(o: ModelObject): RuleOutcome {
  const t = spdType(o as Panel);
  if (t === null) return missing('spd');
  return t === 'none' ? fail({ measure: 'spd' }) : pass;
}

// NE2-133: an appliance on an electric point: the point's circuit is rated at least the appliance's amperes.
const electricPointOf = (model: ModelDocument, o: ModelObject): UtilityPoint | null =>
  model.objects.find(
    (p): p is UtilityPoint =>
      p.type === 'utility_point' &&
      live(p) &&
      p.data.attributes.kind === 'electric' &&
      typeof p.data.attributes.servesObjectId === 'string' &&
      sameId(p.data.attributes.servesObjectId, o.id),
  ) ?? null;
const circuitById = (model: ModelDocument, id: unknown): Circuit | null =>
  typeof id === 'string' ? (model.objects.find((o): o is Circuit => isCircuit(o) && sameId(o.id, id)) ?? null) : null;
const applianceOnCircuit = (o: ModelObject, ctx: RuleContext): o is Fixture =>
  o.type === 'fixture' &&
  isNew(o) &&
  APPLIANCE_KINDS.has(o.data.attributes.kind) &&
  circuitById(ctx.model, electricPointOf(ctx.model, o)?.data.attributes.circuit) !== null;
function applianceOutlet(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const point = electricPointOf(ctx.model, o) as UtilityPoint;
  const c = circuitById(ctx.model, point.data.attributes.circuit) as Circuit;
  // Settled "Nameplate values": the electric point's amps first, then the typed nameplate amperes.
  const amps = numberOf(point.data.attributes.amps) ?? numberOf(codeValue(o, 'nameplate_amps'));
  if (amps === null) return missing('nameplate_amps');
  const breaker = c.data.attributes.breaker;
  return breaker >= amps - tol ? pass : fail({ measure: 'outlet_rating', breaker, amps });
}

// NE2-142 (2023): a feeder-supplied dwelling needs an outdoor emergency disconnect.
function feederEmergency(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const fed = ctx.project.feeder_supplied;
  if (typeof fed !== 'boolean') return missing('feeder_supplied');
  if (!fed) return pass;
  return emergencyDisconnect(o, ctx);
}
// NE2-159 (and NE2-142): an outdoor emergency disconnect is shown.
function emergencyDisconnect(_o: ModelObject, ctx: RuleContext): RuleOutcome {
  const v = textOf(ctx.project.emergency_disconnect);
  if (v === null) return missing('emergency_disconnect');
  return v === 'none' ? fail({ measure: 'emergency_disconnect' }) : pass;
}

// NE2-151: the service disconnect outdoors, or inside nearest the entrance of the service conductors. The catalog
// gives no length; a typed interior run longer than 0 ft warns, to be checked against the local limit.
function disconnectLocation(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const p = o as Panel;
  const frame = panelFrame(ctx.model, p);
  if (frame !== null && frame.room === null) return pass;
  const feet = numberOf(codeValue(p, 'service_entry_distance'));
  if (feet === null) return missing('service_entry_distance');
  return feet <= tol ? pass : fail({ measure: 'interior_run', feet });
}

// NE2-152: the service disconnect is not in a bathroom.
function notInBathroom(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const frame = panelFrame(ctx.model, o as Panel);
  if (frame === null) return missing('panel_position');
  if (frame.room === null) return pass;
  return isBath(ctx.model, frame.room) ? fail({ measure: 'bathroom' }) : pass;
}

// NE2-154: one service disconnect, or two to six (each in its own enclosure, which the model does not show).
function disconnectCount(o: ModelObject): RuleOutcome {
  const n = numberOf(codeValue(o, 'service_disconnects'));
  if (n === null) return missing('service_disconnects');
  return n >= 1 && n <= N.maxServiceDisconnects ? pass : fail({ measure: 'service_disconnects', count: n });
}

/** A typed conductor size ("2/0", "4/0 AWG", "#4") as a wire size; null when it is not one. */
export function conductorSize(v: unknown): WireSize | null {
  const t = textOf(v);
  if (t === null) return null;
  const s = t.trim().toUpperCase().replace(/^#/, '').replace(/\s*(AWG|CU|AL)\s*$/g, '').trim();
  return (WIRE_SIZES as readonly string[]).includes(s) ? (s as WireSize) : null;
}
const sizeRank = (s: WireSize) => WIRE_SIZES.indexOf(s);

// NE2-160 (NE3-055's 83 percent values): the main breaker is no more than the service conductors carry. It leads the
// service conductors group (Settled "One result for one defect"), so NE3-055's result on the same panel is dropped.
function serviceConductors(o: ModelObject): RuleOutcome {
  const p = o as Panel;
  const rating = p.data.attributes.mainBreaker ?? p.data.attributes.serviceSize;
  if (rating === null) return missing('main_breaker');
  const size = conductorSize(codeValue(p, 'service_conductors'));
  if (size === null) return missing('service_conductors');
  const material = textOf(codeValue(p, 'service_conductor_material'));
  if (material !== 'copper' && material !== 'aluminum') return missing('service_conductor_material');
  const required = N.serviceConductors[material][rating];
  if (required === undefined) return missing('table_310_12');
  return sizeRank(size) >= sizeRank(required)
    ? pass
    : fail({ measure: 'service_conductors', size, material, rating, required });
}

// ---------------------------------------------------------------------------------------------------------------
// The rules.

const ROOM: readonly ObjectType[] = ['room'];
const DEVICE: readonly ObjectType[] = ['device'];
const PANEL: readonly ObjectType[] = ['panel'];
const OPENING: readonly ObjectType[] = ['opening'];
const FIXTURE: readonly ObjectType[] = ['fixture'];
const EQUIPMENT: readonly ObjectType[] = ['hvac', 'fixture'];

const serviceReminder = (id: string) => rule({ id, appliesTo: PANEL, when: (o) => serviceWork(o) });
const loadCalcReminder = (id: string, extra: (ctx: RuleContext) => boolean = () => true) => {
  const first = firstOf(id, (o) => loadCalcWork(o));
  return rule({ id, appliesTo: PANEL, when: (o, ctx) => extra(ctx) && first(o, ctx) });
};

/** The geometry package's rules; NE2-127, 128 and 157 are the app's (APP_RULE_IDS). */
const RULES_ALL: readonly CodeRule[] = [
  notChecked('NE2-117'),
  rule({ id: 'NE2-118', appliesTo: DEVICE, when: switchWithLeg, test: batteryControl }),
  rule({
    id: 'NE2-119',
    appliesTo: ROOM,
    when: (o, ctx) => alteredRoom(o, ctx) && lightRoom(ctx.model, o, ctx.edition),
    test: (o, ctx) => {
      const r = o as Room;
      // A room lit only by a switched receptacle where one may not stand in is NE2-120's.
      if (noReceptacleStandIn(ctx.model, r, ctx.edition) && !switchedLightIn(ctx.model, r) && switchedReceptacleIn(ctx.model, r))
        return pass;
      return switchedLight(o, ctx);
    },
  }),
  rule({
    id: 'NE2-120',
    appliesTo: ROOM,
    when: (o, ctx) => alteredRoom(o, ctx) && lightRoom(ctx.model, o, ctx.edition) && noReceptacleStandIn(ctx.model, o, ctx.edition),
    test: receptacleStandIn,
  }),
  rule({ id: 'NE2-121', appliesTo: DEVICE, when: switchWithLeg, test: sensorControl }),
  rule({
    id: 'NE2-122',
    appliesTo: ['room', 'stair'],
    when: (o, ctx) =>
      o.type === 'stair' ? stairInWork(o, ctx) : alteredRoom(o, ctx) && HALL_GARAGE.has(o.data.attributes.roomType ?? ''),
    test: (o, ctx) => (o.type === 'stair' ? stairLight(o, ctx) : lightOnly(o, ctx)),
  }),
  rule({ id: 'NE2-123', appliesTo: OPENING, when: exteriorDoorInWork, test: doorLight }),
  rule({
    id: 'NE2-124',
    appliesTo: ['stair'],
    when: (o, ctx) => stairInWork(o, ctx) && o.data.attributes.riserCount >= STAIR_SWITCH_RISERS,
    test: stairSwitch,
  }),
  rule({ id: 'NE2-125', appliesTo: DEVICE, when: dimmerAtEntrance, test: dimmerType }),
  rule({ id: 'NE2-126', appliesTo: EQUIPMENT, when: serviceEquipment, test: equipmentLight }),
  rule({ id: 'NE2-129', appliesTo: PANEL, when: (o, ctx) => isSubpanel(o) && panelInWork(ctx.model, o), test: feederGround }),
  rule({ id: 'NE2-130', appliesTo: PANEL, when: (o, ctx) => isSubpanel(o) && panelInWork(ctx.model, o) }),
  rule({ id: 'NE2-131', appliesTo: PANEL, when: (o) => isSubpanel(o) && isNew(o), test: surge(() => true) }),
  loadCalcReminder('NE2-132'),
  rule({ id: 'NE2-133', appliesTo: FIXTURE, when: applianceOnCircuit, test: applianceOutlet }),
  loadCalcReminder('NE2-134', (ctx) => ctx.project.change_of_use === true),
  loadCalcReminder('NE2-135'),
  notChecked('NE2-136'),
  notChecked('NE2-137'),
  notChecked('NE2-138'),
  notChecked('NE2-139'),
  notChecked('NE2-140'),
  notChecked('NE2-141'),
  rule({ id: 'NE2-142', appliesTo: PANEL, when: (o, ctx) => isMainPanel(o) && panelInWork(ctx.model, o), test: feederEmergency }),
  rule({
    id: 'NE2-143',
    appliesTo: PANEL,
    when: (o, ctx) => isMainPanel(o) && panelInWork(ctx.model, o) && ctx.project.feeder_supplied === true,
    test: surgeShown,
  }),
  serviceReminder('NE2-144'),
  serviceReminder('NE2-145'),
  serviceReminder('NE2-146'),
  serviceReminder('NE2-147'),
  serviceReminder('NE2-148'),
  serviceReminder('NE2-149'),
  rule({ id: 'NE2-150', appliesTo: PANEL, when: (o) => serviceWork(o), test: surge((edition) => edition === FBC9) }),
  rule({ id: 'NE2-151', appliesTo: PANEL, when: (o) => serviceWork(o), test: disconnectLocation }),
  rule({
    id: 'NE2-152',
    appliesTo: PANEL,
    when: (o, ctx) => isMainPanel(o) && panelInWork(ctx.model, o),
    test: notInBathroom,
  }),
  serviceReminder('NE2-153'),
  rule({ id: 'NE2-154', appliesTo: PANEL, when: (o) => serviceWork(o), test: disconnectCount }),
  serviceReminder('NE2-155'),
  rule({
    id: 'NE2-156',
    appliesTo: PANEL,
    when: (o, ctx) =>
      serviceWork(o) && (ctx.project.dwelling_type === 'two_family' || ctx.project.dwelling_type === 'townhouse'),
  }),
  serviceReminder('NE2-158'),
  rule({
    id: 'NE2-159',
    appliesTo: PANEL,
    // 2020: a new service; whether a replacement (Like-for-like) triggers it is the AHJ's call. 2023: both.
    when: (o, ctx) => isMainPanel(o) && isNew(o) && (ctx.edition === FBC9 || caseOf(o) !== 'like_for_like'),
    test: emergencyDisconnect,
  }),
  rule({
    id: 'NE2-160',
    appliesTo: PANEL,
    when: (o, ctx) => isMainPanel(o) && (panelInWork(ctx.model, o) || serviceWork(o)),
    test: serviceConductors,
    replaces: [{ ruleId: 'NE3-055', measure: 'service_conductors' }],
  }),
  serviceReminder('NE2-161'),
];

/** Every geometry rule of NE2-117 to NE2-161, as registered for the 9th Edition (NE2-127, 128, 157 are the app's). */
export const NEC_100_230_4_RULES: readonly CodeRule[] = RULES_ALL;

/** The geometry rules of one edition: the 8th leaves out the 9th-Edition-only ids. */
export const necRules100230Part4 = (edition: string): readonly CodeRule[] =>
  edition === FBC9 ? RULES_ALL : RULES_ALL.filter((r) => !NINTH_EDITION_ONLY.has(r.id));

/** The rule sets for each edition given (all NEC), with the app's rules (`extra`) joined in catalog order. */
export function necRuleSets100230Part4(editions: readonly string[], extra: readonly CodeRule[] = []): RuleSet[] {
  const order = (id: string) => Number(id.slice(4));
  return editions.map((edition) => ({
    code: 'NEC',
    edition,
    rules: [...necRules100230Part4(edition), ...extra].sort((a, b) => order(a.id) - order(b.id)),
  }));
}
