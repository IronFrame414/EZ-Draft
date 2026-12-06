// EZD-628 slot · Code rules: Plumbing (2 of 3) (code: Plumbing; part: (2 of 3)). Made empty by EZD-2061; EZD-628
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/fbc-plumbing-2/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/fbc-plumbing-2.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
//
// EZD-628 (phase-06 EZD-628; 09c Code check engine, Code rules catalog; R26 R34; vault/build/assumptions/EZD-628.md and
// the EZD-616 to EZD-629 Settled rows in vault/build/assumptions/EZD-616.md): Florida Building Code, Residential,
// plumbing chapters 27 to 29, catalog rules P-053 to P-108 (vault/spec/code-rules.json): 4 Automatic, 14 Needs data and
// 38 Reminders. Each Automatic and Needs data rule has its test, with the numbers of the catalog's check text; each
// Reminder appears when its trigger object is in the model. Every rule starts not yet verified (R19). The catalog is
// never imported at run time (CLAUDE.md rule 11): the metadata below is copied from it, and fbc-plumbing-2.test.ts
// compares the two.
//
// Built the way EZD-625 built Mechanical (2 of 2): a value not set is never a pass and is named in the words of its
// field, on the object that holds it. P-077 is 8th Edition only (P2801.1 is Reserved in the 9th) and P-092 9th Edition
// only (EZD-616 Settled "Edition sentinels"), so the sets are made per edition. Reminders about one object appear on
// each New one; those about plumbing work as a whole appear once (EZD-627's rows, same code book).
import type { CodeRule, ModelObject, RuleContext, RuleSet, RuleTrigger, RuleType } from '@ezdraft/geometry';
import { fixtureOutline, plumbingLocations, type FixtureObject } from '@ezdraft/geometry';
import {
  RULES as GEOMETRY_RULES,
  distanceToOutline,
  insideOutline,
  planOutline,
} from '@ezdraft/geometry/code-check/rules/fbc-plumbing-2';
import type { CodeEdition } from '../../code-edition/editions';
import {
  NEVER,
  NEVER_TESTED,
  PASS,
  fail,
  ix,
  located,
  missing,
  missingAt,
  once,
  projectMissing,
  projectNumber,
  projectYesNo,
  type Outcome,
  type RuleBody,
} from '../fbc-residential-ch3-rules';
import {
  codeNumber,
  codeText,
  codeYesNo,
  firstMatch,
  isDemo,
  isNew,
  kindOf,
  roomTypeOf,
  type ModelIndex,
} from '../model-index';
import { holdsPotableBackflow, newBackflow, newIrrigationBackflow, newValve } from '../valve-rules';
import { FBC_M2_RULES } from './fbc-mechanical-2';
import { defineRuleSetSlot, slotRuleSets } from './slot';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const CODE = 'FBC-R';

const URL_27 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-27-plumbing-fixtures';
const URL_28 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-28-water-heaters';
const URL_29 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-29-water-supply-and-distribution';
const URL_20 = 'https://codes.iccsafe.org/content/FLRC2023P1/chapter-20-boilers-and-water-heaters';

type Meta = {
  type: RuleType;
  trigger: RuleTrigger;
  // The section per edition; null where the edition has none (P-077 in the 9th, P-092 in the 8th).
  now: string | null;
  next: string | null;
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
export const FBC_P2_META: Readonly<Record<string, Meta>> = {
  'P-053': s(R, 'P2712.6', URL_27),
  'P-054': s(R, 'P2712.7', URL_27),
  'P-055': s(N, 'P2702.4', URL_27),
  'P-056': s(R, 'P2713.1', URL_27),
  'P-057': s(R, 'P2713.2', URL_27),
  'P-058': s(N, 'P2713.3', URL_27),
  'P-059': s(R, 'P2714.1', URL_27),
  'P-060': s(R, 'P2715.1', URL_27),
  'P-061': s(R, 'P2716.1', URL_27),
  'P-062': s(A, 'P2716.2', URL_27),
  'P-063': s(R, 'P2717.1', URL_27),
  'P-064': s(R, 'P2717.2', URL_27),
  'P-065': s(R, 'P2718.1', URL_27),
  'P-066': s(A, 'P2719.1', URL_27),
  'P-067': s(N, 'P2720.1', URL_27),
  'P-068': s(R, 'P2720.2', URL_27),
  'P-069': s(R, 'P2720.3', URL_27),
  'P-070': s(R, 'P2721.1', URL_27),
  'P-071': s(N, 'P2721.2', URL_27),
  'P-072': s(R, 'P2722.1', URL_27),
  'P-073': s(R, 'P2722.2', URL_27),
  'P-074': s(R, 'P2722.5', URL_27),
  'P-075': s(N, 'P2723.1', URL_27),
  'P-076': s(R, 'P2724.1', URL_27),
  // "9th Edition marks P2801.1 Reserved": no 9th Edition section (EZD-616 Settled "Edition sentinels").
  'P-077': { type: A, trigger: NW, now: 'P2801.1', next: null, url: URL_28 },
  'P-078': s(R, 'P2801.2', URL_28),
  'P-079': s(N, 'P2801.4', URL_28),
  'P-080': s(A, 'M2005.2', URL_20),
  'P-081': s(N, 'P2801.6', URL_28),
  'P-082': s(R, 'P2801.6.1', URL_28),
  'P-083': s(R, 'P2801.6.2', URL_28),
  'P-084': s(N, 'P2801.7', URL_28),
  'P-085': s(R, 'P2903.9.2', URL_28),
  'P-086': s(R, 'P2804.1', URL_28),
  'P-087': s(R, 'P2804.3', URL_28),
  'P-088': s(R, 'P2804.6', URL_28),
  'P-089': s(R, 'P2804.6.1', URL_28),
  'P-090': s(R, 'P2804.7', URL_28),
  'P-091': s(R, 'P2802.1', URL_28),
  // Empty section_now: 9th Edition only (EZD-616 Settled "Edition sentinels", row 632).
  'P-092': { type: R, trigger: NW, now: null, next: 'P2801.9', url: URL_28 },
  'P-093': s(R, 'P2902.1', URL_29),
  'P-094': s(R, 'P2902.3.1', URL_29),
  'P-095': s(R, 'P2902.4.1', URL_29),
  'P-096': s(R, 'P2902.4.2', URL_29),
  'P-097': s(R, 'P2902.4.3', URL_29),
  'P-098': s(R, 'P2902.5.3', URL_29),
  'P-099': s(R, 'P2902.6', URL_29),
  'P-100': s(R, 'P2903.1', URL_29),
  'P-101': s(N, 'P2903.2', URL_29),
  'P-102': s(N, 'P2903.2', URL_29),
  'P-103': s(N, 'P2903.2', URL_29),
  'P-104': s(N, 'P2903.2', URL_29),
  'P-105': s(N, 'P2903.3.1', URL_29, WD),
  'P-106': s(N, 'P2903.4', URL_29),
  'P-107': s(R, 'P2903.5', URL_29),
  'P-108': s(R, 'P2903.7', URL_29),
};

// The values a rule names when it cannot check: the inspector's and project settings' own field words (en catalog
// office.code_object.field.* and office.code_project.field.*), so the user finds the field by its name.
export const FBC_P2_NEED = {
  // Project fields.
  staticPressure: 'Static water pressure',
  closedSystem: 'Closed water system (PRV, check valve or backflow preventer)',
  // Object fields.
  toiletMounting: 'Toilet mounting',
  tubFillerLimiter: 'Tub filler has ASSE 1070 limiter',
  jettedTub: 'Whirlpool or jetted tub',
  pumpAccessSize: 'Pump access panel size',
  pumpAccessDistance: 'Access panel to pump distance',
  macerating: 'Macerating toilet',
  maceratingDischarge: 'Macerating discharge size',
  serviceClearance: 'Clear service space in front',
  equipmentLocation: 'Equipment location',
  drainPan: 'Drain pan shown',
  fuel: 'Fuel',
  fvir: 'Listed FVIR',
  platformHeight: 'Platform height',
  faucetGpm: 'Faucet flow',
  headGpm: 'Shower head flow',
  gallonsPerFlush: 'Gallons per flush',
  waterSupply: 'Water supply',
} as const;
const NEED = FBC_P2_NEED;

// EZD-661 (Settled wording row): the floor drain's Code fields in the inspector's own words
// (office.inspector.floor_drain.*), named when P-066 cannot check.
export const FLOOR_DRAIN_NEED = {
  outletSize: 'Outlet size',
  removableStrainer: 'Removable strainer',
} as const;

// Numbers from the catalog's check text.
export const FBC_P2_NUMBERS = {
  pumpAccessSmall: 12, // P-067: an opening at least 12 x 12 in. ...
  pumpAccessLarge: 18, // ... at least 18 x 18 in. where the pump is more than 2 ft from the opening
  pumpFarIn: 24, // ... 2 ft
  maceratingDischarge: 0.75, // P-075: discharge pipe at least 3/4 in.
  serviceDepth: 30, // P-079: 30 in. deep level service space in front of the control side (M1305)
  garageIgnition: 18, // P-084: ignition source at least 18 in. above the garage floor
  lavatoryGpm: 2.2, // P-101: maximum 2.2 gpm at 60 psi
  showerGpm: 2.5, // P-102: maximum 2.5 gpm at 80 psi
  sinkGpm: 2.2, // P-103: maximum 2.2 gpm at 60 psi
  gallonsPerFlush: 1.6, // P-104: maximum 1.6 gallons per flushing cycle
  staticPsi: 80, // P-105: static pressure not over 80 psi
  showerHandleReach: 12, // P-077: a shower handle within 12 in. of a tub or shower serves it (EZD-627's 12 in. reach)
  floorDrainOutlet: 2, // P-066: outlet at least 2 in.
} as const;
const NUM = FBC_P2_NUMBERS;

const tol = 1e-9;
const lower = (id: string) => id.toLowerCase();
const live = (o: ModelObject) => !isDemo(o);

// ---------------------------------------------------------------------------------------------------------------
// What the rules read in the model.

type Fixture = Extract<ModelObject, { type: 'fixture' }>;
type TileShower = Extract<ModelObject, { type: 'tile_shower' }>;
const isFixture = (o: ModelObject, ...kinds: string[]): o is Fixture =>
  o.type === 'fixture' && kinds.includes(kindOf(o) ?? '');
const newFixture =
  (...kinds: string[]) =>
  (o: ModelObject) =>
    isNew(o) && isFixture(o, ...kinds);
const isWaterHeater = (o: ModelObject) => isFixture(o, 'water_heater');
// A tank water heater or storage tank: any water heater not set Tankless (not set counts as a tank).
const isStorageHeater = (o: ModelObject) => isWaterHeater(o) && codeText(o, 'water_heater_type') !== 'tankless';
const sameLevel = (a: ModelObject, b: ModelObject) =>
  lower(String((a.data as { level?: unknown }).level)) === lower(String((b.data as { level?: unknown }).level));

// Fixtures and appliances with a water supply (their faucets and supply valves), and a tile shower.
const SUPPLIED = ['toilet', 'lavatory', 'tub', 'shower_prefab', 'sink', 'dishwasher', 'washer', 'shower_handle'];
const newSupplied = (o: ModelObject) => isNew(o) && (o.type === 'tile_shower' || isFixture(o, ...SUPPLIED));
// A faucet or valve with hot and cold: lavatory, sink, tub, prefab or tile shower, shower handle.
const HOT_COLD = ['lavatory', 'sink', 'tub', 'shower_prefab', 'shower_handle'];
const newHotCold = (o: ModelObject) => isNew(o) && (o.type === 'tile_shower' || isFixture(o, ...HOT_COLD));

// The water utility points that serve a fixture.
const waterPointsOf = (o: ModelObject, ctx: RuleContext) =>
  ctx.model.objects.filter(
    (p): p is Extract<ModelObject, { type: 'utility_point' }> =>
      p.type === 'utility_point' &&
      live(p) &&
      p.data.attributes.kind === 'water' &&
      p.data.attributes.servesObjectId !== null &&
      lower(p.data.attributes.servesObjectId) === lower(o.id),
  );
// EZD-729: the supply locations a fixture gets from the plan (a sink's hot and cold, a shower handle's hot and cold).
const locationKinds = (o: ModelObject) =>
  o.type === 'fixture' ? plumbingLocations(o as FixtureObject).map((l) => l.kind) : [];

// ---------------------------------------------------------------------------------------------------------------
// Automatic rules (P-062, P-066, P-077, P-080).

// P-066 (EZD-661; AC-EZD-661-1; Settled "P-066 permanently installed appliance"): a New floor drain's outlet at least
// 2 in. with a removable strainer, its inlet not under a permanently installed appliance. The appliances are a water
// heater, an air handler and a furnace (vault/build/assumptions/EZD-661.md: the four furnace kinds); a washer, a dryer
// and other movable fixtures do not count. "Under" is the drain's center inside the appliance's plan outline, on its
// floor. A demolished appliance is being taken out.
const FURNACE_KINDS = ['gas_furnace', 'oil_furnace', 'gas_wall_furnace', 'oil_wall_furnace'];
const isFixedAppliance = (o: ModelObject): boolean =>
  (o.type === 'fixture' && o.data.attributes.kind === 'water_heater') ||
  (o.type === 'hvac' && (o.data.attributes.kind === 'air_handler' || FURNACE_KINDS.includes(o.data.attributes.kind)));
function floorDrain(o: ModelObject, ctx: RuleContext): Outcome {
  const drain = o as Fixture;
  const at = drain.data.geometry.center;
  const under = ctx.model.objects.find(
    (x) =>
      lower(x.id) !== lower(o.id) &&
      isFixedAppliance(x) &&
      live(x) &&
      sameLevel(x, o) &&
      insideOutline(at, fixtureOutline((x as Fixture).data)),
  );
  if (under !== undefined) return fail({ under: kindOf(under) ?? under.type });
  const { outletSize, removableStrainer } = drain.data.attributes;
  if (outletSize == null) return missing(FLOOR_DRAIN_NEED.outletSize);
  if (outletSize < NUM.floorDrainOutlet - tol) return fail({ measured: outletSize, required: NUM.floorDrainOutlet });
  if (removableStrainer == null) return missing(FLOOR_DRAIN_NEED.removableStrainer);
  return removableStrainer ? PASS : fail({ strainer: false });
}

// P-062 (Settled "P-062 and P-077"): a New disposal sits under a sink (its center inside the sink's outline), and that
// sink has a water supply: a water utility point serving it or an EZD-729 supply location. A disposal under no sink
// has no faucet.
function disposalFaucet(o: ModelObject, ctx: RuleContext): Outcome {
  const at = (o as Fixture).data.geometry.center;
  const sink = ctx.model.objects.find(
    (x): x is Fixture =>
      isFixture(x, 'sink') && live(x) && sameLevel(x, o) && insideOutline(at, planOutline(x)),
  );
  if (sink === undefined) return fail({ sink: 'none' });
  const supplied = waterPointsOf(sink, ctx).length > 0 || locationKinds(sink).some((k) => k === 'hot' || k === 'cold');
  return supplied ? PASS : fail({ supply: 'none' });
}

// P-077 (8th Edition; Settled "P-062 and P-077"): a New tub, shower, lavatory or sink has a hot supply: a water utility
// point serving it whose Water supply is Hot, an EZD-729 hot location (a sink's), or, for a tub or shower, a live shower
// handle within 12 in. of its outline (the handle's EZD-729 hot location). With no hot supply, a serving point whose
// Water supply is not set is asked about, on the point.
const HOT_WATER_KINDS = ['tub', 'shower_prefab', 'lavatory', 'sink'];
const needsHot = (o: ModelObject) => isNew(o) && (o.type === 'tile_shower' || isFixture(o, ...HOT_WATER_KINDS));
function hotSupply(o: ModelObject, ctx: RuleContext): Outcome {
  const points = o.type === 'fixture' ? waterPointsOf(o, ctx) : [];
  if (points.some((p) => codeText(p, 'water_supply') === 'hot')) return PASS;
  if (locationKinds(o).includes('hot')) return PASS;
  if (o.type === 'tile_shower' || isFixture(o, 'tub', 'shower_prefab')) {
    const outline = planOutline(o as Fixture | TileShower);
    const handle = ctx.model.objects.some(
      (h) =>
        isFixture(h, 'shower_handle') &&
        live(h) &&
        sameLevel(h, o) &&
        locationKinds(h).includes('hot') &&
        distanceToOutline(h.data.geometry.center, outline) <= NUM.showerHandleReach + tol,
    );
    if (handle) return PASS;
  }
  const unset = points.find((p) => codeText(p, 'water_supply') === undefined);
  if (unset !== undefined) return missingAt(NEED.waterSupply, unset);
  return fail({ hot: false });
}

// P-080 (Settled "P-080 and M-106"; assumptions EZD-612 same-section row): M2005.2 is M-106's section too, so P-080
// runs M-106's own test on the same water heaters (its fuel and direct-vent fields). When it fails it stands in for
// M-106's failure on that heater (CodeRule.replaces), so the heater is listed once, and names M-106 in its values.
const M106 = FBC_M2_RULES.find((r) => r.id === 'M-106') as CodeRule;
type Body = RuleBody & Pick<CodeRule, 'replaces'>;
const waterHeaterLocation: Body = {
  appliesTo: ['fixture'],
  when: (o, ctx) => M106.when?.(o, ctx) ?? false,
  test: (o, ctx) => {
    const r = (M106.test as NonNullable<CodeRule['test']>)(o, ctx);
    return r.status === 'fail' ? fail({ ...r.values, sameAs: 'M-106' }) : r;
  },
  replaces: [{ ruleId: 'M-106' }],
};

// ---------------------------------------------------------------------------------------------------------------
// Needs data rules.

// P-055: a New toilet's mounting: floor-mounted passes; a wall-hung toilet warns, since its carrier and the wall's depth
// for it are not modeled (no field holds them).
function toiletCarrier(o: ModelObject): Outcome {
  const m = codeText(o, 'toilet_mounting');
  if (m === undefined) return missing(NEED.toiletMounting);
  return m === 'wall_hung' ? fail({ mounting: m }) : PASS;
}

// P-058: a New tub's filler has an ASSE 1070 limiter (or is a P2708.4 tub/shower valve): yes passes, no warns.
function tubFillerLimit(o: ModelObject): Outcome {
  const v = codeYesNo(o, 'tub_filler_limiter');
  if (v === undefined) return missing(NEED.tubFillerLimiter);
  return v ? PASS : fail({ limiter: false });
}

// P-067: a New whirlpool tub's pump access: at least 12 x 12 in., at least 18 x 18 in. where the pump is more than 2 ft
// from the opening. The size is typed as text, "W x H" in inches; a size that cannot be read is asked for again.
const SIZE = /^\s*(\d+(?:\.\d+)?)\s*(?:"|in\.?)?\s*(?:x|×|by)\s*(\d+(?:\.\d+)?)\s*(?:"|in\.?)?\s*$/i;
export const parseAccessSize = (text: string): [number, number] | null => {
  const m = SIZE.exec(text);
  return m === null ? null : [Number(m[1]), Number(m[2])];
};
function pumpAccess(o: ModelObject): Outcome {
  const jetted = codeYesNo(o, 'jetted_tub');
  if (jetted === undefined) return missing(NEED.jettedTub);
  if (!jetted) return PASS;
  const text = codeText(o, 'pump_access_size');
  const size = text === undefined ? null : parseAccessSize(text);
  if (size === null) return missing(NEED.pumpAccessSize);
  const distance = codeNumber(o, 'pump_access_distance');
  if (distance === undefined) return missing(NEED.pumpAccessDistance);
  const required = distance > NUM.pumpFarIn + tol ? NUM.pumpAccessLarge : NUM.pumpAccessSmall;
  const least = Math.min(...size);
  return least < required - tol ? fail({ access: text as string, least, minIn: required }) : PASS;
}

// P-075: a New macerating toilet's discharge at least 3/4 in.; a toilet that is not macerating passes.
function maceratingDischarge(o: ModelObject): Outcome {
  const v = codeYesNo(o, 'macerating');
  if (v === undefined) return missing(NEED.macerating);
  if (!v) return PASS;
  const size = codeNumber(o, 'macerating_discharge_size');
  if (size === undefined) return missing(NEED.maceratingDischarge);
  return size < NUM.maceratingDischarge - tol ? fail({ sizeIn: size, minIn: NUM.maceratingDischarge }) : PASS;
}

// P-079: a New water heater's clear service space in front at least 30 in. (M1305's depth; the attic and crawl space
// openings are not modeled).
function heaterService(o: ModelObject): Outcome {
  const d = codeNumber(o, 'service_clearance');
  if (d === undefined) return missing(NEED.serviceClearance);
  return d < NUM.serviceDepth - tol ? fail({ measured: d, required: NUM.serviceDepth }) : PASS;
}

// P-081: a New tank water heater where a leak would cause damage (conditioned space, a closet, an attic or above a
// ceiling) has a pan shown; in a garage, a crawl space or outdoors no pan is required.
const PAN_LOCATIONS = ['conditioned', 'closet', 'attic', 'above_ceiling'];
function heaterPan(o: ModelObject): Outcome {
  const where = codeText(o, 'equipment_location');
  if (where === undefined) return missing(NEED.equipmentLocation);
  if (!PAN_LOCATIONS.includes(where)) return PASS;
  const pan = codeYesNo(o, 'drain_pan');
  if (pan === undefined) return missing(NEED.drainPan);
  return pan ? PASS : fail({ location: where, pan: false });
}

// P-084: a New water heater in a garage (its Equipment location Garage, or in a Garage room) with an ignition source
// (not electric) has it at least 18 in. above the floor, unless listed FVIR.
const inGarage = (o: ModelObject, index: ModelIndex) =>
  codeText(o, 'equipment_location') === 'garage' ||
  index.roomsOf(o).some((r) => live(r) && roomTypeOf(r) === 'garage');
function garageIgnition(o: ModelObject): Outcome {
  const fuel = codeText(o, 'fuel');
  if (fuel === undefined) return missing(NEED.fuel);
  if (fuel === 'electric') return PASS;
  const fvir = codeYesNo(o, 'fvir');
  if (fvir === undefined) return missing(NEED.fvir);
  if (fvir) return PASS;
  const h = codeNumber(o, 'platform_height');
  if (h === undefined) return missing(NEED.platformHeight);
  return h < NUM.garageIgnition - tol ? fail({ measured: h, required: NUM.garageIgnition }) : PASS;
}

// P-101 to P-104: a typed flow or flush volume at most the catalog's maximum.
const atMost =
  (key: string, need: string, max: number, unit: string) =>
  (o: ModelObject): Outcome => {
    const v = codeNumber(o, key);
    if (v === undefined) return missing(need);
    return v > max + tol ? fail({ [unit]: v, [`max_${unit}`]: max }) : PASS;
  };

// P-105: the project's static water pressure not over 80 psi (a pressure-reducing valve is not modeled). Once, on the
// first New fixture with a water supply; the value, when not set, on the anchor room.
function staticPressure(_o: ModelObject, ctx: RuleContext): Outcome {
  const psi = projectNumber(ctx, 'static_water_pressure');
  if (psi === undefined) return projectMissing(ctx, NEED.staticPressure);
  return psi > NUM.staticPsi + tol ? fail({ psi, maxPsi: NUM.staticPsi }) : PASS;
}

// P-106: a New storage water heater on a closed system (the project's PRV, check valve or backflow preventer) needs an
// expansion tank; an expansion tank is not modeled, so a closed system warns and an open one passes.
function thermalExpansion(_o: ModelObject, ctx: RuleContext): Outcome {
  // EZD-662 (Settled "P-106 closed system"): a potable RPZ, double check or PVB in the model makes it closed.
  const closed = holdsPotableBackflow(ctx.model.objects) ? true : projectYesNo(ctx, 'closed_water_system');
  if (closed === undefined) return projectMissing(ctx, NEED.closedSystem);
  return closed ? fail({ closedSystem: true }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Reminder triggers (EZD-616 Settled "Reminder triggers"; EZD-627's rows "Reminders about one object" and "about
// plumbing work as a whole").

// A reminder on each New object `pred` picks.
const each = (appliesTo: CodeRule['appliesTo'], pred: (o: ModelObject) => boolean): RuleBody => ({
  appliesTo,
  when: (o) => pred(o),
});
const newHeater = newFixture('water_heater');
const newWaterPoint = (o: ModelObject) =>
  isNew(o) && o.type === 'utility_point' && o.data.attributes.kind === 'water';
const newPan = (o: ModelObject) => newHeater(o) && codeYesNo(o, 'drain_pan') === true;
const SUPPLIED_TYPES: CodeRule['appliesTo'] = ['fixture', 'tile_shower'];

const BODIES: Readonly<Record<string, Body>> = {
  'P-053': each(['fixture'], newFixture('toilet')),
  'P-054': each(['fixture'], newFixture('toilet')),
  'P-055': { appliesTo: ['fixture'], when: newFixture('toilet'), test: toiletCarrier },
  'P-056': each(['fixture'], newFixture('tub')),
  // Walk-in tubs, laundry tubs, whirlpool pumps, bidets and bidet seats are not in the model (EZD-616 Settled
  // "Reminder triggers"): not checked.
  'P-057': NEVER,
  'P-058': { appliesTo: ['fixture'], when: newFixture('tub'), test: tubFillerLimit },
  'P-059': each(['fixture'], newFixture('sink')),
  'P-060': NEVER,
  'P-061': each(['fixture'], newFixture('disposal')),
  'P-062': { appliesTo: ['fixture'], when: newFixture('disposal'), test: disposalFaucet },
  'P-063': each(['fixture'], newFixture('dishwasher')),
  'P-064': each(['fixture'], newFixture('dishwasher')),
  'P-065': each(['fixture'], newFixture('washer')),
  // EZD-661 (Q-0789): runs on each New floor drain.
  'P-066': { appliesTo: ['fixture'], when: newFixture('floor_drain'), test: floorDrain },
  'P-067': { appliesTo: ['fixture'], when: newFixture('tub'), test: pumpAccess },
  'P-068': NEVER,
  'P-069': NEVER,
  'P-070': NEVER,
  // Bidets are not drawn (RULE_NEEDS NOT_DRAWN): not checked.
  'P-071': NEVER_TESTED,
  'P-072': once('P-072', SUPPLIED_TYPES, newSupplied),
  'P-073': once('P-073', SUPPLIED_TYPES, newHotCold),
  'P-074': NEVER,
  'P-075': { appliesTo: ['fixture'], when: newFixture('toilet'), test: maceratingDischarge },
  // EZD-662 (Q-0789; AC-EZD-662-2): a Reminder on each New mixing valve.
  'P-076': each(['valve'], newValve('mixing')),
  'P-077': located('P-077', ['fixture', 'tile_shower', 'utility_point'], needsHot, hotSupply),
  'P-078': each(['fixture'], (o) => isNew(o) && isStorageHeater(o)),
  'P-079': { appliesTo: ['fixture'], when: newHeater, test: heaterService },
  'P-080': waterHeaterLocation,
  'P-081': { appliesTo: ['fixture'], when: (o) => isNew(o) && isStorageHeater(o), test: heaterPan },
  'P-082': each(['fixture'], newPan),
  'P-083': each(['fixture'], newPan),
  'P-084': { appliesTo: ['fixture'], when: (o, ctx) => newHeater(o) && inGarage(o, ix(ctx)), test: garageIgnition },
  'P-085': each(['fixture'], newHeater),
  'P-086': each(['fixture'], newHeater),
  'P-087': each(['fixture'], newHeater),
  'P-088': each(['fixture'], newHeater),
  'P-089': each(['fixture'], newHeater),
  // Bottom-fed tanks and solar water heating are not in the model: not checked.
  'P-090': NEVER,
  'P-091': NEVER,
  'P-092': each(['fixture'], newHeater),
  // A New water utility point is water supply work too (EZD-627's P-008 counts it).
  'P-093': once('P-093', [...SUPPLIED_TYPES, 'utility_point'], (o) => newSupplied(o) || newWaterPoint(o)),
  'P-094': each(['fixture'], newFixture('lavatory', 'sink', 'tub')),
  'P-095': each(['fixture'], newFixture('toilet')),
  'P-096': each(['fixture'], newFixture('sink')),
  // Hose bibbs are not in the model: not checked.
  'P-097': NEVER,
  // EZD-662 (Q-0789; AC-EZD-662-1): on each New backflow preventer set to serve irrigation, and on each New backflow
  // preventer of any kind.
  'P-098': each(['valve'], newIrrigationBackflow),
  'P-099': each(['valve'], newBackflow),
  'P-100': once('P-100', SUPPLIED_TYPES, newSupplied),
  'P-101': { appliesTo: ['fixture'], when: newFixture('lavatory'), test: atMost('faucet_gpm', NEED.faucetGpm, NUM.lavatoryGpm, 'gpm') },
  'P-102': { appliesTo: ['fixture'], when: newFixture('shower_head'), test: atMost('head_gpm', NEED.headGpm, NUM.showerGpm, 'gpm') },
  'P-103': { appliesTo: ['fixture'], when: newFixture('sink'), test: atMost('faucet_gpm', NEED.faucetGpm, NUM.sinkGpm, 'gpm') },
  'P-104': {
    appliesTo: ['fixture'],
    when: newFixture('toilet'),
    test: atMost('gallons_per_flush', NEED.gallonsPerFlush, NUM.gallonsPerFlush, 'gpf'),
  },
  'P-105': located('P-105', ['fixture', 'tile_shower', 'room'], firstMatch('P-105', newSupplied), staticPressure),
  'P-106': located('P-106', ['fixture', 'room'], (o) => isNew(o) && isStorageHeater(o), thermalExpansion),
  'P-107': each(['fixture'], newFixture('washer', 'dishwasher')),
  'P-108': once('P-108', SUPPLIED_TYPES, newSupplied),
};

export const FBC_P2_RULES: readonly CodeRule[] = Object.entries(FBC_P2_META).map(([id, meta]) => {
  const sections: Record<string, string> = {};
  if (meta.now !== null) sections[FBC8] = meta.now;
  if (meta.next !== null) sections[FBC9] = meta.next;
  return {
    id,
    code: CODE,
    type: meta.type,
    trigger: meta.trigger,
    sections,
    url: meta.url,
    ...(BODIES[id] as Body),
  };
});

export const slot = defineRuleSetSlot({
  ticket: 'EZD-628',
  code: 'Plumbing',
  part: '(2 of 3)',
  // Per edition, so a rule with no section in an edition (P-077 in the 9th, P-092 in the 8th) is left out of it.
  ruleSets: (editions: readonly CodeEdition[]): RuleSet[] =>
    editions.flatMap((edition) =>
      slotRuleSets(
        [edition],
        [...GEOMETRY_RULES, ...FBC_P2_RULES].filter((r) => r.sections[edition] !== undefined),
      ),
    ),
});
