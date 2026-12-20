// EZD-3008 (2.5D build spec "Model data > Device and fixture": host "wall id, ceiling or floor", offset and height
// "Wall-hosted: along the wall and center height AFF", position "Ceiling and floor items"; audit decisions "Devices
// (reversal 3)" and "Spec Q9"; vault/build/assumptions/EZD-3008.md): where a device sits. A wall or a side of an
// island or peninsula run carries an offset (inches from the start along the face) and a height (inches to the
// device's centre above the floor); the floor and the ceiling carry nothing and keep the device's free plan point.
import * as z from 'zod/mini';

/** Which face of the wall, walking the wall from its start to its end. */
export const DEVICE_WALL_SIDES = ['left', 'right'] as const;
export type DeviceWallSide = (typeof DEVICE_WALL_SIDES)[number];
/** Which side of an island or peninsula run, in the run's own frame (front is the face a person stands at). */
export const DEVICE_RUN_SIDES = ['front', 'back', 'left', 'right'] as const;
export type DeviceRunSide = (typeof DEVICE_RUN_SIDES)[number];
export const DEVICE_HOST_KINDS = ['wall', 'run_side', 'floor', 'ceiling'] as const;
export type DeviceHostKind = (typeof DEVICE_HOST_KINDS)[number];

const offset = z.number().check(z.gte(0));
const height = z.number().check(z.positive());

export const deviceHostSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('wall'),
    wallId: z.uuid(),
    side: z.enum(DEVICE_WALL_SIDES),
    offset,
    height,
  }),
  z.strictObject({
    kind: z.literal('run_side'),
    runId: z.uuid(),
    side: z.enum(DEVICE_RUN_SIDES),
    offset,
    height,
  }),
  z.strictObject({ kind: z.literal('floor') }),
  z.strictObject({ kind: z.literal('ceiling') }),
]);
export type DeviceHost = z.infer<typeof deviceHostSchema>;

