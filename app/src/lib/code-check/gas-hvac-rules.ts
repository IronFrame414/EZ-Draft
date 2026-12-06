// EZD-656 (Q-0789; phase-57 EZD-656; AC-EZD-656-1 to -4; vault/build/assumptions/EZD-656.md): the fuel gas rules on
// the gas-burning hvac kinds of EZD-644 and EZD-655 (gas furnace, gas wall furnace, unvented gas heater, gas unit
// heater, and a boiler or infrared heater whose fuel is gas). Their values are the hvac's own attributes, entered in
// its inspector (FuelAppliancePanel: Input (Btu/h), Condensing, Outdoor, Direct-vent, Vent terminal). This file holds what the rules read and the bodies of the rules switched on here; the
// rule set slot (rule-sets/fbc-fuel-gas.ts) registers them and widens its existing rules with the predicates below.
// Expected numbers come from each rule's catalog check text (vault/spec/code-rules.json).
import type { ModelObject, Point, RuleContext } from '@ezdraft/geometry';
import {
  PASS,
  fail,
  ix,
  missing,
  missingAt,
  sameId,
  type Outcome,
  type RuleBody,
} from './fbc-residential-ch3-rules';
import { roomCeiling } from './fbc-residential-ch3b-rules';
import {
  codeText,
  floorAreaSqFt,
  isDemo,
  isNew,
  kindOf,
  roomTypeOf,
  type ModelIndex,
  type RoomObject,
} from './model-index';

type Hvac = Extract<ModelObject, { type: 'hvac' }>;
type Opening = Extract<ModelObject, { type: 'opening' }>;
type Wall = Extract<ModelObject, { type: 'wall' }>;

// The values the rules name when they cannot check: the hvac inspector's own words (en catalog
// office.inspector.fuel.*, and office.code_object.field.direct_vent, which its Direct-vent uses), and the room's ceiling height (as R3-052 names it).
export const GAS_HVAC_NEED = {
  input: 'Input (Btu/h)',
  ventTerminal: 'Vent terminal',
  directVent: 'Direct-vent',
  ceilingHeight: 'Ceiling height',
} as const;
const NEED = GAS_HVAC_NEED;

// Numbers from the catalog's check text.
export const GAS_HVAC_NUMBERS = {
  unventedBtuhPerCuFt: 20, // G-087: total input not over 20 Btu/h per cu ft of room volume
  bathMaxBtuh: 6000, // G-007: not over 6,000 Btu/h in a bathroom ...
  bedroomMaxBtuh: 10000, // ... not over 10,000 Btu/h in a bedroom; one heater only
  oneHeater: 1,
  // G-067: direct-vent terminal to an openable window or door: 6 in. for input up to 10,000 Btu/h, 9 in. up to 50,000,
  // 12 in. up to 150,000; larger per the manufacturer.
  ventSteps: [
    { upTo: 10000, in: 6 },
    { upTo: 50000, in: 9 },
    { upTo: 150000, in: 12 },
  ],
} as const;
const NUM = GAS_HVAC_NUMBERS;

const tol = 1e-9;
const r2 = (n: number) => Math.round(n * 100) / 100;
const lower = (id: string) => id.toLowerCase();
const live = (o: ModelObject) => !isDemo(o);

// ---------------------------------------------------------------------------------------------------------------
// What the rules read.

const GAS_FUELS: readonly string[] = ['natural_gas', 'lp'];
// The kinds that only burn gas (EZD-644 HVAC_KIND_FUELS); a boiler and an infrared heater take any fuel, so they are
// gas when their Fuel is natural gas or LP, or, with no Fuel set, when a gas utility point serves them (the EZD-616
// "Gas-fired appliance" reading). The sauna heater is G-082's (EZD-651) and the generator EZD-658's.
const GAS_ONLY = ['gas_furnace', 'gas_wall_furnace', 'unvented_gas_heater', 'gas_unit_heater'];
const ANY_FUEL = ['boiler', 'infrared_heater'];

const isHvac = (o: ModelObject): o is Hvac => o.type === 'hvac';
const attrs = (o: Hvac) => o.data.attributes;
const gasPointServes = (o: ModelObject, index: ModelIndex) =>
  index.model.objects.some(
    (p) =>
      p.type === 'utility_point' &&
      live(p) &&
      p.data.attributes.kind === 'gas' &&
      p.data.attributes.servesObjectId !== null &&
      lower(p.data.attributes.servesObjectId) === lower(o.id),
  );

/** A live gas-burning hvac (any of the kinds above). */
export const isGasHvac = (o: ModelObject, index: ModelIndex): o is Hvac => {
  if (!isHvac(o) || !live(o)) return false;
  const kind = kindOf(o) ?? '';
  if (GAS_ONLY.includes(kind)) return true;
  if (!ANY_FUEL.includes(kind)) return false;
  const fuel = attrs(o).fuel ?? null;
  return fuel === null ? gasPointServes(o, index) : GAS_FUELS.includes(fuel);
};
export const newGasHvac = (o: ModelObject, index: ModelIndex): o is Hvac => isGasHvac(o, index) && isNew(o);
const ofKind =
  (...kinds: string[]) =>
  (o: ModelObject, index: ModelIndex) =>
    newGasHvac(o, index) && kinds.includes(kindOf(o) ?? '');

export const isUnventedHeater = (o: ModelObject): o is Hvac => isHvac(o) && live(o) && kindOf(o) === 'unvented_gas_heater';
/** A New gas hvac that has a vent (every gas kind but the unvented heater). */
export const newVentedGasHvac = (o: ModelObject, index: ModelIndex) => newGasHvac(o, index) && !isUnventedHeater(o);
export const newGasFurnace = ofKind('gas_furnace');

/** Its input (Btu/h), or undefined when not given. */
export const hvacInput = (o: Hvac): number | undefined => {
  const v = attrs(o).inputBtuh;
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
};
/** Direct-vent, or undefined when not set. */
export const hvacDirectVent = (o: Hvac): boolean | undefined => {
  const v = attrs(o).directVent;
  return typeof v === 'boolean' ? v : undefined;
};
/** Takes its combustion air from the room it stands in: not direct-vent and not set outdoor (G-013). */
export const hvacIndoorAir = (o: Hvac): boolean => hvacDirectVent(o) !== true && attrs(o).outdoor !== true;

const roomsOf = (o: ModelObject, index: ModelIndex): RoomObject[] => index.roomsOf(o).filter(live);
const altered = (o: ModelObject, index: ModelIndex) => roomsOf(o, index).some((r) => index.scope.isAltered(r));

// The room's volume (cu ft): its floor area times its lowest ceiling height (Settled "Room volume" and "Unvented gas
// heater mounting and room volume"); null when the ceiling height is not known.
export const roomVolumeCuFt = (room: RoomObject, ctx: RuleContext): number | null => {
  const ceiling = roomCeiling(room, ctx);
  return ceiling === null ? null : floorAreaSqFt(room) * (ceiling.low / 12);
};

// ---------------------------------------------------------------------------------------------------------------
// G-087: a room holding unvented gas heaters (one New, or the room in the work): their total input not over 20 Btu/h
// per cu ft of the room's volume. The room alone (openings that cannot be closed are not modeled; Settled "Room
// volume"). Unvented gas log fireplaces have no input value, so they are not counted (assumptions EZD-656).

const unventedIn = (room: RoomObject, index: ModelIndex): Hvac[] =>
  index.model.objects.filter(
    (o): o is Hvac => isUnventedHeater(o) && roomsOf(o, index).some((r) => sameId(r, room)),
  );
export const unventedVolumeApplies = (o: ModelObject, ctx: RuleContext): boolean => {
  if (o.type !== 'room' || !live(o)) return false;
  const index = ix(ctx);
  const heaters = unventedIn(o as RoomObject, index);
  return heaters.length > 0 && (index.scope.isAltered(o as RoomObject) || heaters.some(isNew));
};
export function unventedVolume(o: ModelObject, ctx: RuleContext): Outcome {
  const room = o as RoomObject;
  let total = 0;
  for (const h of unventedIn(room, ix(ctx))) {
    const btuh = hvacInput(h);
    if (btuh === undefined) return missingAt(NEED.input, h);
    total += btuh;
  }
  const volume = roomVolumeCuFt(room, ctx);
  if (volume === null) return missing(NEED.ceilingHeight);
  const max = NUM.unventedBtuhPerCuFt * volume;
  return total > max + tol ? fail({ inputBtuh: r2(total), maxBtuh: r2(max), volumeCuFt: r2(volume) }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// G-007: a wall-mounted unvented gas heater (every Unvented gas heater is: Settled "Unvented gas heater mounting") in a
// Bath or Bedroom room, New or in a room of the work: one heater only in the room, not over 6,000 Btu/h in a bathroom
// and 10,000 Btu/h in a bedroom. The oxygen-depletion shutoff is G-086's Reminder; the G2407.5 volume is not in the
// catalog's check (Settled "Room volume").

const LIMITED: Record<string, number> = { bath: NUM.bathMaxBtuh, bedroom: NUM.bedroomMaxBtuh };
const limitedRoom = (o: ModelObject, index: ModelIndex): RoomObject | undefined =>
  roomsOf(o, index).find((r) => (roomTypeOf(r) ?? '') in LIMITED);
export const bathBedroomApplies = (o: ModelObject, ctx: RuleContext): boolean => {
  const index = ix(ctx);
  return isUnventedHeater(o) && limitedRoom(o, index) !== undefined && (isNew(o) || altered(o, index));
};
export function bathBedroomHeater(o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  const room = limitedRoom(o, index) as RoomObject;
  const type = roomTypeOf(room) as string;
  const heaters = unventedIn(room, index).length;
  if (heaters > NUM.oneHeater) return fail({ room: type, heaters, maxHeaters: NUM.oneHeater });
  const btuh = hvacInput(o as Hvac);
  if (btuh === undefined) return missing(NEED.input);
  const max = LIMITED[type] as number;
  return btuh > max + tol ? fail({ room: type, inputBtuh: btuh, maxBtuh: max }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// G-083 (Settled "More gas rules"): with a gas furnace in the model (New, or the return New), a return register
// (EZD-731) in a Bath, Kitchen, Garage or Closet room warns. Closet is the storage room type (there is no other). The
// distance and volume parts need vent and appliance locations the model does not hold; they are named in
// vault/build/assumptions/EZD-656.md.

const RETURN_FORBIDDEN = ['bath', 'kitchen', 'garage', 'closet'];
const isReturn = (o: ModelObject) => isHvac(o) && live(o) && kindOf(o) === 'return';
export const returnAirApplies = (o: ModelObject, ctx: RuleContext): boolean => {
  if (!isReturn(o)) return false;
  const index = ix(ctx);
  const furnaces = index.model.objects.filter((f) => isGasHvac(f, index) && kindOf(f) === 'gas_furnace');
  return furnaces.length > 0 && (isNew(o) || furnaces.some(isNew));
};
export function returnAirSource(o: ModelObject, ctx: RuleContext): Outcome {
  const room = roomsOf(o, ix(ctx)).find((r) => RETURN_FORBIDDEN.includes(roomTypeOf(r) ?? ''));
  return room === undefined ? PASS : fail({ room: roomTypeOf(room) as string });
}

// ---------------------------------------------------------------------------------------------------------------
// G-067 (Settled "More gas rules"): a New vented gas hvac that is direct-vent (or not yet said): its vent terminal at
// least 6, 9 or 12 in. by input from an openable window or door. A non-direct-vent terminal's 4 ft or 1 ft above an
// opening turns on heights the plan does not hold, and an input over 150,000 Btu/h goes by the manufacturer: neither
// is checked here (assumptions EZD-656).

export const ventTerminalApplies = (o: ModelObject, ctx: RuleContext): boolean =>
  newVentedGasHvac(o, ix(ctx)) && hvacDirectVent(o as Hvac) !== false;

const isOpenable = (o: ModelObject): o is Opening => {
  if (o.type !== 'opening' || !live(o)) return false;
  if (o.data.attributes.infill === 'glass_block') return false;
  if (o.data.attributes.kind === 'window') return codeText(o, 'window_type') !== 'fixed';
  return true;
};
// The gap (in.) from a point to an opening. On the opening's own wall it is measured along the wall from the point's
// place on it to the opening's nearer edge; to an opening on another wall it is the straight distance to its span.
function gapToOpening(p: Point, terminalWallId: string | null, o: Opening, walls: readonly Wall[]): number | null {
  const host = walls.find((w) => o.data.geometry.hostWallId !== null && lower(w.id) === lower(o.data.geometry.hostWallId));
  if (host === undefined) return null;
  const { start, end } = host.data.geometry;
  const L = Math.hypot(end.x - start.x, end.y - start.y);
  if (L <= tol) return null;
  const d = { x: (end.x - start.x) / L, y: (end.y - start.y) / L };
  const along = (q: Point) => (q.x - start.x) * d.x + (q.y - start.y) * d.y;
  const c = along(o.data.geometry.center);
  const half = o.data.attributes.width / 2;
  const lo = c - half;
  const hi = c + half;
  const t = along(p);
  if (terminalWallId !== null && lower(terminalWallId) === lower(host.id)) return Math.max(0, lo - t, t - hi);
  const k = Math.min(hi, Math.max(lo, t));
  const q = { x: start.x + d.x * k, y: start.y + d.y * k };
  return Math.hypot(p.x - q.x, p.y - q.y);
}

export function ventTerminalClearance(o: ModelObject, ctx: RuleContext): Outcome {
  const h = o as Hvac;
  const direct = hvacDirectVent(h);
  if (direct === undefined) return missing(NEED.directVent);
  const terminal = attrs(h).ventTerminal ?? null;
  if (terminal === null) return missing(NEED.ventTerminal);
  const btuh = hvacInput(h);
  if (btuh === undefined) return missing(NEED.input);
  const step = NUM.ventSteps.find((s) => btuh <= s.upTo + tol);
  if (step === undefined) return PASS;
  const walls = ctx.model.objects.filter((w): w is Wall => w.type === 'wall' && live(w));
  let nearest = Infinity;
  for (const x of ctx.model.objects) {
    if (!isOpenable(x) || lower(x.data.level) !== lower(h.data.level)) continue;
    const gap = gapToOpening(terminal.point, terminal.hostWallId, x, walls);
    if (gap !== null) nearest = Math.min(nearest, gap);
  }
  return nearest < step.in - tol ? fail({ distanceIn: r2(nearest), minIn: step.in, inputBtuh: btuh }) : PASS;
}

// ---------------------------------------------------------------------------------------------------------------
// Reminder triggers (each the object its applies_to names, New; assumptions EZD-656).

/** G-004: a New condensing gas hvac (Condensing yes). */
export const newCondensingGas = (o: ModelObject, index: ModelIndex) =>
  newVentedGasHvac(o, index) && attrs(o as Hvac).condensing === true;
/** G-026: a New gas furnace or gas boiler (AC-EZD-656-4). */
export const newFurnaceOrBoiler = ofKind('gas_furnace', 'boiler');
/** G-073: a New gas wall furnace. */
export const newWallFurnace = ofKind('gas_wall_furnace');
/** G-084: a New gas furnace (a central furnace's supply ducts serve other spaces). */
export const newFurnace = newGasFurnace;
/** G-085: a New gas unit heater. */
export const newUnitHeater = ofKind('gas_unit_heater');
/** G-086: a New unvented gas heater. */
export const newUnventedHeater = ofKind('unvented_gas_heater');
/** G-093: a New gas infrared heater. */
export const newInfraredHeater = ofKind('infrared_heater');

export const HVAC = ['hvac'] as RuleBody['appliesTo'];
