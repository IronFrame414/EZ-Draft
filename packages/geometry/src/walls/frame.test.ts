// EZD-3015 · AC-EZD-3015-1 to -4: the wall frame. Expected values come from the 2.5D build spec "Geometry and height
// rules > Walls" read with audit decision row 1 (the stored line is the inside finished face), the sample kitchen's
// 145 1/2" x 169 1/2" inside size and 90" demo wall (fixtures/sample-kitchen.ts header), the default 4 1/2" wall
// (wall.ts DEFAULT_WALL_LAYERS), and vault/build/assumptions/EZD-3015.md for the end rule at a wrapped corner.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { resizeWall } from '../moves/resize-wall';
import { applyChanged } from '../rooms/test-utils/fixtures';
import { parseStoredObject, type ModelObject, type Point } from '../schema';
import {
  offsetOfPoint,
  pointAtOffset,
  wallDirection,
  wallInsideLength,
  wallInsideNormal,
  wallInsideSide,
} from './frame';
import { ID, roomWalls, wallObj } from './test-utils/fixtures';
import type { WallObject } from './wall';

const P = (x: number, y: number): Point => ({ x, y });
const T = 4.5;

function kitchenWalls(): WallObject[] {
  return sampleKitchenModel()
    .map((o) => {
      const r = parseStoredObject(o);
      if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
      return r.object;
    })
    .filter((o): o is WallObject => o.type === 'wall');
}

const center = (id: string, a: Point, b: Point, thickness = T): WallObject => {
  const w = wallObj(id, a, b, { thicknessSide: 'center' });
  return { ...w, data: { ...w.data, attributes: { ...w.data.attributes, thickness } } };
};

describe('EZD-3015 AC-EZD-3015-1 the sample kitchen', () => {
  const walls = kitchenWalls();
  const W = 145.5;
  const D = 169.5;
  const mid = P(W / 2, D / 2);
  const isH = (w: WallObject, y: number) =>
    w.data.geometry.start.y === y && w.data.geometry.end.y === y;
  const isV = (w: WallObject, x: number) =>
    w.data.geometry.start.x === x && w.data.geometry.end.x === x;
  const north = walls.find((w) => isH(w, D))!;
  const west = walls.find((w) => isV(w, 0))!;
  const east = walls.find((w) => isV(w, W))!;
  const south = walls
    .filter((w) => isH(w, 0))
    .sort((a, b) => a.data.geometry.start.x - b.data.geometry.start.x);

  it('has the five walls', () => {
    expect(walls).toHaveLength(5);
    expect(south).toHaveLength(2);
  });

  it("every wall's inside normal points at the room's centre", () => {
    const expected = new Map<WallObject, Point>([
      [north, P(0, -1)],
      [west, P(1, 0)],
      [east, P(-1, 0)],
      [south[0]!, P(0, 1)],
      [south[1]!, P(0, 1)],
    ]);
    for (const w of walls) {
      const n = wallInsideNormal(w)!;
      const e = expected.get(w)!;
      expect(n.x).toBeCloseTo(e.x, 12);
      expect(n.y).toBeCloseTo(e.y, 12);
      const s = w.data.geometry.start;
      const m = P((s.x + w.data.geometry.end.x) / 2, (s.y + w.data.geometry.end.y) / 2);
      // The centre lies on the normal's side of the wall, half the room across from it.
      const along = (mid.x - m.x) * n.x + (mid.y - m.y) * n.y;
      expect(along).toBeCloseTo(w === west || w === east ? W / 2 : D / 2, 9);
    }
  });

  it('inside lengths: north 145 1/2", west 169 1/2", south 90" and 55 1/2"', () => {
    expect(wallInsideLength(north, undefined, walls)).toBeCloseTo(145.5, 9);
    expect(wallInsideLength(west, undefined, walls)).toBeCloseTo(169.5, 9);
    expect(wallInsideLength(south[0]!, undefined, walls)).toBeCloseTo(90, 9);
    expect(wallInsideLength(south[1]!, undefined, walls)).toBeCloseTo(55.5, 9);
    expect(wallInsideLength(east, undefined, walls)).toBeCloseTo(169.5, 9);
    // The inside face named explicitly gives the same.
    expect(wallInsideLength(north, wallInsideSide(north), walls)).toBeCloseTo(145.5, 9);
  });
});

describe('EZD-3015 AC-EZD-3015-2 offsets from the wall start', () => {
  it('pointAtOffset and offsetOfPoint on a 120" wall, and reversed', () => {
    const w = wallObj(ID.W1, P(0, 0), P(120, 0));
    expect(wallDirection(w)).toEqual(P(1, 0));
    expect(pointAtOffset(w, 30)).toEqual(P(30, 0));
    expect(offsetOfPoint(w, P(30, 7))).toBe(30);
    const r = wallObj(ID.W1, P(120, 0), P(0, 0));
    expect(wallDirection(r)).toEqual(P(-1, 0));
    expect(offsetOfPoint(r, P(30, 7))).toBe(90);
    expect(pointAtOffset(r, 90)).toEqual(P(30, 0));
  });

  it('on a named face the point lies on that face line at the same offset', () => {
    const w = center(ID.P, P(0, 0), P(120, 0));
    expect(pointAtOffset(w, 30, 'left')).toEqual(P(30, T / 2));
    expect(pointAtOffset(w, 30, 'right')).toEqual(P(30, -T / 2));
    expect(offsetOfPoint(w, P(30, T / 2))).toBe(30);
  });

  it('a zero-length wall has no direction; offsets are 0 and points its start', () => {
    const w = wallObj(ID.W1, P(0, 0), P(120, 0));
    const z: WallObject = { ...w, data: { ...w.data, geometry: { start: P(5, 5), end: P(5, 5) } } };
    expect(wallDirection(z)).toBeNull();
    expect(wallInsideNormal(z)).toBeNull();
    expect(offsetOfPoint(z, P(30, 7))).toBe(0);
    expect(pointAtOffset(z, 30)).toEqual(P(5, 5));
    expect(wallInsideLength(z, undefined, [z])).toBe(0);
  });
});

describe('EZD-3015 AC-EZD-3015-3 a wall between two rooms', () => {
  // A runs west to east between a north room (B west, C east, both 4 1/2" 'center') and a south room (D west, 6"
  // 'center'; E east, 4 1/2" 'center'). Each face stops thickness/2 past the walls on its own side.
  const A = center(ID.P, P(0, 0), P(120, 0));
  const B = center(ID.W1, P(0, 100), P(0, 0));
  const C = center(ID.W2, P(120, 0), P(120, 100));
  const Dw = center(ID.W3, P(0, 0), P(0, -100), 6);
  const E = center(ID.W4, P(120, 0), P(120, -100));
  const walls = [A, B, C, Dw, E];

  it("the 'left' and 'right' normals are opposite", () => {
    const l = wallInsideNormal(A, 'left')!;
    const r = wallInsideNormal(A, 'right')!;
    expect([l.x + 0, l.y]).toEqual([0, 1]);
    expect([r.x + 0, r.y]).toEqual([0, -1]);
    expect(l.x + r.x).toBe(0);
    expect(l.y + r.y).toBe(0);
  });

  it('each face stops at the walls that meet that face', () => {
    // North face: 2 1/4" past B to 2 1/4" before C: 120 - 2.25 - 2.25.
    expect(wallInsideLength(A, 'left', walls)).toBeCloseTo(115.5, 9);
    // South face: 3" past D to 2 1/4" before E: 120 - 3 - 2.25.
    expect(wallInsideLength(A, 'right', walls)).toBeCloseTo(114.75, 9);
  });

  it('a wall teed into another stops both faces at its near face', () => {
    const host = center(ID.W1, P(0, 0), P(0, 100));
    const stub = wallObj(ID.W2, P(0, 50), P(100, 50));
    expect(wallInsideLength(stub, 'left', [host, stub])).toBeCloseTo(97.75, 9);
    expect(wallInsideLength(stub, 'right', [host, stub])).toBeCloseTo(97.75, 9);
  });

  it("at an L the outside face wraps the other wall's far face (assumption)", () => {
    const a = center(ID.W1, P(0, 0), P(120, 0));
    const b = center(ID.W2, P(120, 0), P(120, 100));
    expect(wallInsideLength(a, 'left', [a, b])).toBeCloseTo(117.75, 9);
    expect(wallInsideLength(a, 'right', [a, b])).toBeCloseTo(122.25, 9);
  });
});

describe('EZD-3015 AC-EZD-3015-4 changing a wall length', () => {
  it('120" to 132" moves its end and every endpoint joined to it by 12"', () => {
    const objects: ModelObject[] = roomWalls(120, 96);
    const r = resizeWall(objects, ID.W1, 'end', 132);
    if (!r.ok) throw new Error(r.reason);
    const after = applyChanged(objects, r.changed);
    const g = (objs: readonly ModelObject[], id: string) =>
      (objs.find((o) => o.id === id) as WallObject).data.geometry;
    expect(g(after, ID.W1).start).toEqual(P(0, 0));
    expect(g(after, ID.W1).end).toEqual(P(132, 0));
    // W2 starts at W1's end.
    expect(g(after, ID.W2).start).toEqual(P(132, 0));
    const joinedBefore = objects.flatMap((o) => {
      const w = o as WallObject;
      return w.id === ID.W1
        ? []
        : (['start', 'end'] as const)
            .filter((e) => w.data.geometry[e].x === 120 && w.data.geometry[e].y === 0)
            .map((e) => [w.id, e] as const);
    });
    expect(joinedBefore.length).toBeGreaterThan(0);
    for (const [id, e] of joinedBefore) {
      expect(g(after, id)[e].x - g(objects, id)[e].x).toBeCloseTo(12, 9);
      expect(g(after, id)[e].y - g(objects, id)[e].y).toBeCloseTo(0, 9);
    }
  });
});
