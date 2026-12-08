// EZD-625 slot · Code rules: Mechanical (2 of 2) (code: Mechanical; part: (2 of 2)). Made empty by EZD-2061; EZD-625
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/fbc-mechanical-2/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/fbc-mechanical-2.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
//
// EZD-625 (phase-06 EZD-625; 09c Code check engine, Code rules catalog; R26 R34; vault/build/assumptions/EZD-625.md and
// the EZD-616 to EZD-629 Settled rows in vault/build/assumptions/EZD-616.md): Florida Building Code, Residential,
// mechanical chapters 15 to 20, catalog rules M-058 to M-108 (vault/spec/code-rules.json): 5 Automatic, 12 Needs data
// and 34 Reminders. Each Automatic and Needs data rule has its test, with the numbers of the catalog's check text; each
// Reminder is shown once when its trigger is in the model. Every rule starts not yet verified (R19). The catalog is never
// imported at run time (CLAUDE.md rule 11): the metadata below is copied from it, and fbc-mechanical-2.test.ts compares
// the two.
//
// Built the way EZD-624 built Mechanical (1 of 2): a value not set is never a pass and is named in the words of its
// field, on the object that holds it. M-058 is 9th Edition only (EZD-616 Settled "Edition sentinels"), so the sets are
// made per edition. Registers and returns are optional (Q-0780): M-084, M-088 and M-089 run only on those placed.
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
  lowestCabinetOver,
  outlineGap,
  rectOutline,
} from '@ezdraft/geometry/code-check/rules/fbc-mechanical-2';
import type { CodeEdition } from '../../code-edition/editions';
import {
  FBC_R_CH3_NEED,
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
  projectYesNo,
  type Outcome,
  type RuleBody,
} from '../fbc-residential-ch3-rules';
import {
  codeNumber,
  codeText,
  codeYesNo,
  floorAreaSqFt,
  isDemo,
  isNew,
  isRoomTypeKnown,
  kindOf,
  roomTypeOf,
  type ModelIndex,
  type RoomObject,
} from '../model-index';
import { newElectricSaunaHeater } from '../carport-sauna-rules';
import {
  doorSwingApplies,
  doorSwingClearance,
  newBoiler,
  newCombustionAir,
  newConnected,
  newMechanicalDraftTerminal,
  newNearMasonryChimney,
  newOilOrSolidFuel,
} from '../oil-solid-fuel-rules';
import { newGenerator } from '../generator-rules';
import { defineRuleSetSlot, slotRuleSets } from './slot';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const CODE = 'FBC-R';

const URL_15 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-15-exhaust-systems';
const URL_15_9TH = 'https://codes.iccsafe.org/content/FLRC2026V1.0/chapter-15-exhaust-systems';
const URL_16 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-16-duct-systems';
const URL_17 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-17-combustion-air';
const URL_18 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-18-chimneys-and-vents';
const URL_19 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-19-special-appliances-equipment-and-systems';
const URL_20 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-20-boilers-and-water-heaters';

type Meta = {
  type: RuleType;
  trigger: RuleTrigger;
  // The section per edition; null where the edition has none (M-058 is 9th Edition only).
  now: string | null;
  next: string;
  url: string;
};
const A: RuleType = 'automatic';
const N: RuleType = 'needs_data';
const R: RuleType = 'reminder';
const NW: RuleTrigger = 'new_work';
const WD: RuleTrigger = 'whole_dwelling';
const s = (type: RuleType, section: string, url: string, trigger: RuleTrigger = NW): Meta => ({
  type,
  trigger,
  now: section,
  next: section,
  url,
});

// Copied from the catalog (type, trigger, section_now, section_next, url); every rule is FBC-R.
export const FBC_M2_META: Readonly<Record<string, Meta>> = {
  // "(none in 8th Edition; gas dryers see G2439.5)": no 8th Edition section (EZD-616 Settled "Edition sentinels").
  'M-058': { type: N, trigger: NW, now: null, next: 'M1502.6, M1502.6.1', url: URL_15_9TH },
  'M-059': s(N, 'M1503.1', URL_15),
  'M-060': s(R, 'M1503.2', URL_15),
  'M-061': s(N, 'M1503.3', URL_15),
  'M-062': s(N, 'M1503.4', URL_15),
  'M-063': s(R, 'M1503.4.1', URL_15),
  'M-064': s(R, 'M1504.1', URL_15),
  'M-065': s(R, 'M1505.1', URL_15),
  'M-066': s(N, 'M1506.2', URL_15),
  'M-067': s(N, 'M1506.3', URL_15),
  'M-068': s(N, 'M1507.2', URL_15),
  'M-069': s(R, 'M1507.3', URL_15),
  'M-070': s(N, 'M1507.3.3', URL_15),
  'M-071': s(A, 'M1507.4', URL_15),
  'M-072': s(R, 'M1601.1', URL_16),
  'M-073': s(R, 'M1601.1.1', URL_16),
  'M-074': s(R, 'M1601.1.1', URL_16),
  'M-075': s(R, 'M1601.2', URL_16),
  'M-076': s(R, 'M1601.3', URL_16),
  'M-077': s(R, 'M1601.4.1', URL_16),
  'M-078': s(R, 'M1601.4.4', URL_16),
  'M-079': s(R, 'M1601.4.5', URL_16),
  'M-080': s(R, 'M1601.4.6', URL_16),
  'M-081': s(R, 'M1601.4.7', URL_16),
  'M-082': s(R, 'M1601.4.9', URL_16),
  'M-083': s(R, 'M1601.5', URL_16),
  'M-084': s(A, 'M1601.6', URL_16),
  'M-085': s(R, 'M1602.1', URL_16),
  'M-086': s(N, 'M1602.2', URL_16),
  'M-087': s(R, 'M1602.2', URL_16),
  'M-088': s(A, 'M1602.2', URL_16),
  'M-089': s(A, 'M1602.3', URL_16),
  'M-090': s(R, 'M1701.1', URL_17),
  'M-091': s(R, 'M1801.1', URL_18),
  'M-092': s(R, 'M1801.3', URL_18, WD),
  'M-093': s(R, 'M1801.8', URL_18),
  'M-094': s(R, 'M1801.11', URL_18),
  'M-095': s(R, 'M1803.3', URL_18),
  'M-096': s(R, 'M1803.3.4', URL_18),
  'M-097': s(R, 'M1804.2.6', URL_18),
  'M-098': s(N, 'M1804.4', URL_18),
  'M-099': s(R, 'M1805.2', URL_18),
  'M-100': s(A, 'M1901.1', URL_19),
  'M-101': s(N, 'M1901.2', URL_19),
  'M-102': s(R, 'M1902.1', URL_19),
  'M-103': s(R, 'M1905.2.5', URL_19),
  'M-104': s(R, 'M2001.1', URL_20),
  'M-105': s(R, 'M2005.1', URL_20),
  'M-106': s(N, 'M2005.2', URL_20),
  'M-107': s(R, 'M2005.2.1', URL_20),
  'M-108': s(R, 'M2004.1', URL_20),
};

// The values a rule names when it cannot check: the inspector's and project settings' own field words (en catalog
// office.code_object.field.* and office.code_project.field.*), so the user finds the field by its name.
export const FBC_M2_NEED = {
  // Project field.
  naturalDraftInside: 'Natural draft fuel appliance inside',
  // Object fields.
  makeupAir: 'Closet makeup air free area',
  hoodType: 'Hood type',
  hoodCfm: 'Hood airflow',
  termination: 'Duct termination',
  fanCfm: 'Fan airflow',
  ductDiameter: 'Duct diameter',
  ductType: 'Duct type',
  ductLength: 'Duct developed length',
  elbows: 'Elbows',
  lotLine: 'Termination to property line',
  wholeHouse: 'Whole-house ventilation fan',
  control: 'Run-time control',
  naturalDraft: 'Natural draft (draft hood)',
  householdListed: 'Listed for household use',
  fuel: 'Fuel',
  directVent: 'Direct-vent',
  cookingHeight: 'Cooking surface height',
} as const;
const NEED = FBC_M2_NEED;

// Numbers from the catalog's check text.
export const FBC_M2_NUMBERS = {
  dryerCloset: 100, // M-058: permanent openings totaling at least 100 sq in. in the dryer closet
  hoodMin: 100, // M-061: hood at least 100 cfm intermittent
  makeupAirOver: 400, // M-062: hoods over 400 cfm need makeup air ...
  makeupAirAlways: 800, // ... and over 800 cfm always (Florida exception up to 800 with no gravity-vent appliance)
  elbowFt: 15, // M-066: less 15 ft per elbow
  lotLineFt: 3, // M-067: at least 3 ft from property lines
  perSqFt: 0.01, // M-070: cfm = 0.01 x floor area (sq ft) ...
  perPerson: 7.5, // ... + 7.5 x (bedrooms + 1)
  timerShare: 0.25, // M-070: intermittent with at least 25 percent run time, the rate multiplied (x4 at 25 percent)
  bathFan: 50, // M-071: bathroom fan at least 50 cfm intermittent
  kitchenFan: 100, // M-071: kitchen at least 100 cfm intermittent
  returnToAppliance: 120, // M-086: return at least 10 ft (120 in.) from the open combustion chamber or draft hood
  kitchenReturn: 120, // M-088: kitchen return at least 10 ft (120 in.) from cooking appliances
  cookingClearance: 30, // M-100: at least 30 in. from the cooking top to combustible material above
} as const;
const NUM = FBC_M2_NUMBERS;

// M-066: Table M1506.2, only the rows the check text lists (EZD-616 Settled "Values that sit in code tables"): the
// longest duct, in feet, for a fan airflow and a duct diameter; null where that duct type is not allowed.
export const FBC_M2_DUCT_TABLE: readonly { diameter: number; cfm: number; flex: number | null; smooth: number }[] = [
  { diameter: 3, cfm: 50, flex: null, smooth: 5 },
  { diameter: 4, cfm: 50, flex: 56, smooth: 114 },
  { diameter: 4, cfm: 80, flex: 4, smooth: 31 },
  { diameter: 4, cfm: 100, flex: null, smooth: 10 },
  { diameter: 5, cfm: 100, flex: 42, smooth: 91 },
  { diameter: 6, cfm: 100, flex: 158, smooth: Infinity },
];

const tol = 1e-9;
const r2 = (n: number) => Math.round(n * 100) / 100;
const lower = (id: string) => id.toLowerCase();
const live = (o: ModelObject) => !isDemo(o);
const newOf = (pred: (o: ModelObject) => boolean) => (o: ModelObject) => isNew(o) && pred(o);

// ---------------------------------------------------------------------------------------------------------------
// What the rules read in the model.

type Unit = Extract<ModelObject, { type: 'fixture' } | { type: 'hvac' }>;
const isHvac = (o: ModelObject, ...kinds: string[]) => o.type === 'hvac' && kinds.includes(kindOf(o) ?? '');
const isFixture = (o: ModelObject, ...kinds: string[]) => o.type === 'fixture' && kinds.includes(kindOf(o) ?? '');
const isFan = (o: ModelObject) => isHvac(o, 'exhaust_fan');
const isHood = (o: ModelObject) => isFixture(o, 'hood');
const isDryer = (o: ModelObject) => isFixture(o, 'dryer');
const isWaterHeater = (o: ModelObject) => isFixture(o, 'water_heater');
const isCooking = (o: ModelObject) => isFixture(o, 'range', 'cooktop');
// EZD-667 (Q-0791; phase-58 EZD-667): M-064 on a New microwave whose Mount is Over the range (a Countertop, Built-in or
// Drawer one, or one with no mount given, is not over a range); M-101 also on a New wall oven (its applies_to).
const isOverRangeMicrowave = (o: ModelObject) =>
  isFixture(o, 'microwave') && o.type === 'fixture' && o.data.attributes.mount === 'over_range';
const isHouseholdCooking = (o: ModelObject) => isCooking(o) || isFixture(o, 'wall_oven');
const isSupply = (o: ModelObject) => isHvac(o, 'supply');
const isReturn = (o: ModelObject) => isHvac(o, 'return');
const isRegister = (o: ModelObject) => isSupply(o) || isReturn(o);
const recirculating = (o: ModelObject) => codeText(o, 'hood_type') === 'recirculating';
const condensing = (o: ModelObject) => codeText(o, 'dryer_type') === 'condensing';
// A hood that exhausts (any New hood not set Recirculating), as EZD-624 reads M-044.
const exhaustingHood = (o: ModelObject) => isHood(o) && isNew(o) && !recirculating(o);
const newVentedDryer = (o: ModelObject) => isDryer(o) && isNew(o) && !condensing(o);
const OUTDOORS = ['roof_cap', 'wall_cap'];

const roomsOf = (o: ModelObject, index: ModelIndex): RoomObject[] => index.roomsOf(o).filter(live);
const inRoomOf = (o: ModelObject, index: ModelIndex, ...types: string[]) =>
  roomsOf(o, index).some((r) => types.includes(roomTypeOf(r) ?? ''));
const shareRoom = (a: ModelObject, b: ModelObject, index: ModelIndex) => {
  const ids = new Set(roomsOf(a, index).map((r) => lower(r.id)));
  return roomsOf(b, index).some((r) => ids.has(lower(r.id)));
};
const sameLevel = (a: ModelObject, b: ModelObject) =>
  lower(String((a.data as { level?: unknown }).level)) === lower(String((b.data as { level?: unknown }).level));
const outline = (o: ModelObject) => rectOutline(o as Unit);

// Gas-fired (EZD-616 Settled "Gas-fired appliance"): a range, cooktop, dryer or water heater a gas utility point
// serves, or whose Fuel is set to natural gas or propane.
const GAS_FUELS = ['natural_gas', 'propane'];
const gasServed = (o: ModelObject, index: ModelIndex) =>
  index.model.objects.some(
    (p) =>
      p.type === 'utility_point' &&
      live(p) &&
      p.data.attributes.kind === 'gas' &&
      p.data.attributes.servesObjectId !== null &&
      lower(p.data.attributes.servesObjectId) === lower(o.id),
  );
const isGasFired = (o: ModelObject, index: ModelIndex) =>
  isFixture(o, 'range', 'cooktop', 'dryer', 'water_heater') &&
  (GAS_FUELS.includes(codeText(o, 'fuel') ?? '') || gasServed(o, index));

// ---------------------------------------------------------------------------------------------------------------
// Dryer and kitchen exhaust (M-058 to M-062).

// M-058 (9th Edition): a New vented dryer in a Closet room: the closet's makeup air openings at least 100 sq in.
const dryerInCloset = (o: ModelObject, ctx: RuleContext) => newVentedDryer(o) && inRoomOf(o, ix(ctx), 'closet');
function dryerMakeupAir(o: ModelObject): Outcome {
  const area = codeNumber(o, 'makeup_air_area');
  if (area === undefined) return missing(NEED.makeupAir);
  return area < NUM.dryerCloset - tol ? fail({ areaSqIn: area, minSqIn: NUM.dryerCloset }) : PASS;
}

// M-059: a New range hood discharges outdoors (roof or wall cap); a listed recirculating hood is the exception.
function hoodDischarge(o: ModelObject): Outcome {
  const type = codeText(o, 'hood_type');
  if (type === undefined) return missing(NEED.hoodType);
  if (type === 'recirculating') return PASS;
  const t = codeText(o, 'exhaust_termination');
  if (t === undefined) return missing(NEED.termination);
  return OUTDOORS.includes(t) ? PASS : fail({ termination: t });
}

// M-061: a ducted hood at least 100 cfm (the intermittent rate; continuous operation is not modeled).
function hoodCapacity(o: ModelObject): Outcome {
  const cfm = codeNumber(o, 'hood_cfm');
  if (cfm === undefined) return missing(NEED.hoodCfm);
  return cfm < NUM.hoodMin - tol ? fail({ cfm, minCfm: NUM.hoodMin }) : PASS;
}

// M-062: a hood over 400 cfm needs makeup air; the Florida exception waives it up to 800 cfm when no gravity-vent
// (natural draft) fuel appliance is inside the conditioned space; over 800 cfm it is always needed. Whether makeup air
// is provided is not modeled, so a hood that needs it warns.
function hoodMakeupAir(o: ModelObject, ctx: RuleContext): Outcome {
  const cfm = codeNumber(o, 'hood_cfm');
  if (cfm === undefined) return missing(NEED.hoodCfm);
  if (cfm <= NUM.makeupAirOver + tol) return PASS;
  if (cfm > NUM.makeupAirAlways + tol) return fail({ cfm, maxCfm: NUM.makeupAirAlways });
  const inside = projectYesNo(ctx, 'natural_draft_appliance_inside');
  if (inside === undefined) return projectMissing(ctx, NEED.naturalDraftInside);
  return inside ? fail({ cfm, maxCfm: NUM.makeupAirOver }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Fans (M-066 to M-071).

// M-066: a New exhaust fan's duct: its developed length plus 15 ft per elbow within Table M1506.2's length for the
// fan's airflow and the duct's diameter and type. A fan between two listed airflows takes the next higher listed row
// (the stricter one); a 3 in. duct is allowed only for 50 cfm; an unlisted diameter, or an airflow over the largest
// listed for its diameter, is not checked (EZD-616 Settled "Values that sit in code tables").
function fanDuctLength(o: ModelObject): Outcome {
  const cfm = codeNumber(o, 'fan_cfm');
  if (cfm === undefined) return missing(NEED.fanCfm);
  const diameter = codeNumber(o, 'exhaust_duct_diameter');
  if (diameter === undefined) return missing(NEED.ductDiameter);
  const rows = FBC_M2_DUCT_TABLE.filter((r) => Math.abs(r.diameter - diameter) < tol);
  if (rows.length === 0) return PASS;
  const row = rows.find((r) => r.cfm >= cfm - tol);
  if (row === undefined) return diameter === 3 ? fail({ diameterIn: diameter, cfm, allowed: false }) : PASS;
  const type = codeText(o, 'exhaust_duct_type');
  if (type === undefined) return missing(NEED.ductType);
  const length = codeNumber(o, 'exhaust_duct_length');
  if (length === undefined) return missing(NEED.ductLength);
  const elbows = codeNumber(o, 'exhaust_elbows');
  if (elbows === undefined) return missing(NEED.elbows);
  const max = type === 'flex' ? row.flex : row.smooth;
  if (max === null) return fail({ ductType: type, diameterIn: diameter, cfm, allowed: false });
  const eq = length + NUM.elbowFt * elbows;
  return eq > max + tol ? fail({ lengthFt: r2(eq), maxFt: max }) : PASS;
}

// M-067: an exhaust that ends outdoors (roof cap, wall cap or soffit) at least 3 ft from the property line. Distances
// to openings and air intakes are not checked: terminations are not drawn (assumptions EZD-625).
const exhaustApplies = (o: ModelObject) => (isFan(o) && isNew(o)) || exhaustingHood(o) || newVentedDryer(o);
function terminationToLotLine(o: ModelObject): Outcome {
  const t = codeText(o, 'exhaust_termination');
  if (t === undefined) return missing(NEED.termination);
  if (t === 'none') return PASS;
  const ft = codeNumber(o, 'termination_to_lot_line');
  if (ft === undefined) return missing(NEED.lotLine);
  return ft < NUM.lotLineFt - tol ? fail({ distanceFt: ft, minFt: NUM.lotLineFt }) : PASS;
}

// M-068: a New exhaust fan in a Bath room exhausts directly outdoors (roof or wall cap): a soffit or none fails.
function bathFanOutdoors(o: ModelObject): Outcome {
  const t = codeText(o, 'exhaust_termination');
  if (t === undefined) return missing(NEED.termination);
  return OUTDOORS.includes(t) ? PASS : fail({ termination: t });
}

// M-070: the whole-house ventilation fans' continuous rate at least 0.01 x floor area + 7.5 x (bedrooms + 1). Floor
// area is the drawn rooms' (as EN-023 reads it); a fan on a timer counts at 25 percent run time, its rate divided by 4
// (the check text's x4); a manual switch is no run-time control and counts nothing (assumptions EZD-625). As EN-034,
// a New exhaust fan is asked whether it is the whole-house fan.
const effectiveCfm = (o: ModelObject): number | undefined => {
  const cfm = codeNumber(o, 'fan_cfm');
  const control = codeText(o, 'ventilation_control');
  if (cfm === undefined || control === undefined) return undefined;
  if (control === 'continuous') return cfm;
  if (control === 'timer') return cfm * NUM.timerShare;
  return 0;
};
function ventilationRate(o: ModelObject, ctx: RuleContext): Outcome {
  const whole = codeYesNo(o, 'whole_house_ventilation');
  if (whole === undefined) return missing(NEED.wholeHouse);
  if (!whole) return PASS;
  if (codeNumber(o, 'fan_cfm') === undefined) return missing(NEED.fanCfm);
  if (codeText(o, 'ventilation_control') === undefined) return missing(NEED.control);
  const index = ix(ctx);
  const rooms = index.rooms.filter(live);
  const area = rooms.reduce((sum, r) => sum + floorAreaSqFt(r), 0);
  const bedrooms = rooms.filter((r) => roomTypeOf(r) === 'bedroom').length;
  const required = NUM.perSqFt * area + NUM.perPerson * (bedrooms + 1);
  const delivered = ctx.model.objects
    .filter((f) => isFan(f) && live(f) && codeYesNo(f, 'whole_house_ventilation') === true)
    .reduce((sum, f) => sum + (effectiveCfm(f) ?? 0), 0);
  return delivered < required - tol ? fail({ cfm: r2(delivered), requiredCfm: r2(required) }) : PASS;
}

// M-071 (Settled "M-071 local exhaust rates"): a New exhaust fan in a Bath room at least 50 cfm, in a Kitchen at least
// 100 (the intermittent rates).
const fanMinimum = (o: ModelObject, index: ModelIndex): number | null => {
  const types = roomsOf(o, index).map((r) => roomTypeOf(r));
  if (types.includes('kitchen')) return NUM.kitchenFan;
  if (types.includes('bath')) return NUM.bathFan;
  return null;
};
function exhaustRate(o: ModelObject, ctx: RuleContext): Outcome {
  const min = fanMinimum(o, ix(ctx)) as number;
  const cfm = codeNumber(o, 'fan_cfm');
  if (cfm === undefined) return missing(NEED.fanCfm);
  return cfm < min - tol ? fail({ cfm, minCfm: min }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Registers and returns (M-084 to M-089; Q-0780: they are optional, so these run only on the ones placed).

// M-084: no New supply register or return in a Garage room. A register in a room of the work whose type is not known
// cannot be told from one in a garage: Room type not set, on that room (as R3-019).
function registerInGarage(o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  const rooms = roomsOf(o, index);
  if (rooms.some((r) => roomTypeOf(r) === 'garage')) return fail({ room: 'garage' });
  const unknown = rooms.find((r) => !isRoomTypeKnown(r) && index.scope.isAltered(r));
  return unknown === undefined ? PASS : missingAt(FBC_R_CH3_NEED.roomType, unknown);
}

// M-086: a New return in the same room as a gas-fired appliance with a draft hood (natural draft yes) at least 10 ft
// from it, outline to outline. Natural draft not set is asked on the appliance.
function returnToDraftHood(o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  const appliances = ctx.model.objects.filter(
    (a) => live(a) && isGasFired(a, index) && sameLevel(a, o) && shareRoom(a, o, index),
  );
  let worst: number | null = null;
  for (const a of appliances) {
    const draft = codeYesNo(a, 'natural_draft');
    if (draft === undefined) return missingAt(NEED.naturalDraft, a);
    if (!draft) continue;
    const gap = outlineGap(outline(o), outline(a));
    if (gap < NUM.returnToAppliance - tol && (worst === null || gap < worst)) worst = gap;
  }
  return worst === null ? PASS : fail({ measured: r2(worst), required: NUM.returnToAppliance });
}
const returnNearGas = (o: ModelObject, ctx: RuleContext) => {
  if (!isReturn(o) || !isNew(o)) return false;
  const index = ix(ctx);
  return ctx.model.objects.some((a) => live(a) && isGasFired(a, index) && sameLevel(a, o) && shareRoom(a, o, index));
};

// M-088 (Settled "M-088 prohibited return locations"): no New return in a Closet, Kitchen or Garage room, or a Bath
// room in the 8th Edition (the 9th leaves bathrooms out). A kitchen return at least 10 ft from every range and cooktop
// in the kitchen passes. Room type Other or not set: Room type not set, on that room.
function returnLocation(o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  const prohibited = ['closet', 'garage', ...(ctx.edition === FBC8 ? ['bath'] : [])];
  const rooms = roomsOf(o, index);
  const bad = rooms.find((r) => prohibited.includes(roomTypeOf(r) ?? ''));
  if (bad !== undefined) return fail({ room: roomTypeOf(bad) as string });
  const kitchen = rooms.find((r) => roomTypeOf(r) === 'kitchen');
  if (kitchen !== undefined) {
    const gaps = ctx.model.objects
      .filter((c) => live(c) && isCooking(c) && sameLevel(c, o) && roomsOf(c, index).some((r) => lower(r.id) === lower(kitchen.id)))
      .map((c) => outlineGap(outline(o), outline(c)));
    const nearest = gaps.length === 0 ? Infinity : Math.min(...gaps);
    return nearest < NUM.kitchenReturn - tol ? fail({ room: 'kitchen', measured: r2(nearest), required: NUM.kitchenReturn }) : PASS;
  }
  const unknown = rooms.find((r) => !isRoomTypeKnown(r));
  return unknown === undefined ? PASS : missingAt(FBC_R_CH3_NEED.roomType, unknown);
}

// M-089 (Settled "M-089 balanced return air"): a Bedroom or Living room with a door and a New supply register but no
// return warns, when the project holds at least one return. The transfer sizing is named in the Check list's closing
// lines (office.check_panel.return_sizing).
const BALANCED_ROOMS = ['bedroom', 'living'];
const registersIn = (room: RoomObject, index: ModelIndex, pred: (o: ModelObject) => boolean) =>
  index.model.objects.filter(
    (o) => live(o) && pred(o) && roomsOf(o, index).some((r) => lower(r.id) === lower(room.id)),
  );
const needsBalance = (o: ModelObject, ctx: RuleContext): boolean => {
  if (o.type !== 'room' || !live(o) || !BALANCED_ROOMS.includes(roomTypeOf(o) ?? '')) return false;
  const index = ix(ctx);
  if (!ctx.model.objects.some((x) => live(x) && isReturn(x))) return false;
  const hasDoor = ctx.model.objects.some(
    (d) => isDoor(d) && live(d) && index.roomsOfOpening(d).some((r) => lower(r.id) === lower(o.id)),
  );
  return hasDoor && registersIn(o, index, (x) => isSupply(x) && isNew(x)).length > 0;
};
const balancedReturn = (o: ModelObject, ctx: RuleContext): Outcome =>
  registersIn(o as RoomObject, ix(ctx), isReturn).length > 0 ? PASS : fail();

// ---------------------------------------------------------------------------------------------------------------
// Cooking appliances and water heaters (M-100 to M-107).

// M-100 (Settled "M-100 and G-090 cooking clearance"): from the cooking surface height to the underside of the lowest
// wall cabinet box over the range or cooktop outline, at least 30 in. Checked when the appliance or that box is New.
const cabinetOver = (o: ModelObject, ctx: RuleContext) => lowestCabinetOver(o as Unit, ctx.model.objects);
const cookingApplies = (o: ModelObject, ctx: RuleContext) => {
  if (!isCooking(o) || !live(o)) return false;
  const over = cabinetOver(o, ctx);
  return over !== null && (isNew(o) || over.isNew);
};
function cookingClearance(o: ModelObject, ctx: RuleContext): Outcome {
  const height = codeNumber(o, 'cooking_surface_height');
  if (height === undefined) return missing(NEED.cookingHeight);
  const over = cabinetOver(o, ctx);
  if (over === null) return PASS;
  const clearance = over.bottom - height;
  return clearance < NUM.cookingClearance - tol
    ? fail({ measured: Math.max(0, clearance), required: NUM.cookingClearance })
    : PASS;
}

// M-101: a New range or cooktop is listed for household use.
function householdListed(o: ModelObject): Outcome {
  const v = codeYesNo(o, 'household_listed');
  if (v === undefined) return missing(NEED.householdListed);
  return v ? PASS : fail({ listed: false });
}

// M-106: no fuel-fired water heater in a Closet room (a storage closet); in a Bedroom or Bath room only direct-vent (a
// sealed enclosure is not modeled). An electric one is not restricted. Checked on a New water heater and on one in a
// room of the work (catalog note: check again when a room is renamed bedroom or bathroom).
const waterHeaterApplies = (o: ModelObject, ctx: RuleContext) =>
  isWaterHeater(o) && live(o) && (isNew(o) || roomsOf(o, ix(ctx)).some((r) => ix(ctx).scope.isAltered(r)));
function waterHeaterRoom(o: ModelObject, ctx: RuleContext): Outcome {
  const fuel = codeText(o, 'fuel');
  if (fuel === undefined) return missing(NEED.fuel);
  if (fuel === 'electric') return PASS;
  const types = roomsOf(o, ix(ctx)).map((r) => roomTypeOf(r) ?? '');
  if (types.includes('closet')) return fail({ room: 'closet' });
  const sleepingOrBath = types.find((t) => t === 'bedroom' || t === 'bath');
  if (sleepingOrBath === undefined) return PASS;
  const direct = codeYesNo(o, 'direct_vent');
  if (direct === undefined) return missing(NEED.directVent);
  return direct ? PASS : fail({ room: sleepingOrBath });
}

// ---------------------------------------------------------------------------------------------------------------
// Reminder triggers (EZD-616 Settled "Reminder triggers": the object named in applies_to, New; EZD-623 Settled "Duct
// triggers": a New duct run for M-072 to M-082).

const newDuct = (o: ModelObject) => o.type === 'duct_run' && isNew(o);
const UNCONDITIONED = ['attic', 'garage', 'crawl_space', 'exterior_wall'];
const ductInGarage = (o: ModelObject, index: ModelIndex) => {
  if (o.type !== 'duct_run' || !isNew(o)) return false;
  if (codeText(o, 'duct_location') === 'garage') return true;
  return index.roomsAt(o.data.geometry.points, o.data.level).some((r) => live(r) && roomTypeOf(r) === 'garage');
};
const bigHood = (o: ModelObject) => exhaustingHood(o) && (codeNumber(o, 'hood_cfm') ?? 0) > NUM.makeupAirOver + tol;
const wholeHouseFan = (o: ModelObject) => isFan(o) && isNew(o) && codeYesNo(o, 'whole_house_ventilation') === true;

const BODIES: Readonly<Record<string, RuleBody>> = {
  'M-058': { appliesTo: ['fixture'], when: dryerInCloset, test: dryerMakeupAir },
  'M-059': { appliesTo: ['fixture'], when: newOf(isHood), test: hoodDischarge },
  'M-060': once('M-060', ['fixture'], exhaustingHood),
  'M-061': { appliesTo: ['fixture'], when: exhaustingHood, test: hoodCapacity },
  'M-062': located('M-062', ['fixture', 'room'], exhaustingHood, hoodMakeupAir),
  'M-063': once('M-063', ['fixture'], bigHood),
  // EZD-667 (Q-0791): a New Over the range microwave. Indoor grills are not in the model: not checked.
  'M-064': once('M-064', ['fixture'], newOf(isOverRangeMicrowave)),
  'M-065': NEVER,
  'M-066': { appliesTo: ['hvac'], when: newOf(isFan), test: fanDuctLength },
  'M-067': { appliesTo: ['hvac', 'fixture'], when: exhaustApplies, test: terminationToLotLine },
  'M-068': { appliesTo: ['hvac'], when: (o, ctx) => isFan(o) && isNew(o) && inRoomOf(o, ix(ctx), 'bath'), test: bathFanOutdoors },
  'M-069': once('M-069', ['hvac'], wholeHouseFan),
  'M-070': { appliesTo: ['hvac'], when: newOf(isFan), test: ventilationRate },
  'M-071': { appliesTo: ['hvac'], when: (o, ctx) => isFan(o) && isNew(o) && fanMinimum(o, ix(ctx)) !== null, test: exhaustRate },
  'M-072': once('M-072', ['duct_run'], newDuct),
  'M-073': once('M-073', ['duct_run'], newDuct),
  'M-074': once('M-074', ['duct_run'], newDuct),
  'M-075': once('M-075', ['duct_run'], newDuct),
  'M-076': once('M-076', ['duct_run'], newDuct),
  'M-077': once('M-077', ['duct_run'], newDuct),
  'M-078': once('M-078', ['duct_run'], newDuct),
  'M-079': once('M-079', ['duct_run'], newDuct),
  'M-080': once('M-080', ['duct_run'], (o) => newDuct(o) && UNCONDITIONED.includes(codeText(o, 'duct_location') ?? '')),
  // Ducts in or near the ground, under-floor plenums and outdoor air intakes are not in the model: not checked.
  'M-081': NEVER,
  'M-082': once('M-082', ['duct_run'], ductInGarage),
  'M-083': NEVER,
  'M-084': located('M-084', ['hvac', 'room'], newOf(isRegister), registerInGarage),
  'M-085': NEVER,
  'M-086': located('M-086', ['hvac', 'fixture'], returnNearGas, returnToDraftHood),
  'M-087': once('M-087', ['hvac'], newOf(isReturn)),
  'M-088': located('M-088', ['hvac', 'room'], newOf(isReturn), returnLocation),
  'M-089': { appliesTo: ['room'], when: needsBalance, test: balancedReturn },
  // EZD-657 (Q-0789): oil and solid-fuel appliances, their vents and connectors (oil-solid-fuel-rules.ts).
  'M-090': once('M-090', ['hvac'], newCombustionAir),
  'M-091': once('M-091', ['hvac'], newOilOrSolidFuel),
  'M-092': once('M-092', ['hvac'], newConnected),
  'M-093': once('M-093', ['hvac'], newOilOrSolidFuel),
  'M-094': once('M-094', ['hvac'], newOilOrSolidFuel),
  'M-095': once('M-095', ['hvac'], newOilOrSolidFuel),
  'M-096': once('M-096', ['hvac'], newOilOrSolidFuel),
  'M-097': once('M-097', ['hvac'], newMechanicalDraftTerminal),
  'M-098': { appliesTo: ['hvac'], when: doorSwingApplies, test: doorSwingClearance },
  'M-099': once('M-099', ['hvac'], newNearMasonryChimney),
  'M-100': { appliesTo: ['fixture'], when: cookingApplies, test: cookingClearance },
  'M-101': { appliesTo: ['fixture'], when: newOf(isHouseholdCooking), test: householdListed },
  // EZD-651 (Q-0789): a New electric sauna heater in a Sauna room.
  'M-102': once('M-102', ['hvac'], newElectricSaunaHeater),
  // EZD-658 (Q-0789): a New standby generator.
  'M-103': once('M-103', ['hvac'], newGenerator),
  // EZD-657 (Q-0789): a New boiler, whatever its fuel.
  'M-104': once('M-104', ['hvac'], newBoiler),
  'M-105': once('M-105', ['fixture'], newOf(isWaterHeater)),
  'M-106': { appliesTo: ['fixture'], when: waterHeaterApplies, test: waterHeaterRoom },
  'M-107': once('M-107', ['fixture'], newOf((o) => isWaterHeater(o) && codeText(o, 'equipment_location') === 'attic')),
  // A water heater that also heats the house is not modeled: not checked.
  'M-108': NEVER,
};

export const FBC_M2_RULES: readonly CodeRule[] = Object.entries(FBC_M2_META).map(([id, meta]) => {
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
  ticket: 'EZD-625',
  code: 'Mechanical',
  part: '(2 of 2)',
  // Per edition, so a rule with no section in an edition (M-058 in the 8th) is left out of it.
  ruleSets: (editions: readonly CodeEdition[]): RuleSet[] =>
    editions.flatMap((edition) =>
      slotRuleSets(
        [edition],
        [...GEOMETRY_RULES, ...FBC_M2_RULES].filter((r) => r.sections[edition] !== undefined),
      ),
    ),
});
