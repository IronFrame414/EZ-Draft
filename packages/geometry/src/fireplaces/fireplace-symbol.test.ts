// EZD-653 (AC-EZD-653-1 "A masonry fireplace placed on a wall draws its firebox outline with a masonry hatch and its
// hearth extension dashed in front in the drawing list, on its status layer"; phase-57 EZD-653 "Plan symbol: firebox
// outline with a masonry hatch, the opening line, the hearth extension dashed in front and the chimney outline";
// sizes: RC-083 8 in. masonry, RC-084 20 in. least firebox depth, RC-089 hearth extension; vault/build/assumptions/
// EZD-653.md Open rows). Worked by hand:
// - a wall (0, 0) to (240, 0), 4 1/2" thick on its right (the default), so its left face is the line y = 0 and its
//   right face y = -4 1/2;
// - a click at (120, 10) is on its left: the fireplace's back goes on the face y = 0 and it opens toward +y. With a
//   36" opening and no firebox depth given (drawn 20"), its back is 20 + 8 = 28" behind the opening, so the opening's
//   middle is (120, 28), and its axis is (-1, 0) so the front (the right of the axis) is +y;
// - the masonry U: outer corners x 120 ± 26 (18 + 8), y 0 to 28; the firebox x 102 to 138, y 8 to 28;
// - the opening line (138, 28) to (102, 28);
// - a 20" hearth extension with 12" sides: x 120 ± 30 = 90 to 150, y 28 to 48, dashed on its two sides and front;
// - a masonry chimney 24" wide and 16" deep behind the masonry: x 108 to 132, y 0 to -16;
// - picked by x 90 to 150, y 0 to 48 (masonry back to hearth front, the wider of masonry and hearth);
// - a click at (120, -10) is on the right: the back on y = -4 1/2, the opening's middle (120, -32 1/2), axis (1, 0);
// - a click at (10, 10) keeps the masonry on the wall: its middle at x 26 (half of 52); on a 40" wall it is centred
//   (x 20); a click 40" off the wall with a 12" reach places nothing.
import { describe, expect, it } from 'vitest';
import { buildDrawingList } from '../drawing/build';
import type { DrawingItem } from '../drawing/types';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type ModelObject, type ObjectStatus, type Point } from '../schema';
import type { FireplaceData } from '../schema/fireplace';
import { createWallData, type WallObject } from '../walls/wall';
import {
  FIREPLACE_DRAWN_DEPTH_IN,
  fireplaceChimney,
  fireplaceHearthLines,
  fireplaceItems,
  fireplaceMasonry,
  fireplacePickShape,
  moveFireplace,
  placeFireplaceOnWall,
  type FireplaceObject,
} from './fireplace-symbol';

const F1 = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const FP = '00000000-0000-4000-8000-000000000653';
const W1 = '00000000-0000-4000-8000-000000000001';
const p = (x: number, y: number): Point => ({ x, y });

const ATTRS: FireplaceData['attributes'] = {
  construction: 'masonry',
  fuel: 'wood',
  openingWidth: 36,
  openingHeight: 24,
  hearthFront: 20,
  hearthSides: 12,
  chimney: 'masonry',
  surround: 'masonry_veneer',
  glassDoors: false,
  exteriorAir: true,
  fireboxDepth: null,
  rumford: null,
  hearthThickness: null,
  extensionThickness: null,
  fireboxFloorAbove: null,
  mantelHeight: null,
  mantelProjection: null,
  nearestTrim: null,
  manufacturerModel: null,
};

function wall(end: Point = p(240, 0)): WallObject {
  const r = createWallData({ start: p(0, 0), end, level: F1 });
  if (!r.ok) throw new Error(r.reason);
  return { id: W1, type: 'wall', data: r.data };
}

function newData(status: ObjectStatus = 'new', over: Partial<FireplaceData['attributes']> = {}): FireplaceData {
  return {
    geometry: { center: p(0, 0), axis: p(1, 0) },
    status,
    level: F1,
    attributes: { ...ATTRS, ...over },
  };
}

function placed(
  at: Point,
  status: ObjectStatus = 'new',
  over: Partial<FireplaceData['attributes']> = {},
  w: WallObject = wall(),
): FireplaceObject {
  const data = placeFireplaceOnWall({ data: newData(status, over), at, objects: [w], captureIn: 12 });
  if (data === null) throw new Error('not placed');
  const r = parseStoredObject({ id: FP, type: 'fireplace', schema_version: CURRENT_SCHEMA_VERSION, data });
  if (!r.ok || r.object.type !== 'fireplace') throw new Error('invalid');
  return r.object;
}

const close = (got: Point, want: Point) => {
  expect(got.x).toBeCloseTo(want.x, 9);
  expect(got.y).toBeCloseTo(want.y, 9);
};
const closeAll = (got: readonly Point[], want: readonly Point[]) => {
  expect(got).toHaveLength(want.length);
  got.forEach((g, i) => close(g, want[i]!));
};
const lines = (items: DrawingItem[], role: string) =>
  items.flatMap((i) => (i.kind === 'line' && i.role === role ? [[i.from, i.to]] : []));

describe('EZD-653 fireplace placement on a wall', () => {
  it('backs onto the face on the side clicked and opens into the room', () => {
    const f = placed(p(120, 10));
    close(f.data.geometry.center, p(120, 28));
    close(f.data.geometry.axis, p(-1, 0));
    const r = placed(p(120, -10));
    close(r.data.geometry.center, p(120, -32.5));
    close(r.data.geometry.axis, p(1, 0));
  });

  it('keeps the masonry between the wall ends, centres on a short wall, and needs a wall within reach', () => {
    close(placed(p(10, 10)).data.geometry.center, p(26, 28));
    close(placed(p(30, 10), 'new', {}, wall(p(40, 0))).data.geometry.center, p(20, 28));
    expect(placeFireplaceOnWall({ data: newData(), at: p(120, 40), objects: [wall()], captureIn: 12 })).toBeNull();
    expect(placeFireplaceOnWall({ data: newData(), at: p(120, 10), objects: [], captureIn: 12 })).toBeNull();
  });
});

describe('EZD-653 fireplace plan symbol', () => {
  it('the masonry U, the hearth extension and the chimney outline', () => {
    const f = placed(p(120, 10));
    expect(FIREPLACE_DRAWN_DEPTH_IN).toBe(20);
    closeAll(fireplaceMasonry(f), [
      p(146, 28),
      p(146, 0),
      p(94, 0),
      p(94, 28),
      p(102, 28),
      p(102, 8),
      p(138, 8),
      p(138, 28),
    ]);
    closeAll(
      fireplaceHearthLines(f).flatMap((l) => [l.from, l.to]),
      [p(150, 28), p(150, 48), p(150, 48), p(90, 48), p(90, 48), p(90, 28)],
    );
    closeAll(fireplaceChimney(f)!, [p(132, 0), p(132, -16), p(108, -16), p(108, 0)]);
    const pick = fireplacePickShape(f);
    expect(pick.kind).toBe('quad');
    if (pick.kind === 'quad') closeAll(pick.points, [p(150, 0), p(90, 0), p(90, 48), p(150, 48)]);
    expect(pick.area).toBeCloseTo(60 * 48, 9);
  });

  it('AC-1 a masonry fireplace on a wall draws its hatched firebox outline and its dashed hearth extension, on its status layer', () => {
    const w = wall();
    const f = placed(p(120, 10), 'new');
    const models: ModelObject[] = [{ id: F1, type: 'floor', data: { name: 'Floor 1', order: 1 } } as ModelObject, w, f];
    const list = buildDrawingList(
      { objects: models },
      { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 },
    );
    const mine = list.items.filter((i) => i.objectId === FP);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((i) => i.layer === 'new')).toBe(true);
    // The firebox outline: the eight sides of the masonry U, cut weight, both jamb faces on the opening line y 28:
    // x 94 to 102 and x 138 to 146.
    const cut = lines(mine, 'cut');
    expect(cut).toHaveLength(8);
    const face = (x1: number, x2: number) =>
      cut.some(
        ([a, b]) =>
          Math.abs(a!.y - 28) < 1e-9 &&
          Math.abs(b!.y - 28) < 1e-9 &&
          Math.abs(Math.min(a!.x, b!.x) - x1) < 1e-9 &&
          Math.abs(Math.max(a!.x, b!.x) - x2) < 1e-9,
      );
    expect(face(94, 102)).toBe(true);
    expect(face(138, 146)).toBe(true);
    // The masonry hatch, inside the U and never inside the firebox.
    const hatch = mine.filter((i) => i.kind === 'hatch');
    expect(hatch).toHaveLength(1);
    const h = hatch[0]!;
    if (h.kind !== 'hatch') throw new Error('not a hatch');
    closeAll(h.boundary, fireplaceMasonry(f));
    expect(h.segments.length).toBeGreaterThan(0);
    for (const s of h.segments) {
      const m = p((s.from.x + s.to.x) / 2, (s.from.y + s.to.y) / 2);
      expect(m.x).toBeGreaterThanOrEqual(94 - 1e-9);
      expect(m.x).toBeLessThanOrEqual(146 + 1e-9);
      expect(m.y).toBeGreaterThanOrEqual(-1e-9);
      expect(m.y).toBeLessThanOrEqual(28 + 1e-9);
      const inFirebox = m.x > 102 + 1e-6 && m.x < 138 - 1e-6 && m.y > 8 + 1e-6;
      expect(inFirebox).toBe(false);
    }
    // The hearth extension, dashed (hidden weight), in front of the opening.
    const dashed = lines(mine, 'hidden');
    closeAll(dashed.flat(), [p(150, 28), p(150, 48), p(150, 48), p(90, 48), p(90, 48), p(90, 28)]);
    // The opening line and the chimney's three sides, beyond weight.
    const beyond = lines(mine, 'beyond');
    closeAll(beyond.flat(), [p(138, 28), p(102, 28), p(132, 0), p(132, -16), p(132, -16), p(108, -16), p(108, -16), p(108, 0)]);
  });

  it('draws on its status layer: Existing on existing, Demo on demo', () => {
    expect(fireplaceItems(placed(p(120, 10), 'existing')).every((i) => i.layer === 'existing')).toBe(true);
    expect(fireplaceItems(placed(p(120, 10), 'demo')).every((i) => i.layer === 'demo')).toBe(true);
  });

  it('a factory-built unit has no masonry hatch; no chimney and no extension draw nothing', () => {
    const items = fireplaceItems(
      placed(p(120, 10), 'new', { construction: 'factory_built', chimney: 'none', hearthFront: 0 }),
    );
    expect(items.filter((i) => i.kind === 'hatch')).toEqual([]);
    expect(lines(items, 'hidden')).toEqual([]);
    expect(lines(items, 'beyond')).toHaveLength(1); // the opening line only
    expect(fireplaceItems(placed(p(120, 10), 'new', { construction: 'masonry_heater' })).some((i) => i.kind === 'hatch')).toBe(true);
  });

  it('a given firebox depth sets the masonry back', () => {
    const f = placed(p(120, 10));
    const deeper: FireplaceObject = { ...f, data: { ...f.data, attributes: { ...f.data.attributes, fireboxDepth: 24 } } };
    // The opening stays; the back is 24 + 8 = 32" behind it: y -4.
    close(fireplaceMasonry(deeper)[1]!, p(146, -4));
    close(fireplaceMasonry(deeper)[5]!, p(102, 4));
  });

  it('AC-3 moves by the delta, its opening middle', () => {
    const f = placed(p(120, 10));
    const m = moveFireplace(f, p(24, -6));
    close(m.data.geometry.center, p(144, 22));
    expect(m.data.geometry.axis).toEqual(f.data.geometry.axis);
    expect(m.data.attributes).toEqual(f.data.attributes);
  });
});
