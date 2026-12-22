// EZD-617 (phase-06 EZD-617; 09c Code check engine, Code rules catalog; R26 R34; vault/build/assumptions/EZD-617.md):
// Florida Building Code, Residential, Chapter 3, catalog rules R3-113 to R3-150 (vault/spec/code-rules.json): 9
// Automatic, 15 Needs data and 14 Reminders. Window fall protection (R3-115), smoke alarms (R3-117 to R3-126), treated
// wood, termite and condensate reminders (R3-131 to R3-136), flood hazard rules (R3-139 to R3-145) and salt-water
// fasteners (R3-150) run. Guards, lofts, battery storage, generators, elevators, foam plastic, opening control devices
// and new-dwelling rules are registered and never run (./not-checked/fbc-residential-ch3-4.ts lists them). One rule
// set per edition: the 8th (section_now) and the 9th (section_next); R3-123 and R3-150 have no 8th Edition section and
// are registered for the 9th only. Every rule starts not yet verified (R19). The catalog is never imported at run time
// (CLAUDE.md rule 11): the metadata below is copied from it, and fbc-residential-ch3d-rules.test.ts compares the two.
//
// Built the way EZD-611b, 611c and 616 built R3-001 to R3-112 (whose helpers this file reuses): a value not set is
// never a pass and is named in the words of its field, on the object that holds it.
import {
  alterationLevel,
  type CodeRule,
  type ModelObject,
  type Point,
  type RuleContext,
  type RuleSet,
  type RuleTrigger,
  type RuleType,
} from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import type { CodeEdition } from '../code-edition/editions';
import {
  FBC_R_CODE,
  NEVER,
  NEVER_TESTED,
  PASS,
  fail,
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
  projectYesNo,
  sameId,
  type Outcome,
  type RuleBody,
} from './fbc-residential-ch3-rules';
import {
  codeNumber,
  codeText,
  floorAreaSqFt,
  isAnchorRoom,
  isDemo,
  isNew,
  kindOf,
  roomTypeOf,
  type ModelIndex,
  type OpeningObject,
  type RoomObject,
} from './model-index';
import { GUARD_RAMP_LOFT_BODIES, hasNewSleepingLoft, hasSleepingLoft } from './guard-ramp-loft-rules';
import { NOT_CHECKED } from './not-checked/fbc-residential-ch3-4';
import { newGenerator } from './generator-rules';

const URL_8 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-3-building-planning';
const URL_9 = 'https://codes.iccsafe.org/content/FLRC2026V1.0/chapter-3-building-planning';

type Meta = { type: RuleType; trigger: RuleTrigger; now: string | null; next: string; url: string };
const m = (type: RuleType, trigger: RuleTrigger, now: string | null, next: string, url = URL_8): Meta => ({
  type,
  trigger,
  now,
  next,
  url,
});

// Copied from the catalog (type, trigger, section_now, section_next, url). R3-123 and R3-150 have no 8th Edition
// section.
export const FBC_R_CH3_4_META: Readonly<Record<string, Meta>> = {
  'R3-113': m('needs_data', 'new_work', 'R312.1.2', 'R312.1.2'),
  'R3-114': m('needs_data', 'new_work', 'R312.1.3', 'R312.1.3'),
  'R3-115': m('needs_data', 'new_work', 'R312.2.1', 'R312.2.1'),
  'R3-116': m('reminder', 'new_work', 'R312.2.2', 'R312.2.2'),
  'R3-117': m('automatic', 'whole_dwelling', 'R314.2.2', 'R314.2.2'),
  'R3-118': m('automatic', 'whole_dwelling', 'R314.3', 'R314.3'),
  'R3-119': m('automatic', 'whole_dwelling', 'R314.3', 'R314.3'),
  'R3-120': m('automatic', 'whole_dwelling', 'R314.3', 'R314.3'),
  'R3-121': m('automatic', 'new_work', 'R314.3', 'R314.3'),
  'R3-122': m('needs_data', 'new_work', 'R314.3.1', 'R314.3.1'),
  'R3-123': m('automatic', 'whole_dwelling', null, 'R314.3 items 5 and 6', URL_9),
  'R3-124': m('needs_data', 'whole_dwelling', 'R314.4', 'R314.4'),
  'R3-125': m('needs_data', 'whole_dwelling', 'R314.6', 'R314.6'),
  'R3-126': m('reminder', 'new_work', 'R314.1.1', 'R314.1.1'),
  'R3-127': m('automatic', 'new_dwellings_only', 'R315.1', 'R315.1'),
  'R3-128': m('reminder', 'new_work', 'R316.4', 'R316.4'),
  'R3-129': m('reminder', 'new_work', 'R316.5.3', 'R316.5.3'),
  'R3-130': m('reminder', 'new_work', 'R316.5.9', 'R316.5.9'),
  'R3-131': m('reminder', 'new_work', 'R317.1', 'R317.1'),
  'R3-132': m('reminder', 'new_work', 'R317.3.1', 'R317.3.1'),
  'R3-133': m('reminder', 'new_work', 'R318.1.2', 'R318.1.2'),
  'R3-134': m('reminder', 'new_work', 'R318.2', 'R318.2'),
  'R3-135': m('reminder', 'new_work', 'R318.6.3', 'R318.6.3'),
  'R3-136': m('reminder', 'new_work', 'R318.5', 'R318.5'),
  'R3-137': m('automatic', 'new_dwellings_only', 'R320.1.1', 'R320.1.1'),
  'R3-138': m('reminder', 'new_work', 'R321.1', 'R321.1'),
  'R3-139': m('needs_data', 'whole_dwelling', 'R322.1', 'R322.1'),
  'R3-140': m('needs_data', 'new_work', 'R322.1.6', 'R322.1.6'),
  'R3-141': m('needs_data', 'new_work', 'R322.1.8', 'R322.1.8'),
  'R3-142': m('needs_data', 'whole_dwelling', 'R322.2.1', 'R322.2.1'),
  'R3-143': m('needs_data', 'change_of_use', 'R322.2.2', 'R322.2.2'),
  'R3-144': m('needs_data', 'whole_dwelling', 'R322.3', 'R322.3'),
  'R3-145': m('reminder', 'new_work', 'R322.1.10', 'R322.1.10'),
  'R3-146': m('automatic', 'new_work', 'R325', 'R325'),
  'R3-147': m('needs_data', 'new_work', 'R328.4', 'R328.4'),
  'R3-148': m('needs_data', 'new_work', 'R328.5', 'R328.5'),
  'R3-149': m('reminder', 'new_work', 'R329.1', 'R329.1'),
  'R3-150': m('needs_data', 'new_work', null, 'R332.1', URL_9),
};

export const FBC_R_CH3_4_NOT_CHECKED: readonly string[] = NOT_CHECKED.ruleIds;

// The values a rule names when it cannot check: the inspector's and the project's own field words (en catalog
// office.code_object.field.* and office.code_project.field.*). Room type is the room's own type.
export const FBC_R_CH3_4_NEED = {
  roomType: 'Room type',
  sillAboveGrade: 'Sill height above exterior grade',
  alarmSensing: 'Alarm sensing',
  alarmInterconnect: 'Interconnected',
  alarmPower: 'Alarm power',
  floodZone: 'Flood zone',
  renovationCost: 'Renovation cost',
  assessedValue: 'Assessed structure value',
  baseFloodElevation: 'Base flood elevation',
  equipmentElevation: 'Equipment elevation',
  floorElevation: 'Floor elevation',
  lowestFloorElevation: 'Lowest floor elevation',
  floodVents: 'Flood vents',
  floodVentArea: 'Flood vent net area',
  lowestMemberElevation: 'Lowest horizontal structural member elevation',
  distanceToSaltwater: 'Distance to saltwater coastline',
} as const;
const NEED = FBC_R_CH3_4_NEED;

// Numbers from the catalog's check text (inches unless named otherwise).
export const FBC_R_CH3_4_NUMBERS = {
  fallSillAboveFloor: 24, // R3-115: bottom of the clear opening less than 24 in. above the finished floor ...
  fallAboveGrade: 72, // ... AND more than 72 in. above the grade or surface below outside
  bathDoorClearance: 36, // R3-121: at least 3 ft horizontally from the bathroom door or opening
  cookingIonization8: 240, // R3-122 8th: ionization alarm at least 20 ft from a cooking appliance
  cookingPhotoelectric8: 72, // R3-122 8th: photoelectric or listed for cooking nuisance at least 6 ft
  cooking9: 120, // R3-122 9th: every smoke alarm at least 10 ft from a cooking appliance
  substantialShare: 0.5, // R3-139: cost of the improvement equals or exceeds 50 percent of the market value
  freeboardFt: 1, // R3-140 to R3-144: BFE + 1 ft (or the DFE, whichever is higher)
  floodVentCount: 2, // R3-143: at least two flood openings ...
  floodVentSqInPerSqFt: 1, // ... total net area 1 sq in. per sq ft of enclosed area
  saltwaterFt: 3000, // R3-150: within 3,000 ft of a saltwater coastline
} as const;
const N = FBC_R_CH3_4_NUMBERS;

const lower = (id: string) => id.toLowerCase();
const tol = 1e-6;
const r2 = (n: number) => Math.round(n * 100) / 100;

const isRoom = (o: ModelObject): o is RoomObject => o.type === 'room';
const levelOf = (o: ModelObject): string => {
  const level = (o.data as { level?: unknown }).level;
  return typeof level === 'string' ? lower(level) : '';
};
const isBedroom = (r: RoomObject) => roomTypeOf(r) === 'bedroom';
const isGarage = (r: RoomObject) => roomTypeOf(r) === 'garage';
const isBath = (r: RoomObject) => roomTypeOf(r) === 'bath';
const liveRooms = (index: ModelIndex) => index.rooms.filter((r) => !isDemo(r));

// A per-model memo (the trigger and the alarms read only the model).
function memo<T>(make: (index: ModelIndex) => T): (index: ModelIndex) => T {
  const cache = new WeakMap<object, T>();
  return (index) => {
    const hit = cache.get(index.model);
    if (hit !== undefined) return hit;
    const v = make(index);
    cache.set(index.model, v);
    return v;
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Window fall protection (R3-115): a New operable window facing outdoors whose sill is less than 24 in. above the
// floor and more than 72 in. above the grade outside must limit its opening or carry a fall-prevention device. The
// device is not drawn: a window that meets both heights warns, and the user accepts it with a note once fitted.
const fallWindow = (o: ModelObject, ctx: RuleContext): o is OpeningObject =>
  isWindow(o) && isNew(o) && codeText(o, 'window_type') !== 'fixed' && ix(ctx).isExteriorOpening(o);

function fallProtection(o: ModelObject): Outcome {
  const w = o as OpeningObject;
  const sill = w.data.attributes.sillHeight;
  if (sill >= N.fallSillAboveFloor - tol) return PASS;
  const grade = codeNumber(w, 'sill_height_above_grade');
  if (grade === undefined) return missing(NEED.sillAboveGrade);
  return grade > N.fallAboveGrade + tol ? fail({ sillHeight: sill, aboveGrade: grade, required: N.fallAboveGrade }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Smoke alarms (R3-117 to R3-126; Settled row "R3-117 to R3-121 smoke alarm placement").

const ALARM_KINDS = ['smoke_detector', 'smoke_co_detector'];
const isAlarm = (o: ModelObject) => o.type === 'device' && ALARM_KINDS.includes(kindOf(o) ?? '');
const CEILING_TYPES = ['soffit', 'ceiling_shape', 'act_grid', 'access'];
const isWork = (o: ModelObject) => isNew(o) || isDemo(o);

/**
 * R3-117 (Settled row): the work that brings the whole dwelling's smoke alarms up to the new-dwelling layout. A New or
 * Demo interior wall, interior door, ceiling object, cabinet or electrical device, or a New Bedroom. Plumbing, HVAC and
 * exterior window or door work alone do not. NE4-121 to NE4-123 read the same trigger (assumptions EZD-630).
 */
export const smokeAlarmUpgrade = memo((index: ModelIndex): boolean =>
  index.model.objects.some((o) => {
    if (o.type === 'room') return isNew(o) && isBedroom(o);
    if (!isWork(o)) return false;
    if (o.type === 'wall') return !index.isOuterWall(o);
    if (o.type === 'opening') return isDoor(o) && !index.isExteriorOpening(o);
    if (o.type === 'device') return true;
    return CEILING_TYPES.includes(o.type) || o.type.startsWith('cabinet_');
  }),
);
const upgrade = (ctx: RuleContext) => smokeAlarmUpgrade(ix(ctx));

const alarms = memo((index: ModelIndex) => index.model.objects.filter((o) => isAlarm(o) && !isDemo(o)));
// EZD-3013: a device's place is its plan point, worked out from its host (devicePlanPoint).
const pointOf = (o: ModelObject, objects: readonly ModelObject[]): Point | null => {
  if (o.type === 'device') return devicePlanPoint(o, objects);
  const p = (o.data as { geometry?: { point?: Point } }).geometry?.point;
  return p ?? null;
};
const alarmIn = (room: RoomObject, index: ModelIndex) =>
  alarms(index).some((a) => index.roomsOf(a).some((r) => sameId(r, room)));

// R3-117: one information note, on the anchor room, when the work triggers the upgrade (the rule is marked severity
// note; assumptions EZD-616 Settled "Classifier and count rules").
const upgradeNote = (): Outcome => fail();

// R3-118: a smoke alarm inside each Bedroom.
const bedroomWhenUpgrade = (o: ModelObject, ctx: RuleContext) => isRoom(o) && isBedroom(o) && upgrade(ctx);
const alarmInside = (o: ModelObject, ctx: RuleContext): Outcome => (alarmIn(o as RoomObject, ix(ctx)) ? PASS : fail());

// R3-119: a smoke alarm in a room a bedroom door opens into. A bedroom with no door to another room is not checked.
const outsideRooms = (bedroom: RoomObject, index: ModelIndex): RoomObject[] => {
  const out: RoomObject[] = [];
  for (const d of index.model.objects) {
    if (!isDoor(d) || isDemo(d)) continue;
    const rs = index.roomsOfOpening(d).filter((r) => !isDemo(r));
    if (!rs.some((r) => sameId(r, bedroom))) continue;
    for (const r of rs) if (!sameId(r, bedroom) && !out.some((x) => sameId(x, r))) out.push(r);
  }
  return out;
};
const bedroomWithDoorOut = (o: ModelObject, ctx: RuleContext) =>
  bedroomWhenUpgrade(o, ctx) && outsideRooms(o as RoomObject, ix(ctx)).length > 0;
function alarmOutside(o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  return outsideRooms(o as RoomObject, index).some((r) => alarmIn(r, index)) ? PASS : fail();
}

// R3-120: at least one smoke alarm on each floor; reported on the floor's first room.
const firstRoomOfFloor = (o: ModelObject, ctx: RuleContext) => {
  if (!isRoom(o) || isDemo(o) || !upgrade(ctx)) return false;
  const first = liveRooms(ix(ctx)).find((r) => levelOf(r) === levelOf(o));
  return first !== undefined && sameId(first, o);
};
const alarmOnFloor = (o: ModelObject, ctx: RuleContext): Outcome =>
  alarms(ix(ctx)).some((a) => levelOf(a) === levelOf(o)) ? PASS : fail();

// R3-123 (9th Edition only): a smoke alarm in an attached garage (a Garage room of the dwelling). The listed heat
// detector alternative is not drawn: the user accepts the warning with a note. EZD-648 (Settled "R3-123 widened to
// sleeping lofts"): and the room a sleeping loft is open to, when the loft is New or the alarms are brought up.
const garageWhenUpgrade = (o: ModelObject, ctx: RuleContext) => isRoom(o) && isGarage(o) && upgrade(ctx);
const garageOrLoftRoom = (o: ModelObject, ctx: RuleContext) =>
  garageWhenUpgrade(o, ctx) ||
  (isRoom(o) && !isDemo(o) && (hasNewSleepingLoft(o, ctx) || (upgrade(ctx) && hasSleepingLoft(o, ctx))));

// The alarms R3-121, 122, 124 and 125 test: every alarm when R3-117 fires, New alarms otherwise (assumptions EZD-630
// "whole-dwelling").
const testedAlarm = (o: ModelObject, ctx: RuleContext) => isAlarm(o) && (isNew(o) || upgrade(ctx));

// Horizontal distance from a point to a segment.
function toSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

// R3-121: at least 36 in. horizontally from a Bath room's door opening (the door's width along its wall).
function bathDoorOpenings(index: ModelIndex): { level: string; a: Point; b: Point }[] {
  const out: { level: string; a: Point; b: Point }[] = [];
  for (const d of index.model.objects) {
    if (!isDoor(d) || isDemo(d) || !index.roomsOfOpening(d).some(isBath)) continue;
    const host = index.wall(d.data.geometry.hostWallId);
    if (host === undefined) continue;
    const { start, end } = host.data.geometry;
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    if (len === 0) continue;
    const u = { x: (end.x - start.x) / len, y: (end.y - start.y) / len };
    const c = d.data.geometry.center;
    const h = d.data.attributes.width / 2;
    out.push({ level: levelOf(d), a: { x: c.x - u.x * h, y: c.y - u.y * h }, b: { x: c.x + u.x * h, y: c.y + u.y * h } });
  }
  return out;
}
function bathDoorDistance(o: ModelObject, ctx: RuleContext): Outcome {
  const p = pointOf(o, ctx.model.objects);
  if (p === null) return PASS;
  const near = bathDoorOpenings(ix(ctx))
    .filter((d) => d.level === levelOf(o))
    .map((d) => toSegment(p, d.a, d.b));
  if (near.length === 0) return PASS;
  const least = Math.min(...near);
  return least < N.bathDoorClearance - tol
    ? fail({ measured: r2(least), required: N.bathDoorClearance })
    : PASS;
}

// R3-122: distance from a permanently installed cooking appliance (a range or cooktop; its outline, `center` with
// `axis` along its width and depth to the left). 9th Edition: 10 ft for every alarm. 8th: by the alarm's sensing,
// ionization 20 ft, photoelectric or listed for cooking nuisance 6 ft. Sensing not set (catalog note): under 6 ft
// fails, 20 ft or more passes, between them the sensing is asked. The 10 ft of an ionization alarm with a silencing
// switch and the "would prevent a required location" exception are not modeled: the user accepts the warning with a
// note.
// EZD-667 (Q-0791; vault/build/assumptions/EZD-667.md Settled "R3-122 cooking appliances"): a wall oven is a
// permanently installed cooking appliance; a microwave is not counted.
const COOKING = ['range', 'cooktop', 'wall_oven'];
function toAppliance(p: Point, f: Extract<ModelObject, { type: 'fixture' }>): number {
  const { center, axis } = f.data.geometry;
  const n = { x: -axis.y, y: axis.x };
  const v = { x: p.x - center.x, y: p.y - center.y };
  const along = Math.abs(v.x * axis.x + v.y * axis.y) - f.data.attributes.width / 2;
  const across = Math.abs(v.x * n.x + v.y * n.y) - f.data.attributes.depth / 2;
  return Math.hypot(Math.max(along, 0), Math.max(across, 0));
}
function cookingDistance(o: ModelObject, ctx: RuleContext): Outcome {
  const p = pointOf(o, ctx.model.objects);
  if (p === null) return PASS;
  const near = ix(ctx)
    .model.objects.filter(
      (f): f is Extract<ModelObject, { type: 'fixture' }> =>
        f.type === 'fixture' && !isDemo(f) && COOKING.includes(f.data.attributes.kind) && levelOf(f) === levelOf(o),
    )
    .map((f) => toAppliance(p, f));
  if (near.length === 0) return PASS;
  const d = Math.min(...near);
  const failAt = (required: number): Outcome =>
    d < required - tol ? fail({ measured: r2(d), required }) : PASS;
  if (ctx.edition === 'fbc9_nec2023') return failAt(N.cooking9);
  const sensing = codeText(o, 'alarm_sensing');
  if (sensing === 'ionization') return failAt(N.cookingIonization8);
  if (sensing !== undefined) return failAt(N.cookingPhotoelectric8);
  if (d < N.cookingPhotoelectric8 - tol) return failAt(N.cookingPhotoelectric8);
  if (d >= N.cookingIonization8 - tol) return PASS;
  return missing(NEED.alarmSensing);
}

// R3-124: alarms interconnected (wired or listed wireless). One alarm alone has nothing to connect to. The exception for
// existing areas whose finishes stay is not modeled: the user accepts the warning with a note.
const interconnectApplies = (o: ModelObject, ctx: RuleContext) => testedAlarm(o, ctx) && alarms(ix(ctx)).length > 1;
function interconnect(o: ModelObject): Outcome {
  const v = codeText(o, 'alarm_interconnect');
  if (v === undefined) return missing(NEED.alarmInterconnect);
  return v === 'none' ? fail({ interconnect: v }) : PASS;
}

// R3-125: hard-wired with battery backup; a sealed 10-year battery alarm only in a repair or a Level 1 alteration.
function alarmPower(o: ModelObject, ctx: RuleContext): Outcome {
  const v = codeText(o, 'alarm_power');
  if (v === undefined) return missing(NEED.alarmPower);
  if (v !== 'sealed_10_year_battery') return PASS;
  const level = projectNumber(ctx, 'alteration_level') ?? alterationLevel(ctx.model);
  return level <= 1 ? PASS : fail({ power: v, alterationLevel: level });
}

// ---------------------------------------------------------------------------------------------------------------
// Flood hazard areas (R3-139 to R3-145). A flood hazard area is any flood zone but X (as R3-007). A substantial
// improvement costs 50 percent or more of the structure's value; R3-139 asks for the values, and the rules that apply
// only to a substantial improvement (R3-140 to R3-142, R3-144, R3-145) run once it is known to be one.

const floodZone = (ctx: RuleContext) => projectText(ctx, 'flood_zone');
const inFloodArea = (ctx: RuleContext) => {
  const z = floodZone(ctx);
  return z !== undefined && z !== 'x';
};
function substantial(ctx: RuleContext): boolean {
  if (!inFloodArea(ctx)) return false;
  const cost = projectNumber(ctx, 'renovation_cost');
  const value = projectNumber(ctx, 'assessed_value');
  return cost !== undefined && value !== undefined && cost >= N.substantialShare * value - tol;
}

// The required elevation (ft): BFE + 1 ft, or the DFE where it is higher. BFE not set: undefined.
function requiredElevation(ctx: RuleContext): number | undefined {
  const bfe = projectNumber(ctx, 'base_flood_elevation');
  if (bfe === undefined) return undefined;
  const dfe = projectNumber(ctx, 'design_flood_elevation');
  return Math.max(bfe + N.freeboardFt, dfe ?? -Infinity);
}

// An elevation (ft) against the required elevation.
function atOrAbove(ctx: RuleContext, measured: number | undefined, need: string, on?: ModelObject): Outcome {
  const required = requiredElevation(ctx);
  if (required === undefined) return projectMissing(ctx, NEED.baseFloodElevation);
  if (measured === undefined) return on === undefined ? missing(need) : missingAt(need, on);
  return measured < required - tol ? fail({ measured, required }) : PASS;
}

// R3-139: the substantial improvement test, once on the anchor room.
function substantialTest(_o: ModelObject, ctx: RuleContext): Outcome {
  const zone = floodZone(ctx);
  if (zone === undefined) return missing(NEED.floodZone);
  if (zone === 'x') return PASS;
  const cost = projectNumber(ctx, 'renovation_cost');
  if (cost === undefined) return missing(NEED.renovationCost);
  const value = projectNumber(ctx, 'assessed_value');
  if (value === undefined) return missing(NEED.assessedValue);
  return cost >= N.substantialShare * value - tol ? fail({ floodZone: zone, costUsd: cost, valueUsd: value }) : PASS;
}

// R3-140: New equipment (washer, dryer, water heater, air handler, condenser, panel) at or above the required
// elevation.
const ELEVATED_FIXTURES = ['washer', 'dryer', 'water_heater'];
const ELEVATED_HVAC = ['air_handler', 'condenser'];
const isElevatedEquipment = (o: ModelObject) =>
  (o.type === 'fixture' && ELEVATED_FIXTURES.includes(kindOf(o) ?? '')) ||
  (o.type === 'hvac' && ELEVATED_HVAC.includes(kindOf(o) ?? '')) ||
  o.type === 'panel';
const equipmentApplies = (o: ModelObject, ctx: RuleContext) => isElevatedEquipment(o) && isNew(o) && substantial(ctx);
const equipmentElevation = (o: ModelObject, ctx: RuleContext): Outcome =>
  atOrAbove(ctx, codeNumber(o, 'equipment_elevation'), NEED.equipmentElevation);

// R3-141: a room in the work whose floor is below the required elevation needs flood-damage-resistant finishes. The
// finishes are not modeled: the room warns, and the user accepts it with a note.
const workRoomApplies = (o: ModelObject, ctx: RuleContext) => isRoom(o) && ix(ctx).scope.isAltered(o) && substantial(ctx);
const roomFloor = (o: ModelObject, ctx: RuleContext): Outcome =>
  atOrAbove(ctx, codeNumber(o, 'floor_elevation'), NEED.floorElevation);

// R3-142 (A zones) and R3-144 (V and Coastal A zones): once, on the anchor room.
const A_ZONES = ['a', 'ae', 'ah', 'ao'];
const V_ZONES = ['coastal_a', 'v', 've'];
const zoneApplies = (zones: readonly string[]) => (o: ModelObject, ctx: RuleContext) =>
  isAnchorRoom(o, ctx) && substantial(ctx) && zones.includes(floodZone(ctx) ?? '');
const projectElevation = (key: string, need: string) => (_o: ModelObject, ctx: RuleContext): Outcome =>
  atOrAbove(ctx, projectNumber(ctx, key), need);

// R3-143 (change of use, in a flood hazard area): a Garage room or a room in the work whose floor is below the required
// elevation is used only for parking, access or storage (no bedroom, bath, kitchen or living room) and has at least two
// flood openings with 1 sq in. of net area per sq ft of the room.
const LIVING_TYPES = ['bedroom', 'bath', 'kitchen', 'living'];
const enclosureApplies = (o: ModelObject, ctx: RuleContext) =>
  isRoom(o) &&
  projectYesNo(ctx, 'change_of_use') === true &&
  inFloodArea(ctx) &&
  (isGarage(o) || ix(ctx).scope.isAltered(o));
function enclosure(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  const floor = atOrAbove(ctx, codeNumber(room, 'floor_elevation'), NEED.floorElevation);
  if (floor.status !== 'fail') return floor;
  const type = roomTypeOf(room);
  if (type === null) return missing(NEED.roomType);
  if (LIVING_TYPES.includes(type)) return fail({ measure: 'use', roomType: type });
  const count = codeNumber(room, 'flood_vent_count');
  if (count === undefined) return missing(NEED.floodVents);
  if (count < N.floodVentCount) return fail({ measure: 'vents', measured: count, required: N.floodVentCount });
  const area = codeNumber(room, 'flood_vent_area');
  if (area === undefined) return missing(NEED.floodVentArea);
  const required = r2(floorAreaSqFt(room) * N.floodVentSqInPerSqFt);
  return area < required - tol ? fail({ measure: 'vent_area', measured: area, required }) : PASS;
}

// R3-145: the as-built elevation documents, once, when the work is a substantial improvement in a flood hazard area.
const asBuiltApplies = (o: ModelObject, ctx: RuleContext) => isAnchorRoom(o, ctx) && substantial(ctx);

// ---------------------------------------------------------------------------------------------------------------
// R3-150 (9th Edition only): within 3,000 ft of a saltwater coastline, exposed fasteners and connectors meet Table
// R332.1. The fasteners are not modeled: the project warns, and the user accepts it with a note. Once, on the anchor
// room, when the project has work.
const saltwaterApplies = (o: ModelObject, ctx: RuleContext) => isAnchorRoom(o, ctx) && ix(ctx).scope.anyAltered;
function saltwater(_o: ModelObject, ctx: RuleContext): Outcome {
  const d = projectNumber(ctx, 'distance_to_saltwater');
  if (d === undefined) return missing(NEED.distanceToSaltwater);
  return d <= N.saltwaterFt + tol ? fail({ measured: d, required: N.saltwaterFt }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Reminders (each reported once, on the first object that meets its trigger).

// R3-126: a New smoke alarm or combination smoke/CO alarm.
const newAlarm = (o: ModelObject) => isAlarm(o) && isNew(o);
// R3-131 and R3-132: a New framed wall (new plates on the slab; treated wood and its fasteners).
const newFramedWall = (o: ModelObject) =>
  o.type === 'wall' && isNew(o) && o.data.attributes.layers.some((l) => l.material === 'stud');
// R3-133 and R3-134: a New plumbing fixture with a drain, or a New tiled shower (the slab cut for new plumbing).
const DRAINED = ['toilet', 'lavatory', 'tub', 'shower_prefab', 'sink'];
const newDrain = (o: ModelObject) =>
  isNew(o) && ((o.type === 'fixture' && DRAINED.includes(kindOf(o) ?? '')) || o.type === 'tile_shower');
// R3-136: a New air handler (a new or relocated condensate line).
const newAirHandler = (o: ModelObject) => o.type === 'hvac' && isNew(o) && kindOf(o) === 'air_handler';

// ---------------------------------------------------------------------------------------------------------------

const BODIES: Readonly<Record<string, RuleBody>> = {
  // EZD-648: the guard rules (./guard-ramp-loft-rules.ts).
  'R3-113': GUARD_RAMP_LOFT_BODIES['R3-113'] as RuleBody,
  'R3-114': GUARD_RAMP_LOFT_BODIES['R3-114'] as RuleBody,
  'R3-115': { appliesTo: ['opening'], when: fallWindow, test: fallProtection },
  'R3-116': NEVER,
  'R3-117': { appliesTo: ['room'], when: (o, ctx) => isAnchorRoom(o, ctx) && upgrade(ctx), test: upgradeNote },
  'R3-118': { appliesTo: ['room'], when: bedroomWhenUpgrade, test: alarmInside },
  'R3-119': { appliesTo: ['room'], when: bedroomWithDoorOut, test: alarmOutside },
  'R3-120': { appliesTo: ['room'], when: firstRoomOfFloor, test: alarmOnFloor },
  'R3-121': { appliesTo: ['device'], when: testedAlarm, test: bathDoorDistance },
  'R3-122': { appliesTo: ['device'], when: testedAlarm, test: cookingDistance },
  'R3-123': { appliesTo: ['room'], when: garageOrLoftRoom, test: alarmInside },
  'R3-124': { appliesTo: ['device'], when: interconnectApplies, test: interconnect },
  'R3-125': { appliesTo: ['device'], when: testedAlarm, test: alarmPower },
  'R3-126': once('R3-126', ['device'], newAlarm),
  'R3-127': NEVER_TESTED,
  'R3-128': NEVER,
  'R3-129': NEVER,
  'R3-130': NEVER,
  'R3-131': once('R3-131', ['wall'], newFramedWall),
  'R3-132': once('R3-132', ['wall'], newFramedWall),
  'R3-133': once('R3-133', ['fixture', 'tile_shower'], newDrain),
  'R3-134': once('R3-134', ['fixture', 'tile_shower'], newDrain),
  'R3-135': NEVER,
  'R3-136': once('R3-136', ['hvac'], newAirHandler),
  'R3-137': NEVER_TESTED,
  'R3-138': NEVER,
  'R3-139': { appliesTo: ['room'], when: isAnchorRoom, test: substantialTest },
  'R3-140': located('R3-140', ['fixture', 'hvac', 'panel', 'room'], equipmentApplies, equipmentElevation),
  'R3-141': located('R3-141', ['room'], workRoomApplies, roomFloor),
  'R3-142': {
    appliesTo: ['room'],
    when: zoneApplies(A_ZONES),
    test: projectElevation('lowest_floor_elevation', NEED.lowestFloorElevation),
  },
  'R3-143': located('R3-143', ['room'], enclosureApplies, enclosure),
  'R3-144': {
    appliesTo: ['room'],
    when: zoneApplies(V_ZONES),
    test: projectElevation('lowest_member_elevation', NEED.lowestMemberElevation),
  },
  'R3-145': { appliesTo: ['room'], when: asBuiltApplies },
  'R3-146': GUARD_RAMP_LOFT_BODIES['R3-146'] as RuleBody, // EZD-648
  'R3-147': NEVER_TESTED,
  'R3-148': NEVER_TESTED,
  'R3-149': once('R3-149', ['hvac'], newGenerator), // EZD-658: a New standby generator
  'R3-150': { appliesTo: ['room'], when: saltwaterApplies, test: saltwater },
};

// The 8th Edition is fbc8_nec2020 (section_now), the 9th fbc9_nec2023 (section_next).
export const FBC_R_CH3_4_RULES: readonly CodeRule[] = Object.entries(FBC_R_CH3_4_META).map(([id, meta]) => {
  const sections: Record<string, string> = { fbc9_nec2023: meta.next };
  if (meta.now !== null) sections.fbc8_nec2020 = meta.now;
  return {
    id,
    code: FBC_R_CODE,
    type: meta.type,
    trigger: meta.trigger,
    sections,
    url: meta.url,
    ...(BODIES[id] as RuleBody),
    ...(id === 'R3-117' ? { severity: 'note' as const } : {}),
  };
});

/** The Chapter 3 (4 of 4) rule set for each edition given; a rule with no section in an edition is left out of it. */
export function fbcResidentialCh3dRuleSets(editions: readonly CodeEdition[]): RuleSet[] {
  return editions.map((edition) => ({
    code: FBC_R_CODE,
    edition,
    rules: FBC_R_CH3_4_RULES.filter((r) => r.sections[edition] !== undefined),
  }));
}
