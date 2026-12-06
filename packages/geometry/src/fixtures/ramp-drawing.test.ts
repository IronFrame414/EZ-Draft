// EZD-647 (AC-EZD-647-2 "A ramp with 6 in. rise and 72 in. run draws its outline, an arrow and the label 1:12 in the
// drawing list"; phase-57 EZD-647 "ramp outline with an arrow and its slope as 1:N"). Worked by hand: bottom edge
// (0, 0) to (36, 0), going up +y, run 72: corners (0, 0), (36, 0), (36, 72), (0, 72). The arrow runs up the middle from
// (18, 0) to (18, 72), head strokes from (15, 66) and (21, 66) (6" back, 3" each side). Slope 72 / 6 = 12, so 1:12;
// the label sits a quarter width (9") right of the arrow at mid-run: (27, 36).
// R3-111 check text: 1:12 and 1:8 are the limits, so a ramp a hair steeper than 1:12 must not read 1:12: 70 / 6 =
// 11.67 reads 1:11.6 (cut to a tenth, never rounded up); 96 / 12 = 8 reads 1:8; 120 / 12 = 10 reads 1:10.
import { describe, expect, it } from 'vitest';
import { buildDrawingList } from '../drawing/build';
import type { DrawingItem } from '../drawing/types';
import type { ModelObject, ObjectStatus, Point } from '../schema';
import { parseStoredObject, CURRENT_SCHEMA_VERSION } from '../schema';
import { rampPickShape, shapeDistance } from '../selection/shapes';
import {
  moveRamp,
  rampCorners,
  rampFrame,
  rampItems,
  rampSlopeLabel,
  type RampObject,
} from './ramp-drawing';

const F1 = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const RAMP = '00000000-0000-4000-8000-000000000648';
const p = (x: number, y: number): Point => ({ x, y });
const BOX = [p(0, 0), p(36, 0), p(36, 72), p(0, 72)];

function ramp(
  boundary: Point[] = BOX,
  status: ObjectStatus = 'new',
  rise = 6,
  run = 72,
): RampObject {
  const r = parseStoredObject({
    id: RAMP,
    type: 'ramp',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { boundary },
      status,
      level: F1,
      attributes: {
        width: 36,
        rise,
        run,
        servesEgressDoor: false,
        handrails: 'none',
        handrailHeight: null,
        topLanding: 36,
        bottomLanding: 36,
      },
    },
  });
  if (!r.ok || r.object.type !== 'ramp') throw new Error('bad ramp');
  return r.object as RampObject;
}

const lines = (items: DrawingItem[]) =>
  items.flatMap((i) => (i.kind === 'line' ? [{ from: i.from, to: i.to }] : []));

describe('EZD-647 ramp plan symbol', () => {
  it('writes the slope as 1:N', () => {
    expect(rampSlopeLabel(6, 72)).toBe('1:12');
    expect(rampSlopeLabel(12, 96)).toBe('1:8');
    expect(rampSlopeLabel(12, 120)).toBe('1:10');
    expect(rampSlopeLabel(6, 70)).toBe('1:11.6');
    expect(rampSlopeLabel(4, 50)).toBe('1:12.5');
  });

  it('AC-2 draws its outline, an arrow and 1:12 in the drawing list, on its status layer', () => {
    for (const status of ['existing', 'demo', 'new'] as const) {
      const objects: ModelObject[] = [
        { id: F1, type: 'floor', data: { name: 'Floor 1', order: 1 } },
        ramp(BOX, status),
      ];
      const list = buildDrawingList(
        { objects },
        { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 },
      );
      const mine = list.items.filter((i) => i.objectId === RAMP);
      expect(mine.every((i) => i.layer === status)).toBe(true);
      const ls = lines(mine);
      expect(ls).toEqual([
        { from: p(0, 0), to: p(36, 0) },
        { from: p(36, 0), to: p(36, 72) },
        { from: p(36, 72), to: p(0, 72) },
        { from: p(0, 72), to: p(0, 0) },
        { from: p(18, 0), to: p(18, 72) },
        { from: p(15, 66), to: p(18, 72) },
        { from: p(21, 66), to: p(18, 72) },
      ]);
      const text = mine.filter((i) => i.kind === 'text');
      expect(text).toHaveLength(1);
      expect(text[0]).toMatchObject({ text: '1:12', at: p(27, 36) });
    }
  });

  it('reads its frame from the boundary, bottom edge first', () => {
    const f = rampFrame([p(100, 50), p(100, 14), p(172, 14), p(172, 50)]);
    expect(f.width).toBe(36);
    expect(f.run).toBe(72);
    expect(f.along).toEqual(p(0, -1));
    expect(f.up).toEqual(p(1, 0));
    expect(rampCorners(f, 48, 60)).toEqual([p(100, 50), p(100, 2), p(160, 2), p(160, 50)]);
  });

  it('draws a ramp going up +x with its arrow along x', () => {
    const r = ramp([p(100, 50), p(100, 14), p(172, 14), p(172, 50)]);
    const arrow = lines(rampItems(r, 10))[4];
    expect(arrow).toEqual({ from: p(100, 32), to: p(172, 32) });
  });

  it('picks by its outline and moves every corner', () => {
    const shape = rampPickShape(ramp());
    expect(shapeDistance(shape, p(10, 10))).toBe(0);
    expect(shape.area).toBe(36 * 72);
    expect(moveRamp(ramp(), p(10, 5)).data.geometry.boundary).toEqual([
      p(10, 5),
      p(46, 5),
      p(46, 77),
      p(10, 77),
    ]);
  });
});
