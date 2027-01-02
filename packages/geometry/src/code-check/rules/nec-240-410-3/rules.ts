// EZD-636 (phase-06 EZD-636 "Catalog rules NE3-108 to NE3-153 ... 12 Automatic and 8 Needs data rules, each a check
// function registered for its code and edition with the test and numbers in the catalog's check text; 26 Reminder
// rules, each with the trigger that makes it appear"; 09c Code check engine, Code rules catalog; R26 R34;
// AC-EZD-636-1..4; vault/build/assumptions/EZD-630.md Settled rows for EZD-630 to EZD-639; vault/build/assumptions/
// EZD-636.md): NEC Art. 240-410 rules NE3-108 to NE3-153: switches, receptacles, cords and three raceways. Pure.
//
// Sections per edition come from the catalog's section_now (8th Edition with the 2020 NEC) and section_next (9th
// Edition with the 2023 NEC) columns, the link from its url column. The catalog itself is never imported at run time
// (CLAUDE.md rule 11): ./nec-240-410-3.test.ts compares this table with it. NE3-128 and NE3-147 are new in 2023, so
// they are registered for the 9th Edition only (EZD-630 row "Edition sentinels").
//
// Reminder triggers (EZD-630 row "Reminder triggers for NEC"; once = on the first New object in model order):
//   NE3-108 EMT, NE3-110 PVC conduit: each circuit whose Wiring method is that method.
//   NE3-111: each New cord-connected disposal or dishwasher (Cord-connected yes) and each New pendant light.
//   NE3-112: once, a New cord-and-plug appliance (range, cooktop, hood, refrigerator, dishwasher, disposal, washer,
//     dryer) or a New TV outlet.
//   NE3-113: each New cord-connected disposal or dishwasher.
//   NE3-114: once, a New 3-way switch.
//   NE3-115, 117, 120, 123, 124, 125 ("every switch") and NE3-128 (9th): once, a New switch.
//   NE3-126: once, a New switch on a circuit wired in EMT or MC cable (a metal raceway or cable means a metal box).
//   NE3-131: once, a New dimmer, or a New switch whose Control type is an occupancy or vacancy sensor.
//   NE3-135, 143, 150 ("every receptacle"): once, a New receptacle.
//   NE3-136: once, a New receptacle with Replacement yes.
//   NE3-147 (9th): once, a New disposal or dishwasher (its receptacle sits in the sink base).
// Not checked (registered, never run, listed in the closing line; ../../../../../../app/src/lib/code-check/
// not-checked/nec-240-410-3.ts): NE3-109 (Wiring method has no ENT choice), NE3-122 and NE3-149 (ganged devices are
// not modeled), NE3-130 (a switch leg runs to lights and fans only, never to a receptacle), NE3-134 and NE3-142
// (automatically controlled receptacles are not modeled), NE3-148 (built-in seating is not drawn).
import { deviceMountHeight } from '../../../electrical/device-place';
import { fixtureOutline } from '../../../fixtures/fixtures';
import type { ModelDocument, ModelObject, ObjectType, Point } from '../../../schema';
import type { CodeRule, RuleContext, RuleOutcome, RuleSet, RuleType } from '../../engine';
import {
  afciProtected,
  alongOutline,
  circuitOf,
  codeValue,
  deviceLocation,
  deviceRooms,
  outdoorsIn,
  devicePoint,
  distanceToEdge,
  gfciProtected,
  holdsTubOrShower,
  isBathroom,
  isDeviceOf,
  isFixtureOf,
  isKitchen,
  isLaundry,
  isNew,
  isReceptacle,
  isSwitch,
  live,
  nearest,
  numberOf,
  roomById,
  roomFixtures,
  sameId,
  sameLevel,
  strictlyInside,
  switchLeg,
  textOf,
  tol,
  tubShowerOutlines,
  yesNo,
  type Circuit,
  type Device,
  type Room,
  untypedIs15or20,
  DEDICATED_RECEPTACLE,
  FLOOR_RECEPTACLE,
  is240Receptacle,
  receptacleWithout,
} from './nec';

export const FBC8 = 'fbc8_nec2020';
export const FBC9 = 'fbc9_nec2023';

// ---------------------------------------------------------------------------------------------------------------
// The catalog's numbers (check text of each rule).

export const NEC_240_410_3_NUMBERS = {
  // NE3-121: center of the handle grip at most 6 ft 7 in. above the floor.
  switchMaxHeight: 79,
  // NE3-127: a motor load at most 80% of the switch rating.
  motorShare: 0.8,
  // NE3-140 (via 406.12, NE3-156's exception): over 66 in. above the floor is not held to tamper-resistant.
  trExemptAbove: 66,
  // NE3-153: the zone reaches 3 ft horizontally from the tub rim or shower threshold.
  tubZone: 36,
  // NE2-052 and NE2-054 (the GFCI locations NE3-138 reads): within 6 ft of a sink, tub or shower.
  gfciReach: 72,
  // NE3-133: aluminum branch wiring, year built about 1965 to 1973 (the needs column's hint).
  aluminumFrom: 1965,
  aluminumTo: 1973,
} as const;
const N = NEC_240_410_3_NUMBERS;

// A receptacle serves the countertop (NE2-050 at the 8th Edition, read by NE3-138) when its point lies within this
// of a countertop outline: on the backsplash wall over the counter (assumptions EZD-636).
export const COUNTERTOP_REACH_IN = 12;

// The names a cannot-check result gives: the inspector's own field labels (en.ts office.code_object.field.*,
// office.code_project.field.year_built, office.left_panel.field.room_type), so the two read alike.
export const NEC_240_410_3_NEED = {
  location_class: 'Location',
  switched_load_amps: 'Switched load',
  switch_rating: 'Switch rating',
  dimmer_type: 'Dimmer type',
  wire_material: 'Wire material',
  year_built: 'Year built',
  equipment_ground: 'Equipment ground',
  circuit: 'Circuit',
  listed_popup: 'Listed countertop pop-up assembly',
  listed_work_surface: 'Listed work-surface assembly',
  listed_bench_assembly: 'Listed bench or banquette assembly',
  receptacle_config: 'Single or duplex',
  receptacle_amps: 'Receptacle rating',
  room_type: 'Room type',
} as const;
type NeedKey = keyof typeof NEC_240_410_3_NEED;
const missing = (key: NeedKey): RuleOutcome => ({ status: 'missing', need: NEC_240_410_3_NEED[key] });
const pass: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });

// ---------------------------------------------------------------------------------------------------------------
// Receptacle values (EZD-630 rows "Values the Automatic rules read" and "Tamper-resistant and weather-resistant on a
// New receptacle"): Replacement not set reads as no; Tamper-resistant, Weather-resistant and In-use cover not set
// read as yes on a New receptacle (the device schedule marks them), so only a typed no fails.

const replaced = (d: Device) => isNew(d) && yesNo(d, 'replacement') === true;
const markedNo = (d: Device, key: 'tamper_resistant' | 'weather_resistant' | 'in_use_cover') => yesNo(d, key) === false;

const AMPS: Readonly<Record<string, number>> = { a15: 15, a20: 20, a30: 30, a50: 50 };
const receptacleAmps = (d: Device): number | null => {
  const v = textOf(codeValue(d, 'receptacle_amps'));
  return v === null ? null : (AMPS[v] ?? null);
};
// A 125 V 15 or 20 A receptacle: a duplex not typed above 20 A, or a 240 V one typed 15 or 20 A.
// EZD-2243: with no rating typed, nec.ts untypedIs15or20 (the duplex, the floor receptacle, a 125 V dedicated one on a
// circuit of 20 A or less).
const is15or20 = (d: Device, model: ModelDocument) => {
  const a = receptacleAmps(d);
  return a === null ? untypedIs15or20(model, d) : a <= 20;
};

const circuitYes = (c: Circuit | null, key: string): boolean | null => (c === null ? null : yesNo(c, key));

// ---------------------------------------------------------------------------------------------------------------
// GFCI locations (NE2-044 to NE2-056, read by NE3-138) and AFCI rooms (NE2-068, read by NE3-139).

const SINKS: ReadonlySet<string> = new Set(['sink', 'lavatory']);
const TUB_SHOWER: ReadonlySet<string> = new Set(['tub', 'shower_prefab']);

function outlinesOf(model: ModelDocument, self: ModelObject, pick: (o: ModelObject) => boolean) {
  return model.objects
    .filter((o) => live(o) && sameLevel(o, self) && pick(o))
    .map((o) => (o.type === 'tile_shower' ? [...o.data.geometry.footprint] : o.type === 'fixture' ? fixtureOutline(o.data) : []));
}

/** True when the receptacle is in a location 210.8 lists (as the EZD-630 and EZD-631 rows read it). */
export function inGfciLocation(model: ModelDocument, d: Device, edition: string): boolean {
  const rooms = deviceRooms(model, d);
  if (outdoorsIn(rooms)) return true; // NE2-047 outdoors (EZD-670: a Porch or lanai room too).
  const where = deviceLocation(model, d);
  if (where === 'damp' || where === 'wet') return true; // NE2-056.
  const p = devicePoint(model, d);
  // EZD-3013: a receptacle with no place is in none of the distance-based locations.
  if (p === null) return false;
  for (const r of rooms) {
    if (isBathroom(model, r) || isLaundry(model, r) || r.data.attributes.roomType === 'garage') return true;
    if (isKitchen(model, r)) {
      if (edition === FBC9) return true; // NE2-050 at 9th: every kitchen receptacle.
      const tops = model.objects.filter(
        (o): o is Extract<ModelObject, { type: 'countertop_piece' }> =>
          o.type === 'countertop_piece' && live(o) && sameLevel(o, d),
      );
      if (tops.some((t) => nearest(p, [t.data.geometry.outline]) <= COUNTERTOP_REACH_IN + tol)) return true;
    }
  }
  // NE2-052 and NE2-054: within 6 ft of a sink, or of a tub or shower, measured straight (walls are not counted, the
  // stricter reading).
  const near = outlinesOf(model, d, (o) => isFixtureOf(SINKS)(o) || isFixtureOf(TUB_SHOWER)(o) || o.type === 'tile_shower');
  return nearest(p, near) <= N.gfciReach + tol;
}

// EZD-670 (Q-0791): Sunroom and Foyer join NE2-068's rooms (as nec-100-230-2's list).
const AFCI_TYPES: ReadonlySet<string> = new Set(['kitchen', 'living', 'bedroom', 'closet', 'hallway', 'laundry', 'sunroom', 'foyer']);

/** NE2-068 rooms: true, false, or null when the room's type is not set (Other reads "Room type not set"). */
function inAfciRoom(model: ModelDocument, d: Device): boolean | null {
  const rooms = deviceRooms(model, d);
  if (rooms.length === 0) return false;
  let unknown = false;
  for (const r of rooms) {
    const t = r.data.attributes.roomType;
    if ((t !== null && AFCI_TYPES.has(t)) || isKitchen(model, r) || isLaundry(model, r)) return true;
    if (t === null || t === 'other') unknown = true;
  }
  return unknown ? null : false;
}

// ---------------------------------------------------------------------------------------------------------------
// Rule building.

const SECTIONS: Readonly<Record<string, readonly [string, string]>> = {
  'NE3-108': ['358.24, 358.26, 358.30', '358.24, 358.26, 358.30'],
  'NE3-109': ['362.10, 362.12, 362.30', '362.10, 362.12, 362.30'],
  'NE3-110': ['352.30', '352.30'],
  'NE3-111': ['400.10', '400.10'],
  'NE3-112': ['400.12', '400.12'],
  'NE3-113': ['400.14 (2020: 400.17)', '400.14 (2020: 400.17)'],
  'NE3-114': ['404.2(A)', '404.2(A)'],
  'NE3-115': ['404.2(B)', '404.2(B)'],
  'NE3-116': ['404.2(C)', '404.2(C)'],
  'NE3-117': ['404.3', '404.3'],
  'NE3-118': ['404.4(A),(B)', '404.4(A),(B)'],
  'NE3-119': ['404.4(C)', '404.4(C)'],
  'NE3-120': ['404.7', '404.7'],
  'NE3-121': ['404.8(A)', '404.8(A)'],
  'NE3-122': ['404.8(B)', '404.8(B)'],
  'NE3-123': ['404.9(A)', '404.9(A)'],
  'NE3-124': ['404.9(B)', '404.9(B)'],
  'NE3-125': ['404.10(B)', '404.10(B)'],
  'NE3-126': ['404.12', '404.12'],
  'NE3-127': ['404.14(A)-(C)', '404.14(A)-(C)'],
  'NE3-128': ['404.14(D)(3)', '404.14(D)(3)'],
  'NE3-129': ['404.14(E)', '404.14(E)'],
  'NE3-130': ['404.14(F)', '404.14(F)'],
  'NE3-131': ['404.22', '404.22'],
  'NE3-132': ['406.3(A)', '406.3(A)'],
  'NE3-133': ['406.3(C)', '406.3(C),(D)'],
  'NE3-134': ['406.3(E)', '406.3(F)'],
  'NE3-135': ['406.4(A)-(C)', '406.4(A)-(C)'],
  'NE3-136': ['406.4(D)(1)', '406.4(D)(1)'],
  'NE3-137': ['406.4(D)(2)', '406.4(D)(2)'],
  'NE3-138': ['406.4(D)(3)', '406.4(D)(3)'],
  'NE3-139': ['406.4(D)(4)', '406.4(D)(4)'],
  'NE3-140': ['406.4(D)(5)', '406.4(D)(5)'],
  'NE3-141': ['406.4(D)(6)', '406.4(D)(6)'],
  'NE3-142': ['406.4(D)(7)', '406.4(D)(7),(8)'],
  'NE3-143': ['406.5(A)-(D)', '406.5(A)-(D)'],
  'NE3-144': ['406.5(E)', '406.5(E)'],
  'NE3-145': ['406.5(F)', '406.5(F)'],
  'NE3-146': ['406.5(G)', '406.5(G)(1)'],
  'NE3-147': ['406.5(G)(2)', '406.5(G)(2)'],
  'NE3-148': ['406.5(H)', '406.5(H)'],
  'NE3-149': ['406.5(J)', '406.5(J)'],
  'NE3-150': ['406.6', '406.6'],
  'NE3-151': ['406.9(A)', '406.9(A)'],
  'NE3-152': ['406.9(B)(1)', '406.9(B)(1)'],
  'NE3-153': ['406.9(C)', '406.9(C)'],
};

const ECM_SWITCHES = 'https://ecmweb.com/national-electrical-code/code-basics/article/21265031/nec-requirements-for-switches';
const ECM_RECEPTACLES =
  'https://www.ecmweb.com/national-electrical-code/code-basics/article/55379610/nec-requirements-for-receptacles';
const NECA_2023 =
  'https://www.electricalassociation.com/common/Uploaded%20files/PowerPoints/2023%20NEC%20UPDATE%20PART%203%20PowerPoint.pdf';
const URLS: Readonly<Record<string, string>> = {
  'NE3-115': 'https://www.ecmweb.com/national-electrical-code/article/55125351/the-apprentices-guide-to-article-404',
  'NE3-128': 'https://discountpdh.com/wp-content/themes/discountpdh/pdf-course/summary-of-nec-code-changes-2023-chapter-3-and-4.pdf',
  'NE3-133': 'https://iaeimagazine.org/standards/significant-changes-to-the-2023-nec-by-cmp-18/',
  'NE3-140': NECA_2023,
  'NE3-150': NECA_2023,
};
const SWITCH_URL_IDS = ['114', '116', '117', '118', '119', '120', '121', '122', '123', '124', '125', '126', '127', '129', '131'];
const RECEPTACLE_URL_IDS = ['132', '134', '135', '136', '137', '138', '139', '141', '142', '143', '146', '147', '149', '151', '152', '153'];
const urlOf = (id: string): string | null => {
  if (URLS[id] !== undefined) return URLS[id]!;
  const n = id.slice(4);
  if (SWITCH_URL_IDS.includes(n)) return ECM_SWITCHES;
  if (RECEPTACLE_URL_IDS.includes(n)) return ECM_RECEPTACLES;
  return null;
};

type Spec = {
  id: string;
  type: RuleType;
  appliesTo: readonly ObjectType[];
  when?: CodeRule['when'];
  test?: CodeRule['test'];
  replaces?: CodeRule['replaces'];
};

function rule(s: Spec): CodeRule {
  const [now, next] = SECTIONS[s.id]!;
  const r: CodeRule = {
    id: s.id,
    code: 'NEC',
    type: s.type,
    trigger: 'new_work',
    sections: { [FBC8]: now, [FBC9]: next },
    url: urlOf(s.id),
    appliesTo: s.appliesTo,
  };
  if (s.when) r.when = s.when;
  if (s.test) r.test = s.test;
  if (s.replaces) r.replaces = s.replaces;
  return r;
}

// Per-model cache of the "first triggering object" of each once-per-project reminder.
const firsts = new WeakMap<ModelDocument, Map<string, string | null>>();
function firstOf(key: string, pred: (o: ModelObject, model: ModelDocument) => boolean) {
  return (o: ModelObject, ctx: RuleContext): boolean => {
    let byKey = firsts.get(ctx.model);
    if (byKey === undefined) {
      byKey = new Map();
      firsts.set(ctx.model, byKey);
    }
    if (!byKey.has(key)) byKey.set(key, ctx.model.objects.find((x) => pred(x, ctx.model))?.id ?? null);
    const id = byKey.get(key);
    return id !== null && id !== undefined && sameId(id, o.id);
  };
}

const DEVICE: readonly ObjectType[] = ['device'];

// A reminder once, on the first New object `pred` picks.
const once = (id: string, appliesTo: readonly ObjectType[], pred: (o: ModelObject, model: ModelDocument) => boolean) =>
  rule({ id, type: 'reminder', appliesTo, when: firstOf(id, (o, m) => isNew(o) && pred(o, m)) });

// A reminder on each object `pred` picks.
const each = (id: string, appliesTo: readonly ObjectType[], pred: (o: ModelObject, ctx: RuleContext) => boolean) =>
  rule({ id, type: 'reminder', appliesTo, when: pred });

// A rule whose object or trigger the model does not hold: registered, never run, listed as not checked.
const notChecked = (id: string, type: RuleType = 'reminder', test?: CodeRule['test']) =>
  rule(test ? { id, type, appliesTo: [], test } : { id, type, appliesTo: [] });

const wiredIn = (methods: readonly string[]) => (o: ModelObject) =>
  o.type === 'circuit' && methods.includes(textOf(codeValue(o, 'wiring_method')) ?? '');

const CORD_KINDS: ReadonlySet<string> = new Set(['disposal', 'dishwasher']);
const cordConnected = (o: ModelObject) => isFixtureOf(CORD_KINDS)(o) && yesNo(o, 'cord_connected') === true;
const isPendant = (o: ModelObject) =>
  isDeviceOf(new Set(['recessed_light']))(o) && textOf(codeValue(o, 'luminaire_type')) === 'pendant';
// EZD-667 (Q-0791; phase-58 EZD-667 "NE3-112 (EZD-636; microwave Reminder)"): and the microwave (its applies_to).
const PLUG_APPLIANCES: ReadonlySet<string> = new Set([
  'microwave',
  'range',
  'cooktop',
  'hood',
  'refrigerator',
  'dishwasher',
  'disposal',
  'washer',
  'dryer',
]);

const newSwitch = (o: ModelObject) => isSwitch(o);
const notDedicated = receptacleWithout(DEDICATED_RECEPTACLE);
const newReceptacle = (o: ModelObject) => isReceptacle(o);

// ---------------------------------------------------------------------------------------------------------------
// Tests.

// NE3-116 (Settled row 1): a New switch whose leg runs to a light or fan in one of these rooms gives the note.
const NEUTRAL_ROOM_TYPES: ReadonlySet<string> = new Set(['bath', 'hallway', 'kitchen', 'living', 'bedroom']);
function needsNeutral(o: ModelObject, ctx: RuleContext): boolean {
  if (!isSwitch(o) || !isNew(o)) return false;
  const leg = switchLeg(ctx.model, o);
  if (leg === null || leg.devices.length === 0) return false;
  const room = roomById(ctx.model, leg.zone.data.geometry.roomId);
  const t = room?.data.attributes.roomType ?? null;
  return t !== null && NEUTRAL_ROOM_TYPES.has(t);
}

// NE3-118: the switch is outdoors, in a room holding a tub or shower, or has a Location typed on it or its room.
function switchNearWet(o: ModelObject, ctx: RuleContext): boolean {
  if (!isSwitch(o) || !isNew(o)) return false;
  if (codeValue(o, 'location_class') !== undefined) return true;
  const rooms = deviceRooms(ctx.model, o);
  // EZD-670 (Q-0791): a Porch or lanai room is outdoors (and damp), as in no room.
  if (outdoorsIn(rooms)) return true;
  return rooms.some((r) => holdsTubOrShower(ctx.model, r) || codeValue(r, 'location_class') !== undefined);
}

// NE3-127: the leg's load against the switch rating; a fan on the leg is a motor load, held to 80%.
function switchRating(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const load = numberOf(codeValue(o, 'switched_load_amps'));
  if (load === null) return missing('switched_load_amps');
  const rating = numberOf(codeValue(o, 'switch_rating'));
  if (rating === null) return missing('switch_rating');
  const motor = switchLeg(ctx.model, o as Device)?.devices.some((d) => d.data.attributes.kind === 'ceiling_fan') ?? false;
  const limit = motor ? Math.round(rating * N.motorShare * 10000) / 10000 : rating;
  return load <= limit + 1e-9 ? pass : fail({ load, rating, limit, motor });
}

// NE3-129: a fan on the leg needs a dimmer listed for fans; lights need one listed for lights, and LED lamps one
// listed for LED (or universal).
const LIGHT_DIMMERS: ReadonlySet<string> = new Set(['led', 'incandescent', 'universal']);
function dimmerLoad(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const type = textOf(codeValue(o, 'dimmer_type'));
  if (type === null) return missing('dimmer_type');
  const legDevices = switchLeg(ctx.model, o as Device)?.devices ?? [];
  if (legDevices.some((d) => d.data.attributes.kind === 'ceiling_fan') && type !== 'fan') return fail({ dimmer_type: type, load: 'fan' });
  const lights = legDevices.filter((d) => d.data.attributes.kind === 'recessed_light');
  if (lights.length > 0 && !LIGHT_DIMMERS.has(type)) return fail({ dimmer_type: type, load: 'light' });
  if (type === 'incandescent' && lights.some((l) => textOf(codeValue(l, 'lamp_type')) === 'led'))
    return fail({ dimmer_type: type, load: 'led' });
  return pass;
}

// NE3-132: a single receptacle on an individual circuit is rated at least the circuit; on a 20 A multi-outlet circuit
// a 15 A or 20 A device.
function receptacleRating(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const c = circuitOf(ctx.model, d);
  if (c === null) return pass;
  const breaker = c.data.attributes.breaker;
  let single = false;
  if (c.data.attributes.dedicated) {
    const config = textOf(codeValue(d, 'receptacle_config'));
    if (config === null) return missing('receptacle_config');
    single = config === 'single';
  }
  const amps = receptacleAmps(d);
  if (single) {
    if (amps === null) return missing('receptacle_amps');
    return amps >= breaker ? pass : fail({ receptacle: amps, breaker });
  }
  // A duplex is a 15 or 20 A device by construction: on a 20 A multi-outlet circuit only a typed 30 or 50 A fails.
  if (breaker !== 20 || amps === null) return pass;
  return amps === 15 || amps === 20 ? pass : fail({ receptacle: amps, breaker });
}

// NE3-133: on existing branch wiring (an Existing circuit, or a Replacement), aluminum needs CO/ALR devices.
function onExistingWiring(o: ModelObject, ctx: RuleContext): boolean {
  if (!isReceptacle(o) || !isNew(o)) return false;
  const c = circuitOf(ctx.model, o);
  return replaced(o) || (c !== null && (c.data as { status?: unknown }).status === 'existing');
}
function aluminumWiring(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const c = circuitOf(ctx.model, o as Device);
  const material = c?.data.attributes.material ?? null;
  if (material === 'aluminum') return fail({ wire_material: 'aluminum' });
  if (material === 'copper') return pass;
  const year = numberOf(ctx.project.year_built);
  if (year === null) return missing('year_built');
  if (year >= N.aluminumFrom && year <= N.aluminumTo) return missing('wire_material');
  return pass;
}

// NE3-137: a Replacement where the circuit has no equipment ground passes only GFCI protected (options b and c).
function noGroundReplacement(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const c = circuitOf(ctx.model, d);
  if (c === null) return missing('circuit');
  const ground = yesNo(c, 'equipment_ground');
  if (ground === null) return missing('equipment_ground');
  if (ground || gfciProtected(ctx.model, d)) return pass;
  return fail({ equipment_ground: false, gfci: false });
}

// NE3-139: 120 V 15 and 20 A circuits (and 10 A at the 9th Edition).
function afciReplacement(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  // EZD-2243: a 120 V receptacle: the duplex, the floor receptacle and a dedicated one not on a 2-pole circuit.
  const kind = d.data.attributes.kind;
  const at120 =
    kind === 'receptacle_duplex' || kind === FLOOR_RECEPTACLE || (kind === DEDICATED_RECEPTACLE && !is240Receptacle(ctx.model, d));
  if (!at120) return pass;
  if (afciProtected(ctx.model, d)) return pass;
  const room = inAfciRoom(ctx.model, d);
  if (room === false) return pass;
  const c = circuitOf(ctx.model, d);
  if (c === null) return missing('circuit');
  const breakers = ctx.edition === FBC9 ? [10, 15, 20] : [15, 20];
  if (!breakers.includes(c.data.attributes.breaker)) return pass;
  if (room === null) return missing('room_type');
  return fail({ afci: false, breaker: c.data.attributes.breaker });
}

// NE3-140: tamper-resistant unless an exception applies: over 66 in. (406.12), a non-grounding replacement (the
// circuit has no equipment ground) or, at the 9th Edition, a CO/ALR replacement on aluminum.
function trReplacement(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  if (!is15or20(d, ctx.model) || !markedNo(d, 'tamper_resistant')) return pass;
  const h = deviceMountHeight(d);
  if (typeof h === 'number' && h > N.trExemptAbove + tol) return pass;
  const c = circuitOf(ctx.model, d);
  if (circuitYes(c, 'equipment_ground') === false) return pass;
  if (ctx.edition === FBC9 && c?.data.attributes.material === 'aluminum') return pass;
  return fail({ measure: 'tamper_resistant', tamper_resistant: false });
}

const dampOrWet = (o: ModelObject, ctx: RuleContext) => {
  const l = deviceLocation(ctx.model, o as Device);
  return l === 'damp' || l === 'wet';
};

const wrNo = (o: ModelObject): RuleOutcome =>
  markedNo(o as Device, 'weather_resistant') ? fail({ measure: 'weather_resistant', weather_resistant: false }) : pass;

// EZD-2243: NE3-144 to 146 are about receptacles in or on a countertop or work surface; a floor receptacle is in the
// floor (NE3-081), so it is left out even where its plan point falls inside a countertop outline (an island overhang).
const notFloor = receptacleWithout(FLOOR_RECEPTACLE);
// NE3-144 to 146 (Settled row 4): a receptacle in a countertop (its point strictly inside a countertop outline,
// overhangs included) or typed on one. Surface typed None opts a receptacle out.
function inCountertop(o: ModelObject, ctx: RuleContext): boolean {
  if (!notFloor(o) || !isNew(o)) return false;
  const surface = textOf(codeValue(o, 'surface_type'));
  if (surface === 'countertop') return true;
  if (surface === 'work_surface' || surface === 'none') return false;
  const p = devicePoint(ctx.model, o);
  if (p === null) return false;
  return ctx.model.objects.some(
    (t) => t.type === 'countertop_piece' && live(t) && sameLevel(t, o) && strictlyInside(p, t.data.geometry.outline),
  );
}
const onWorkSurface = (o: ModelObject) => notFloor(o) && isNew(o) && textOf(codeValue(o, 'surface_type')) === 'work_surface';

function listedFor(o: ModelObject, key: 'listed_popup' | 'listed_work_surface'): RuleOutcome {
  const v = yesNo(o, key);
  if (v === null) return missing(key);
  return v ? pass : fail({ [key]: false });
}

// NE3-146 (Settled row 4): face-up in a countertop or work surface passes only when listed for that use.
function faceUp(o: ModelObject, ctx: RuleContext): RuleOutcome {
  if (yesNo(o, 'listed_popup') === true) return pass;
  if (onWorkSurface(o) && yesNo(o, 'listed_work_surface') === true) return pass;
  return fail({ listed: false, surface: inCountertop(o, ctx) ? 'countertop' : 'work_surface' });
}

// NE3-153 (Settled row 2; EZD-630 row "Tub and shower zone"): within 36 in. of a tub, prefab shower or tile shower
// outline in the receptacle's room, the space over it included; the zone's 8 ft top is taken at the ceiling, so any
// receptacle in the room is under it. A bathroom whose walls all lie in the zone may have its receptacle on the wall
// farthest from the tubs and showers.
function tubZone(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const p = devicePoint(ctx.model, d);
  if (p === null) return pass;
  const rooms = deviceRooms(ctx.model, d);
  for (const room of rooms) {
    const inRoom = outlinesIn(ctx.model, room);
    if (inRoom.length === 0) continue;
    const distance = nearest(p, inRoom);
    if (distance > N.tubZone + tol) continue;
    if (smallBathFarWall(room, inRoom, p)) continue;
    return fail({ distance: Math.round(distance * 10000) / 10000, zone: N.tubZone });
  }
  return pass;
}

// The outlines of the tubs, prefab showers and tile showers whose center lies in the room.
function outlinesIn(model: ModelDocument, room: Room): Point[][] {
  return roomFixtures(model, room).flatMap((o) => {
    if (o.type === 'tile_shower') return [[...o.data.geometry.footprint]];
    if (isFixtureOf(TUB_SHOWER)(o)) return [fixtureOutline(o.data)];
    return [];
  });
}

function smallBathFarWall(room: Room, outlines: readonly (readonly Point[])[], p: Point) {
  const b = room.data.geometry.boundary;
  if (!alongOutline(b).every((q) => nearest(q, outlines) <= N.tubZone + tol)) return false;
  // Each wall's distance from the tubs and showers: the nearest of its points. The farthest wall has the largest.
  const walls = b.map((a, i) => [a, b[(i + 1) % b.length]!] as const);
  const away = walls.map((w) => Math.min(...alongOutline([w[0], w[1]]).map((q) => nearest(q, outlines))));
  const far = away.indexOf(Math.max(...away));
  const onWall = walls.map((w) => distanceToEdge(p, [w[0], w[1]]));
  return onWall.indexOf(Math.min(...onWall)) === far;
}

// ---------------------------------------------------------------------------------------------------------------
// The rules, in catalog order.

const RULES_ALL: readonly CodeRule[] = [
  each('NE3-108', ['circuit'], wiredIn(['emt'])),
  notChecked('NE3-109'),
  each('NE3-110', ['circuit'], wiredIn(['pvc_conduit'])),
  each('NE3-111', ['fixture', 'device'], (o) => isNew(o) && (cordConnected(o) || isPendant(o))),
  once('NE3-112', ['fixture', 'device'], (o) => isFixtureOf(PLUG_APPLIANCES)(o) || isDeviceOf(new Set(['tv']))(o)),
  each('NE3-113', ['fixture'], (o) => isNew(o) && cordConnected(o)),
  once('NE3-114', DEVICE, isDeviceOf(new Set(['switch_3way']))),
  once('NE3-115', DEVICE, newSwitch),
  rule({
    id: 'NE3-116',
    type: 'automatic',
    appliesTo: DEVICE,
    when: needsNeutral,
    // An information note with no failing case (Settled row 1): "Neutral required at this switch box".
    test: () => fail({ note: 'neutral_required' }),
  }),
  once('NE3-117', DEVICE, newSwitch),
  rule({
    id: 'NE3-118',
    type: 'needs_data',
    appliesTo: DEVICE,
    when: switchNearWet,
    test: (o, ctx) => {
      const where = deviceLocation(ctx.model, o as Device, true);
      if (where === null) return missing('location_class');
      return where === 'dry' ? pass : fail({ location: where });
    },
  }),
  rule({
    id: 'NE3-119',
    type: 'automatic',
    appliesTo: DEVICE,
    // Existing switches too: a New tub set at an Existing switch is the remodel case (the engine notes unaltered ones).
    when: isSwitch,
    test: (o, ctx) => {
      const p = devicePoint(ctx.model, o as Device);
      if (p === null) return pass;
      const inside = tubShowerOutlines(ctx.model, o).some((ol) => strictlyInside(p, ol));
      return inside ? fail({ location: 'tub_or_shower' }) : pass;
    },
  }),
  once('NE3-120', DEVICE, newSwitch),
  rule({
    id: 'NE3-121',
    type: 'automatic',
    appliesTo: DEVICE,
    when: (o) => isSwitch(o) && isNew(o),
    test: (o) => {
      const h = deviceMountHeight(o as Device);
      if (typeof h !== 'number') return pass;
      return h <= N.switchMaxHeight + tol ? pass : fail({ measure: 'height', measured: h, max: N.switchMaxHeight });
    },
  }),
  notChecked('NE3-122'),
  once('NE3-123', DEVICE, newSwitch),
  once('NE3-124', DEVICE, newSwitch),
  once('NE3-125', DEVICE, newSwitch),
  once('NE3-126', DEVICE, (o, m) => {
    if (!isSwitch(o)) return false;
    const c = circuitOf(m, o);
    return c !== null && wiredIn(['emt', 'mc_cable'])(c);
  }),
  rule({
    id: 'NE3-127',
    type: 'needs_data',
    appliesTo: DEVICE,
    when: (o, ctx) => isSwitch(o) && isNew(o) && (switchLeg(ctx.model, o)?.devices.length ?? 0) > 0,
    test: switchRating,
  }),
  once('NE3-128', DEVICE, newSwitch),
  rule({
    id: 'NE3-129',
    type: 'needs_data',
    appliesTo: DEVICE,
    when: (o) => isDeviceOf(new Set(['switch_dimmer']))(o) && isNew(o),
    test: dimmerLoad,
  }),
  notChecked('NE3-130'),
  once(
    'NE3-131',
    DEVICE,
    (o) =>
      isDeviceOf(new Set(['switch_dimmer']))(o) ||
      (isSwitch(o) && ['occupancy_sensor', 'vacancy_sensor'].includes(textOf(codeValue(o, 'control_type')) ?? '')),
  ),
  rule({
    id: 'NE3-132',
    type: 'automatic',
    appliesTo: DEVICE,
    when: (o) => isReceptacle(o) && isNew(o),
    test: receptacleRating,
  }),
  rule({ id: 'NE3-133', type: 'needs_data', appliesTo: DEVICE, when: onExistingWiring, test: aluminumWiring }),
  notChecked('NE3-134'),
  once('NE3-135', DEVICE, newReceptacle),
  once('NE3-136', DEVICE, (o) => isReceptacle(o) && replaced(o)),
  rule({
    id: 'NE3-137',
    type: 'needs_data',
    appliesTo: DEVICE,
    when: (o) => isReceptacle(o) && replaced(o),
    test: noGroundReplacement,
  }),
  rule({
    id: 'NE3-138',
    type: 'automatic',
    appliesTo: DEVICE,
    when: (o) => isReceptacle(o) && replaced(o),
    test: (o, ctx) =>
      !inGfciLocation(ctx.model, o as Device, ctx.edition) || gfciProtected(ctx.model, o as Device)
        ? pass
        : fail({ gfci: false }),
  }),
  rule({
    id: 'NE3-139',
    type: 'automatic',
    appliesTo: DEVICE,
    when: (o) => isReceptacle(o) && replaced(o),
    test: afciReplacement,
  }),
  rule({
    id: 'NE3-140',
    type: 'automatic',
    appliesTo: DEVICE,
    // EZD-2243: 406.12 leaves out a receptacle in the dedicated space of an appliance not easily moved (NE3-156's
    // exception), which a dedicated receptacle is; the rule does not read it.
    when: (o) => notDedicated(o) && replaced(o),
    test: trReplacement,
    // One result for one defect (EZD-630 grouping row): tamper-resistant NE3-140 before NE3-156.
    replaces: [{ ruleId: 'NE3-156', measure: 'tamper_resistant' }],
  }),
  rule({
    id: 'NE3-141',
    type: 'automatic',
    appliesTo: DEVICE,
    when: (o, ctx) => isReceptacle(o) && replaced(o) && dampOrWet(o, ctx),
    test: wrNo,
    // Weather-resistant NE3-141 before NE3-151.
    replaces: [{ ruleId: 'NE3-151', measure: 'weather_resistant' }],
  }),
  notChecked('NE3-142'),
  once('NE3-143', DEVICE, newReceptacle),
  rule({
    id: 'NE3-144',
    type: 'needs_data',
    appliesTo: DEVICE,
    when: inCountertop,
    test: (o) => listedFor(o, 'listed_popup'),
  }),
  rule({
    id: 'NE3-145',
    type: 'needs_data',
    appliesTo: DEVICE,
    when: onWorkSurface,
    test: (o) => listedFor(o, 'listed_work_surface'),
  }),
  rule({
    id: 'NE3-146',
    type: 'automatic',
    appliesTo: DEVICE,
    when: (o, ctx) => inCountertop(o, ctx) || onWorkSurface(o),
    test: faceUp,
  }),
  once('NE3-147', ['fixture'], isFixtureOf(CORD_KINDS)),
  notChecked('NE3-148', 'needs_data', (o) => {
    const v = yesNo(o, 'listed_bench_assembly');
    if (v === null) return missing('listed_bench_assembly');
    return v ? pass : fail({ listed_bench_assembly: false });
  }),
  notChecked('NE3-149'),
  once('NE3-150', DEVICE, newReceptacle),
  rule({
    id: 'NE3-151',
    type: 'automatic',
    appliesTo: DEVICE,
    when: (o, ctx) => isReceptacle(o) && isNew(o) && is15or20(o, ctx.model) && deviceLocation(ctx.model, o) === 'damp',
    test: wrNo,
  }),
  rule({
    id: 'NE3-152',
    type: 'automatic',
    appliesTo: DEVICE,
    when: (o, ctx) => isReceptacle(o) && isNew(o) && is15or20(o, ctx.model) && deviceLocation(ctx.model, o) === 'wet',
    test: (o) => {
      if (markedNo(o as Device, 'in_use_cover')) return fail({ measure: 'in_use_cover', in_use_cover: false });
      return wrNo(o);
    },
  }),
  rule({
    id: 'NE3-153',
    type: 'automatic',
    appliesTo: DEVICE,
    // Existing receptacles too: a New tub set beside an Existing receptacle is the remodel case.
    when: isReceptacle,
    test: tubZone,
  }),
];

/** New in the 2023 NEC: registered for the 9th Edition only. */
export const NINTH_EDITION_ONLY: ReadonlySet<string> = new Set(['NE3-128', 'NE3-147']);

/** Registered, never run: the model cannot draw their object or trigger (listed in the closing "not checked" line). */
export const NOT_CHECKED_IDS: readonly string[] = ['NE3-109', 'NE3-122', 'NE3-130', 'NE3-134', 'NE3-142', 'NE3-148', 'NE3-149'];

/** Every rule NE3-108 to NE3-153, as registered for the 9th Edition. */
export const NEC_240_410_3_RULES: readonly CodeRule[] = RULES_ALL;

/** The rules of one edition: the 8th leaves out the 2023-only ids. */
export const necRules240410Part3 = (edition: string): readonly CodeRule[] =>
  edition === FBC9 ? RULES_ALL : RULES_ALL.filter((r) => !NINTH_EDITION_ONLY.has(r.id));

/** The NEC rule set NE3-108 to NE3-153 for each edition given. */
export function necRuleSets240410Part3(editions: readonly string[]): RuleSet[] {
  return editions.map((edition) => ({ code: 'NEC', edition, rules: necRules240410Part3(edition) }));
}
