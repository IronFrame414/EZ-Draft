// EZD-1405: a seeded field pack model for the Plan tab tests (test only): a 12' 6" x 10' 6" kitchen (150" x 126"
// inside) with four new walls on its inside faces, one existing and one demo wall beside it, a smoke detector (an
// electrical device), detail 3 with its plan bubble, and the auto dimensions the editor stores for the room and floor.
import {
  CURRENT_SCHEMA_VERSION,
  autoDimensionChanges,
  newDetailData,
  newRoomAttributes,
  type ModelObject,
  type Point,
  type StoredObject,
} from '@ezdraft/geometry';
import { parseObjects } from './plan-drawing';

export const F1 = '11111111-1111-4111-8111-111111111111';
export const ROOM = '61111111-1111-4111-8111-111111111111';
export const W = (n: number) => `3${n}111111-1111-4111-8111-111111111111`;
export const DEMO_WALL = '39999999-9999-4999-8999-999999999999';
export const EXISTING_WALL = '38888888-8888-4888-8888-888888888888';
export const DETAIL = '71111111-1111-4111-8111-111111111111';
export const CALLOUT = '72222222-2222-4222-8222-222222222222';
export const LAYER = '73333333-3333-4333-8333-333333333333';
export const SHAPE = '74444444-4444-4444-8444-444444444444';
// A 10" x 1 3/4" closed profile extruded 48" (EZD-813's worked example: a 10 x 1 3/4 x 48 shelf).
export const PROFILE = '75555555-5555-4555-8555-555555555555';
export const PIECE = '76666666-6666-4666-8666-666666666666';
export const FLOOR_TILE = '81111111-1111-4111-8111-111111111111';

const stored = (id: string, type: string, data: unknown): StoredObject => ({
  id,
  type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data,
});

function wall(id: string, start: Point, end: Point, status: 'existing' | 'demo' | 'new'): StoredObject {
  return stored(id, 'wall', {
    geometry: { start, end },
    status,
    level: F1,
    attributes: {
      thickness: 4.5,
      thicknessSide: 'left',
      height: 96,
      topCutToCeiling: false,
      bearing: false,
      layers: [
        { material: 'drywall', thickness: 0.5 },
        { material: 'stud', thickness: 3.5 },
        { material: 'drywall', thickness: 0.5 },
      ],
    },
  });
}

// A 12' 6" x 10' 6" kitchen (150" x 126" inside), its four new walls drawn on the inside faces, one existing wall and
// one demo wall beside it, a smoke detector (an electrical device), detail 3 with its bubble, and the auto dimensions
// the editor stores for the room and the floor.
export const DEVICE = '91111111-1111-4111-8111-111111111111';

/** The model's stored objects (as the field pack sends them) with its auto dimensions. */
export function seededStored(): StoredObject[] {
  const corners: Point[] = [
    { x: 0, y: 0 },
    { x: 150, y: 0 },
    { x: 150, y: 126 },
    { x: 0, y: 126 },
  ];
  const objects: StoredObject[] = [
    stored(F1, 'floor', { name: 'Floor 1', order: 1 }),
    ...corners.map((c, i) => wall(W(i + 1), c, corners[(i + 1) % 4]!, 'new')),
    wall(EXISTING_WALL, { x: 200, y: 0 }, { x: 200, y: 126 }, 'existing'),
    wall(DEMO_WALL, { x: 250, y: 0 }, { x: 250, y: 126 }, 'demo'),
    stored(ROOM, 'room', {
      geometry: { boundary: corners },
      status: 'new',
      level: F1,
      attributes: { ...newRoomAttributes('Kitchen'), floorFinish: 'LVP', floorFinishItemId: FLOOR_TILE },
      closureOverride: null,
    }),
    stored(DETAIL, 'detail', {
      ...newDetailData({
        number: 3,
        title: 'Sink base blocking',
        scale: '1-1/2',
        start: 'blank',
        layerId: LAYER,
        layerName: 'Detail',
      }),
      shapes: [
        { id: SHAPE, role: 'cut', layer: LAYER, kind: 'line', a: { x: 0, y: 0 }, b: { x: 24, y: 0 } },
        { id: PROFILE, role: 'cut', layer: LAYER, kind: 'rectangle', a: { x: 0, y: 2 }, b: { x: 10, y: 3.75 } },
      ],
      extrusions: [{ id: PIECE, profileShapeId: PROFILE, length: 48 }],
    }),
    stored(CALLOUT, 'detail_callout', {
      geometry: { points: [{ x: 60, y: 30 }] },
      level: F1,
      attributes: { kind: 'bubble', detailId: DETAIL },
    }),
  ];
  objects.push(
    stored(DEVICE, 'device', {
      // EZD-3014b: ceiling-hosted at its point (EZD-3008).
      geometry: { point: { x: 75, y: 63 }, host: { kind: 'ceiling' } },
      status: 'new',
      level: F1,
      attributes: { kind: 'smoke_detector' },
    }),
  );
  const parsed = parseObjects(objects);
  if (parsed.length !== objects.length) throw new Error('a seeded object does not parse');
  let n = 0;
  const dims = autoDimensionChanges(parsed, F1, () => `a${String(++n).padStart(7, '0')}-1111-4111-8111-111111111111`);
  return [
    ...objects,
    ...dims.create.map((d) => stored(d.id, d.type, d.data)),
  ];
}

export function seeded(): ModelObject[] {
  return parseObjects(seededStored());
}

