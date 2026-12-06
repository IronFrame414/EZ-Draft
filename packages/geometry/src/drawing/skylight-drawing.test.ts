// EZD-649 (AC-EZD-649-1; phase-57 EZD-649 "Plan and RCP symbol: dashed rectangle (above) with both diagonals"): the
// skylight's plan items. Expected corners worked by hand from centre, axis, width and depth.
import { describe, expect, it } from 'vitest';
import { buildDrawingList } from './build';
import { skylightItems, type SkylightObject } from './skylight-drawing';
import { fixturePickShape } from '../selection/shapes';
import { symbolIdOf } from './symbol-key';

const ID = 'a0000000-0000-4000-8000-000000000649';
function skylight(axis = { x: 1, y: 0 }, kind: 'skylight' | 'tubular' = 'skylight'): SkylightObject {
  return {
    id: ID,
    type: 'skylight',
    data: {
      geometry: { center: { x: 100, y: 50 }, axis },
      status: 'new',
      level: 'f1',
      attributes: {
        kind,
        width: 20,
        depth: 40,
        impactRating: 'not_rated',
        glazing: null,
        productApproval: null,
        roofSlope: null,
        curbHeight: null,
        uFactor: null,
        shgc: null,
        heightAboveFloor: null,
        designPressure: null,
      },
    },
  } as SkylightObject;
}

describe('EZD-649 skylight plan symbol', () => {
  it('draws four dashed sides and both dashed diagonals on its status layer', () => {
    const items = skylightItems(skylight());
    expect(items).toHaveLength(6);
    for (const i of items) {
      expect(i).toMatchObject({ kind: 'line', role: 'hidden', layer: 'new', objectId: ID });
    }
    const diagonals = items.slice(4).map((i) => (i.kind === 'line' ? [i.from, i.to] : null));
    expect(diagonals).toEqual([
      [{ x: 90, y: 70 }, { x: 110, y: 30 }],
      [{ x: 110, y: 70 }, { x: 90, y: 30 }],
    ]);
    // The four sides: two 20 in. (width, along x) and two 40 in. (depth).
    const sides = items.slice(0, 4).map((i) => (i.kind === 'line' ? Math.hypot(i.to.x - i.from.x, i.to.y - i.from.y) : 0));
    expect(sides).toEqual([20, 40, 20, 40]);
  });

  it('is in the drawing list of its floor', () => {
    const list = buildDrawingList({ objects: [skylight()] }, { level: 'f1', dimensionTextPt: 8, roomHatch: null, roomLabelPt: 8 });
    expect(list.items.filter((i) => i.objectId === ID)).toEqual(skylightItems(skylight()));
  });

  it('keys by its kind, and picks by its rectangle', () => {
    expect(symbolIdOf(skylight())).toBe('skylight.skylight');
    expect(symbolIdOf(skylight(undefined, 'tubular'))).toBe('skylight.tubular');
    expect(fixturePickShape(skylight())).toMatchObject({ kind: 'quad', area: 800 });
  });
});
