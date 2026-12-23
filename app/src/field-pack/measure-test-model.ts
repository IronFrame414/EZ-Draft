// EZD-1406: a seeded model for the Measure tab tests (test only), shared by the unit, database and browser tests.
// A 144" x 120" kitchen on one floor. The back wall runs on y = 0 from x = 0 to 144, 4 1/2" thick with its body
// outside the room (thicknessSide right of a wall drawn +x is -y), so its faces are y = 0 and y = -4 1/2. One base
// cabinet run stands on it from the left corner, 24" deep into the room: B15 (x 0 to 15), SB36 (x 15 to 51), B18
// (x 51 to 69). So SB36's footprint is x 15 to 51, y 0 to 24: its front corners (15, 24) and (51, 24) are 36" apart.
import { CURRENT_SCHEMA_VERSION, newRoomAttributes, type StoredObject } from '@ezdraft/geometry';

export const M_FLOOR = 'a1111111-1111-4111-8111-111111111111';
export const M_ROOM = 'a2222222-2222-4222-8222-222222222222';
export const M_WALL = 'a3333333-3333-4333-8333-333333333333';
export const M_RUN = 'a4444444-4444-4444-8444-444444444444';
export const M_B15 = 'a5555555-5555-4555-8555-555555555555';
export const M_SB36 = 'a6666666-6666-4666-8666-666666666666';
export const M_B18 = 'a7777777-7777-4777-8777-777777777777';

const stored = (id: string, type: string, data: unknown): StoredObject => ({
  id,
  type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data,
});

// EZD-3014b: each box is hosted on the back wall's room (left, +y) face, the wall's stored line, at its offset from
// the wall's start (EZD-3006): 0, 15 and 51, where the run's list stands them, so no footprint moves.
const box = (
  id: string,
  code: string,
  boxType: string,
  width: number,
  level: string,
  offset: number,
) =>
  stored(id, 'cabinet_box', {
    geometry: { host: { kind: 'wall', wallId: M_WALL, side: 'left' }, offset },
    status: 'new',
    level,
    attributes: {
      code,
      boxType,
      width,
      depth: 24,
      height: 34.5,
      faceLayout: 'drawer_door_1',
      hingeSide: 'left',
      finishedEnds: 'none',
      catalogItemId: null,
      finish: null,
      group: 'base',
    },
  });

/** The wall, the run and its three boxes, on floor `level` (the room comes with the fixture or measureStored). */
export function measureObjects(level: string = M_FLOOR): StoredObject[] {
  return [
    stored(M_WALL, 'wall', {
      geometry: { start: { x: 0, y: 0 }, end: { x: 144, y: 0 } },
      status: 'new',
      level,
      attributes: {
        thickness: 4.5,
        thicknessSide: 'right',
        height: 96,
        topCutToCeiling: false,
        bearing: false,
        layers: [
          { material: 'drywall', thickness: 0.5 },
          { material: 'stud', thickness: 3.5 },
          { material: 'drywall', thickness: 0.5 },
        ],
      },
    }),
    stored(M_RUN, 'cabinet_run', {
      geometry: { hostWallId: M_WALL, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
      level,
      attributes: { name: 'Back wall', base: [M_B15, M_SB36, M_B18], upper: [] },
    }),
    box(M_B15, 'B15', 'base', 15, level, 0),
    box(M_SB36, 'SB36', 'sink_base', 36, level, 15),
    box(M_B18, 'B18', 'base', 18, level, 51),
  ];
}

/** The whole model: the floor, the Kitchen and measureObjects. */
export function measureStored(): StoredObject[] {
  return [
    stored(M_FLOOR, 'floor', { name: 'Floor 1', order: 1 }),
    stored(M_ROOM, 'room', {
      geometry: {
        boundary: [
          { x: 0, y: 0 },
          { x: 144, y: 0 },
          { x: 144, y: 120 },
          { x: 0, y: 120 },
        ],
      },
      status: 'new',
      level: M_FLOOR,
      attributes: newRoomAttributes('Kitchen'),
      closureOverride: null,
    }),
    ...measureObjects(),
  ];
}
