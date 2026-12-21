// EZD-3009 (2.5D build spec "Model data > Device and fixture": type row, discipline row "electrical, lighting,
// plumbing | Decides which sheets show it", host row "wall id, ceiling or floor"; spec Layers table (ice maker box on
// plumbing); audit decision "Devices (reversal 3)" "Floor receptacles and similar are floor-hosted types";
// vault/build/assumptions/EZD-3009.md): what each device kind is. Pure lookups, read by the tools and sheets that come
// in later tickets; the schema itself still lets any kind take any host (EZD-3008's tests parse every host on a duplex).
import type { DeviceData, DeviceKind } from '../schema/existing-details';
import type { DeviceHostKind } from '../schema/device-host';

export const DEVICE_DISCIPLINES = ['electrical', 'lighting', 'plumbing'] as const;
export type DeviceDiscipline = (typeof DEVICE_DISCIPLINES)[number];

const LIGHTING: ReadonlySet<DeviceKind> = new Set<DeviceKind>([
  'recessed_light',
  'ceiling_fan',
  'wall_sconce',
  'pendant',
]);
const PLUMBING: ReadonlySet<DeviceKind> = new Set<DeviceKind>(['ice_maker_box']);

/** The discipline a device kind belongs to: lights and fans are lighting, the ice maker box plumbing, the rest electrical. */
export function deviceDiscipline(kind: DeviceKind): DeviceDiscipline {
  if (LIGHTING.has(kind)) return 'lighting';
  if (PLUMBING.has(kind)) return 'plumbing';
  return 'electrical';
}

const WALL_OR_RUN: readonly DeviceHostKind[] = ['wall', 'run_side'];
const CEILING: readonly DeviceHostKind[] = ['ceiling'];
const CEILING_OR_WALL: readonly DeviceHostKind[] = ['ceiling', 'wall'];
const WALL: readonly DeviceHostKind[] = ['wall'];

const HOSTS: Readonly<Record<DeviceKind, readonly DeviceHostKind[]>> = {
  // Detectors and ceiling low-voltage devices: the ceiling, or high on a wall (assumptions EZD-3009).
  smoke_detector: CEILING_OR_WALL,
  co_detector: CEILING_OR_WALL,
  smoke_co_detector: CEILING_OR_WALL,
  speaker: CEILING_OR_WALL,
  camera: CEILING_OR_WALL,
  wifi_ap: CEILING_OR_WALL,
  recessed_light: CEILING,
  ceiling_fan: CEILING,
  pendant: CEILING,
  receptacle_duplex: WALL_OR_RUN,
  receptacle_240v: WALL_OR_RUN,
  receptacle_gfci: WALL_OR_RUN,
  receptacle_dedicated: WALL_OR_RUN,
  switch_single: WALL_OR_RUN,
  switch_3way: WALL_OR_RUN,
  switch_dimmer: WALL_OR_RUN,
  wall_sconce: WALL_OR_RUN,
  data: WALL_OR_RUN,
  tv: WALL_OR_RUN,
  doorbell: WALL_OR_RUN,
  receptacle_floor: ['floor'],
  ev_charger: WALL,
  disconnect: WALL,
  ice_maker_box: WALL,
};

/** The hosts a device kind may take. */
export function deviceHostKinds(kind: DeviceKind): readonly DeviceHostKind[] {
  return HOSTS[kind];
}

/** Whether a device of this kind may sit on this host kind. */
export const deviceHostAllowed = (kind: DeviceKind, host: DeviceHostKind): boolean =>
  HOSTS[kind].includes(host);

/**
 * GFCI at the device: a GFCI receptacle always is, with or without its protection field; any other kind is when its
 * protection is 'gfci' or 'dual'. The code check's gfciProtected reads this, then the circuit's breaker.
 */
export function deviceHasGfci(attributes: Pick<DeviceData['attributes'], 'kind' | 'protection'>): boolean {
  if (attributes.kind === 'receptacle_gfci') return true;
  return attributes.protection === 'gfci' || attributes.protection === 'dual';
}
