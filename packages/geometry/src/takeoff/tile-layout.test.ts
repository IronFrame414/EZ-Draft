// EZD-1614 (vault/build/assumptions/EZD-1614.md Settled "What is left after EZD-733": the layout's SF and boxes on the
// tile layout bar, from the EZD-1611a functions; 09i Data shown "floor and wall tile SF with waste"; 09i formulas
// "Wall tile: area of each wall face marked for tile to its set height, less openings, x (1 + waste)", "Boxes = SF /
// coverage per box"). Hand figures: a 120" wall in no room, tiled to 48": 120 x 48 = 5,760 sq in = 40 SF; 10% tile
// waste and 0% for a straight lay: 44 SF, 44 / 10 SF per box = 4.4, 5 boxes. A 36" window on a 36" sill takes
// 36 x (48 - 36) = 432 sq in = 3 SF below 48": 37 SF, 40.7 SF with waste, 4.07, 5 boxes.
import { describe, expect, it } from 'vitest';
import type { ModelObject } from '../schema';
import { tileLayoutTakeoff, type TakeoffSettings } from './takeoff';

const LEVEL = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const W = '00000000-0000-4000-8000-000000000001';
const T = '00000000-0000-4000-8000-000000000002';
const O = '00000000-0000-4000-8000-000000000003';

const SETTINGS: TakeoffSettings = {
  waste: { tile: 10, drywall: 10, paint: 10, trim: 10 },
  pattern: { straight: 0, diagonal: 5, herringbone: 10 },
  tileBoxSqFt: 10,
  drywallSheetSqFt: 32,
  paintCoats: 2,
  paintSqFtPerGallon: 350,
};

const wall: ModelObject = {
  id: W,
  type: 'wall',
  data: {
    geometry: { start: { x: 0, y: 0 }, end: { x: 120, y: 0 } },
    status: 'existing',
    level: LEVEL,
    attributes: {
      thickness: 4.5,
      thicknessSide: 'right',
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
};

const layout = (status: 'new' | 'existing' = 'new'): ModelObject => ({
  id: T,
  type: 'tile_layout',
  data: {
    geometry: {
      host: { kind: 'wall', wallId: W, side: 'left', height: 48 },
      start: { x: 0, y: 0 },
    },
    status,
    level: LEVEL,
    attributes: { pattern: 'straight', tileWidth: 12, tileHeight: 12, joint: 0 },
  },
});

const win: ModelObject = {
  id: O,
  type: 'opening',
  data: {
    geometry: { center: { x: 60, y: 0 }, hostWallId: W, axis: null },
    status: 'existing',
    level: LEVEL,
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

describe('EZD-1614 tileLayoutTakeoff', () => {
  it('a wall layout: 40 SF measured, 44 SF with waste, 5 boxes', () => {
    expect(tileLayoutTakeoff([wall, layout()], SETTINGS, T, { scope: 'new' })).toEqual({
      measured: 40,
      sf: 44,
      boxes: 5,
    });
  });

  it('less the window: 37 SF measured, 40.7 SF with waste, 5 boxes', () => {
    expect(tileLayoutTakeoff([wall, win, layout()], SETTINGS, T, { scope: 'new' })).toEqual({
      measured: 37,
      sf: 40.7,
      boxes: 5,
    });
  });

  it('no SF with waste and no boxes while the tile waste is not entered', () => {
    const unset = { ...SETTINGS, waste: { ...SETTINGS.waste, tile: null } };
    expect(tileLayoutTakeoff([wall, layout()], unset, T, { scope: 'new' })).toEqual({
      measured: 40,
      sf: null,
      boxes: null,
    });
  });

  it('none for a layout the takeoff does not count (not New)', () => {
    expect(tileLayoutTakeoff([wall, layout('existing')], SETTINGS, T, { scope: 'new' })).toBeNull();
  });
});
