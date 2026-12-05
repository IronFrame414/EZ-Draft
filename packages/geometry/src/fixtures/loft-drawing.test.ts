// EZD-647 (AC-EZD-647-3 "A loft ... draws dashed with LOFT and its area"; phase-57 EZD-647 "loft dashed outline (above)
// with LOFT and its area"). Worked by hand: a 120" x 72" loft is 8,640 sq in = 60 SF (144 sq in a square foot), so
// its label reads `LOFT · 60 SF` as a room label does (09j Room area, Q-0568 whole square feet). Four dashed sides
// (the hidden role, dashed on the sheet), the label at the middle (60, 36).
import { describe, expect, it } from 'vitest';
import { buildDrawingList } from '../drawing/build';
import type { ModelObject, ObjectStatus, Point } from '../schema';
import { parseStoredObject, CURRENT_SCHEMA_VERSION } from '../schema';
import { loftPickShape, shapeDistance } from '../selection/shapes';
import { loftItems, loftLabel, moveLoft, type LoftObject } from './loft-drawing';

const F1 = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const ROOM = '00000000-0000-4000-8000-0000000000aa';
const LOFT = '00000000-0000-4000-8000-000000000649';
const p = (x: number, y: number): Point => ({ x, y });
const BOX = [p(0, 0), p(120, 0), p(120, 72), p(0, 72)];

function loft(status: ObjectStatus = 'new'): LoftObject {
  const r = parseStoredObject({
    id: LOFT,
    type: 'loft',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { boundary: BOX },
      status,
      level: F1,
      attributes: {
        roomId: ROOM,
        clearHeightAbove: 84,
        clearHeightBelow: 84,
        access: 'stair',
        sleepingLoft: false,
      },
    },
  });
  if (!r.ok || r.object.type !== 'loft') throw new Error('bad loft');
  return r.object as LoftObject;
}

describe('EZD-647 loft plan symbol', () => {
  it('labels LOFT with its area in whole square feet', () => {
    expect(loftLabel(BOX)).toBe('LOFT · 60 SF');
  });

  it('AC-3 draws dashed with LOFT and its area in the drawing list, on its status layer', () => {
    for (const status of ['existing', 'demo', 'new'] as const) {
      const objects: ModelObject[] = [
        { id: F1, type: 'floor', data: { name: 'Floor 1', order: 1 } },
        loft(status),
      ];
      const list = buildDrawingList(
        { objects },
        { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 },
      );
      const mine = list.items.filter((i) => i.objectId === LOFT);
      expect(mine).toHaveLength(5);
      expect(mine.every((i) => i.layer === status)).toBe(true);
      const ls = mine.filter((i) => i.kind === 'line');
      expect(ls).toHaveLength(4);
      expect(ls.every((i) => i.kind === 'line' && i.role === 'hidden')).toBe(true);
      expect(mine[4]).toMatchObject({ kind: 'text', text: 'LOFT · 60 SF', at: p(60, 36) });
    }
    expect(loftItems(loft(), 10)).toHaveLength(5);
  });

  it('picks by its outline and moves every corner', () => {
    const shape = loftPickShape(loft());
    expect(shape).not.toBeNull();
    expect(shapeDistance(shape!, p(60, 36))).toBe(0);
    expect(moveLoft(loft(), p(1, 2)).data.geometry.boundary[2]).toEqual(p(121, 74));
  });
});
