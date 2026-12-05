// EZD-647 (AC-EZD-647-1 "A guard drawn with three clicks and a double-click is one guard object with three points; it
// draws as a line with ticks in the drawing list"; phase-57 EZD-647 "guard a line with a short tick every 12 in.").
// Worked by hand: points (0, 0), (30, 0), (30, 20). Length 30 + 20 = 50". Ticks at 12, 24 (first segment, x 12 and
// 24, crossing y -3 to 3) and 36, 48 (second segment, 6" and 18" up it: y 6 and 18, crossing x 33 to 27). So the
// list holds 2 segment lines and 4 ticks.
import { describe, expect, it } from 'vitest';
import { buildDrawingList } from '../drawing/build';
import type { ModelObject, ObjectStatus, Point } from '../schema';
import { parseStoredObject, CURRENT_SCHEMA_VERSION } from '../schema';
import { guardPickShape, shapeDistance } from '../selection/shapes';
import { moveSelection } from '../moves/selection';
import {
  guardItems,
  guardLengthIn,
  guardTicks,
  moveGuard,
  type GuardObject,
} from './guard-drawing';

const F1 = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const GUARD = '00000000-0000-4000-8000-000000000647';
const p = (x: number, y: number): Point => ({ x, y });

function guard(points: Point[], status: ObjectStatus = 'new'): GuardObject {
  const r = parseStoredObject({
    id: GUARD,
    type: 'guard',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { points },
      status,
      level: F1,
      attributes: {
        height: 36,
        infill: 'balusters',
        largestOpening: null,
        dropHeight: null,
        existingSound: null,
      },
    },
  });
  if (!r.ok || r.object.type !== 'guard') throw new Error('bad guard');
  return r.object as GuardObject;
}

const THREE = [p(0, 0), p(30, 0), p(30, 20)];

describe('EZD-647 guard plan symbol', () => {
  it('measures its length along its points', () => {
    expect(guardLengthIn(THREE)).toBe(50);
  });

  it('ticks every 12" along the line, across it, 6" long and centred', () => {
    const t = guardTicks(THREE);
    expect(t).toHaveLength(4);
    expect(t[0]).toEqual({ from: p(12, -3), to: p(12, 3) });
    expect(t[1]).toEqual({ from: p(24, -3), to: p(24, 3) });
    expect(t[2]!.from.x).toBeCloseTo(33, 9);
    expect(t[2]!.from.y).toBeCloseTo(6, 9);
    expect(t[2]!.to.x).toBeCloseTo(27, 9);
    expect(t[2]!.to.y).toBeCloseTo(6, 9);
    expect(t[3]!.from.y).toBeCloseTo(18, 9);
  });

  it('puts no tick at the first point or at the last', () => {
    expect(guardTicks([p(0, 0), p(24, 0)])).toHaveLength(1);
    expect(guardTicks([p(0, 0), p(10, 0)])).toHaveLength(0);
  });

  it('AC-1 draws a line with ticks in the drawing list of its floor, on the layer of its status', () => {
    for (const status of ['existing', 'demo', 'new'] as const) {
      const objects: ModelObject[] = [
        { id: F1, type: 'floor', data: { name: 'Floor 1', order: 1 } },
        guard(THREE, status),
      ];
      const list = buildDrawingList(
        { objects },
        { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 },
      );
      const mine = list.items.filter((i) => i.objectId === GUARD);
      expect(mine, status).toHaveLength(6);
      expect(mine.every((i) => i.layer === status && i.kind === 'line')).toBe(true);
      expect(mine.slice(0, 2)).toEqual([
        expect.objectContaining({ from: p(0, 0), to: p(30, 0) }),
        expect.objectContaining({ from: p(30, 0), to: p(30, 20) }),
      ]);
    }
    expect(guardItems(guard(THREE))).toHaveLength(6);
  });

  it('picks by its line, not the space inside its bend', () => {
    const shape = guardPickShape(guard(THREE));
    expect(shapeDistance(shape, p(15, 1))).toBeCloseTo(1, 9);
    expect(shapeDistance(shape, p(20, 10))).toBeCloseTo(10, 9);
  });

  it('moves every point', () => {
    const moved = moveGuard(guard(THREE), p(5, -2));
    expect(moved.data.geometry.points).toEqual([p(5, -2), p(35, -2), p(35, 18)]);
    const out = moveSelection([guard(THREE)], [GUARD], p(1, 1));
    expect(out.ok && out.changed).toEqual([
      expect.objectContaining({
        data: expect.objectContaining({ geometry: { points: [p(1, 1), p(31, 1), p(31, 21)] } }),
      }),
    ]);
  });
});
