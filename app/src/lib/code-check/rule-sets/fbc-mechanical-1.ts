// EZD-624 slot · Code rules: Mechanical (1 of 2) (code: Mechanical; part: (1 of 2)). Made empty by EZD-2061; EZD-624
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/fbc-mechanical-1/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/fbc-mechanical-1.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
//
// EZD-624 (phase-06 EZD-624; 09c Code check engine, Code rules catalog; R26 R34; vault/build/assumptions/EZD-624.md and
// the EZD-616 to EZD-629 Settled rows in vault/build/assumptions/EZD-616.md): Florida Building Code, Residential,
// mechanical chapters, catalog rules M-001 to M-057 (vault/spec/code-rules.json): 5 Automatic, 10 Needs data and 42
// Reminders. Each Automatic and Needs data rule has its test, with the numbers of the catalog's check text; each Reminder
// is shown once when its trigger is in the model. Every rule starts not yet verified (R19). The catalog is never imported
// at run time (CLAUDE.md rule 11): the metadata below is copied from it, and fbc-mechanical-1.test.ts compares the two.
//
// Built the way EZD-623 built Energy Conservation: a value not set is never a pass and is named in the words of its
// field, on the object that holds it. M-031 to M-041 have other section numbers in the 9th Edition; M-042 is 9th Edition
// only (EZD-616 Settled "Edition sentinels"), so the sets are made per edition.
import {
  type CodeRule,
  type ModelObject,
  type RuleContext,
  type RuleSet,
  type RuleTrigger,
  type RuleType,
} from '@ezdraft/geometry';
import {
  RULES as GEOMETRY_RULES,
  roomClearances,
  studDepth,
  distanceToWall,
  workingSpaceBlockers,
} from '@ezdraft/geometry/code-check/rules/fbc-mechanical-1';
import type { CodeEdition } from '../../code-edition/editions';
import { newGasFurnace } from '../gas-hvac-rules';
import { newFireplaceStove, newOilFurnace, newOilWallFurnace, newSolidFuelStove } from '../oil-solid-fuel-rules';
import {
  NEVER,
  PASS,
  fail,
  isDoor,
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
} from '../fbc-residential-ch3-rules';
import {
  codeNumber,
  codeText,
  codeYesNo,
  isAnchorRoom,
  isDemo,
  isNew,
  kindOf,
  roomTypeOf,
  statusOf,
  type ModelIndex,
  type RoomObject,
  type WallObject,
} from '../model-index';
import { defineRuleSetSlot, slotRuleSets } from './slot';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const CODE = 'FBC-R';

const URL_13 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-13-general-mechanical-system-requirements';
const URL_14 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-14-heating-and-cooling-equipment-and-appliances';
const URL_14_9TH = 'https://codes.iccsafe.org/content/FLRC2026V1.0/chapter-14-heating-and-cooling-equipment-and-appliances';
const URL_15 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-15-exhaust-systems';

type Meta = {
  type: RuleType;
  trigger: RuleTrigger;
  // The section per edition; null where the edition has none (M-042 is 9th Edition only).
  now: string | null;
  next: string;
  url: string;
};
const A: RuleType = 'automatic';
const N: RuleType = 'needs_data';
const R: RuleType = 'reminder';
const NW: RuleTrigger = 'new_work';
const m = (type: RuleType, now: string | null, next: string, url: string): Meta => ({ type, trigger: NW, now, next, url });
const s = (type: RuleType, section: string, url: string): Meta => m(type, section, section, url);

// Copied from the catalog (type, trigger, section_now, section_next, url); every rule is FBC-R and new-work.
export const FBC_M1_META: Readonly<Record<string, Meta>> = {
  'M-001': s(N, 'M1301.1.1', URL_13),
  'M-002': s(R, 'M1302.1', URL_13),
  'M-003': s(R, 'M1304.1', URL_13),
  'M-004': s(A, 'M1305.1', URL_13),
  'M-005': s(A, 'M1305.1.1', URL_13),
  'M-006': s(A, 'M1305.1.2', URL_13),
  'M-007': s(A, 'M1305.1.3', URL_13),
  'M-008': s(N, 'M1305.1.3', URL_13),
  'M-009': s(N, 'M1305.1.3.1', URL_13),
  'M-010': s(R, 'M1305.1.4', URL_13),
  'M-011': s(R, 'M1305.1.4.1', URL_13),
  'M-012': s(R, 'M1306.1', URL_13),
  'M-013': s(R, 'M1306.2', URL_13),
  'M-014': s(R, 'M1307.1', URL_13),
  'M-015': s(R, 'M1307.2', URL_13),
  'M-016': s(N, 'M1307.3', URL_13),
  'M-017': s(N, 'M1307.3.1', URL_13),
  'M-018': s(R, 'M1307.7', URL_13),
  'M-019': s(R, 'M1308.1', URL_13),
  'M-020': s(R, 'M1308.2', URL_13),
  'M-021': s(R, 'M1401.1', URL_14),
  'M-022': s(R, 'M1401.2', URL_14),
  'M-023': s(R, 'M1401.3', URL_14),
  'M-024': s(R, 'M1401.4', URL_14),
  'M-025': s(R, 'M1402.3', URL_14),
  'M-026': s(R, 'M1405.1', URL_14),
  'M-027': s(R, 'M1406.1', URL_14),
  'M-028': s(R, 'M1407.3', URL_14),
  'M-029': s(R, 'M1409.2', URL_14),
  'M-030': s(R, 'M1410.2', URL_14),
  'M-031': m(R, 'M1411.3', 'M1411.9', URL_14),
  'M-032': m(R, 'M1411.3.1', 'M1411.9.1', URL_14),
  'M-033': m(R, 'M1411.3.1.1', 'M1411.9.1.1', URL_14),
  'M-034': m(R, 'M1411.3.2', 'M1411.9.2', URL_14),
  'M-035': m(R, 'M1411.3.3', 'M1411.9.3', URL_14),
  'M-036': m(R, 'M1411.3.4', 'M1411.9.4', URL_14),
  'M-037': m(R, 'M1411.4', 'M1411.10', URL_14),
  'M-038': m(R, 'M1411.6', 'M1411.12', URL_14),
  'M-039': m(R, 'M1411.7', 'M1411.13', URL_14),
  'M-040': m(R, 'M1411.8', 'M1411.14', URL_14),
  'M-041': m(R, 'M1411.9', 'M1411.15', URL_14),
  // "(none in 8th Edition)": no 8th Edition section (EZD-616 Settled "Edition sentinels").
  'M-042': m(R, null, 'M1411.2 to M1411.7', URL_14_9TH),
  'M-043': s(R, 'M1414.1', URL_14),
  'M-044': s(N, 'M1501.1', URL_15),
  'M-045': s(N, 'M1502.2', URL_15),
  'M-046': s(N, 'M1502.3', URL_15),
  'M-047': s(R, 'M1502.3.1', URL_15),
  'M-048': s(R, 'M1502.4.1', URL_15),
  'M-049': s(R, 'M1502.4.2', URL_15),
  'M-050': s(N, 'M1502.4.2', URL_15),
  'M-051': s(R, 'M1502.4.3', URL_15),
  'M-052': s(R, 'M1502.4.8', URL_15),
  'M-053': s(N, 'M1502.4.5.1', URL_15),
  'M-054': s(R, 'M1502.4.5.2', URL_15),
  'M-055': s(R, 'M1502.4.6', URL_15),
  'M-056': s(A, 'M1502.4.7', URL_15),
  'M-057': s(R, 'M1502.5', URL_15),
};

// The values a rule names when it cannot check: the inspector's and project settings' own field words (en catalog
// office.code_object.field.* and office.code_project.field.*), so the user finds the field by its name.
export const FBC_M1_NEED = {
  // Project fields.
  floodZone: 'Flood zone',
  designFloodElevation: 'Design flood elevation',
  // Object fields.
  equipmentElevation: 'Equipment elevation',
  equipmentLocation: 'Equipment location',
  distanceToAccess: 'Passage length from access',
  ignitionHeight: 'Ignition source height above floor',
  impactProtection: 'Vehicle impact protection',
  termination: 'Duct termination',
  dryerType: 'Dryer type',
  ductInWall: 'Dryer duct rises in this wall',
  ductLength: 'Duct developed length',
  elbows: 'Elbows',
  clearWidth: 'Clear width',
} as const;
const NEED = FBC_M1_NEED;

// Numbers from the catalog's check text (and, where it has none, its note, cited).
export const FBC_M1_NUMBERS = {
  closetSide: 3, // M-005: working clearance at least 3 in. along sides and back ...
  closetWider: 12, // ... and the enclosure at least 12 in. wider in total than the unit
  closetDoor: 24, // M-006: passageway at least 24 in. wide (note: closet door at least 24 in. and not narrower than the unit)
  hatchShort: 20, // M-007: clear access opening at least 20 in. ...
  hatchLong: 30, // ... by 30 in.
  passageFt: 20, // M-008: passageway not more than 20 ft long
  ignitionIn: 18, // M-016: ignition source at least 18 in. above the garage floor
  dryerDuctIn: 4, // M-050: the 4 in. round dryer duct
  dryerMaxFt: 35, // M-053: maximum 35 ft ...
  elbowFt: 5, // ... less 5 ft for each elbow (mitered 90 deg, the largest deduction it lists; assumptions EZD-624)
} as const;
const NUM = FBC_M1_NUMBERS;

const tol = 1e-9;
const r2 = (n: number) => Math.round(n * 100) / 100;
const lower = (id: string) => id.toLowerCase();
const live = (o: ModelObject) => !isDemo(o);

// ---------------------------------------------------------------------------------------------------------------
// What the rules read in the model.

type Unit = Extract<ModelObject, { type: 'fixture' } | { type: 'hvac' }>;
const isHvac = (o: ModelObject, ...kinds: string[]) => o.type === 'hvac' && kinds.includes(kindOf(o) ?? '');
const isFixture = (o: ModelObject, ...kinds: string[]) => o.type === 'fixture' && kinds.includes(kindOf(o) ?? '');
const isAirHandler = (o: ModelObject) => isHvac(o, 'air_handler');
const isCondenser = (o: ModelObject) => isHvac(o, 'condenser');
const isWaterHeater = (o: ModelObject) => isFixture(o, 'water_heater');
const isDryer = (o: ModelObject) => isFixture(o, 'dryer');
// The air handler (EZD-731) or water heater (EZD-234): the appliances with a service side and a location (Settled row 1).
const isServiced = (o: ModelObject): o is Unit => isAirHandler(o) || isWaterHeater(o);
const newServiced = (o: ModelObject): o is Unit => isServiced(o) && isNew(o);
// The fixtures that are appliances, and the drawn HVAC equipment (EZD-616 Settled "Reminder triggers": an object named
// in applies_to, New).
const APPLIANCE_KINDS = ['cooktop', 'range', 'hood', 'refrigerator', 'dishwasher', 'disposal', 'washer', 'dryer', 'water_heater'];
const isAppliance = (o: ModelObject) =>
  isFixture(o, ...APPLIANCE_KINDS) || isHvac(o, 'air_handler', 'condenser', 'exhaust_fan');
// Mechanical appliances: the HVAC equipment, the water heater and the dryer, range and cooktop.
const isMechanical = (o: ModelObject) =>
  isHvac(o, 'air_handler', 'condenser', 'exhaust_fan') || isFixture(o, 'water_heater', 'dryer', 'range', 'cooktop');
// Heat-producing appliances.
const isHeatProducing = (o: ModelObject) => isAirHandler(o) || isFixture(o, 'water_heater', 'dryer', 'range', 'cooktop');
const location = (o: ModelObject) => codeText(o, 'equipment_location');
const inAttic = (o: ModelObject) => location(o) === 'attic';
const condensing = (o: ModelObject) => codeText(o, 'dryer_type') === 'condensing';
// A dryer that is (or may be) vented: any New dryer not set as condensing.
const newVentedDryer = (o: ModelObject) => isDryer(o) && isNew(o) && !condensing(o);

const roomsOf = (o: ModelObject, index: ModelIndex): RoomObject[] => index.roomsOf(o).filter(live);
const closetOf = (o: ModelObject, index: ModelIndex): RoomObject | undefined =>
  roomsOf(o, index).find((r) => roomTypeOf(r) === 'closet');
// Settled row 1: a replacement in an existing compartment may use the manufacturer's clearances, so an Existing closet
// is not flagged.
const newCloset = (o: ModelObject, index: ModelIndex): RoomObject | undefined => {
  const c = closetOf(o, index);
  return c !== undefined && statusOf(c) !== 'existing' ? c : undefined;
};

// Gas-fired (EZD-616 Settled "Gas-fired appliance"): a fixture a gas utility point serves.
const gasServed = (o: ModelObject, index: ModelIndex) =>
  index.model.objects.some(
    (p) =>
      p.type === 'utility_point' &&
      live(p) &&
      p.data.attributes.kind === 'gas' &&
      p.data.attributes.servesObjectId !== null &&
      lower(p.data.attributes.servesObjectId) === lower(o.id),
  );

// A garage (catalog M-016 note: rooms that are not living space and open to the garage count as garage): a Garage room,
// a Laundry, Closet or Other room that shares a door with a Garage room, or equipment whose location is set to garage.
const NOT_LIVING = ['laundry', 'closet', 'other'];
const isGarageRoom = (r: RoomObject) => roomTypeOf(r) === 'garage';
function opensToGarage(room: RoomObject, index: ModelIndex): boolean {
  if (!NOT_LIVING.includes(roomTypeOf(room) ?? '')) return false;
  return index.model.objects.some((d) => {
    if (!isDoor(d) || !live(d)) return false;
    const rooms = index.roomsOfOpening(d);
    return rooms.some((r) => sameId(r, room)) && rooms.some(isGarageRoom);
  });
}
const inGarage = (o: ModelObject, index: ModelIndex, countOpening: boolean) =>
  location(o) === 'garage' ||
  roomsOf(o, index).some((r) => isGarageRoom(r) || (countOpening && opensToGarage(r, index)));

// ---------------------------------------------------------------------------------------------------------------
// Flood (M-001).

const isFloodEquipment = (o: ModelObject) => isHvac(o, 'air_handler', 'condenser') || isWaterHeater(o);
// M-001: in a flood hazard area (any zone but X), New mechanical equipment at or above the design flood elevation.
function floodElevation(o: ModelObject, ctx: RuleContext): Outcome {
  const zone = projectText(ctx, 'flood_zone');
  if (zone === undefined) return projectMissing(ctx, NEED.floodZone);
  if (zone === 'x') return PASS;
  const required = projectNumber(ctx, 'design_flood_elevation');
  if (required === undefined) return projectMissing(ctx, NEED.designFloodElevation);
  const at = codeNumber(o, 'equipment_elevation');
  if (at === undefined) return missing(NEED.equipmentElevation);
  return at < required - tol ? fail({ elevationFt: at, requiredFt: required }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Access and working space (M-004 to M-009; Settled rows 1 and 2).

// M-004: the 30 x 30 in. working space in front of the unit is clear of walls, base cabinets and fixtures (it may slide
// along the front face). In a New Closet room the space is 30 in. deep and as wide as the unit, doorways open (M-006's
// service space has no 30 in. width); an Existing closet is not flagged (Settled row 1; assumptions EZD-624).
function workingSpace(o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  const inCloset = closetOf(o, index) !== undefined;
  if (inCloset && newCloset(o, index) === undefined) return PASS;
  const blockers = workingSpaceBlockers(o as Unit, ctx.model.objects, { unitWidthOnly: inCloset });
  return blockers.length > 0 ? fail({ blockedBy: blockers.length }) : PASS;
}

// M-005: an air handler in a Closet room: 3 in. at each side and behind it, and the room 12 in. wider than the unit.
function closetClearances(o: ModelObject, ctx: RuleContext): Outcome {
  const closet = newCloset(o, ix(ctx)) as RoomObject;
  const unit = o as Unit;
  const c = roomClearances(unit, closet);
  if (c.side < NUM.closetSide - tol) return fail({ measure: 'side', measured: r2(Math.max(0, c.side)), required: NUM.closetSide });
  if (c.back < NUM.closetSide - tol) return fail({ measure: 'back', measured: r2(Math.max(0, c.back)), required: NUM.closetSide });
  const required = unit.data.attributes.width + NUM.closetWider;
  return c.roomWidth < required - tol ? fail({ measure: 'width', measured: r2(c.roomWidth), required }) : PASS;
}

// M-006: the door into the closet of an air handler or water heater: clear width at least 24 in. and not narrower
// than the unit. The widest door decides; a closet with no door drawn is open to the room beside it, so it passes
// (assumptions EZD-624).
function closetDoor(o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  const closet = newCloset(o, index) as RoomObject;
  const doors = index.model.objects.filter(
    (d) => isDoor(d) && live(d) && index.roomsOfOpening(d).some((r) => sameId(r, closet)),
  );
  if (doors.length === 0) return PASS;
  const required = Math.max(NUM.closetDoor, (o as Unit).data.attributes.width);
  let widest = -Infinity;
  for (const d of doors) {
    const w = codeNumber(d, 'clear_width');
    if (w === undefined) return missingAt(NEED.clearWidth, d);
    widest = Math.max(widest, w);
  }
  return widest < required - tol ? fail({ measured: widest, required }) : PASS;
}

// M-007 (Settled row 2): an appliance whose location is the attic: an attic hatch at least 20 x 30 in. and not smaller
// than the appliance's width and depth. The largest hatch decides; with none drawn it fails (no access opening shown;
// assumptions EZD-624).
function atticHatch(o: ModelObject, ctx: RuleContext): Outcome {
  const unit = o as Unit;
  const sides = (w: number, d: number) => [Math.min(w, d), Math.max(w, d)] as const;
  const [uShort, uLong] = sides(unit.data.attributes.width, unit.data.attributes.depth);
  const needShort = Math.max(NUM.hatchShort, uShort);
  const needLong = Math.max(NUM.hatchLong, uLong);
  const hatches = ctx.model.objects.filter(
    (h) => h.type === 'access' && live(h) && h.data.attributes.kind === 'attic_hatch',
  );
  if (hatches.length === 0) return fail({ measure: 'no_hatch' });
  let best: { short: number; long: number } | null = null;
  for (const h of hatches) {
    if (h.type !== 'access') continue;
    const [short, long] = sides(h.data.attributes.width, h.data.attributes.depth);
    if (short >= needShort - tol && long >= needLong - tol) return PASS;
    if (best === null || short * long > best.short * best.long) best = { short, long };
  }
  const b = best as { short: number; long: number };
  return b.short < needShort - tol
    ? fail({ measure: 'short_side', measured: b.short, required: needShort })
    : fail({ measure: 'long_side', measured: b.long, required: needLong });
}

// M-008: an appliance in the attic: the passageway from the opening at most 20 ft long.
function atticPassage(o: ModelObject): Outcome {
  const where = location(o);
  if (where === undefined) return missing(NEED.equipmentLocation);
  if (where !== 'attic') return PASS;
  const ft = codeNumber(o, 'distance_to_access');
  if (ft === undefined) return missing(NEED.distanceToAccess);
  return ft > NUM.passageFt + tol ? fail({ lengthFt: ft, maxFt: NUM.passageFt }) : PASS;
}

// M-009: an appliance in the attic needs a switched light at the opening and a receptacle at the appliance; the model
// does not draw attic devices, so an attic appliance warns (EZD-616 Settled "Rules with no pass or fail number").
function atticLight(o: ModelObject): Outcome {
  const where = location(o);
  if (where === undefined) return missing(NEED.equipmentLocation);
  return where === 'attic' ? fail({ location: 'attic' }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Garage (M-016, M-017).

// M-016: an appliance with an ignition source (water heater, dryer, air handler) in a garage: the ignition source at
// least 18 in. above the floor, unless the water heater is listed FVIR.
const ignitionApplies = (o: ModelObject, ctx: RuleContext) =>
  isNew(o) && (isWaterHeater(o) || isDryer(o) || isAirHandler(o)) && inGarage(o, ix(ctx), true);
function ignitionHeight(o: ModelObject): Outcome {
  if (isWaterHeater(o) && codeYesNo(o, 'fvir') === true) return PASS;
  const h = codeNumber(o, 'ignition_height');
  if (h === undefined) return missing(NEED.ignitionHeight);
  return h < NUM.ignitionIn - tol ? fail({ measured: h, required: NUM.ignitionIn }) : PASS;
}

// M-017: an appliance in a garage (its field's objects: range, cooktop, dryer, water heater, air handler) is protected
// from vehicles or out of their path. EZD-651 (Q-0789): widened to an appliance in a Carport room.
const inCarport = (o: ModelObject, index: ModelIndex) => roomsOf(o, index).some((r) => roomTypeOf(r) === 'carport');
const impactApplies = (o: ModelObject, ctx: RuleContext) =>
  isNew(o) &&
  (isFixture(o, 'cooktop', 'range', 'dryer', 'water_heater') || isAirHandler(o)) &&
  (inGarage(o, ix(ctx), false) || inCarport(o, ix(ctx)));
function impactProtection(o: ModelObject): Outcome {
  const v = codeYesNo(o, 'impact_protection');
  if (v === undefined) return missing(NEED.impactProtection);
  return v ? PASS : fail({ protected: false });
}

// ---------------------------------------------------------------------------------------------------------------
// Exhaust and dryer ducts (M-044 to M-056).

const OUTDOORS = ['roof_cap', 'wall_cap'];
// M-044: a New exhaust fan, range hood or dryer discharges outdoors (roof or wall cap), never into a soffit. A
// recirculating hood and a condensing dryer have no exhaust.
const exhaustApplies = (o: ModelObject) =>
  isNew(o) &&
  (isHvac(o, 'exhaust_fan') ||
    (isFixture(o, 'hood') && codeText(o, 'hood_type') !== 'recirculating') ||
    (isDryer(o) && !condensing(o)));
function exhaustOutdoors(o: ModelObject): Outcome {
  const t = codeText(o, 'exhaust_termination');
  if (t === undefined) return missing(NEED.termination);
  return OUTDOORS.includes(t) ? PASS : fail({ termination: t });
}

// M-045: a dryer's exhaust is its own system to the outdoors: a condensing dryer passes; a vented one with no
// termination ("none") fails (EZD-616 Settled "Values the rules take from other rules' needs fields").
function dryerOwnExhaust(o: ModelObject): Outcome {
  const type = codeText(o, 'dryer_type');
  if (type === undefined) return missing(NEED.dryerType);
  if (type === 'condensing') return PASS;
  return codeText(o, 'exhaust_termination') === 'none' ? fail({ termination: 'none' }) : PASS;
}

// M-046: a vented dryer terminates outside on a wall or roof, not in a soffit (an opening into the building) and not
// "none".
const dryerTermination = exhaustOutdoors;

// M-050: the wall the dryer duct rises in holds the 4 in. round duct: its stud depth at least 4 in. (a 2x4 wall fails).
// The walls on the dryer's floor marked "Dryer duct rises in this wall" are read; with none marked yes and none marked
// no, the wall nearest the dryer is asked.
function ductCavity(o: ModelObject, ctx: RuleContext): Outcome {
  const level = (o.data as { level?: string }).level;
  const walls = ctx.model.objects.filter(
    (w): w is WallObject => w.type === 'wall' && live(w) && lower(String(w.data.level)) === lower(String(level)),
  );
  const marked = walls.filter((w) => codeYesNo(w, 'dryer_duct_in_wall') !== undefined);
  if (marked.length === 0) {
    const at = (o as Unit).data.geometry.center;
    const nearest = walls.reduce<WallObject | undefined>(
      (best, w) => (best === undefined || distanceToWall(at, w) < distanceToWall(at, best) ? w : best),
      undefined,
    );
    return missingAt(NEED.ductInWall, nearest);
  }
  for (const w of marked) {
    if (codeYesNo(w, 'dryer_duct_in_wall') !== true) continue;
    const depth = studDepth(w);
    if (depth !== null && depth < NUM.dryerDuctIn - tol) return fail({ measured: depth, required: NUM.dryerDuctIn });
  }
  return PASS;
}

// M-053: the dryer duct's developed length plus 5 ft per elbow at most 35 ft.
const equivalentLength = (o: ModelObject): number | undefined => {
  const length = codeNumber(o, 'exhaust_duct_length');
  const elbows = codeNumber(o, 'exhaust_elbows');
  return length === undefined || elbows === undefined ? undefined : length + NUM.elbowFt * elbows;
};
function dryerDuctLength(o: ModelObject): Outcome {
  if (codeNumber(o, 'exhaust_duct_length') === undefined) return missing(NEED.ductLength);
  if (codeNumber(o, 'exhaust_elbows') === undefined) return missing(NEED.elbows);
  const eq = equivalentLength(o) as number;
  return eq > NUM.dryerMaxFt + tol ? fail({ lengthFt: r2(eq), maxFt: NUM.dryerMaxFt }) : PASS;
}
const overLength = (o: ModelObject) => {
  const eq = equivalentLength(o);
  return eq !== undefined && eq > NUM.dryerMaxFt + tol;
};

// M-056: a New dryer has an exhaust duct: condensing passes; a vented dryer needs its termination, and "none" fails.
function dryerExhaustRequired(o: ModelObject): Outcome {
  const type = codeText(o, 'dryer_type');
  if (type === undefined) return missing(NEED.dryerType);
  if (type === 'condensing') return PASS;
  const t = codeText(o, 'exhaust_termination');
  if (t === undefined) return missing(NEED.termination);
  return t === 'none' ? fail({ termination: 'none' }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Reminder triggers (EZD-616 Settled "Reminder triggers": the object named in applies_to, New).

const newOf = (pred: (o: ModelObject) => boolean) => (o: ModelObject) => isNew(o) && pred(o);
const OVERFLOW_PLACES = ['attic', 'above_ceiling', 'closet'];
// A cooling coil where an overflow would do damage: an air handler in the attic, above a ceiling or in a closet.
const overflowCoil = (o: ModelObject, index: ModelIndex) =>
  isAirHandler(o) && isNew(o) && (OVERFLOW_PLACES.includes(location(o) ?? '') || closetOf(o, index) !== undefined);

const unitTypes: CodeRule['appliesTo'] = ['hvac', 'fixture'];
const M023_EQUIPMENT = once('M-023', ['hvac'], newOf((o) => isHvac(o, 'air_handler', 'condenser')));

const BODIES: Readonly<Record<string, RuleBody>> = {
  'M-001': located('M-001', ['hvac', 'fixture', 'room'], newOf(isFloodEquipment), floodElevation),
  'M-002': once('M-002', unitTypes, newOf(isMechanical)),
  'M-003': once('M-003', ['fixture'], (o, index) => o.type === 'fixture' && isNew(o) && gasServed(o, index)),
  // EZD-656 (Q-0789; phase-57 "Widens to gas furnaces"): M-004 and M-005 also run on a New gas furnace.
  'M-004': { appliesTo: unitTypes, when: (o, ctx) => newServiced(o) || newGasFurnace(o, ix(ctx)), test: workingSpace },
  'M-005': {
    appliesTo: ['hvac'],
    when: (o, ctx) =>
      ((isAirHandler(o) && isNew(o)) || newGasFurnace(o, ix(ctx))) && newCloset(o, ix(ctx)) !== undefined,
    test: closetClearances,
  },
  'M-006': located(
    'M-006',
    ['hvac', 'fixture', 'opening'],
    (o, ctx) => newServiced(o) && newCloset(o, ix(ctx)) !== undefined,
    closetDoor,
  ),
  'M-007': { appliesTo: unitTypes, when: (o) => newServiced(o) && inAttic(o), test: atticHatch },
  'M-008': { appliesTo: unitTypes, when: newServiced, test: atticPassage },
  'M-009': { appliesTo: unitTypes, when: newServiced, test: atticLight },
  // Under-floor appliances are not in the model (EZD-616 Settled "Reminder triggers"): not checked.
  'M-010': NEVER,
  'M-011': once('M-011', ['hvac'], newOf(isCondenser)),
  'M-012': once('M-012', unitTypes, newOf(isHeatProducing)),
  'M-013': once('M-013', unitTypes, newOf(isHeatProducing)),
  'M-014': once('M-014', unitTypes, newOf(isAppliance)),
  'M-015': once('M-015', unitTypes, newOf((o) => isServiced(o) || isCondenser(o))),
  'M-016': { appliesTo: unitTypes, when: ignitionApplies, test: ignitionHeight },
  'M-017': { appliesTo: unitTypes, when: impactApplies, test: impactProtection },
  'M-018': once('M-018', unitTypes, newOf(isServiced)),
  'M-019': once('M-019', ['hvac', 'duct_run'], newOf((o) => o.type === 'duct_run' || isHvac(o, 'air_handler', 'condenser', 'exhaust_fan'))),
  'M-020': once('M-020', ['hvac'], newOf((o) => isHvac(o, 'air_handler', 'condenser'))),
  'M-021': once('M-021', ['hvac'], newOf((o) => isAirHandler(o) && inAttic(o))),
  'M-022': once('M-022', ['hvac'], newOf((o) => isHvac(o, 'air_handler', 'condenser'))),
  // New heating or cooling equipment, or added conditioned area (shown once, on the anchor room).
  'M-023': {
    appliesTo: ['hvac', 'room'],
    when: (o, ctx) =>
      projectYesNo(ctx, 'adds_conditioned_space') === true ? isAnchorRoom(o, ctx) : (M023_EQUIPMENT.when?.(o, ctx) ?? false),
  },
  'M-024': once(
    'M-024',
    unitTypes,
    newOf((o) => isCondenser(o) || (isServiced(o) && location(o) === 'outdoors')),
  ),
  // EZD-657 (Q-0789): a New oil furnace. Electric baseboard, radiant and duct heaters are not in the model (EZD-616
  // Settled "Rules on things the model cannot draw", "Reminder triggers"): not checked.
  'M-025': once('M-025', ['hvac'], newOilFurnace),
  'M-026': NEVER,
  'M-027': NEVER,
  'M-028': NEVER,
  // EZD-657 (Q-0789): a New oil wall furnace; a New wood or pellet stove.
  'M-029': once('M-029', ['hvac'], newOilWallFurnace),
  'M-030': once('M-030', ['hvac'], newSolidFuelStove),
  'M-031': once('M-031', ['hvac'], newOf(isAirHandler)),
  'M-032': once('M-032', ['hvac'], overflowCoil),
  'M-033': NEVER,
  'M-034': once('M-034', ['hvac'], newOf(isAirHandler)),
  'M-035': once('M-035', ['hvac'], newOf(isAirHandler)),
  'M-036': once(
    'M-036',
    unitTypes,
    (o, index) => overflowCoil(o, index) || (isWaterHeater(o) && isNew(o) && codeYesNo(o, 'drain_pan') === true),
  ),
  'M-037': NEVER,
  'M-038': once('M-038', ['hvac'], newOf(isCondenser)),
  'M-039': NEVER,
  'M-040': once('M-040', ['hvac'], newOf(isCondenser)),
  'M-041': once('M-041', ['hvac'], newOf(isCondenser)),
  'M-042': once('M-042', ['hvac'], newOf((o) => isHvac(o, 'air_handler', 'condenser'))),
  // EZD-657 (Q-0789): a New wood-burning fireplace stove.
  'M-043': once('M-043', ['hvac'], newFireplaceStove),
  'M-044': { appliesTo: unitTypes, when: exhaustApplies, test: exhaustOutdoors },
  'M-045': { appliesTo: ['fixture'], when: (o) => isDryer(o) && isNew(o), test: dryerOwnExhaust },
  'M-046': { appliesTo: ['fixture'], when: newVentedDryer, test: dryerTermination },
  'M-047': once('M-047', ['fixture'], newVentedDryer),
  'M-048': once('M-048', ['fixture'], newVentedDryer),
  'M-049': once('M-049', ['fixture'], newVentedDryer),
  'M-050': located('M-050', ['fixture', 'wall'], newVentedDryer, ductCavity),
  'M-051': once('M-051', ['fixture'], newVentedDryer),
  'M-052': NEVER,
  'M-053': { appliesTo: ['fixture'], when: newVentedDryer, test: dryerDuctLength },
  'M-054': once('M-054', ['fixture'], (o) => newVentedDryer(o) && overLength(o)),
  'M-055': once('M-055', ['fixture'], (o) => newVentedDryer(o) && overLength(o)),
  'M-056': { appliesTo: ['fixture'], when: (o) => isDryer(o) && isNew(o), test: dryerExhaustRequired },
  'M-057': once('M-057', ['wall'], (o) => o.type === 'wall' && codeYesNo(o, 'dryer_duct_in_wall') === true),
};

export const FBC_M1_RULES: readonly CodeRule[] = Object.entries(FBC_M1_META).map(([id, meta]) => {
  const sections: Record<string, string> = { [FBC9]: meta.next };
  if (meta.now !== null) sections[FBC8] = meta.now;
  return {
    id,
    code: CODE,
    type: meta.type,
    trigger: meta.trigger,
    sections,
    url: meta.url,
    ...(BODIES[id] as RuleBody),
  };
});

export const slot = defineRuleSetSlot({
  ticket: 'EZD-624',
  code: 'Mechanical',
  part: '(1 of 2)',
  // Per edition, so a rule with no section in an edition (M-042 in the 8th) is left out of it.
  ruleSets: (editions: readonly CodeEdition[]): RuleSet[] =>
    editions.flatMap((edition) =>
      slotRuleSets(
        [edition],
        [...GEOMETRY_RULES, ...FBC_M1_RULES].filter((r) => r.sections[edition] !== undefined),
      ),
    ),
});
