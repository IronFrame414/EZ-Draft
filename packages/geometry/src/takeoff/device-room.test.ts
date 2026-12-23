// EZD-3014b (2.5D build spec "Storage"; EZD-3008 wall host; EZD-3013 devicePlanPoint): a wall-hosted device stands on
// its wall's face, which is the edge of the room the face bounds. The takeoff counts it, and starts its wire line, in
// that room on every side of the room, the north and east faces as well as the south and west. Model: the counts
// fixture's kitchen (fixtures/counts.md), inside faces 0..240 x 0..144, walls 4 1/2" centred.
import { describe, expect, it } from 'vitest';
import { parseStoredObject, type ModelObject, type StoredObject } from '../schema';
import expected from './fixtures/counts.expected.json';
import model from './fixtures/counts.model.json';
import { countTakeoff, type TakeoffCountSettings } from './index';

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const KITCHEN = uid(0x31);
const LEVEL = uid(1);
const SOUTH = uid(0x11);
const EAST = uid(0x12);
const NORTH = uid(0x13);
const WEST = uid(0x14);

const parse = (objects: readonly unknown[]): ModelObject[] =>
  (objects as StoredObject[]).map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
    return r.object;
  });

// Only the room and its four walls, and one New receptacle on the given wall's inside (left) face.
function oneReceptacle(wallId: string, offset: number): ModelObject[] {
  const keep = new Set([LEVEL, KITCHEN, SOUTH, EAST, NORTH, WEST]);
  const base = (model as { objects: StoredObject[] }).objects.filter((o) => keep.has(o.id));
  return parse([
    ...base,
    {
      id: uid(0x201),
      type: 'device',
      schema_version: 9,
      data: {
        geometry: { host: { kind: 'wall', wallId, side: 'left', offset, height: 16 } },
        status: 'new',
        level: LEVEL,
        attributes: { kind: 'receptacle_duplex' },
      },
    },
  ]);
}

const roomOfReceptacle = (objects: ModelObject[]) =>
  countTakeoff(objects, expected.settings as TakeoffCountSettings).find(
    (l) => l.item === 'device' && l.key === 'receptacle_duplex',
  )?.roomName;

describe('EZD-3014b a wall-hosted device is in the room its face bounds', () => {
  // Each wall's inside face is its left one (each runs counter-clockwise round the room). Offsets are from the wall's
  // start: south from x = -2.25, east from y = -2.25, north from x = 242.25 going west, west from y = 146.25 going south.
  it.each([
    ['south (y = 0)', SOUTH, 122.25],
    ['east (x = 240)', EAST, 74.25],
    ['north (y = 144)', NORTH, 122.25],
    ['west (x = 0)', WEST, 74.25],
  ])('on the %s face', (_face, wallId, offset) => {
    expect(roomOfReceptacle(oneReceptacle(wallId, offset))).toBe('Kitchen');
  });

  it('on the outside face of a wall it is in no room', () => {
    const objects = oneReceptacle(EAST, 74.25).map((o) =>
      o.type === 'device' && o.data.geometry.host?.kind === 'wall'
        ? {
            ...o,
            data: {
              ...o.data,
              geometry: { host: { ...o.data.geometry.host, side: 'right' as const } },
            },
          }
        : o,
    );
    expect(roomOfReceptacle(objects)).toBeNull();
  });
});
