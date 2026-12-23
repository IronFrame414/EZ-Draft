// EZD-3022 (2.5D build spec "Geometry and height rules > Device mounting defaults (editable)"; audit decision
// "Mounting heights" (editable defaults per device type); vault/build/assumptions/EZD-3022.md): the one lookup every
// placement uses for a device's height to centre, inches above the finished floor. The values are the project's
// Defaults rows (EZD-3003, per project); a row not set reads as the spec table's number. The over-counter rule
// (mounting_receptacle_over_counter) is EZD-3023's receptaclePlacement, below.
import { counterSpansOnWall } from '../cabinets/heights';
import type { CabinetHostSide, ModelObject } from '../schema';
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

// EZD-3023 (2.5D build spec "Device mounting defaults (editable)", the over-counter row "Counter top + 6" (42" at a
// 36" counter), and type becomes GFCI" and the paragraph under the table; "UI requirements > Behavior" (the placement
// message); behavior tests 4 and 5; vault/build/assumptions/EZD-3023.md): the height and kind a receptacle is placed
// with. The rule runs only here, at placement: the result is stored on the device, so a later change to a counter
// height never moves it (the code check flags it, a later ticket).

/** The Defaults key for the height above the counter top, with the spec table's number. */
export const MOUNTING_OVER_COUNTER_KEY = 'mounting_receptacle_over_counter';
export const MOUNTING_OVER_COUNTER_DEFAULT = 6;

/** Where the device is being placed: a face of a wall, or anywhere else (no counter rule). */
export type ReceptaclePlacementHost =
  | { kind: 'wall'; wallId: string; side: CabinetHostSide }
  | { kind: 'run_side' | 'floor' | 'ceiling' | 'none' };

export type ReceptaclePlacement = {
  /** Inches to centre above the floor; null for a kind with no default height. */
  height: number | null;
  kind: DeviceKind;
  /** Set when the rule changed what the user clicked: the placement notice, with the height it set. */
  message: { rule: 'over_counter'; height: number } | null;
};

const OVER_COUNTER_KINDS: ReadonlySet<DeviceKind> = new Set([
  'receptacle_duplex',
  'receptacle_gfci',
]);

/**
 * The height and kind for a device of `kind` placed at `offset` (inches from the wall's start) on `host`. A duplex or
 * GFCI receptacle whose offset falls within a counter span on the same wall face (cabinets/heights.ts
 * counterSpansOnWall, ends included) goes to that counter's top plus the project's mounting_receptacle_over_counter
 * (6 while not set) and becomes a GFCI, with a message. Where two counters meet at the offset, the higher top wins.
 * Anything else takes defaultMountingHeight and keeps its kind, with no message.
 */
export function receptaclePlacement(input: {
  objects: readonly ModelObject[];
  defaults: Readonly<Record<string, unknown>> | null | undefined;
  host: ReceptaclePlacementHost;
  offset: number;
  kind: DeviceKind;
}): ReceptaclePlacement {
  const { objects, defaults, host, offset, kind } = input;
  const fallback: ReceptaclePlacement = {
    height: defaultMountingHeight(kind, defaults),
    kind,
    message: null,
  };
  if (!OVER_COUNTER_KINDS.has(kind) || host.kind !== 'wall' || !Number.isFinite(offset))
    return fallback;
  let top: number | null = null;
  for (const s of counterSpansOnWall(objects, host.wallId, host.side))
    if (offset >= s.start && offset <= s.end && (top === null || s.top > top)) top = s.top;
  if (top === null) return fallback;
  const v = defaults?.[MOUNTING_OVER_COUNTER_KEY];
  const above =
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : MOUNTING_OVER_COUNTER_DEFAULT;
  const height = top + above;
  return { height, kind: 'receptacle_gfci', message: { rule: 'over_counter', height } };
}
