// EZD-1614 (AC-EZD-1614-1 "wall tile is cut around openings in the elevation"): the tile sheet's tiled wall elevation
// (EZD-738) draws no tile line through an opening. Hand figures: the fixture's 120" wall is tiled on its left face to
// 60" in 12" x 24" tiles with a 1/8" joint; a 36" x 48" window centred 60" along on a 36" sill takes x 42-78" (the same
// either way along the wall, it is centred) and y 36-60" below the tile's set height. Without the window, the joint
// at x 48.5" (4 x 12.125", mirrored to 120 - 48.5 = 71.5") and others cross that box; with it, none do, and its sides
// at x 42" and 78" are drawn as cuts from 36" to 60", less the 1/8" joint between the rows at 48.125-48.25" (rows
// every 24.125"), where there is no tile: 24 - 0.125 = 23.875".
import { CURRENT_SCHEMA_VERSION, type StoredObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { FLOOR_ID, WALL_ID, WALL_TILE_ID, base, wallTile } from '../../lib/sheets/trade-fixtures';
import { tileWallDrawings } from '.';

const windowObject: StoredObject = {
  id: '9a1b2c3d-0001-4e00-8a00-0000000000f1',
  type: 'opening',
  schema_version: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { center: { x: 60, y: 0 }, hostWallId: WALL_ID, axis: null },
    status: 'new',
    level: FLOOR_ID,
    attributes: {
      kind: 'window',
      width: 36,
      height: 48,
      roughOpening: { width: 38, height: 50 },
      sillHeight: 36,
      swing: null,
      hand: null,
      impactRating: 'not_rated',
      shutterType: null,
      roughOpeningMode: 'auto',
    },
  },
};

type Seg = { from: { x: number; y: number }; to: { x: number; y: number } };
const tileSegments = (objects: StoredObject[]): Seg[] => {
  const [w] = tileWallDrawings(objects, FLOOR_ID, '24x36');
  const item = w!.list.items.find((i) => i.objectId === WALL_TILE_ID && i.kind === 'hatch');
  return (item as unknown as { segments: Seg[] }).segments;
};
const inWindow = (s: Seg) => {
  const x = (s.from.x + s.to.x) / 2;
  const y = (s.from.y + s.to.y) / 2;
  return x > 42 + 1e-6 && x < 78 - 1e-6 && y > 36 + 1e-6 && y < 60 - 1e-6;
};

describe('EZD-1614 the tile sheet cuts wall tile around openings', () => {
  it('without a window tile lines cross where it would be', () => {
    expect(tileSegments([...base, wallTile()]).some(inWindow)).toBe(true);
  });

  it('AC-EZD-1614-1: with the window no tile line runs through it, and its sides are drawn as cuts', () => {
    const segs = tileSegments([...base, windowObject, wallTile()]);
    expect(segs.filter(inWindow)).toEqual([]);
    for (const x of [42, 78]) {
      const side = segs.filter((s) => Math.abs(s.from.x - x) < 1e-6 && Math.abs(s.to.x - x) < 1e-6);
      const covered = side.reduce((h, s) => h + Math.abs(s.to.y - s.from.y), 0);
      expect(covered).toBeCloseTo(23.875, 6);
    }
  });
});
