// EZD-648: guard, ramp and loft objects for the code rule tests, parsed by the model schema so they are ones the app
// can store. Defaults: a New 36 in. baluster guard with no code values set; a New ramp 36 in. wide, 12 in. rise over
// 144 in. run (1:12), not serving the egress door, no handrails, 36 in. landings; a New loft 7 ft clear above and
// below, reached by a stair, not a sleeping loft. Never imported by the app.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type ModelObject,
  type ObjectStatus,
  type Point,
  type StoredObject,
} from '@ezdraft/geometry';

type Of<T extends string> = Extract<ModelObject, { type: T }>;
export type GuardAttributes = Of<'guard'>['data']['attributes'];
export type RampAttributes = Of<'ramp'>['data']['attributes'];
export type LoftAttributes = Of<'loft'>['data']['attributes'];
type Opts = { status?: ObjectStatus };

function parsed(raw: StoredObject): ModelObject {
  const r = parseStoredObject(raw);
  if (!r.ok) throw new Error(`object did not parse: ${JSON.stringify(raw)}`);
  return r.object;
}

export function guardObject(
  id: string,
  level: string,
  points: Point[],
  over: Partial<GuardAttributes> = {},
  opts: Opts = {},
): ModelObject {
  return parsed({
    id,
    type: 'guard',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { points },
      status: opts.status ?? 'new',
      level,
      attributes: {
        height: 36,
        infill: 'balusters',
        largestOpening: null,
        dropHeight: null,
        existingSound: null,
        ...over,
      },
    },
  });
}

/** A ramp whose bottom edge runs from `bottomLeft` along +x, going up +y; its outline follows width and run. */
export function rampObject(
  id: string,
  level: string,
  bottomLeft: Point,
  over: Partial<RampAttributes> = {},
  opts: Opts = {},
): ModelObject {
  const a: RampAttributes = {
    width: 36,
    rise: 12,
    run: 144,
    servesEgressDoor: false,
    handrails: 'none',
    handrailHeight: null,
    topLanding: 36,
    bottomLanding: 36,
    ...over,
  };
  const { x, y } = bottomLeft;
  return parsed({
    id,
    type: 'ramp',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: {
        boundary: [
          { x, y },
          { x: x + a.width, y },
          { x: x + a.width, y: y + a.run },
          { x, y: y + a.run },
        ],
      },
      status: opts.status ?? 'new',
      level,
      attributes: a,
    },
  });
}

export function loftObject(
  id: string,
  level: string,
  boundary: Point[],
  roomId: string | null,
  over: Partial<LoftAttributes> = {},
  opts: Opts = {},
): ModelObject {
  return parsed({
    id,
    type: 'loft',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { boundary },
      status: opts.status ?? 'new',
      level,
      attributes: {
        roomId,
        clearHeightAbove: 84,
        clearHeightBelow: 84,
        access: 'stair',
        sleepingLoft: false,
        ...over,
      },
    },
  });
}
