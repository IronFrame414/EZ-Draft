// EZD-650 (AC-EZD-650-1; phase-57 EZD-650 "A 16 ft garage door hosts on a wall and draws with its dashed overhead line
// and no swing"; vault/build/assumptions/EZD-650.md Settled "Garage door symbol": "Wall gap with a dashed line 3 in.
// inside the face, no swing arc"). Expected points worked by hand: a 240 in. wall along x from (0, 0), its line the
// inside face (schema/wall.ts), 4 1/2 in. thick; a 192 in. (16 ft) garage door centred at x = 120 runs from x = 24 to
// x = 216.
import { describe, expect, it } from 'vitest';
import { buildDrawingList } from './build';
import { SYSTEM_SYMBOLS, symbolIdOf } from './symbol-key';
import { createOpeningData, DEFAULT_GARAGE_DOOR_SIZE } from '../openings/opening';
import { openingPreview } from '../openings/placement';
import type { ModelObject, Point } from '../schema';
import type { WallObject } from '../walls/wall';

const LEVEL = 'f1';
const WALL = 'a0000000-0000-4000-8000-000000000650';
const GD = 'b0000000-0000-4000-8000-000000000650';
const P = (x: number, y: number): Point => ({ x, y });

function wall(side: 'left' | 'right' | 'center'): WallObject {
  return {
    id: WALL,
    type: 'wall',
    data: {
      geometry: { start: P(0, 0), end: P(240, 0) },
      status: 'existing',
      level: LEVEL,
      attributes: {
        thickness: 4.5,
        thicknessSide: side,
        height: 96,
        topCutToCeiling: false,
        bearing: false,
        layers: [
          { material: 'drywall', thickness: 0.5 },
          { material: 'stud', thickness: 3.5 },
          { material: 'drywall', thickness: 0.5 },
        ],
      },
    },
  } as WallObject;
}

function garageDoor(host: WallObject): ModelObject {
  const data = createOpeningData({ kind: 'garage_door', host, center: P(120, 0), status: 'new' });
  return { id: GD, type: 'opening', data };
}

const view = { level: LEVEL, dimensionTextPt: 8, roomHatch: null, roomLabelPt: 8 };
const list = (side: 'left' | 'right' | 'center') => {
  const w = wall(side);
  return buildDrawingList({ objects: [w, garageDoor(w)] }, view);
};

describe('EZD-650 garage door plan symbol (AC-EZD-650-1)', () => {
  it('a new garage door is 16 ft wide, from the floor, with no swing or hand', () => {
    const a = (garageDoor(wall('right')) as Extract<ModelObject, { type: 'opening' }>).data.attributes;
    expect(DEFAULT_GARAGE_DOOR_SIZE.width).toBe(192);
    expect(a).toMatchObject({ kind: 'garage_door', width: 192, sillHeight: 0, swing: null, hand: null });
  });

  it('hosts on the wall under the pointer, its centre on the wall line', () => {
    const w = wall('right');
    const r = openingPreview({ kind: 'garage_door', host: w, walls: [w], openings: [], point: P(120, 2), width: 192, flipped: false });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.geometry).toMatchObject({ hostWallId: WALL, center: P(120, 0) });
    expect(r.data.attributes).toMatchObject({ kind: 'garage_door', width: 192, swing: null, hand: null });
  });

  it('cuts the wall: its face lines stop at x = 24 and start again at x = 216', () => {
    const wallLines = list('right').items.filter((i) => i.objectId === WALL && i.kind === 'line');
    for (const i of wallLines) {
      if (i.kind !== 'line') continue;
      const lo = Math.min(i.from.x, i.to.x);
      const hi = Math.max(i.from.x, i.to.x);
      // No wall line crosses the opening.
      expect(lo >= 216 - 1e-9 || hi <= 24 + 1e-9, `${lo}..${hi}`).toBe(true);
    }
    // Both jambs are drawn across the wall.
    const jambs = wallLines.filter((i) => i.kind === 'line' && i.from.x === i.to.x).map((i) => (i.kind === 'line' ? i.from.x : 0));
    expect(jambs.sort((a, b) => a - b)).toEqual([24, 216]);
  });

  it('draws one dashed line across the opening 3 in. inside the face, and no swing arc', () => {
    const items = list('right').items.filter((i) => i.objectId === GD);
    expect(items).toEqual([
      { layer: 'new', objectId: GD, kind: 'line', role: 'hidden', from: P(24, 3), to: P(216, 3) },
    ]);
    expect(items.some((i) => i.kind === 'arc')).toBe(false);
  });

  it('the inside is away from the wall thickness: a wall thick to its left has the line at y = -3', () => {
    const items = list('left').items.filter((i) => i.objectId === GD);
    expect(items).toEqual([
      { layer: 'new', objectId: GD, kind: 'line', role: 'hidden', from: P(24, -3), to: P(216, -3) },
    ]);
  });

  it('a centered wall takes its left face: 2 1/4 in. + 3 in.', () => {
    const items = list('center').items.filter((i) => i.objectId === GD);
    expect(items).toEqual([
      { layer: 'new', objectId: GD, kind: 'line', role: 'hidden', from: P(24, 5.25), to: P(216, 5.25) },
    ]);
  });

  it('keys as a garage door, listed with the doors', () => {
    expect(symbolIdOf(garageDoor(wall('right')))).toBe('opening.garage_door');
    expect(SYSTEM_SYMBOLS.find((s) => s.id === 'opening.garage_door')).toMatchObject({ group: 'doors', label: 'Garage door' });
  });
});
