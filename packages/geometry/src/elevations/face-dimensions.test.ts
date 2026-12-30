// EZD-3047 · AC-EZD-3047-1 to -3: the dimensions of a wall face's elevation. Expected values come from the acceptance
// criteria, the 2.5D build spec ("Generated views > Elevations", Dimensions; "Units: ... feet and inches to 1/8"") and
// the sample kitchen (fixtures/sample-kitchen.ts: 145 1/2" x 169 1/2" inside, walls 96" high; the north wall's base
// boxes 34 1/2" high under a counter to 36", its uppers 30" high under the 84" wall cabinet top). Texts are the length
// formatter's shape (feet' inches fraction"): 96" is 8' 0", 145 1/2" is 12' 1 1/2", 34 1/2" is 2' 10 1/2", 36" is
// 3' 0", 30" is 2' 6", 84" is 7' 0", 42" is 3' 6", 48" is 4' 0".
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import {
  parseStoredObject,
  type DeviceHost,
  type DeviceKind,
  type ModelObject,
  type Point,
  type StoredObject,
} from '../schema';
import { LEVEL_1, wallObj } from '../walls/test-utils/fixtures';
import {
  elevationDimensions,
  formatElevationLength,
  type ElevationDimension,
  type ElevationDimensionKind,
} from './face-dimensions';
import { elevationFaces } from './faces';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P = (x: number, y: number): Point => ({ x, y });
const VERSION = sampleKitchenModel().find((o) => o.type === 'device')!.schema_version;

function parsed(stored: readonly StoredObject[]): ModelObject[] {
  return stored.map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
    return r.object;
  });
}

function device(n: number, kind: DeviceKind, host: DeviceHost): StoredObject {
  return {
    id: id(n),
    type: 'device',
    schema_version: VERSION,
    data: { geometry: { host }, status: 'new', level: LEVEL_1, attributes: { kind } },
  } as StoredObject;
}

const ofKind = (ds: readonly ElevationDimension[], kind: ElevationDimensionKind) =>
  ds.filter((d) => d.kind === kind);
const summary = (d: ElevationDimension) => ({ length: d.length, text: d.text });

describe('EZD-3047 elevation dimensions', () => {
  describe('AC-EZD-3047-1: the sample kitchen north elevation', () => {
    const objects = parsed(sampleKitchenModel());
    const level = objects.find((o) => o.type === 'floor')!.id;
    const northWall = objects.find((w) => {
      if (w.type !== 'wall') return false;
      const { start, end } = w.data.geometry;
      return start.y === end.y && start.y > 0;
    })!;
    const face = elevationFaces(objects, level).find((f) => f.wallId === northWall.id)!;
    const dims = elevationDimensions(objects, face.wallId, face.side);

    it('has a wall height of 96" from the floor to the top, at one side of the wall', () => {
      const [h, ...rest] = ofKind(dims, 'wall_height');
      expect(rest).toEqual([]);
      expect(summary(h!)).toEqual({ length: 96, text: `8' 0"` });
      expect([h!.from, h!.to]).toEqual([P(0, 0), P(0, 96)]);
    });

    it('has an overall inside length of 145 1/2" along the floor line, drawn under it', () => {
      const [l, ...rest] = ofKind(dims, 'inside_length');
      expect(rest).toEqual([]);
      expect(summary(l!)).toEqual({ length: 145.5, text: `12' 1 1/2"` });
      expect([l!.from, l!.to]).toEqual([P(0, 0), P(145.5, 0)]);
      const lines = l!.items.filter((i) => i.kind === 'line');
      // The dimension line itself lies below the floor line.
      expect(lines.some((i) => i.kind === 'line' && i.from.y < 0 && i.to.y < 0)).toBe(true);
    });

    it('has a base cabinet height of 34 1/2" and a counter height of 36", from the floor', () => {
      expect(ofKind(dims, 'base_cabinet_height').map(summary)).toEqual([
        { length: 34.5, text: `2' 10 1/2"` },
      ]);
      expect(ofKind(dims, 'counter_height').map(summary)).toEqual([{ length: 36, text: `3' 0"` }]);
      for (const d of [...ofKind(dims, 'base_cabinet_height'), ...ofKind(dims, 'counter_height')])
        expect(d.from.y).toBe(0);
    });

    it('has a wall cabinet height of 30" (its bottom to its top) and a wall cabinet top of 84" from the floor', () => {
      const [height, ...h2] = ofKind(dims, 'wall_cabinet_height');
      const [top, ...t2] = ofKind(dims, 'wall_cabinet_top');
      expect([h2, t2]).toEqual([[], []]);
      expect(summary(height!)).toEqual({ length: 30, text: `2' 6"` });
      expect([height!.from.y, height!.to.y]).toEqual([54, 84]);
      expect(summary(top!)).toEqual({ length: 84, text: `7' 0"` });
      expect([top!.from.y, top!.to.y]).toEqual([0, 84]);
    });

    it('draws every dimension on the dimensions layer in the dimension pen, its text being its own', () => {
      for (const d of dims) {
        expect(d.items.length).toBeGreaterThan(0);
        for (const i of d.items) {
          expect(i.layer).toBe('dimensions');
          if (i.kind === 'line') expect(i.role).toBe('dimension');
        }
        expect(
          d.items.filter((i) => i.kind === 'text').map((i) => i.kind === 'text' && i.text),
        ).toEqual([d.text]);
      }
    });
  });

  describe('AC-EZD-3047-2: device heights', () => {
    // One free wall 120" long west to east, its right face not mirrored (x = offset).
    const wall = wallObj(id(1), P(0, 0), P(120, 0));
    const host = (offset: number, height: number): DeviceHost => ({
      kind: 'wall',
      wallId: wall.id,
      side: 'right',
      offset,
      height,
    });

    it('a receptacle at 42" and a switch at 48" each run from the floor line to their centre, 42" and 48"', () => {
      const objects = [
        wall,
        ...parsed([
          device(10, 'receptacle_duplex', host(30, 42)),
          device(11, 'switch_single', host(60, 48)),
        ]),
      ];
      const ds = ofKind(elevationDimensions(objects, wall.id, 'right'), 'device_height');
      expect(ds.map((d) => [d.objectId, d.from, d.to, d.length, d.text])).toEqual([
        [id(10), P(30, 0), P(30, 42), 42, `3' 6"`],
        [id(11), P(60, 0), P(60, 48), 48, `4' 0"`],
      ]);
    });

    it('devices sharing one height each get their own dimension', () => {
      const objects = [
        wall,
        ...parsed([
          device(10, 'receptacle_duplex', host(20, 16)),
          device(11, 'receptacle_duplex', host(80, 16)),
        ]),
      ];
      const ds = ofKind(elevationDimensions(objects, wall.id, 'right'), 'device_height');
      expect(ds.map((d) => [d.objectId, d.length])).toEqual([
        [id(10), 16],
        [id(11), 16],
      ]);
    });

    it('a switch stacked over a receptacle at one offset has its line further out, so the two do not overlap', () => {
      const objects = [
        wall,
        ...parsed([
          device(10, 'receptacle_duplex', host(30, 42)),
          device(11, 'switch_single', host(30, 48)),
        ]),
      ];
      const ds = ofKind(elevationDimensions(objects, wall.id, 'right'), 'device_height');
      const lineX = (d: ElevationDimension) =>
        d.items.flatMap((i) => (i.kind === 'line' && i.from.x === i.to.x ? [i.from.x] : []));
      expect(ds).toHaveLength(2);
      const a = Math.max(...lineX(ds[0]!));
      const b = Math.max(...lineX(ds[1]!));
      expect(b).toBeGreaterThan(a);
    });
  });

  describe('AC-EZD-3047-3: a bare face', () => {
    it('a face with no cabinets and no devices has only the wall height and the overall inside length', () => {
      const wall = wallObj(id(1), P(0, 0), P(120, 0));
      const ds = elevationDimensions([wall], wall.id, 'right');
      expect(ds.map((d) => [d.kind, d.length])).toEqual([
        ['wall_height', wall.data.attributes.height],
        ['inside_length', 120],
      ]);
    });

    it('a wall not in the model has no dimensions', () => {
      expect(elevationDimensions([], id(9), 'right')).toEqual([]);
    });
  });

  describe('the length text at 1/8"', () => {
    it('rounds to the nearest 1/8", halfway up, and writes feet and inches', () => {
      expect(formatElevationLength(34.5)).toBe(`2' 10 1/2"`);
      expect(formatElevationLength(10.125)).toBe(`10 1/8"`);
      // 1/16" over 10 1/8" is halfway to 10 1/4": up.
      expect(formatElevationLength(10.1875)).toBe(`10 1/4"`);
      expect(formatElevationLength(10.15)).toBe(`10 1/8"`);
    });
  });
});
