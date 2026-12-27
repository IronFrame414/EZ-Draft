// EZD-3043 · AC-EZD-3043-1: elevationFaces lists one elevation per wall face that bounds a room, viewed from inside
// it. Expected values come from the 2.5D build spec ("Generated views > Elevations": one per wall face, viewed from
// inside the room; "Geometry and height rules > Walls": a wall between two rooms gives each room its face) and the
// sample kitchen (fixtures/sample-kitchen.ts: five walls, north, east, west and the south wall in two parts, 145 1/2" x
// 169 1/2" inside, 96" high, the room on the north and west walls' right faces and the east and south walls' left).
import { describe, expect, it } from 'vitest';
import {
  SAMPLE_KITCHEN_DEMO_WALL_LENGTH,
  SAMPLE_KITCHEN_INSIDE_DEPTH,
  SAMPLE_KITCHEN_INSIDE_WIDTH,
  SAMPLE_KITCHEN_WALL_HEIGHT,
  sampleKitchenModel,
} from '../fixtures/sample-kitchen';
import { newRoomAttributes, parseStoredObject, type ModelObject, type Point } from '../schema';
import { wallInsideNormal } from '../walls/frame';
import { LEVEL_1, LEVEL_2, wallObj } from '../walls/test-utils/fixtures';
import type { WallObject } from '../walls/wall';
import { elevationFaces } from './faces';

const W = SAMPLE_KITCHEN_INSIDE_WIDTH;
const D = SAMPLE_KITCHEN_INSIDE_DEPTH;

function kitchen(): ModelObject[] {
  return sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
    return r.object;
  });
}
const levelOf = (objects: ModelObject[]) => objects.find((o) => o.type === 'floor')!.id;
const wallsOf = (objects: ModelObject[]) =>
  objects.filter((o): o is WallObject => o.type === 'wall');
const lineOf = (objects: ModelObject[], id: string) => {
  const w = wallsOf(objects).find((x) => x.id === id)!;
  return [w.data.geometry.start, w.data.geometry.end];
};

function room(id: string, boundary: Point[], name: string, level = LEVEL_1): ModelObject {
  return {
    id,
    type: 'room',
    data: {
      geometry: { boundary },
      status: 'new',
      level,
      attributes: newRoomAttributes(name),
      closureOverride: null,
    },
  } as ModelObject;
}
const P = (x: number, y: number): Point => ({ x, y });
const id = (n: number) => `00000000-0000-4000-8000-0000000000${n.toString(16).padStart(2, '0')}`;
const numbered = (w: WallObject, n: number): WallObject => ({
  ...w,
  data: { ...w.data, attributes: { ...w.data.attributes, number: n } },
});

describe('EZD-3043 elevationFaces', () => {
  it('AC-1: the sample kitchen gives five faces, north, east, west and the two south walls, each facing the room', () => {
    const objects = kitchen();
    const faces = elevationFaces(objects, levelOf(objects));
    expect(faces).toHaveLength(5);
    const roomId = objects.find((o) => o.type === 'room')!.id;
    // Each face's inside normal points into the room: from the wall's line toward the room's middle.
    const centre = P(W / 2, D / 2);
    for (const f of faces) {
      expect(f.roomId).toBe(roomId);
      expect(f.roomName).toBe('Kitchen');
      expect(f.height).toBe(SAMPLE_KITCHEN_WALL_HEIGHT);
      const wall = wallsOf(objects).find((w) => w.id === f.wallId)!;
      const n = wallInsideNormal(wall, f.side)!;
      const s = wall.data.geometry.start;
      expect((centre.x - s.x) * n.x + (centre.y - s.y) * n.y).toBeGreaterThan(0);
    }
    // One face per wall, and each wall is one of the five.
    const lines = faces.map((f) => lineOf(objects, f.wallId));
    expect(lines).toEqual([
      [P(0, 0), P(SAMPLE_KITCHEN_DEMO_WALL_LENGTH, 0)],
      [P(SAMPLE_KITCHEN_DEMO_WALL_LENGTH, 0), P(W, 0)],
      [P(W, 0), P(W, D)],
      [P(0, D), P(W, D)],
      [P(0, 0), P(0, D)],
    ]);
    // The room is on the south and east walls' left faces and the north and west walls' right faces.
    expect(faces.map((f) => f.side)).toEqual(['left', 'left', 'left', 'right', 'right']);
    // The north wall's elevation is the room's inside width.
    expect(faces[3]!.insideLength).toBe(W);
    expect(faces[2]!.insideLength).toBe(D);
  });

  it('AC-1: faces are ordered by wall number, then side; walls with no number come after, in model order', () => {
    const objects = kitchen();
    const walls = wallsOf(objects);
    // Number north 1, east 2, south 3, the demo part 4; leave the west wall unnumbered.
    const [demo, south, east, north, west] = walls;
    const renumbered = objects.map((o) =>
      o === north
        ? numbered(north!, 1)
        : o === east
          ? numbered(east!, 2)
          : o === south
            ? numbered(south!, 3)
            : o === demo
              ? numbered(demo!, 4)
              : o,
    );
    const faces = elevationFaces(renumbered, levelOf(objects));
    expect(faces.map((f) => f.wallId)).toEqual([
      north!.id,
      east!.id,
      south!.id,
      demo!.id,
      west!.id,
    ]);
    expect(faces.map((f) => f.number)).toEqual([1, 2, 3, 4, null]);
  });

  it('AC-1: a wall between two rooms gives two faces, one for each room, left then right', () => {
    // Two 120" x 120" rooms side by side; the shared wall runs south to north at x 120 with its thickness centred.
    const ring = (x0: number): Point[] => [P(x0, 0), P(x0 + 120, 0), P(x0 + 120, 120), P(x0, 120)];
    const shared = numbered(wallObj(id(1), P(120, 0), P(120, 120), { thicknessSide: 'center' }), 1);
    const outer = [
      wallObj(id(2), P(0, 0), P(120, 0), { thicknessSide: 'right' }),
      wallObj(id(3), P(120, 0), P(240, 0), { thicknessSide: 'right' }),
      wallObj(id(4), P(240, 0), P(240, 120), { thicknessSide: 'right' }),
      wallObj(id(5), P(240, 120), P(120, 120), { thicknessSide: 'right' }),
      wallObj(id(6), P(120, 120), P(0, 120), { thicknessSide: 'right' }),
      wallObj(id(7), P(0, 120), P(0, 0), { thicknessSide: 'right' }),
    ].map((w, i) => numbered(w, i + 2));
    const west = room(id(20), ring(0), 'Den');
    const east = room(id(21), ring(120), 'Office');
    const faces = elevationFaces([shared, ...outer, west, east], LEVEL_1);
    const onShared = faces.filter((f) => f.wallId === shared.id);
    // Running north, the shared wall's left face looks west into the Den, its right face east into the Office.
    expect(onShared.map((f) => [f.side, f.roomName])).toEqual([
      ['left', 'Den'],
      ['right', 'Office'],
    ]);
    expect(faces).toHaveLength(8);
    expect(faces[0]!.wallId).toBe(shared.id);
    expect(faces[1]!.wallId).toBe(shared.id);
  });

  it('a wall on another floor is no corner: the face keeps its inside length', () => {
    // One wall on floor 1, west to east, its thickness to the south, with a room north of it: the face is 120" long.
    const wall = wallObj(id(1), P(0, 0), P(120, 0), { thicknessSide: 'right' });
    const den = room(id(20), [P(0, 0), P(120, 0), P(120, 120), P(0, 120)], 'Den');
    expect(elevationFaces([wall, den], LEVEL_1).map((f) => f.insideLength)).toEqual([120]);
    // A wall upstairs from the same west end running north, its thickness to the east (over the room): were it a
    // corner, the face would stop at its east face line, 4 1/2" in. It is on another floor, so the face is unchanged.
    const upstairs = wallObj(id(9), P(0, 0), P(0, 120), { level: LEVEL_2, thicknessSide: 'right' });
    expect(elevationFaces([wall, upstairs, den], LEVEL_1).map((f) => f.insideLength)).toEqual([
      120,
    ]);
  });

  it('a face with no room, and walls and rooms on another level, give no elevation', () => {
    const lone = wallObj(id(1), P(0, 0), P(120, 0), { thicknessSide: 'right' });
    const upstairs = room(id(20), [P(0, 0), P(120, 0), P(120, 120), P(0, 120)], 'Loft', LEVEL_2);
    expect(elevationFaces([lone, upstairs], LEVEL_1)).toEqual([]);
    expect(elevationFaces([lone, upstairs], LEVEL_2)).toEqual([]);
    expect(elevationFaces([], LEVEL_1)).toEqual([]);
  });
});
