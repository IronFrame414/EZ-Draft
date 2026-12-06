// EZD-657 (Q-0789; phase-57 EZD-657; AC-EZD-657-1 to -3; vault/build/assumptions/EZD-657.md): the Florida Residential
// mechanical rules on the oil, solid-fuel and boiler kinds of EZD-644 and EZD-655 (oil furnace, oil wall furnace, wood
// or pellet stove, fireplace stove, and a boiler or infrared heater whose Fuel is oil, wood or pellet). Gas appliances
// follow the Fuel gas chapter (gas-hvac-rules.ts), so they are not read here. This file holds what the rules read and
// M-098's body; the Mechanical slots (rule-sets/fbc-mechanical-1.ts and -2.ts) register them. Numbers come from each
// rule's catalog check text (vault/spec/code-rules.json).
import type { ModelObject, Point, RuleContext } from '@ezdraft/geometry';
import { doorSwingSector, pointToSwing } from '@ezdraft/geometry/code-check/rules/fbc-mechanical-2';
import { GAS_HVAC_NEED } from './gas-hvac-rules';
import { PASS, fail, ix, missing, type Outcome } from './fbc-residential-ch3-rules';
import { isDemo, isNew, kindOf, type ModelIndex } from './model-index';

type Hvac = Extract<ModelObject, { type: 'hvac' }>;

// The value M-098 names when it cannot check: the inspector's own word for the vent terminal (as G-067 names it).
export const OIL_SOLID_NEED = { ventTerminal: GAS_HVAC_NEED.ventTerminal } as const;

// Numbers from the catalog's check text.
export const OIL_SOLID_NUMBERS = {
  doorSwingIn: 12, // M-098: doors may not swing within 12 in. horizontally of a vent terminal
} as const;

const tol = 1e-9;
const r2 = (n: number) => Math.round(n * 100) / 100;
const lower = (id: string) => id.toLowerCase();
const live = (o: ModelObject) => !isDemo(o);

// ---------------------------------------------------------------------------------------------------------------
// What the rules read.

// The kinds that burn oil or solid fuel by their kind; a fireplace stove is wood-burning unless its Fuel says
// otherwise; a boiler and an infrared heater take any fuel, so they count only with Fuel set to oil, wood or pellet
// (with no Fuel they are neither: assumptions EZD-657).
const NON_GAS_FUELS: readonly string[] = ['oil', 'wood', 'pellet'];
const OIL_KINDS = ['oil_furnace', 'oil_wall_furnace'];
const ANY_FUEL = ['boiler', 'infrared_heater'];

const isHvac = (o: ModelObject): o is Hvac => o.type === 'hvac';
const fuelOf = (o: Hvac): string | null => o.data.attributes.fuel ?? null;
const kind = (o: ModelObject) => kindOf(o) ?? '';

/** A live hvac that burns oil or solid fuel (wood or pellet). */
export const isOilOrSolidFuel = (o: ModelObject): o is Hvac => {
  if (!isHvac(o) || !live(o)) return false;
  const k = kind(o);
  const fuel = fuelOf(o);
  if (OIL_KINDS.includes(k)) return true;
  if (k === 'solid_fuel_stove') return true;
  if (k === 'fireplace_stove') return fuel === null || NON_GAS_FUELS.includes(fuel);
  return ANY_FUEL.includes(k) && fuel !== null && NON_GAS_FUELS.includes(fuel);
};
/** A New oil or solid-fuel appliance (M-091, M-093 to M-096). */
export const newOilOrSolidFuel = (o: ModelObject): o is Hvac => isOilOrSolidFuel(o) && isNew(o);

/** Oil-fired: an oil furnace or oil wall furnace, or another oil or solid-fuel kind with Fuel set to oil. */
const isOil = (o: Hvac) => OIL_KINDS.includes(kind(o)) || fuelOf(o) === 'oil';
const isPellet = (o: Hvac) => fuelOf(o) === 'pellet';
const ventTerminalOf = (o: Hvac): { point: Point; hostWallId: string | null } | null => o.data.attributes.ventTerminal ?? null;

const newOfKind =
  (...kinds: string[]) =>
  (o: ModelObject) =>
    newOilOrSolidFuel(o) && kinds.includes(kind(o));

/** M-025: a New oil furnace (central furnace, oil). */
export const newOilFurnace = newOfKind('oil_furnace');
/** M-029: a New oil wall furnace. */
export const newOilWallFurnace = newOfKind('oil_wall_furnace');
/** M-030: a New wood or pellet stove (a vented room heater). */
export const newSolidFuelStove = newOfKind('solid_fuel_stove');
/** M-043: a New wood-burning fireplace stove (Fuel wood or not set). */
export const newFireplaceStove = (o: ModelObject) =>
  newOfKind('fireplace_stove')(o) && (fuelOf(o as Hvac) ?? 'wood') === 'wood';
/** M-090: a New oil or solid-fuel appliance that is not a fireplace stove and not direct-vent (the check's exceptions). */
export const newCombustionAir = (o: ModelObject) =>
  newOilOrSolidFuel(o) && kind(o) !== 'fireplace_stove' && o.data.attributes.directVent !== true;
/** M-092 (whole dwelling): a New oil or solid-fuel appliance, newly connected to a chimney or vent. */
export const newConnected = newOilOrSolidFuel;
/** M-097: a New oil or pellet appliance, not direct-vent, whose vent terminal is placed on a side wall. */
export const newMechanicalDraftTerminal = (o: ModelObject) =>
  newOilOrSolidFuel(o) &&
  (isOil(o) || isPellet(o)) &&
  o.data.attributes.directVent !== true &&
  ventTerminalOf(o) !== null;
/** M-099: a New oil or solid-fuel appliance in a model holding a live fireplace with a masonry chimney. */
export const newNearMasonryChimney = (o: ModelObject, index: ModelIndex) =>
  newOilOrSolidFuel(o) &&
  index.model.objects.some((f) => f.type === 'fireplace' && live(f) && f.data.attributes.chimney === 'masonry');
/** M-104: a New boiler, whatever its fuel. */
export const newBoiler = (o: ModelObject) => isHvac(o) && live(o) && isNew(o) && kind(o) === 'boiler';

// ---------------------------------------------------------------------------------------------------------------
// M-098 (M1804.4): an exterior door may not swing within 12 in. horizontally of an appliance vent terminal. It runs on
// an oil or solid-fuel appliance that vents through a side wall (oil or pellet, or any with its vent terminal placed)
// when it is New, or when a New exterior door is on its floor. With no vent terminal placed it cannot check and names
// the Vent terminal. Gas appliances are G-063's (G2426.7.1), not this rule's.

const sameLevel = (a: ModelObject, b: ModelObject) =>
  lower(String((a.data as { level?: unknown }).level)) === lower(String((b.data as { level?: unknown }).level));
const exteriorDoors = (o: ModelObject, index: ModelIndex) =>
  index.model.objects.filter(
    (d) =>
      d.type === 'opening' &&
      live(d) &&
      d.data.attributes.kind === 'door' &&
      sameLevel(d, o) &&
      index.isExteriorOpening(d),
  );

export const doorSwingApplies = (o: ModelObject, ctx: RuleContext): boolean => {
  if (!isOilOrSolidFuel(o)) return false;
  const sideWall = isOil(o) || isPellet(o) || ventTerminalOf(o) !== null;
  if (!sideWall) return false;
  if (isNew(o)) return true;
  return ventTerminalOf(o) !== null && exteriorDoors(o, ix(ctx)).some(isNew);
};

export function doorSwingClearance(o: ModelObject, ctx: RuleContext): Outcome {
  const terminal = ventTerminalOf(o as Hvac);
  if (terminal === null) return missing(OIL_SOLID_NEED.ventTerminal);
  let nearest = Infinity;
  for (const d of exteriorDoors(o, ix(ctx))) {
    const sector = doorSwingSector(d, ctx.model.objects);
    if (sector !== null) nearest = Math.min(nearest, pointToSwing(terminal.point, sector));
  }
  const min = OIL_SOLID_NUMBERS.doorSwingIn;
  return nearest < min - tol ? fail({ distanceIn: r2(nearest), minIn: min }) : PASS;
}
