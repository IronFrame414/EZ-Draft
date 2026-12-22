// EZD-3016 · AC-EZD-3016-1 to -4: one elevation orientation rule. Expected values come from the 2.5D build spec
// "Geometry and height rules > Elevation orientation" ("viewed from inside the room, facing the wall ... x runs left to
// right for that viewer. If the wall's direction points to the viewer's left, offsets are mirrored"), the ticket's
// rule (x = offset when the direction points to the viewer's right, inside length - offset when to their left), and
// the sample kitchen (fixtures/sample-kitchen.ts: 145 1/2" x 169 1/2" inside, north base row SB36 at 90" from the
// west inside end, the window centred on it at 108", the walls' stored lines on their inside faces).
import { describe, expect, it } from 'vitest';
import type { DrawingItem } from '../drawing/types';
import {
  SAMPLE_KITCHEN_INSIDE_DEPTH,
  SAMPLE_KITCHEN_INSIDE_WIDTH,
  sampleKitchenModel,
} from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject, type Point } from '../schema';
import { wallInsideSide } from '../walls/frame';
import { wallObj } from '../walls/test-utils/fixtures';
import type { WallObject } from '../walls/wall';
import { elevationFrameOf, elevationMirrored, elevationX } from './orientation';
import { elevationDrawingList, elevationFrame, type ElevationSubject } from './wall-elevation';

const W = SAMPLE_KITCHEN_INSIDE_WIDTH;
const D = SAMPLE_KITCHEN_INSIDE_DEPTH;
const P = (x: number, y: number): Point => ({ x, y });
const lower = (s: string) => s.toLowerCase();

function kitchen(): ModelObject[] {
  return sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
    return r.object;
  });
}
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const levelOf = (objects: ModelObject[]) => objects.find((o) => o.type === 'floor')!.id;
// The wall whose stored line runs along y = `y` (the north wall at y = D).
const wallAtY = (objects: ModelObject[], y: number) =>
  objects.find(
    (o): o is WallObject =>
      o.type === 'wall' &&
      o.data.geometry.start.y === y &&
      o.data.geometry.end.y === y &&
      o.data.status !== 'demo',
  )!;
const eastWall = (objects: ModelObject[]) =>
  objects.find(
    (o): o is WallObject =>
      o.type === 'wall' && o.data.geometry.start.x === W && o.data.geometry.end.x === W,
  )!;
const subjectOf = (wall: WallObject): ElevationSubject => ({
  letter: 'A',
  wallId: wall.id,
  side: wallInsideSide(wall),
  runId: null,
});
const codeOf = (o: ModelObject) =>
  o.type === 'cabinet_box' ? (o.data.attributes as { code: string }).code : null;
const hostedOn = (o: ModelObject, wallId: string) =>
  o.type === 'cabinet_box' &&
  o.data.geometry !== undefined &&
  o.data.geometry.host.kind === 'wall' &&
  lower(o.data.geometry.host.wallId) === lower(wallId);
const xSpan = (items: DrawingItem[], objectId: string) => {
  const xs = items
    .filter(
      (i): i is Extract<DrawingItem, { kind: 'line' }> =>
        i.kind === 'line' && lower(i.objectId) === lower(objectId),
    )
    .flatMap((i) => [i.from.x, i.to.x]);
  return [Math.min(...xs), Math.max(...xs)];
};

// The kitchen with its north wall drawn east to west: start and end swapped, the thickness kept to the north (now
// the wall's right), and every offset on it measured from the new start (W - offset, less the width for a cabinet).
function northDrawnBackwards(): ModelObject[] {
  const objects = clone(kitchen());
  const north = wallAtY(objects, D);
  const g = north.data.geometry;
  [g.start, g.end] = [g.end, g.start];
  north.data.attributes.thicknessSide = 'right';
  for (const o of objects) {
    if (
      o.type === 'opening' &&
      o.data.geometry.hostWallId !== null &&
      lower(o.data.geometry.hostWallId) === lower(north.id)
    )
      o.data.geometry.offset = W - o.data.geometry.offset!;
    if (o.type === 'cabinet_box' && hostedOn(o, north.id)) {
      const geo = o.data.geometry!;
      if (geo.host.kind === 'wall') geo.host.side = 'left';
      geo.offset = W - geo.offset - o.data.attributes.width;
    }
    if (
      o.type === 'cabinet_run' &&
      o.data.geometry.hostWallId !== null &&
      lower(o.data.geometry.hostWallId) === lower(north.id)
    ) {
      o.data.geometry.start = P(W, D);
      o.data.geometry.axis = P(-1, 0);
    }
  }
  return objects;
}

describe('EZD-3016 AC-EZD-3016-1 the viewer rule', () => {
  // (0,0) to (120,0): its left face is to the north. A 'right' thickness lays the wall south, so the room is north.
  const north = wallObj('w-north-room', P(0, 0), P(120, 0), { thicknessSide: 'right' });
  const south = wallObj('w-south-room', P(0, 0), P(120, 0), { thicknessSide: 'left' });

  it('room on the north: the viewer faces south, the start is on their right, offset 30 is x 90', () => {
    expect(wallInsideSide(north)).toBe('left');
    expect(elevationMirrored(north, 'left')).toBe(true);
    expect(elevationX(north, 'left', 30, [north])).toBe(90);
    expect(elevationFrameOf(north, 'left', [north])).toEqual({ offset: 120, along: -1 });
  });

  it('room on the south: the viewer faces north, offset 30 is x 30', () => {
    expect(wallInsideSide(south)).toBe('right');
    expect(elevationMirrored(south, 'right')).toBe(false);
    expect(elevationX(south, 'right', 30, [south])).toBe(30);
    expect(elevationFrameOf(south, 'right', [south])).toEqual({ offset: 0, along: 1 });
  });
});

describe('EZD-3016 AC-EZD-3016-2 cabinet runs do not change the frame', () => {
  it("the east wall's face gives the same frame with its runs and with them removed", () => {
    // East wall (W,0) to (W,D), room to the west: the viewer faces east, north (the wall's direction) is on their
    // left, so it is mirrored about its 169 1/2" inside length. Its runs run south (axis (0,-1)) from other starts.
    const objects = kitchen();
    const east = eastWall(objects);
    const level = levelOf(objects);
    const bare = objects.filter((o) => o.type !== 'cabinet_run' && !hostedOn(o, east.id));
    expect(
      objects.some((o) => o.type === 'cabinet_run' && o.data.geometry.hostWallId === east.id),
    ).toBe(true);
    const withRuns = elevationFrame(subjectOf(east), objects, level);
    expect(withRuns).toEqual({ offset: D, along: -1 });
    expect(elevationFrame(subjectOf(east), bare, level)).toEqual(withRuns);
  });

  it("the north wall's face gives the same frame with its run and with it removed", () => {
    const objects = kitchen();
    const north = wallAtY(objects, D);
    const level = levelOf(objects);
    const bare = objects.filter((o) => o.type !== 'cabinet_run' && !hostedOn(o, north.id));
    expect(elevationFrame(subjectOf(north), objects, level)).toEqual({ offset: 0, along: 1 });
    expect(elevationFrame(subjectOf(north), bare, level)).toEqual({ offset: 0, along: 1 });
  });
});

describe('EZD-3016 AC-EZD-3016-3 the sample kitchen north elevation', () => {
  for (const [name, model] of [
    ['drawn west to east', kitchen],
    ['drawn east to west', northDrawnBackwards],
  ] as const) {
    it(`${name}: west is on the left, SB36 spans x 90 to 126 and the window's centre is at x 108`, () => {
      const objects = model();
      const north = wallAtY(objects, D);
      const list = elevationDrawingList(subjectOf(north), objects, {
        level: levelOf(objects),
        titlePt: 9,
      });
      const sb36 = objects.find((o) => hostedOn(o, north.id) && codeOf(o) === 'SB36')!;
      expect(xSpan(list.items, sb36.id)).toEqual([90, 126]);
      const window = objects.find(
        (o) =>
          o.type === 'opening' &&
          o.data.attributes.kind === 'window' &&
          o.data.geometry.hostWallId === north.id,
      )!;
      const [a, b] = xSpan(list.items, window.id);
      expect((a! + b!) / 2).toBe(108);
    });
  }
});

// The kitchen reflected across its north wall's line (y -> 2D - y): the north wall keeps its direction and every
// offset on it, but the room is now north of it, so the viewer faces south and its face is mirrored.
function reflectedAcrossNorth(): ModelObject[] {
  const objects = clone(kitchen()).filter(
    (o) =>
      o.type === 'floor' ||
      o.type === 'wall' ||
      o.type === 'room' ||
      o.type === 'opening' ||
      (o.type === 'cabinet_run' && o.data.geometry.hostWallId !== null) ||
      (o.type === 'cabinet_box' && o.data.geometry?.host.kind === 'wall'),
  );
  const ry = (p: Point) => {
    p.y = 2 * D - p.y;
  };
  for (const o of objects) {
    if (o.type === 'wall') {
      ry(o.data.geometry.start);
      ry(o.data.geometry.end);
      const t = o.data.attributes.thicknessSide;
      o.data.attributes.thicknessSide = t === 'left' ? 'right' : t === 'right' ? 'left' : t;
    } else if (o.type === 'room') o.data.geometry.boundary.forEach(ry);
    else if (o.type === 'opening') ry(o.data.geometry.center);
    else if (o.type === 'cabinet_run') {
      ry(o.data.geometry.start);
      o.data.geometry.axis.y = -o.data.geometry.axis.y;
    } else if (o.type === 'cabinet_box' && o.data.geometry?.host.kind === 'wall')
      o.data.geometry.host.side = o.data.geometry.host.side === 'left' ? 'right' : 'left';
  }
  return objects;
}

// Each item as a key in the elevation's x and y, a line by its two ends in either order.
const keysOf = (items: DrawingItem[], mapX: (x: number) => number) =>
  items
    .map((i) => {
      const r = (v: number) => Math.round(v * 1e6) / 1e6;
      if (i.kind === 'line') {
        const ends = [
          [r(mapX(i.from.x)), r(i.from.y)],
          [r(mapX(i.to.x)), r(i.to.y)],
        ]
          .map((e) => e.join(','))
          .sort();
        return `${i.objectId}|line|${i.role}|${ends.join(';')}`;
      }
      if (i.kind === 'text') return `${i.objectId}|text|${i.text}|${r(mapX(i.at.x))},${r(i.at.y)}`;
      return `${i.objectId}|${i.kind}`;
    })
    .sort();

describe('EZD-3016 AC-EZD-3016-4 a mirrored face is the inside length minus the unmirrored x', () => {
  it('every item of the reflected north face is at 145 1/2" minus its x on the kitchen\'s north face', () => {
    const plain = kitchen();
    const north = wallAtY(plain, D);
    const level = levelOf(plain);
    const unmirrored = elevationDrawingList(subjectOf(north), plain, { level, titlePt: 9 });
    expect(elevationFrame(subjectOf(north), plain, level)).toEqual({ offset: 0, along: 1 });

    const flipped = reflectedAcrossNorth();
    const fNorth = wallAtY(flipped, D);
    expect(fNorth.id).toBe(north.id);
    expect(elevationMirrored(fNorth, wallInsideSide(fNorth))).toBe(true);
    expect(elevationFrame(subjectOf(fNorth), flipped, level)).toEqual({ offset: W, along: -1 });
    const mirrored = elevationDrawingList(subjectOf(fNorth), flipped, { level, titlePt: 9 });

    expect(mirrored.items.length).toBeGreaterThan(20);
    expect(mirrored.items.every((i) => i.kind === 'line' || i.kind === 'text')).toBe(true);
    expect(keysOf(mirrored.items, (x) => x)).toEqual(keysOf(unmirrored.items, (x) => W - x));
  });
});
