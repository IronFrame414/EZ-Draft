// EZD-655 (Q-0789; phase-57 EZD-655 "A gas utility point may serve these kinds (the resolver widens from fixtures to
// fixtures and fuel-burning hvac)"; vault/build/assumptions/EZD-655.md Settled "Fuel appliances as hvac kinds served by
// gas points"): the fuel-burning hvac kinds, in the Mechanical section's order. A gas point may serve any of them. Its
// own small file so the inspector reads it without loading the lazy Fixtures module (11 rule 7). Pure.
import type { HvacKind } from '@ezdraft/geometry';

export const FUEL_HVAC_KINDS = [
  'gas_furnace',
  'oil_furnace',
  'boiler',
  'gas_wall_furnace',
  'oil_wall_furnace',
  'unvented_gas_heater',
  'gas_unit_heater',
  'infrared_heater',
  'solid_fuel_stove',
  'fireplace_stove',
  'sauna_heater',
  'generator',
] as const satisfies readonly HvacKind[];
const FUEL_KIND_SET: ReadonlySet<string> = new Set(FUEL_HVAC_KINDS);
export const isFuelKind = (kind: string): boolean => FUEL_KIND_SET.has(kind);
