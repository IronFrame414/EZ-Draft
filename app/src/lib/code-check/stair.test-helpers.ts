// EZD-646: a stair object for the code rule tests, parsed by the model schema so it is one the app can store. Defaults
// are a New interior straight stair that meets every R311.7 limit (36 in. wide, 14 risers of 7 3/4 in., 10 in. treads,
// 80 in. headroom, 36 in. landings, no handrail), its bottom nosing middle at `point`, going up `axis`. Never imported
// by the app.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type ModelObject,
  type ObjectStatus,
  type Point,
  type StairObject,
} from '@ezdraft/geometry';

export type StairAttributes = StairObject['data']['attributes'];

export function stairObject(
  id: string,
  level: string,
  over: Partial<StairAttributes> = {},
  opts: { status?: ObjectStatus; point?: Point; axis?: Point } = {},
): ModelObject {
  const r = parseStoredObject({
    id,
    type: 'stair',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { point: opts.point ?? { x: 0, y: 0 }, axis: opts.axis ?? { x: 0, y: 1 } },
      status: opts.status ?? 'new',
      level,
      attributes: {
        shape: 'straight',
        width: 36,
        riserCount: 14,
        riserHeight: 7.75,
        treadDepth: 10,
        solidRisers: true,
        handrails: 'none',
        headroom: 80,
        topLanding: 36,
        bottomLanding: 36,
        location: 'interior',
        nosingProjection: null,
        handrailHeight: null,
        handrailProfile: null,
        underStairEnclosed: null,
        existingHandrailSound: null,
        ...over,
      },
    },
  });
  if (!r.ok || r.object.type !== 'stair') throw new Error('stair did not parse');
  return r.object;
}
