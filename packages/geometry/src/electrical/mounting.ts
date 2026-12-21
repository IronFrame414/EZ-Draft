// EZD-3022 (2.5D build spec "Geometry and height rules > Device mounting defaults (editable)"; audit decision
// "Mounting heights" (editable defaults per device type); vault/build/assumptions/EZD-3022.md): the one lookup every
// placement uses for a device's height to centre, inches above the finished floor. The values are the project's
// Defaults rows (EZD-3003, per project); a row not set reads as the spec table's number. The over-counter rule
// (mounting_receptacle_over_counter) is EZD-3023's, not this lookup's.
import type { DeviceKind } from '../schema/existing-details';

/** The Defaults keys the lookup reads, with the spec table's number for each. */
export const MOUNTING_DEFAULTS = {
  mounting_receptacle: 16,
  mounting_switch: 48,
  mounting_dedicated_receptacle: 48,
  mounting_wall_sconce: 66,
  mounting_ice_maker_box: 12,
} as const;
export type MountingDefaultKey = keyof typeof MOUNTING_DEFAULTS;

// The kinds the spec's table lists. Any other kind has no default height: floor and ceiling kinds, the kinds that go
// on the ceiling or high on a wall, and the wall kinds the table does not list (data, tv, doorbell, ev_charger,
// disconnect), which keep what placement did before: no stored height.
const KEY_OF: Readonly<Partial<Record<DeviceKind, MountingDefaultKey>>> = {
  receptacle_duplex: 'mounting_receptacle',
  receptacle_gfci: 'mounting_receptacle',
  switch_single: 'mounting_switch',
  switch_3way: 'mounting_switch',
  switch_dimmer: 'mounting_switch',
  receptacle_dedicated: 'mounting_dedicated_receptacle',
  receptacle_240v: 'mounting_dedicated_receptacle',
  wall_sconce: 'mounting_wall_sconce',
  ice_maker_box: 'mounting_ice_maker_box',
};

/**
 * The default height to centre of a device of this kind, in inches, from the project's Defaults (a key missing, not
 * set or not a positive number reads as the spec's number); null for a kind with no default height.
 */
export function defaultMountingHeight(
  kind: DeviceKind,
  defaults: Readonly<Record<string, unknown>> | null | undefined,
): number | null {
  const key = KEY_OF[kind];
  if (key === undefined) return null;
  const v = defaults?.[key];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : MOUNTING_DEFAULTS[key];
}
