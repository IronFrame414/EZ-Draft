// EZD-706 (S13 Data shown "symbol key ("SYMBOLS USED ON THIS SHEET")"; S13 Validation "Key: only symbols and
// abbreviations actually used; updates when objects are added or removed; placement per set"; S15h Tab: Symbols +
// abbreviations "Full symbol and abbreviation library ... Read-only system set"; AC-EZD-706-1; vault/build/assumptions.md
// EZD-706): the system symbol and abbreviation library, and the symbols a set of model objects uses, in library
// order. Labels are sheet text, English only (S13 Decision 7), so they are not catalog messages. No DOM.
// The kind lists come from their own files, not the schema index, so a page that shows only the library (Settings,
// Libraries) leaves the object schema registry out (CLAUDE.md rule 11).
import type { LevelObject, ModelObject } from '../schema';
import { OBJECT_STATUSES } from '../schema/common';
import { ACCESS_KINDS, DEVICE_KINDS, HVAC_KINDS } from '../schema/existing-details';
import { FIXTURE_KINDS } from '../schema/fixture';
import { VALVE_KINDS, type ValveKind } from '../schema/valve';
import {
  UTILITY_240_TAG,
  UTILITY_LETTERS,
  utilitySymbolId,
  type UtilitySymbolId,
} from '../fixtures/utility-symbol';
import type { UtilityPointObject } from '../fixtures/fixtures';
import { FIXTURE_LETTERS } from '../fixtures/fixture-symbol';
// EZD-2244: a type only, so the Libraries page still leaves the symbol library's drawing code (and its fonts) out.
import type { SymbolId } from './symbols';

// As schema/index.ts hasLevel: every type but these sits on a floor (EZD-801: a detail names no floor). A copy, not
// an import, so this file keeps the object schema registry out of the Libraries page (see the header).
const onLevel = (o: ModelObject): o is LevelObject =>
  o.type !== 'floor' && o.type !== 'sheet_set' && o.type !== 'design_option' && o.type !== 'detail';

// How a key row draws its mark (the sheet draws it in a small swatch beside the label).
export type SymbolGlyph =
  | { kind: 'wall'; status: (typeof OBJECT_STATUSES)[number] }
  | { kind: 'door' }
  | { kind: 'window' }
  | { kind: 'outline' }
  | { kind: 'register'; diagonals: 1 | 2 }
  | { kind: 'hatch' }
  | { kind: 'circle'; text: string | null }
  | { kind: 'duplex' }
  | { kind: 'fan' }
  | { kind: 'triplex'; tag: string }
  | { kind: 'keynote' }
  | { kind: 'delta' }
  // EZD-2244 (spec readiness audit 2027-01-02 R5; AC-EZD-2244-1): the symbol library's own plan mark, drawn into the
  // swatch by drawing/symbol-swatch.ts from planSymbol, the function the plan and sheets draw it with.
  | { kind: 'symbol'; id: SymbolId }
  // EZD-2244 (AC-EZD-2244-1): a device kind the library does not draw, its own plan mark (drawing/device-marks.ts
  // deviceMark, the function the plan draws it with).
  | { kind: 'device'; device: (typeof DEVICE_KINDS)[number] };

export type SymbolGroup =
  | 'walls'
  | 'doors'
  | 'windows'
  | 'plumbing'
  | 'electrical'
  | 'low_voltage'
  | 'hvac'
  | 'ceiling'
  | 'markers';

export type SystemSymbol = { id: string; group: SymbolGroup; label: string; glyph: SymbolGlyph };

const WALL_LABEL = {
  existing: 'Existing wall to remain',
  demo: 'Existing wall to be removed',
  new: 'New wall',
} as const;

const FIXTURE_LABEL: Record<(typeof FIXTURE_KINDS)[number], string> = {
  toilet: 'Toilet',
  lavatory: 'Lavatory',
  tub: 'Tub',
  shower_prefab: 'Shower, prefab',
  sink: 'Sink',
  cooktop: 'Cooktop',
  range: 'Range',
  hood: 'Hood',
  refrigerator: 'Refrigerator',
  dishwasher: 'Dishwasher',
  disposal: 'Disposal',
  washer: 'Washer',
  dryer: 'Dryer',
  water_heater: 'Water heater',
  shower_head: 'Shower head',
  shower_handle: 'Shower handle',
  // EZD-644 (Q-0789; phase-57 EZD-661 "Floor drain").
  floor_drain: 'Floor drain',
  // EZD-665 (assumptions EZD-666 wording row).
  microwave: 'Microwave',
  wall_oven: 'Wall oven',
};

// EZD-2044 (Q-0921): the shower head and handle draw a lettered circle, as the plan does; the other fixtures their
// outline.
// EZD-662: the Fixtures panel's words for each valve kind (Settled "Layer and wording").
const VALVE_LABEL: Record<ValveKind, string> = {
  rpz: 'Backflow preventer, RPZ',
  double_check: 'Backflow preventer, double check',
  pvb: 'Backflow preventer, pressure vacuum breaker',
  avb: 'Backflow preventer, atmospheric vacuum breaker',
  mixing: 'Mixing valve',
  gas_regulator: 'Gas pressure regulator',
  backwater: 'Backwater valve',
  aav: 'Air admittance valve',
};

const fixtureGlyph = (k: (typeof FIXTURE_KINDS)[number]): SymbolGlyph =>
  k === 'shower_head' || k === 'shower_handle'
    ? { kind: 'circle', text: FIXTURE_LETTERS[k]! }
    : { kind: 'outline' };

// The letters inside a device's circle are the plan's (app/src/lazy/room-fields/details-drawing.ts DETECTOR_TEXT;
// a test keeps the two the same).
export const DEVICE_KEY_TEXT = {
  smoke_detector: 'SD',
  co_detector: 'CO',
  smoke_co_detector: 'S/CO',
  speaker: 'SPK',
  camera: 'CAM',
  wifi_ap: 'WAP',
  receptacle_240v: '240',
  switch_single: 'S',
  switch_3way: 'S3',
  switch_dimmer: 'SDM',
  data: 'D',
  tv: 'TV',
  doorbell: 'DB',
} as const;

const DEVICE_LABEL: Record<(typeof DEVICE_KINDS)[number], string> = {
  smoke_detector: 'Smoke detector',
  co_detector: 'CO detector',
  smoke_co_detector: 'Smoke/CO detector',
  recessed_light: 'Recessed light',
  ceiling_fan: 'Ceiling fan',
  speaker: 'Speaker',
  camera: 'Camera',
  wifi_ap: 'Wi-Fi access point',
  receptacle_duplex: 'Duplex receptacle',
  receptacle_240v: '240V receptacle',
  switch_single: 'Switch',
  switch_3way: '3-way switch',
  switch_dimmer: 'Dimmer switch',
  data: 'Data outlet',
  tv: 'TV outlet',
  doorbell: 'Doorbell',
  // EZD-665 (assumptions EZD-668 and EZD-671 wording rows).
  ev_charger: 'EV charger',
  disconnect: 'Disconnect',
  // EZD-3009 (assumptions EZD-3009 wording rows).
  receptacle_gfci: 'GFCI receptacle',
  receptacle_dedicated: 'Dedicated receptacle',
  receptacle_floor: 'Floor receptacle',
  wall_sconce: 'Wall sconce',
  pendant: 'Pendant',
  ice_maker_box: 'Ice maker box',
};

const DEVICE_GROUP: Record<(typeof DEVICE_KINDS)[number], SymbolGroup> = {
  smoke_detector: 'ceiling',
  co_detector: 'ceiling',
  smoke_co_detector: 'ceiling',
  recessed_light: 'ceiling',
  ceiling_fan: 'ceiling',
  speaker: 'low_voltage',
  camera: 'low_voltage',
  wifi_ap: 'low_voltage',
  receptacle_duplex: 'electrical',
  receptacle_240v: 'electrical',
  switch_single: 'electrical',
  switch_3way: 'electrical',
  switch_dimmer: 'electrical',
  data: 'low_voltage',
  tv: 'low_voltage',
  doorbell: 'low_voltage',
  ev_charger: 'electrical',
  disconnect: 'electrical',
  // EZD-3009: lights with the ceiling lights, the ice maker box with plumbing (its discipline, electrical/device-kinds).
  receptacle_gfci: 'electrical',
  receptacle_dedicated: 'electrical',
  receptacle_floor: 'electrical',
  wall_sconce: 'ceiling',
  pendant: 'ceiling',
  ice_maker_box: 'plumbing',
};

// EZD-2043 (Q-0920; AC-EZD-2043-3): one row per utility point symbol, drawn as the plan draws it
// (fixtures/utility-symbol.ts). Labels are wording for Josh (vault/build/assumptions/EZD-2043.md).
const UTILITY_SYMBOLS: readonly { id: UtilitySymbolId; label: string; glyph: SymbolGlyph }[] = [
  { id: 'electric_120', label: 'Electric 120V utility point', glyph: { kind: 'duplex' } },
  {
    id: 'electric_240',
    label: 'Electric 240V utility point',
    glyph: { kind: 'triplex', tag: UTILITY_240_TAG },
  },
  { id: 'gas', label: 'Gas utility point', glyph: { kind: 'circle', text: UTILITY_LETTERS.gas } },
  {
    id: 'water',
    label: 'Water utility point',
    glyph: { kind: 'circle', text: UTILITY_LETTERS.water },
  },
  {
    id: 'drain',
    label: 'Drain utility point',
    glyph: { kind: 'circle', text: UTILITY_LETTERS.drain },
  },
];

const HVAC_LABEL: Record<(typeof HVAC_KINDS)[number], string> = {
  supply: 'Supply register',
  return: 'Return register',
  air_handler: 'Air handler',
  condenser: 'Condenser',
  // EZD-512 (vault/build/assumptions/EZD-512.md "Exhaust fan").
  exhaust_fan: 'Exhaust fan',
  // EZD-644 (Q-0789; phase-57 EZD-655 names).
  gas_furnace: 'Gas furnace',
  oil_furnace: 'Oil furnace',
  boiler: 'Boiler',
  gas_wall_furnace: 'Gas wall furnace',
  oil_wall_furnace: 'Oil wall furnace',
  unvented_gas_heater: 'Unvented gas heater',
  gas_unit_heater: 'Gas unit heater',
  infrared_heater: 'Infrared heater',
  solid_fuel_stove: 'Wood or pellet stove',
  fireplace_stove: 'Fireplace stove',
  sauna_heater: 'Sauna heater',
  generator: 'Standby generator',
};

const ACCESS_LABEL: Record<(typeof ACCESS_KINDS)[number], string> = {
  attic_hatch: 'Attic access',
  access_panel: 'Access panel',
};

// EZD-2244 (spec readiness audit 2027-01-02 R5; AC-EZD-2244-1): the library symbol each device kind draws on the plan
// and the sheets (moved here from app/src/editor/ceiling/detail-marks.ts, which draws with it), so the key draws the
// same one. The kinds not listed draw their own marks: the detectors and low-voltage devices a lettered circle
// (DEVICE_KEY_TEXT), the EV charger its box, the disconnect its box with one diagonal (drawing/device-marks.ts).
export const DEVICE_PLAN_SYMBOL = {
  receptacle_duplex: 'receptacle',
  receptacle_gfci: 'receptacle_gfci',
  receptacle_dedicated: 'receptacle_dedicated',
  receptacle_240v: 'receptacle_240v',
  receptacle_floor: 'receptacle_floor',
  switch_single: 'switch',
  switch_3way: 'switch_3way',
  switch_dimmer: 'switch_dimmer',
  wall_sconce: 'wall_sconce',
  recessed_light: 'recessed_light',
  pendant: 'pendant',
  ceiling_fan: 'ceiling_fan',
  ice_maker_box: 'ice_maker_box',
} as const satisfies Partial<Record<(typeof DEVICE_KINDS)[number], SymbolId>>;
export type LibraryDeviceKind = keyof typeof DEVICE_PLAN_SYMBOL;
export const hasDevicePlanSymbol = (k: string): k is LibraryDeviceKind => Object.hasOwn(DEVICE_PLAN_SYMBOL, k);

// EZD-2244: the plumbing fixtures P-1 draws with a library symbol (the seed's sub-category, EZD-3079; moved here from
// app/src/lazy/plumbing-sheet/index.ts, which draws with it), so P-1's key draws the same one. Elsewhere a fixture
// draws its outline.
export const P1_FIXTURE_SYMBOLS = {
  sink: 'sink',
  toilet: 'toilet',
  tub: 'tub',
  shower_prefab: 'shower',
} as const satisfies Partial<Record<(typeof FIXTURE_KINDS)[number], SymbolId>>;

// EZD-2244 (AC-EZD-2244-2): the two symbols a catalog item or an appliance space draws for what it created, E-1's
// dedicated-circuit symbol and P-1's supply-and-drain tag (also each water and drain point's on P-1). Their labels are
// the library's names (drawing/symbols.ts SYMBOL_NAMES; a test keeps them the same).
export const DEDICATED_CIRCUIT_KEY_ID = 'symbol.dedicated_circuit';
export const SUPPLY_DRAIN_KEY_ID = 'symbol.supply_drain_tag';

function deviceGlyph(kind: (typeof DEVICE_KINDS)[number]): SymbolGlyph {
  if (hasDevicePlanSymbol(kind)) return { kind: 'symbol', id: DEVICE_PLAN_SYMBOL[kind] };
  // EZD-2244: the others (the lettered devices, the EV charger's box with EV, the disconnect's box with DS) their own
  // plan mark (drawing/device-marks.ts).
  return { kind: 'device', device: kind };
}

const hvacGlyph = (kind: (typeof HVAC_KINDS)[number]): SymbolGlyph =>
  kind === 'supply'
    ? { kind: 'register', diagonals: 2 }
    : kind === 'return'
      ? { kind: 'register', diagonals: 1 }
      : { kind: 'outline' };

// The read-only system set, in the order a key lists it.
export const SYSTEM_SYMBOLS: readonly SystemSymbol[] = [
  ...OBJECT_STATUSES.map((status): SystemSymbol => ({
    id: `wall.${status}`,
    group: 'walls',
    label: WALL_LABEL[status],
    glyph: { kind: 'wall', status },
  })),
  { id: 'opening.door', group: 'doors', label: 'Door', glyph: { kind: 'door' } },
  // EZD-650 (vault/build/assumptions/EZD-650.md Settled wording "Opening kind Garage door"; numbered and scheduled
  // with the doors): an outline, as the other phase 57 objects.
  { id: 'opening.garage_door', group: 'doors', label: 'Garage door', glyph: { kind: 'outline' } },
  { id: 'opening.window', group: 'windows', label: 'Window', glyph: { kind: 'window' } },
  ...FIXTURE_KINDS.map((k): SystemSymbol => ({
    id: `fixture.${k}`,
    group: 'plumbing',
    label: FIXTURE_LABEL[k],
    glyph: fixtureGlyph(k),
  })),
  { id: 'tile_shower', group: 'plumbing', label: 'Tile shower', glyph: { kind: 'outline' } },
  // EZD-659 (vault/build/assumptions/EZD-659.md Settled wording): a pool and a spa or hot tub.
  { id: 'pool.pool', group: 'plumbing', label: 'Pool', glyph: { kind: 'outline' } },
  { id: 'pool.spa', group: 'plumbing', label: 'Spa or hot tub', glyph: { kind: 'outline' } },
  // EZD-662 (vault/build/assumptions/EZD-662.md Settled "Layer and wording"): each valve kind, its panel words.
  ...VALVE_KINDS.map((k): SystemSymbol => ({
    id: `valve.${k}`,
    group: 'plumbing',
    label: VALVE_LABEL[k],
    glyph: { kind: 'outline' },
  })),
  // EZD-645 (vault/build/assumptions/EZD-645.md Settled wording "item Stair"; with the walls, as Q-0775 rows it).
  { id: 'stair', group: 'walls', label: 'Stair', glyph: { kind: 'outline' } },
  // EZD-647 (vault/build/assumptions/EZD-647.md Settled wording "Items Guard, Ramp, Loft"; with the stair).
  { id: 'guard', group: 'walls', label: 'Guard', glyph: { kind: 'outline' } },
  { id: 'ramp', group: 'walls', label: 'Ramp', glyph: { kind: 'outline' } },
  { id: 'loft', group: 'walls', label: 'Loft', glyph: { kind: 'outline' } },
  // EZD-653 (vault/build/assumptions/EZD-653.md Settled wording; with the heating, vault/build/assumptions/EZD-653.md
  // Open "Symbol key group"): a fireplace by its construction.
  { id: 'fireplace.masonry', group: 'hvac', label: 'Masonry fireplace', glyph: { kind: 'outline' } },
  { id: 'fireplace.factory_built', group: 'hvac', label: 'Factory-built fireplace', glyph: { kind: 'outline' } },
  { id: 'fireplace.masonry_heater', group: 'hvac', label: 'Masonry heater', glyph: { kind: 'outline' } },
  ...UTILITY_SYMBOLS.map((u): SystemSymbol => ({
    id: `utility_point.${u.id}`,
    group: 'plumbing',
    label: u.label,
    glyph: u.glyph,
  })),
  // EZD-2244 (AC-EZD-2244-2): the tag P-1 draws for water and drain points and an appliance's created supply and drain.
  {
    id: SUPPLY_DRAIN_KEY_ID,
    group: 'plumbing',
    label: 'Supply and drain',
    glyph: { kind: 'symbol', id: 'supply_drain_tag' },
  },
  {
    id: 'blocking',
    group: 'walls',
    label: 'Grab-bar blocking',
    glyph: { kind: 'register', diagonals: 2 },
  },
  { id: 'panel', group: 'electrical', label: 'Electrical panel', glyph: { kind: 'hatch' } },
  // EZD-2244 (AC-EZD-2244-2): what an appliance's created circuit draws on E-1.
  {
    id: DEDICATED_CIRCUIT_KEY_ID,
    group: 'electrical',
    label: 'Dedicated circuit',
    glyph: { kind: 'symbol', id: 'dedicated_circuit' },
  },
  ...DEVICE_KINDS.filter((k) => DEVICE_GROUP[k] !== 'ceiling').map((k): SystemSymbol => ({
    id: `device.${k}`,
    group: DEVICE_GROUP[k],
    label: DEVICE_LABEL[k],
    glyph: deviceGlyph(k),
  })),
  ...HVAC_KINDS.map((k): SystemSymbol => ({
    id: `hvac.${k}`,
    group: 'hvac',
    label: HVAC_LABEL[k],
    glyph: hvacGlyph(k),
  })),
  ...DEVICE_KINDS.filter((k) => DEVICE_GROUP[k] === 'ceiling').map((k): SystemSymbol => ({
    id: `device.${k}`,
    group: 'ceiling',
    label: DEVICE_LABEL[k],
    glyph: deviceGlyph(k),
  })),
  ...ACCESS_KINDS.map((k): SystemSymbol => ({
    id: `access.${k}`,
    group: 'ceiling',
    label: ACCESS_LABEL[k],
    glyph: { kind: 'register', diagonals: 2 },
  })),
  // EZD-649 (vault/build/assumptions/EZD-649.md Settled wording "Skylight, Tubular skylight"; with the attic hatch, as
  // it is placed): a box with both diagonals, as the access panel's.
  { id: 'skylight.skylight', group: 'ceiling', label: 'Skylight', glyph: { kind: 'register', diagonals: 2 } },
  { id: 'skylight.tubular', group: 'ceiling', label: 'Tubular skylight', glyph: { kind: 'register', diagonals: 2 } },
  { id: 'soffit', group: 'ceiling', label: 'Soffit', glyph: { kind: 'outline' } },
  { id: 'chase', group: 'ceiling', label: 'Chase', glyph: { kind: 'outline' } },
  { id: 'beam', group: 'ceiling', label: 'Beam', glyph: { kind: 'outline' } },
  { id: 'keynote', group: 'markers', label: 'Keynote', glyph: { kind: 'keynote' } },
  { id: 'revision', group: 'markers', label: 'Revision cloud + delta', glyph: { kind: 'delta' } },
];

const BY_ID: ReadonlyMap<string, SystemSymbol> = new Map(SYSTEM_SYMBOLS.map((s) => [s.id, s]));
const ORDER: ReadonlyMap<string, number> = new Map(SYSTEM_SYMBOLS.map((s, i) => [s.id, i]));

// The system abbreviations: the ones EZ Draft prints on sheets (vault/build/assumptions.md EZD-706). A company adds
// its own on the S15h tab.
export const SYSTEM_ABBREVIATIONS: readonly { name: string; meaning: string }[] = [
  { name: 'AFF', meaning: 'Above finished floor' },
  { name: 'CLR', meaning: 'Clear' },
  { name: 'EQ', meaning: 'Equal' },
  { name: 'EXIST', meaning: 'Existing' },
  { name: 'NEW', meaning: 'New' },
  { name: 'NTS', meaning: 'Not to scale' },
  { name: 'TYP', meaning: 'Typical' },
  { name: 'UNO', meaning: 'Unless noted otherwise' },
];

// The system symbol an object draws with, or null for a type the key does not list.
export function symbolIdOf(o: ModelObject): string | null {
  switch (o.type) {
    case 'wall':
      return `wall.${o.data.status}`;
    case 'opening':
      return `opening.${o.data.attributes.kind}`;
    case 'fixture':
      return `fixture.${o.data.attributes.kind}`;
    case 'device':
      return `device.${o.data.attributes.kind}`;
    case 'hvac':
      return `hvac.${o.data.attributes.kind}`;
    case 'access':
      return `access.${o.data.attributes.kind}`;
    case 'skylight': // EZD-649
      return `skylight.${o.data.attributes.kind}`;
    case 'utility_point':
      return `utility_point.${utilitySymbolId(o as UtilityPointObject)}`;
    case 'pool':
      return `pool.${o.data.attributes.kind}`;
    case 'valve': // EZD-662
      return `valve.${o.data.attributes.kind}`;
    case 'stair':
    case 'guard': // EZD-647
    case 'ramp':
    case 'loft':
      return o.type;
    case 'fireplace':
      return `fireplace.${o.data.attributes.construction}`;
    case 'tile_shower':
    case 'blocking':
    case 'panel':
    case 'soffit':
    case 'chase':
    case 'beam':
      return o.type;
    default:
      return null;
  }
}

// The symbols the objects use, once each, in library order. With `level`, only the objects on that floor (ids
// compared without case, as the floors are).
export function usedSymbols(
  objects: readonly ModelObject[],
  level?: string | null,
): SystemSymbol[] {
  const used = new Set<string>();
  const want = level == null ? null : level.toLowerCase();
  for (const o of objects) {
    if (want !== null && (!onLevel(o) || o.data.level.toLowerCase() !== want)) continue;
    const id = symbolIdOf(o);
    if (id !== null && BY_ID.has(id)) used.add(id);
  }
  return [...used].sort((a, b) => ORDER.get(a)! - ORDER.get(b)!).map((id) => BY_ID.get(id)!);
}
