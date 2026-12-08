// EZD-626 slot · Code rules: Fuel gas (1 of 1) (code: Fuel gas; part: (1 of 1)). Made empty by EZD-2061; EZD-626
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/fbc-fuel-gas/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/fbc-fuel-gas.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
//
// EZD-626 (phase-06 EZD-626; 09c Code check engine, Code rules catalog; R26 R34; vault/build/assumptions/EZD-626.md and
// the EZD-616 to EZD-629 Settled rows in vault/build/assumptions/EZD-616.md): Florida Building Code, Residential, fuel
// gas chapter 24, catalog rules G-001 to G-094 (vault/spec/code-rules.json): 7 Automatic, 19 Needs data and 68
// Reminders. Each Automatic and Needs data rule has its test, with the numbers of the catalog's check text; each
// Reminder is shown once when its trigger is in the model. Every rule starts not yet verified (R19). The catalog is never
// imported at run time (CLAUDE.md rule 11): the metadata below is copied from it, and fbc-fuel-gas.test.ts compares the
// two.
//
// Built the way EZD-624 and EZD-625 built Mechanical: a value not set is never a pass and is named in the words of its
// field, on the object that holds it. A gas-fired appliance is a range, cooktop, dryer or water heater that a gas
// utility point serves or whose Fuel is natural gas or propane (EZD-616 Settled "Gas-fired appliance", read as EZD-625
// reads it); the gas utility point stands for the outlet and its shutoff. Gas furnaces, heaters, fireplaces and the other
// phase 57 objects are left to their switch-on tickets. EZD-654 (Q-0789): the fireplace brings G-050, G-059, G-070,
// G-071 (gas logs) and G-072 (vented gas) as Reminders; it is not a gas-served object, so G-049 does not run on it.
// EZD-656 (Q-0789; vault/build/assumptions/EZD-656.md): the gas furnaces and heaters (../gas-hvac-rules.ts) switch on
// G-004, G-007, G-026, G-067, G-073, G-083 to G-087 and G-093, and widen G-013, G-044, G-047, G-049, G-054, G-055, G-058
// and G-060 to them. It supersedes the EZD-616 to EZD-629 "Gas-fired appliance" row for these kinds.
import { type CodeRule, type ModelObject, type RuleContext, type RuleTrigger, type RuleType } from '@ezdraft/geometry';
import { distanceToWall, roomClearances } from '@ezdraft/geometry/code-check/rules/fbc-mechanical-1';
import { lowestCabinetOver } from '@ezdraft/geometry/code-check/rules/fbc-mechanical-2';
import {
  RULES as GEOMETRY_RULES,
  inDoorSwing,
  pointToUnit,
  readListedClearances,
} from '@ezdraft/geometry/code-check/rules/fbc-fuel-gas';
import {
  NEVER,
  NEVER_TESTED,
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
  sameId,
  type Outcome,
  type RuleBody,
} from '../fbc-residential-ch3-rules';
import { roomCeiling } from '../fbc-residential-ch3b-rules';
import { newGasLogsFireplace, newVentedGasFireplace } from '../fireplace-rules';
import {
  codeNumber,
  codeText,
  codeYesNo,
  firstMatch,
  floorAreaSqFt,
  isDemo,
  isNew,
  kindOf,
  roomTypeOf,
  type ModelIndex,
  type RoomObject,
} from '../model-index';
import { newGasSaunaHeater } from '../carport-sauna-rules';
import {
  GAS_HVAC_NEED,
  HVAC,
  bathBedroomApplies,
  bathBedroomHeater,
  hvacIndoorAir,
  hvacInput,
  isGasHvac,
  newCondensingGas,
  newFurnace,
  newFurnaceOrBoiler,
  newGasHvac,
  newInfraredHeater,
  newUnitHeater,
  newUnventedHeater,
  newVentedGasHvac,
  newWallFurnace,
  returnAirApplies,
  returnAirSource,
  unventedVolume,
  unventedVolumeApplies,
  ventTerminalApplies,
  ventTerminalClearance,
} from '../gas-hvac-rules';
import { newGasGenerator, newGasOutdoorGenerator } from '../generator-rules';
import { newValve } from '../valve-rules';
import { defineRuleSetSlot, slotRuleSets } from './slot';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const CODE = 'FBC-R';
const URL_24 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-24-fuel-gas';

type Meta = { type: RuleType; trigger: RuleTrigger; now: string; next: string; url: string };
const A: RuleType = 'automatic';
const N: RuleType = 'needs_data';
const R: RuleType = 'reminder';
const NW: RuleTrigger = 'new_work';
const WD: RuleTrigger = 'whole_dwelling';
const s = (type: RuleType, section: string, trigger: RuleTrigger = NW): Meta => ({
  type,
  trigger,
  now: section,
  next: section,
  url: URL_24,
});

// Copied from the catalog (type, trigger, section_now, section_next, url); every rule is FBC-R, and every section is
// the same in both editions.
export const FBC_G_META: Readonly<Record<string, Meta>> = {
  'G-001': s(R, 'G2404.3'),
  'G-002': s(R, 'G2404.6'),
  'G-003': s(N, 'G2404.7'),
  'G-004': s(R, 'G2404.10'),
  'G-005': s(R, 'G2405.2'),
  'G-006': s(N, 'G2406.2'),
  'G-007': s(N, 'G2406.2'),
  'G-008': s(N, 'G2406.2'),
  'G-009': s(N, 'G2406.2'),
  'G-010': s(R, 'G2406.3'),
  'G-011': s(R, 'G2407.1'),
  'G-012': s(R, 'G2407.4'),
  'G-013': s(N, 'G2407.5.1'),
  'G-014': s(N, 'G2407.5.3'),
  'G-015': s(N, 'G2407.6.1'),
  'G-016': s(N, 'G2407.6.2'),
  'G-017': s(R, 'G2407.9'),
  'G-018': s(R, 'G2407.10'),
  'G-019': s(R, 'G2407.11'),
  'G-020': s(R, 'G2408.1'),
  'G-021': s(N, 'G2408.2'),
  'G-022': s(N, 'G2408.3'),
  'G-023': s(R, 'G2408.4'),
  'G-024': s(N, 'G2408.5'),
  'G-025': s(R, 'G2409.2'),
  'G-026': s(R, 'G2409.4'),
  'G-027': s(R, 'G2410.1'),
  'G-028': s(R, 'G2411.1'),
  'G-029': s(N, 'G2411.2'),
  'G-030': s(R, 'G2412.4', WD),
  'G-031': s(R, 'G2412.5'),
  'G-032': s(R, 'G2412.2'),
  'G-033': s(R, 'G2413.1'),
  'G-034': s(R, 'G2415.3'),
  'G-035': s(R, 'G2415.4'),
  'G-036': s(R, 'G2415.5'),
  'G-037': s(R, 'G2415.6'),
  'G-038': s(R, 'G2415.7'),
  'G-039': s(R, 'G2415.8'),
  'G-040': s(R, 'G2415.14'),
  'G-041': s(R, 'G2415.9'),
  'G-042': s(R, 'G2415.12'),
  'G-043': s(R, 'G2415.15', WD),
  'G-044': s(A, 'G2415.16'),
  'G-045': s(R, 'G2415.20'),
  'G-046': s(R, 'G2418.2'),
  'G-047': s(R, 'G2419.4'),
  'G-048': s(R, 'G2420.1.2'),
  'G-049': s(A, 'G2420.5.1'),
  'G-050': s(R, 'G2420.5.2'),
  'G-051': s(R, 'G2420.5.3'),
  'G-052': s(R, 'G2421.1'),
  'G-053': s(R, 'G2422.1'),
  'G-054': s(A, 'G2422.1.2.1'),
  'G-055': s(A, 'G2422.1.2.3'),
  'G-056': s(R, 'G2422.1.4'),
  'G-057': s(R, 'G2425.8'),
  'G-058': s(R, 'G2425.15', WD),
  'G-059': s(R, 'G2425.7'),
  'G-060': s(R, 'G2425.4'),
  'G-061': s(R, 'G2426.4'),
  'G-062': s(R, 'G2426.7'),
  'G-063': s(N, 'G2426.7.1'),
  'G-064': s(R, 'G2427.3.4'),
  'G-065': s(R, 'G2427.4'),
  'G-066': s(R, 'G2427.6.4'),
  'G-067': s(N, 'G2427.8'),
  'G-068': s(R, 'G2427.9'),
  'G-069': s(R, 'G2427.10.5'),
  'G-070': s(R, 'G2432.1'),
  'G-071': s(R, 'G2433.1'),
  'G-072': s(R, 'G2434.1'),
  'G-073': s(R, 'G2436.4'),
  'G-074': s(R, 'G2438.1'),
  'G-075': s(A, 'G2439.1'),
  'G-076': s(R, 'G2439.2'),
  'G-077': s(R, 'G2439.3'),
  'G-078': s(N, 'G2439.5'),
  'G-079': s(R, 'G2439.6'),
  'G-080': s(R, 'G2439.7.1'),
  'G-081': s(N, 'G2439.7.4.1'),
  'G-082': s(R, 'G2440.1'),
  'G-083': s(A, 'G2442.3'),
  'G-084': s(R, 'G2442.6'),
  'G-085': s(R, 'G2444.4'),
  'G-086': s(R, 'G2445.2'),
  'G-087': s(N, 'G2445.5'),
  'G-088': s(N, 'G2447.1'),
  'G-089': s(R, 'G2447.4'),
  'G-090': s(A, 'G2447.5'),
  'G-091': s(R, 'G2448.1'),
  'G-092': s(R, 'G2450.1'),
  'G-093': s(R, 'G2451.1'),
  'G-094': s(R, 'G2453.1'),
};

// The values a rule names when it cannot check: the inspector's and project settings' own field words (en catalog
// office.code_object.field.* and office.code_project.field.*), so the user finds the field by its name. Ceiling height
// is the room's (EZD-501), as R3-052 names it; Gas utility point is the plan object (G-049's catalog note).
export const FBC_G_NEED = {
  // Project fields.
  floodZone: 'Flood zone',
  designFloodElevation: 'Design flood elevation',
  gasPiping: 'Gas piping',
  // Object fields.
  equipmentElevation: 'Equipment elevation',
  directVent: 'Direct-vent',
  selfClosing: 'Solid, weather-stripped and self-closing',
  doorConstruction: 'Door construction',
  combustionOutdoors: 'Combustion air from outdoors',
  openingArea: 'Combustion air opening free area',
  openingTo: 'Combustion air opening serves',
  inputBtuh: 'Input rating',
  ductDirection: 'Combustion air ducts',
  ignitionHeight: 'Ignition source height above floor',
  impactProtection: 'Vehicle impact protection',
  listedClearances: 'Listed clearances',
  makeupAir: 'Closet makeup air free area',
  ductLength: 'Duct developed length',
  elbows: 'Elbows',
  householdListed: 'Listed for household use',
  dryerType: 'Dryer type',
  termination: 'Duct termination',
  cookingHeight: 'Cooking surface height',
  // Not code fields.
  ceilingHeight: 'Ceiling height',
  gasPoint: 'Gas utility point',
} as const;
const NEED = FBC_G_NEED;

// Numbers from the catalog's check text.
export const FBC_G_NUMBERS = {
  cuFtPer1000: 50, // G-013: at least 50 cu ft of room volume per 1,000 Btu/h of total appliance input
  indoorOpeningPer1000: 1, // G-014: each opening at least 1 sq in. per 1,000 Btu/h ...
  indoorOpeningMin: 100, // ... and not less than 100 sq in.
  verticalBtuhPerSqIn: 4000, // G-015: 1 sq in. per 4,000 Btu/h direct to outdoors or through vertical ducts
  horizontalBtuhPerSqIn: 2000, // G-015: 1 sq in. per 2,000 Btu/h through horizontal ducts
  oneOpeningBtuhPerSqIn: 3000, // G-016: one opening at least 1 sq in. per 3,000 Btu/h
  bathDryerOpening: 100, // G-009: a permanent opening of at least 100 sq in.
  ignitionIn: 18, // G-021: ignition source at least 18 in. above the floor
  garageMountIn: 72, // G-022: at least 6 ft (72 in.) above the floor unless protected from vehicle impact
  shutoffIn: 72, // G-049: shutoff within 6 ft (72 in.) of the appliance
  connectorIn: 72, // G-054: connector not over 6 ft (72 in.)
  dryerCloset: 100, // G-078: dryer closet opening at least 100 sq in.
  dryerMaxFt: 35, // G-081: maximum 35 ft ...
  elbowFt: 5, // ... reduced by Table M1502.4.5.1 (M-053's check text: mitered 90 deg 5 ft, as EZD-624 reads it)
  cookingClearance: 30, // G-090: at least 30 in. from the cooking top to combustible material and metal cabinets ...
  protectedClearance: 24, // ... 24 in. with the millboard, the metal hood or a listed appliance above
} as const;
const NUM = FBC_G_NUMBERS;

const tol = 1e-9;
const r2 = (n: number) => Math.round(n * 100) / 100;
const lower = (id: string) => id.toLowerCase();
const live = (o: ModelObject) => !isDemo(o);

// ---------------------------------------------------------------------------------------------------------------
// What the rules read in the model.

type Unit = Extract<ModelObject, { type: 'fixture' } | { type: 'hvac' }>;
type GasPoint = Extract<ModelObject, { type: 'utility_point' }>;
const isHvac = (o: ModelObject, ...kinds: string[]) => o.type === 'hvac' && kinds.includes(kindOf(o) ?? '');
const isFixture = (o: ModelObject, ...kinds: string[]) => o.type === 'fixture' && kinds.includes(kindOf(o) ?? '');
const isDryer = (o: ModelObject) => isFixture(o, 'dryer');
const isWaterHeater = (o: ModelObject) => isFixture(o, 'water_heater');
const isCooking = (o: ModelObject) => isFixture(o, 'range', 'cooktop');
const condensing = (o: ModelObject) => codeText(o, 'dryer_type') === 'condensing';
const location = (o: ModelObject) => codeText(o, 'equipment_location');

const roomsOf = (o: ModelObject, index: ModelIndex): RoomObject[] => index.roomsOf(o).filter(live);
const typesOf = (o: ModelObject, index: ModelIndex) => roomsOf(o, index).map((r) => roomTypeOf(r) ?? '');
const inRoomOf = (o: ModelObject, index: ModelIndex, ...types: string[]) =>
  typesOf(o, index).some((t) => types.includes(t));
const altered = (o: ModelObject, index: ModelIndex) => roomsOf(o, index).some((r) => index.scope.isAltered(r));

// The live gas utility points, and the ones serving an object.
const isGasPoint = (o: ModelObject): o is GasPoint =>
  o.type === 'utility_point' && live(o) && o.data.attributes.kind === 'gas';
const pointsServing = (o: ModelObject, index: ModelIndex): GasPoint[] =>
  index.model.objects.filter(
    (p): p is GasPoint =>
      isGasPoint(p) && p.data.attributes.servesObjectId !== null && lower(p.data.attributes.servesObjectId) === lower(o.id),
  );
const newGasPoint = (o: ModelObject) => isGasPoint(o) && isNew(o);

// Gas-fired (EZD-616 Settled "Gas-fired appliance"): a range, cooktop, dryer or water heater a gas utility point
// serves, or whose Fuel is natural gas or propane; never one set to Electric.
const GAS_FUELS = ['natural_gas', 'propane'];
const GAS_KINDS = ['range', 'cooktop', 'dryer', 'water_heater'];
// Fuel set to Electric decides against a gas point still serving it (that outlet is G-043's unused one).
const gasFired = (o: ModelObject, index: ModelIndex) => {
  if (!isFixture(o, ...GAS_KINDS) || !live(o)) return false;
  const fuel = codeText(o, 'fuel');
  if (fuel === 'electric') return false;
  return GAS_FUELS.includes(fuel ?? '') || pointsServing(o, index).length > 0;
};
const newGas = (o: ModelObject, index: ModelIndex) => isNew(o) && gasFired(o, index);
const newGasOf =
  (pred: (o: ModelObject) => boolean) =>
  (o: ModelObject, index: ModelIndex): boolean =>
    pred(o) && newGas(o, index);
const newGasWaterHeater = newGasOf(isWaterHeater);
const newGasDryer = newGasOf(isDryer);
const newVentedGasDryer = newGasOf((o) => isDryer(o) && !condensing(o));
// A gas-fired appliance checked where it stands: New, or in a room of the work (catalog G-006 note: re-check when a
// room is renamed bedroom, bathroom or closet).
const gasHere = (o: ModelObject, index: ModelIndex) => gasFired(o, index) && (isNew(o) || altered(o, index));
// Combustion air from the room (G-013, G-014): not direct-vent and not set to take its air from outdoors.
const indoorAir = (o: ModelObject) => codeYesNo(o, 'direct_vent') !== true && codeYesNo(o, 'combustion_air_outdoors') !== true;

// A garage (as EZD-624 reads M-016; catalog G-021 "or a non-living room opening to the garage"): a Garage room, a
// Laundry, Closet or Other room that shares a door with a Garage room (G-021 only), or equipment located in the garage.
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
// Flood and location (G-003, G-006 to G-009).

// G-003: in a flood hazard area (any zone but X), a New gas dryer or water heater (the objects Equipment elevation is
// on) at or above the design flood elevation.
const floodApplies = (o: ModelObject, ctx: RuleContext) => newGasOf((u) => isDryer(u) || isWaterHeater(u))(o, ix(ctx));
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

// G-006: no gas appliance in a Bedroom, Bath or Closet (storage closet) room unless it is direct-vent. A gas dryer in a
// bathroom is G-009's case; the heater and fireplace exceptions are phase 57 objects.
const PROHIBITED = ['bedroom', 'bath', 'closet'];
const prohibitedApplies = (o: ModelObject, ctx: RuleContext) => {
  const index = ix(ctx);
  if (!gasHere(o, index)) return false;
  const types = typesOf(o, index).filter((t) => PROHIBITED.includes(t));
  if (isDryer(o)) return types.some((t) => t !== 'bath');
  return types.length > 0;
};
function prohibitedRoom(o: ModelObject, ctx: RuleContext): Outcome {
  const v = codeYesNo(o, 'direct_vent');
  if (v === undefined) return missing(NEED.directVent);
  const room = typesOf(o, ix(ctx)).find((t) => PROHIBITED.includes(t)) as string;
  return v ? PASS : fail({ room });
}

// G-008: a gas appliance (not direct-vent) in a room whose every door opens into a Bedroom or Bath room: each door
// solid, weather-stripped and self-closing (not hollow core), and all combustion air from outdoors.
const SLEEP_OR_BATH = ['bedroom', 'bath'];
function onlyIntoSleepOrBath(o: ModelObject, index: ModelIndex): ModelObject[] {
  for (const room of roomsOf(o, index)) {
    if (SLEEP_OR_BATH.includes(roomTypeOf(room) ?? '')) continue;
    const doors = index.model.objects.filter(
      (d) => isDoor(d) && live(d) && index.roomsOfOpening(d).some((r) => sameId(r, room)),
    );
    if (doors.length === 0) continue;
    const intoSleepOrBath = doors.every((d) => {
      const other = index.roomsOfOpening(d as Extract<ModelObject, { type: 'opening' }>).filter((r) => !sameId(r, room));
      return other.length > 0 && other.every((r) => SLEEP_OR_BATH.includes(roomTypeOf(r) ?? ''));
    });
    if (intoSleepOrBath) return doors;
  }
  return [];
}
const enclosureApplies = (o: ModelObject, ctx: RuleContext) => {
  const index = ix(ctx);
  return gasHere(o, index) && codeYesNo(o, 'direct_vent') !== true && onlyIntoSleepOrBath(o, index).length > 0;
};
function dedicatedEnclosure(o: ModelObject, ctx: RuleContext): Outcome {
  for (const d of onlyIntoSleepOrBath(o, ix(ctx))) {
    const closing = codeYesNo(d, 'door_self_closing');
    if (closing === undefined) return missingAt(NEED.selfClosing, d);
    if (!closing) return fail({ selfClosing: false });
    const construction = codeText(d, 'door_construction');
    if (construction === undefined) return missingAt(NEED.doorConstruction, d);
    if (construction === 'hollow_core') return fail({ doorConstruction: construction });
  }
  const outdoors = codeYesNo(o, 'combustion_air_outdoors');
  if (outdoors === undefined) return missing(NEED.combustionOutdoors);
  return outdoors ? PASS : fail({ combustionAirOutdoors: false });
}

// G-009: a gas dryer in a Bath room: a permanent opening of at least 100 sq in. to a room that is not a sleeping room,
// bathroom, toilet room or storage closet. What the opening serves is typed text; text naming one of those rooms fails.
const FORBIDDEN_TO = /bed|sleep|bath|toilet|closet|storage/i;
const bathDryerApplies = (o: ModelObject, ctx: RuleContext) =>
  newGasDryer(o, ix(ctx)) && inRoomOf(o, ix(ctx), 'bath');
function bathDryerOpening(o: ModelObject): Outcome {
  const area = codeNumber(o, 'combustion_opening_area');
  if (area === undefined) return missing(NEED.openingArea);
  if (area < NUM.bathDryerOpening - tol) return fail({ areaSqIn: area, minSqIn: NUM.bathDryerOpening });
  const to = codeText(o, 'combustion_opening_to');
  if (to === undefined) return missing(NEED.openingTo);
  return FORBIDDEN_TO.test(to) ? fail({ opensTo: to }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Combustion air (G-013 to G-016).

// The gas appliances in a room that take their combustion air from it. EZD-656: and its gas furnaces and heaters that
// are not direct-vent or outdoor (Settled "More gas rules": G-013 not for directVent).
const takesRoomAir = (a: ModelObject, index: ModelIndex) =>
  (gasFired(a, index) && indoorAir(a)) || (isGasHvac(a, index) && hvacIndoorAir(a));
const indoorAppliances = (room: RoomObject, index: ModelIndex) =>
  index.model.objects.filter((a) => takesRoomAir(a, index) && roomsOf(a, index).some((r) => sameId(r, room)));
// The room's volume (cu ft), its floor area times its lowest ceiling height (assumptions EZD-656 "Room volume"); null
// when the ceiling height is not known.
const roomVolume = (room: RoomObject, ctx: RuleContext): number | null => {
  const ceiling = roomCeiling(room, ctx);
  return ceiling === null ? null : floorAreaSqFt(room) * (ceiling.low / 12);
};
// The total input of a room's indoor-air appliances, or the first appliance with no input rating.
// EZD-656: a gas hvac's input is its own Input (Btu/h); it is named in those words.
const totalInput = (room: RoomObject, index: ModelIndex): number | ModelObject => {
  let total = 0;
  for (const a of indoorAppliances(room, index)) {
    const btuh = a.type === 'hvac' ? hvacInput(a) : codeNumber(a, 'input_btuh');
    if (btuh === undefined) return a;
    total += btuh;
  }
  return total;
};
const inputMissing = (a: ModelObject): Outcome => missingAt(a.type === 'hvac' ? GAS_HVAC_NEED.input : NEED.inputBtuh, a);

// G-013: a room holding a gas appliance that takes its air from the room (New, or the room in the work) has at least
// 50 cu ft per 1,000 Btu/h of the total input of those appliances. The room alone (assumptions EZD-626).
const volumeApplies = (o: ModelObject, ctx: RuleContext) => {
  if (o.type !== 'room' || !live(o)) return false;
  const index = ix(ctx);
  const inRoom = indoorAppliances(o, index);
  return inRoom.length > 0 && (index.scope.isAltered(o) || inRoom.some(isNew));
};
function roomVolumeTest(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  const total = totalInput(room, ix(ctx));
  if (typeof total !== 'number') return inputMissing(total);
  const volume = roomVolume(room, ctx);
  if (volume === null) return missing(NEED.ceilingHeight);
  const required = (NUM.cuFtPer1000 * total) / 1000;
  return volume < required - tol ? fail({ volumeCuFt: r2(volume), requiredCuFt: r2(required) }) : PASS;
}

// G-014: an indoor-air gas appliance in a Closet room too small for G-013 takes its air from the next room through
// openings, each at least 1 sq in. per 1,000 Btu/h of the closet's total input and not less than 100 sq in. A closet
// that meets G-013 needs none; one whose ceiling height is not known is checked.
const closetOf = (o: ModelObject, index: ModelIndex) => roomsOf(o, index).find((r) => roomTypeOf(r) === 'closet');
const closetAirApplies = (o: ModelObject, ctx: RuleContext) => {
  const index = ix(ctx);
  return gasHere(o, index) && indoorAir(o) && closetOf(o, index) !== undefined;
};
function closetOpenings(o: ModelObject, ctx: RuleContext): Outcome {
  const closet = closetOf(o, ix(ctx)) as RoomObject;
  const total = totalInput(closet, ix(ctx));
  if (typeof total !== 'number') return inputMissing(total);
  const volume = roomVolume(closet, ctx);
  if (volume !== null && volume >= (NUM.cuFtPer1000 * total) / 1000 - tol) return PASS;
  const area = codeNumber(o, 'combustion_opening_area');
  if (area === undefined) return missing(NEED.openingArea);
  const required = Math.max(NUM.indoorOpeningMin, (NUM.indoorOpeningPer1000 * total) / 1000);
  return area < required - tol ? fail({ areaSqIn: area, minSqIn: r2(required) }) : PASS;
}

// G-015 and G-016: a New gas appliance (not direct-vent) set to take its combustion air from outdoors. G-015 sizes two
// openings (1 sq in. per 4,000 Btu/h direct or through vertical ducts, per 2,000 through horizontal ducts); G-016 one
// opening (1 sq in. per 3,000 Btu/h). The model does not hold how many openings there are, so both run and the one that
// does not apply can be accepted with a note (assumptions EZD-626).
const outdoorAirApplies = (o: ModelObject, ctx: RuleContext) =>
  newGas(o, ix(ctx)) && codeYesNo(o, 'direct_vent') !== true && codeYesNo(o, 'combustion_air_outdoors') === true;
function twoOpenings(o: ModelObject): Outcome {
  const btuh = codeNumber(o, 'input_btuh');
  if (btuh === undefined) return missing(NEED.inputBtuh);
  const area = codeNumber(o, 'combustion_opening_area');
  if (area === undefined) return missing(NEED.openingArea);
  const direction = codeText(o, 'combustion_duct_direction');
  if (direction === undefined) return missing(NEED.ductDirection);
  const per = direction === 'horizontal' ? NUM.horizontalBtuhPerSqIn : NUM.verticalBtuhPerSqIn;
  const required = btuh / per;
  return area < required - tol ? fail({ areaSqIn: area, minSqIn: r2(required) }) : PASS;
}
function oneOpening(o: ModelObject): Outcome {
  const btuh = codeNumber(o, 'input_btuh');
  if (btuh === undefined) return missing(NEED.inputBtuh);
  const area = codeNumber(o, 'combustion_opening_area');
  if (area === undefined) return missing(NEED.openingArea);
  const required = btuh / NUM.oneOpeningBtuhPerSqIn;
  return area < required - tol ? fail({ areaSqIn: area, minSqIn: r2(required) }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Garages and clearances (G-021, G-022, G-024).

// G-021: a New gas appliance in a garage, or a non-living room opening to it: the ignition source at least 18 in. above
// the floor, unless the water heater is listed FVIR.
const ignitionApplies = (o: ModelObject, ctx: RuleContext) => newGas(o, ix(ctx)) && inGarage(o, ix(ctx), true);
function ignitionHeight(o: ModelObject): Outcome {
  if (isWaterHeater(o) && codeYesNo(o, 'fvir') === true) return PASS;
  const h = codeNumber(o, 'ignition_height');
  if (h === undefined) return missing(NEED.ignitionHeight);
  return h < NUM.ignitionIn - tol ? fail({ measured: h, required: NUM.ignitionIn }) : PASS;
}

// G-022: a New gas appliance in a private garage: protected from vehicle impact, or mounted at least 6 ft up (its
// ignition source height, the height field the rule's needs name).
const garageApplies = (o: ModelObject, ctx: RuleContext) => newGas(o, ix(ctx)) && inGarage(o, ix(ctx), false);
function garageMounting(o: ModelObject): Outcome {
  const impact = codeYesNo(o, 'impact_protection');
  if (impact === true) return PASS;
  const h = codeNumber(o, 'ignition_height');
  if (h !== undefined && h >= NUM.garageMountIn - tol) return PASS;
  if (impact === undefined) return missing(NEED.impactProtection);
  if (h === undefined) return missing(NEED.ignitionHeight);
  return fail({ measured: h, required: NUM.garageMountIn });
}

// G-024: a New gas appliance keeps its listed side and back clearances to the room's outline (the walls' finished
// faces). The listed clearances are typed text: the numbers after "side" and "back" are read (assumptions EZD-626).
const closerThanListed = (o: ModelObject, index: ModelIndex): Record<string, number> | null => {
  const text = codeText(o, 'listed_clearances');
  if (text === undefined) return null;
  const listed = readListedClearances(text);
  const room = roomsOf(o, index)[0];
  if (room === undefined) return null;
  const at = roomClearances(o as Unit, room);
  if (listed.side !== null && at.side < listed.side - tol) return { sideIn: r2(at.side), listedSideIn: listed.side };
  if (listed.back !== null && at.back < listed.back - tol) return { backIn: r2(at.back), listedBackIn: listed.back };
  return null;
};
function listedClearances(o: ModelObject, ctx: RuleContext): Outcome {
  if (codeText(o, 'listed_clearances') === undefined) return missing(NEED.listedClearances);
  const short = closerThanListed(o, ix(ctx));
  return short === null ? PASS : fail(short);
}

// ---------------------------------------------------------------------------------------------------------------
// Piping (G-029) and the outlet and shutoff (G-044, G-049, G-054, G-055).

// G-029: with new gas work, CSST without an arc-resistant jacket is bonded to the grounding electrode system (the
// project's Gas piping: CSST warns; black iron, arc-resistant CSST or none passes). Shown once.
const isGasWork = (o: ModelObject, index: ModelIndex) => newGasPoint(o) || newGas(o, index);
function csstBonding(_o: ModelObject, ctx: RuleContext): Outcome {
  const piping = projectText(ctx, 'gas_piping');
  if (piping === undefined) return projectMissing(ctx, NEED.gasPiping);
  return piping === 'csst' ? fail({ piping }) : PASS;
}

// The outlet rules' subjects: a gas-fired appliance with a gas utility point serving it, the appliance or the point New.
// EZD-656 (Settled EZD-655/656 "Gas resolver carries more rules"): and a gas furnace or heater.
const gasSubject = (o: ModelObject, index: ModelIndex) => gasFired(o, index) || isGasHvac(o, index);
const newGasSubject = (o: ModelObject, index: ModelIndex) => newGas(o, index) || newGasHvac(o, index);
const served = (o: ModelObject, index: ModelIndex) => {
  if (!gasSubject(o, index)) return false;
  const points = pointsServing(o, index);
  return points.length > 0 && (isNew(o) || points.some(isNew));
};
const servedApplies = (o: ModelObject, ctx: RuleContext) => served(o, ix(ctx));
const sameSpace = (p: GasPoint, o: ModelObject, index: ModelIndex) => {
  const mine = roomsOf(o, index);
  const its = roomsOf(p, index);
  if (mine.length === 0 && its.length === 0) return true;
  return its.some((r) => mine.some((m) => sameId(m, r)));
};
const distanceTo = (p: GasPoint, o: ModelObject) => pointToUnit(p.data.geometry.point, o as Unit);

// G-044: the outlet in the same room as the appliance and not behind a door (inside a door's swing).
function outletLocation(o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  const points = pointsServing(o, index);
  if (!points.some((p) => sameSpace(p, o, index))) return fail({ sameRoom: false });
  const clear = points.some((p) => sameSpace(p, o, index) && !inDoorSwing(p.data.geometry.point, p.data.level, ctx.model.objects));
  return clear ? PASS : fail({ behindDoor: true });
}

// G-049: the shutoff (the gas utility point) in the same room and within 6 ft of the appliance. A New gas-fired
// appliance no point serves cannot be checked (catalog note: "Becomes DATA if the valve is not drawn").
const shutoffApplies = (o: ModelObject, ctx: RuleContext) => {
  const index = ix(ctx);
  return served(o, index) || (newGasSubject(o, index) && pointsServing(o, index).length === 0);
};
function shutoffValve(o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  const points = pointsServing(o, index);
  if (points.length === 0) return missing(NEED.gasPoint);
  const here = points.filter((p) => sameSpace(p, o, index));
  if (here.length === 0) return fail({ sameRoom: false });
  const nearest = Math.min(...here.map((p) => distanceTo(p, o)));
  return nearest > NUM.shutoffIn + tol ? fail({ distanceIn: r2(nearest), maxIn: NUM.shutoffIn }) : PASS;
}

// G-054: the connector not over 6 ft: the outlet within 6 ft of the appliance.
function connectorLength(o: ModelObject, ctx: RuleContext): Outcome {
  const nearest = Math.min(...pointsServing(o, ix(ctx)).map((p) => distanceTo(p, o)));
  return nearest > NUM.connectorIn + tol ? fail({ distanceIn: r2(nearest), maxIn: NUM.connectorIn }) : PASS;
}

// G-055: the connector does not pass through a wall, floor or partition: the outlet in the same room as the appliance.
function connectorSameRoom(o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  return pointsServing(o, index).some((p) => sameSpace(p, o, index)) ? PASS : fail({ sameRoom: false });
}

// ---------------------------------------------------------------------------------------------------------------
// Dryers and cooking appliances (G-075 to G-090).

// G-075: a New gas dryer exhausts outdoors: a gas dryer is never ductless (Condensing fails) and its duct termination is
// not "none" (EZD-616 Settled "Values the rules take from other rules' needs fields").
function dryerExhaust(o: ModelObject): Outcome {
  const type = codeText(o, 'dryer_type');
  if (type === undefined) return missing(NEED.dryerType);
  if (type === 'condensing') return fail({ dryerType: type });
  const t = codeText(o, 'exhaust_termination');
  if (t === undefined) return missing(NEED.termination);
  return t === 'none' ? fail({ termination: t }) : PASS;
}

// G-078: a New gas dryer in a Closet room: an opening of at least 100 sq in. in the closet enclosure. The "more than
// 200 cfm" part is not checked (no dryer airflow field), as EZD-625 reads M-058.
const dryerClosetApplies = (o: ModelObject, ctx: RuleContext) => newGasDryer(o, ix(ctx)) && inRoomOf(o, ix(ctx), 'closet');
function dryerMakeupAir(o: ModelObject): Outcome {
  const area = codeNumber(o, 'makeup_air_area');
  if (area === undefined) return missing(NEED.makeupAir);
  return area < NUM.dryerCloset - tol ? fail({ areaSqIn: area, minSqIn: NUM.dryerCloset }) : PASS;
}

// G-081: a New vented gas dryer's duct: developed length plus 5 ft per elbow at most 35 ft.
function dryerDuctLength(o: ModelObject): Outcome {
  const length = codeNumber(o, 'exhaust_duct_length');
  if (length === undefined) return missing(NEED.ductLength);
  const elbows = codeNumber(o, 'exhaust_elbows');
  if (elbows === undefined) return missing(NEED.elbows);
  const eq = length + NUM.elbowFt * elbows;
  return eq > NUM.dryerMaxFt + tol ? fail({ lengthFt: r2(eq), maxFt: NUM.dryerMaxFt }) : PASS;
}

// G-088: a New gas range or cooktop is listed for household use. EZD-667 (Q-0791; phase-58 EZD-667 "G-088 (EZD-626;
// wall oven served by a gas utility point)"): and a New wall oven a live gas utility point serves. The wall oven is not
// one of the gas-fired kinds the other gas rules read (EZD-616 Settled "Gas-fired appliance"), so only G-088 takes it.
const newGasWallOven = (o: ModelObject, index: ModelIndex) =>
  isFixture(o, 'wall_oven') && live(o) && isNew(o) && pointsServing(o, index).length > 0;
function householdListed(o: ModelObject): Outcome {
  const v = codeYesNo(o, 'household_listed');
  if (v === undefined) return missing(NEED.householdListed);
  return v ? PASS : fail({ listed: false });
}

// G-090 (EZD-616 Settled "M-100 and G-090 cooking clearance"): from the cooking surface height to the underside of the
// lowest wall cabinet box over a gas range or cooktop, at least 30 in.; 24 in. when the protection above it is typed
// (millboard, metal hood or a listed appliance above). Checked when the appliance or that box is New.
const PROTECTED = ['millboard', 'metal_hood', 'listed_appliance_above'];
const cabinetOver = (o: ModelObject, ctx: RuleContext) => lowestCabinetOver(o as Unit, ctx.model.objects);
const gasCookingApplies = (o: ModelObject, ctx: RuleContext) => {
  if (!isCooking(o) || !gasFired(o, ix(ctx))) return false;
  const over = cabinetOver(o, ctx);
  return over !== null && (isNew(o) || over.isNew);
};
function gasCookingClearance(o: ModelObject, ctx: RuleContext): Outcome {
  const height = codeNumber(o, 'cooking_surface_height');
  if (height === undefined) return missing(NEED.cookingHeight);
  const over = cabinetOver(o, ctx);
  if (over === null) return PASS;
  const required = PROTECTED.includes(codeText(o, 'cooking_top_protection') ?? '')
    ? NUM.protectedClearance
    : NUM.cookingClearance;
  const clearance = over.bottom - height;
  return clearance < required - tol ? fail({ measured: Math.max(0, clearance), required }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Reminder triggers (EZD-616 Settled "Reminder triggers": the object named in applies_to, New; the gas utility point
// stands for new or extended gas piping). Each is listed in vault/build/assumptions/EZD-626.md.

// The exhausts G-012 names: an exhaust fan, a range hood that is not recirculating, a dryer that is not condensing.
const isExhaust = (o: ModelObject) =>
  isHvac(o, 'exhaust_fan') ||
  (isFixture(o, 'hood') && codeText(o, 'hood_type') !== 'recirculating') ||
  (isDryer(o) && !condensing(o));
const makeupAirTrigger = (o: ModelObject, index: ModelIndex) => {
  if (!isNew(o)) return false;
  const others = index.model.objects.filter((x) => live(x) && !sameId(x, o));
  return (
    (isExhaust(o) && others.some((x) => gasFired(x, index))) ||
    (gasFired(o, index) && others.some(isExhaust))
  );
};
// G-035: a New gas point whose nearest wall on its level is marked masonry.
const inMasonryWall = (o: ModelObject, index: ModelIndex) => {
  if (!newGasPoint(o)) return false;
  const p = o as GasPoint;
  let nearest: Extract<ModelObject, { type: 'wall' }> | undefined;
  for (const w of index.model.objects) {
    if (w.type !== 'wall' || !live(w) || lower(w.data.level) !== lower(p.data.level)) continue;
    if (nearest === undefined || distanceToWall(p.data.geometry.point, w) < distanceToWall(p.data.geometry.point, nearest))
      nearest = w;
  }
  return nearest !== undefined && codeYesNo(nearest, 'masonry_wall') === true;
};
// G-037, G-041: a New gas point outside every drawn room (piping outdoors, entering or leaving the building).
const outdoorGasPoint = (o: ModelObject, index: ModelIndex) => newGasPoint(o) && roomsOf(o, index).length === 0;
// G-043: a gas outlet left with no appliance: a live gas point serving an object that is demolished, gone or set to
// electric, or a New gas point serving nothing.
const unusedOutlet = (o: ModelObject, index: ModelIndex) => {
  if (!isGasPoint(o)) return false;
  const id = o.data.attributes.servesObjectId;
  if (id === null) return isNew(o);
  const target = index.model.objects.find((x) => lower(x.id) === lower(id));
  return target === undefined || isDemo(target) || codeText(target, 'fuel') === 'electric';
};
// G-005: a New gas water heater in the attic or above a ceiling (carried by trusses).
const onTrusses = (o: ModelObject, index: ModelIndex) =>
  newGasWaterHeater(o, index) && ['attic', 'above_ceiling'].includes(location(o) ?? '');
// G-076: a New vented gas dryer in a Garage room or one sharing a door with a Garage room (its duct crosses the
// garage separation).
const dryerByGarage = (o: ModelObject, index: ModelIndex) =>
  newVentedGasDryer(o, index) &&
  roomsOf(o, index).some(
    (r) =>
      isGarageRoom(r) ||
      index.model.objects.some((d) => {
        if (!isDoor(d) || !live(d)) return false;
        const rooms = index.roomsOfOpening(d);
        return rooms.some((x) => sameId(x, r)) && rooms.some(isGarageRoom);
      }),
  );
const naturalDraft = (o: ModelObject) => codeYesNo(o, 'natural_draft') === true;
// A Reminder that also reads a project value (the once memo reads the model only).
const onceIf = (
  id: string,
  appliesTo: CodeRule['appliesTo'],
  project: (ctx: RuleContext) => boolean,
  trigger: (o: ModelObject, index: ModelIndex) => boolean,
): RuleBody => {
  const first = firstMatch(id, trigger);
  return { appliesTo, when: (o, ctx) => project(ctx) && first(o, ctx) };
};
const pipingIs =
  (...values: string[]) =>
  (ctx: RuleContext) =>
    values.includes(projectText(ctx, 'gas_piping') ?? '');

const GAS = ['fixture'] as CodeRule['appliesTo'];
const POINT = ['utility_point'] as CodeRule['appliesTo'];
const FIREPLACE = ['fireplace'] as CodeRule['appliesTo'];
const GAS_OR_HVAC = ['fixture', 'hvac'] as CodeRule['appliesTo'];

const BODIES: Readonly<Record<string, RuleBody>> = {
  'G-001': once('G-001', GAS, newGas),
  // Outdoor and wind-exposed gas equipment, condensing appliances, mechanical combustion air and ducts, equipment at
  // grade, furnaces, LP tanks, slab and underground piping, regulators, fireplaces, gas logs, wall furnaces, saunas,
  // unit, unvented and infrared heaters, gas lights and outdoor fire features (EZD-616 Settled "Reminder triggers" and
  // "Rules on things the model cannot draw"; phase 57 switches some on): not checked.
  'G-002': once('G-002', HVAC, newGasOutdoorGenerator), // EZD-658: a New gas outdoor standby generator
  'G-003': located('G-003', ['fixture', 'room'], floodApplies, floodElevation),
  'G-004': once('G-004', HVAC, newCondensingGas), // EZD-656
  'G-005': once('G-005', GAS, onTrusses),
  'G-006': { appliesTo: GAS, when: prohibitedApplies, test: prohibitedRoom },
  'G-007': { appliesTo: HVAC, when: bathBedroomApplies, test: bathBedroomHeater }, // EZD-656
  'G-008': located('G-008', ['fixture', 'opening'], enclosureApplies, dedicatedEnclosure),
  'G-009': { appliesTo: GAS, when: bathDryerApplies, test: bathDryerOpening },
  'G-010': once('G-010', HVAC, newGasOutdoorGenerator), // EZD-658
  'G-011': once('G-011', GAS, (o, index) => gasHere(o, index) && naturalDraft(o)),
  'G-012': once('G-012', ['fixture', 'hvac'], makeupAirTrigger),
  'G-013': located('G-013', ['room', 'fixture', 'hvac'], volumeApplies, roomVolumeTest),
  'G-014': located('G-014', ['fixture'], closetAirApplies, closetOpenings),
  'G-015': { appliesTo: GAS, when: outdoorAirApplies, test: twoOpenings },
  'G-016': { appliesTo: GAS, when: outdoorAirApplies, test: oneOpening },
  'G-017': NEVER,
  'G-018': once('G-018', GAS, (o, index) => newGas(o, index) && codeNumber(o, 'combustion_opening_area') !== undefined),
  'G-019': NEVER,
  'G-020': once('G-020', GAS, newGas),
  'G-021': { appliesTo: GAS, when: ignitionApplies, test: ignitionHeight },
  'G-022': { appliesTo: GAS, when: garageApplies, test: garageMounting },
  'G-023': once('G-023', HVAC, newGasOutdoorGenerator), // EZD-658
  'G-024': { appliesTo: GAS, when: (o, ctx) => newGas(o, ix(ctx)), test: listedClearances },
  'G-025': once('G-025', GAS, (o, index) => newGas(o, index) && closerThanListed(o, index) !== null),
  'G-026': once('G-026', HVAC, newFurnaceOrBoiler), // EZD-656
  'G-027': once('G-027', POINT, newGasPoint),
  'G-028': onceIf('G-028', ['utility_point', 'fixture'], pipingIs('black_iron', 'csst_arc_resistant'), isGasWork),
  'G-029': located('G-029', ['utility_point', 'fixture', 'room'], firstMatch('G-029', isGasWork), csstBonding),
  // EZD-658 (Settled "G-030"): and a New gas standby generator.
  'G-030': once('G-030', GAS_OR_HVAC, (o, index) => newGas(o, index) || newGasGenerator(o, index)),
  // Copper or other tubing is not a Gas piping choice, so the piping G-031 names is never in the model: not checked.
  'G-031': NEVER,
  'G-032': NEVER,
  'G-033': once('G-033', POINT, newGasPoint),
  'G-034': once('G-034', POINT, newGasPoint),
  'G-035': once('G-035', POINT, inMasonryWall),
  'G-036': once('G-036', POINT, newGasPoint),
  'G-037': once('G-037', POINT, outdoorGasPoint),
  'G-038': onceIf('G-038', POINT, pipingIs('csst', 'csst_arc_resistant'), newGasPoint),
  'G-039': NEVER,
  'G-040': NEVER,
  'G-041': once('G-041', POINT, outdoorGasPoint),
  'G-042': NEVER,
  'G-043': once('G-043', POINT, unusedOutlet),
  'G-044': { appliesTo: GAS_OR_HVAC, when: servedApplies, test: outletLocation },
  'G-045': once('G-045', POINT, newGasPoint),
  'G-046': once('G-046', POINT, newGasPoint),
  'G-047': once('G-047', GAS_OR_HVAC, (o, index) => newGasWaterHeater(o, index) || newGasHvac(o, index)),
  'G-048': once('G-048', POINT, newGasPoint),
  'G-049': { appliesTo: GAS_OR_HVAC, when: shutoffApplies, test: shutoffValve },
  // EZD-654 (Q-0789; Settled "Gas-served fireplaces"): a fireplace is not a gas-served object, so G-049 does not run on
  // it; G-050 is the Reminder, on a New gas log fireplace.
  'G-050': once('G-050', FIREPLACE, newGasLogsFireplace),
  // Manifolds and the way an appliance is connected (rigid pipe) are not in the model: not checked.
  'G-051': NEVER,
  // EZD-662 (Q-0789; AC-EZD-662-2): a Reminder on each New gas pressure regulator.
  'G-052': { appliesTo: ['valve'], when: (o) => newValve('gas_regulator')(o) },
  'G-053': once('G-053', GAS, newGas),
  'G-054': { appliesTo: GAS_OR_HVAC, when: servedApplies, test: connectorLength },
  'G-055': { appliesTo: GAS_OR_HVAC, when: servedApplies, test: connectorSameRoom },
  'G-056': NEVER,
  'G-057': once('G-057', GAS, newGasOf(isCooking)),
  'G-058': once('G-058', GAS_OR_HVAC, (o, index) => newGasWaterHeater(o, index) || newGasHvac(o, index)),
  'G-059': once('G-059', FIREPLACE, newGasLogsFireplace), // EZD-654
  'G-060': once('G-060', GAS_OR_HVAC, (o, index) => newGasWaterHeater(o, index) || newVentedGasHvac(o, index)),
  'G-061': once('G-061', GAS, newGasWaterHeater),
  'G-062': once('G-062', GAS, newGasWaterHeater),
  // Vent terminals of fixtures are not drawn (as EZD-625 leaves M-098): not checked. A Needs data rule: never runs, but
  // the registry asks it for a test. EZD-656: G-067 runs on the vent terminal of a gas furnace or heater (EZD-655).
  'G-063': NEVER_TESTED,
  'G-064': once('G-064', GAS, newGasWaterHeater),
  'G-065': once('G-065', GAS, newGasWaterHeater),
  'G-066': NEVER,
  'G-067': { appliesTo: HVAC, when: ventTerminalApplies, test: ventTerminalClearance },
  // A condensing (Category II or IV) water heater is not a fixture value: not checked.
  'G-068': NEVER,
  'G-069': once('G-069', GAS, (o, index) => newGasWaterHeater(o, index) && naturalDraft(o)),
  // EZD-654 (Q-0789): gas logs and the vented gas fireplace.
  'G-070': once('G-070', FIREPLACE, newGasLogsFireplace),
  'G-071': once('G-071', FIREPLACE, newGasLogsFireplace),
  'G-072': once('G-072', FIREPLACE, newVentedGasFireplace),
  'G-073': once('G-073', HVAC, newWallFurnace), // EZD-656
  'G-074': once('G-074', GAS, newGasDryer),
  'G-075': { appliesTo: GAS, when: (o, ctx) => newGasDryer(o, ix(ctx)), test: dryerExhaust },
  'G-076': once('G-076', GAS, dryerByGarage),
  'G-077': once('G-077', GAS, newVentedGasDryer),
  'G-078': { appliesTo: GAS, when: dryerClosetApplies, test: dryerMakeupAir },
  'G-079': once('G-079', GAS, newVentedGasDryer),
  'G-080': once('G-080', GAS, newVentedGasDryer),
  'G-081': { appliesTo: GAS, when: (o, ctx) => newVentedGasDryer(o, ix(ctx)), test: dryerDuctLength },
  // EZD-651 (Q-0789): a New gas-fired sauna heater.
  'G-082': once('G-082', ['hvac'], newGasSaunaHeater),
  // EZD-656 (Q-0789): the gas furnace, unit heater and unvented heater.
  'G-083': { appliesTo: HVAC, when: returnAirApplies, test: returnAirSource },
  'G-084': once('G-084', HVAC, newFurnace),
  'G-085': once('G-085', HVAC, newUnitHeater),
  'G-086': once('G-086', HVAC, newUnventedHeater),
  'G-087': located('G-087', ['room', 'hvac'], unventedVolumeApplies, unventedVolume),
  'G-088': {
    appliesTo: GAS,
    when: (o, ctx) => newGasOf(isCooking)(o, ix(ctx)) || newGasWallOven(o, ix(ctx)),
    test: householdListed,
  },
  'G-089': once('G-089', GAS, newGasOf((o) => isFixture(o, 'range'))),
  'G-090': { appliesTo: GAS, when: gasCookingApplies, test: gasCookingClearance },
  'G-091': once('G-091', GAS, newGasWaterHeater),
  'G-092': NEVER,
  'G-093': once('G-093', HVAC, newInfraredHeater), // EZD-656
  'G-094': NEVER,
};

export const FBC_G_RULES: readonly CodeRule[] = Object.entries(FBC_G_META).map(([id, meta]) => ({
  id,
  code: CODE,
  type: meta.type,
  trigger: meta.trigger,
  sections: { [FBC8]: meta.now, [FBC9]: meta.next },
  url: meta.url,
  ...(BODIES[id] as RuleBody),
}));

export const slot = defineRuleSetSlot({
  ticket: 'EZD-626',
  code: 'Fuel gas',
  part: '(1 of 1)',
  ruleSets: (editions) => slotRuleSets(editions, [...GEOMETRY_RULES, ...FBC_G_RULES]),
});
