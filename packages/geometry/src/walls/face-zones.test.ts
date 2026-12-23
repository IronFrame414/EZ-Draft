// EZD-3122 (AC-EZD-3122-1, -2, -3): the zones of a wall face from its horizontal bands. Expected areas come from the
// acceptance criteria: a face 120" long and 96" high, bands topped at 36" and 48".
import { describe, expect, it } from 'vitest';
import type { ModelDocument, ModelObject, WallFaceBand } from '../schema';
import { faceZones } from './face-zones';
import { ID, LEVEL_1, wallObj } from './test-utils/fixtures';
import type { WallObject } from './wall';

const B1 = '00000000-0000-4000-8000-0000000000c1';
const B2 = '00000000-0000-4000-8000-0000000000c2';
const B3 = '00000000-0000-4000-8000-0000000000c3';
const SEL = '00000000-0000-4000-8000-0000000000d1';
const FINISH_L = '00000000-0000-4000-8000-0000000000e1';
const FINISH_R = '00000000-0000-4000-8000-0000000000e2';

const BANDS: WallFaceBand[] = [
  { id: B1, top: 36, selectionId: SEL },
  { id: B2, top: 48, selectionId: null },
  { id: B3, top: null, selectionId: null },
];

function wall(
  opts: { height?: number; left?: WallFaceBand[]; right?: WallFaceBand[]; finish?: boolean } = {},
): WallObject {
  const w = wallObj(ID.W1, { x: 0, y: 0 }, { x: 120, y: 0 }, { thicknessSide: 'right' });
  const attributes = {
    ...w.data.attributes,
    height: opts.height ?? 96,
    ...(opts.left !== undefined || opts.right !== undefined
      ? { faces: { left: opts.left ?? [], right: opts.right ?? [] } }
      : {}),
    ...(opts.finish === true ? { finishItemId: { left: FINISH_L, right: FINISH_R } } : {}),
  };
  return { ...w, data: { ...w.data, attributes } };
}

// A 36" x 42" window with its sill at 44", centred 60" along the wall.
function window(status: 'new' | 'demo' = 'new'): ModelObject {
  return {
    id: ID.N1,
    type: 'opening',
    data: {
      geometry: { center: { x: 60, y: 0 }, hostWallId: ID.W1, axis: null, offset: 60 },
      status,
      level: LEVEL_1,
      attributes: {
        kind: 'window',
        width: 36,
        height: 42,
        roughOpening: { width: 36.5, height: 42.5 },
        sillHeight: 44,
        swing: null,
        hand: null,
        impactRating: 'not_rated',
        shutterType: null,
        roughOpeningMode: 'auto',
      },
    },
  };
}

const model = (...objects: ModelObject[]): ModelDocument => ({ objects });
const sqft = (zones: ReturnType<typeof faceZones>) => (zones ?? []).map((z) => z.netAreaSqFt);

describe('EZD-3122 faceZones', () => {
  it('AC-EZD-3122-1: bands topped at 36" and 48" on a 120" x 96" face give 30.0, 10.0 and 40.0 SF, summing to 80.0 SF', () => {
    const zones = faceZones(model(wall({ left: BANDS })), ID.W1, 'left');
    expect(zones?.map((z) => [z.bandId, z.bottom, z.top, z.selectionId])).toEqual([
      [B1, 0, 36, SEL],
      [B2, 36, 48, null],
      [B3, 48, 96, null],
    ]);
    const areas = sqft(zones);
    expect(areas[0]).toBeCloseTo(30, 6);
    expect(areas[1]).toBeCloseTo(10, 6);
    expect(areas[2]).toBeCloseTo(40, 6);
    expect(areas.reduce((s, a) => s + a, 0)).toBeCloseTo(80, 6);
    expect(zones?.[0]?.netAreaSqIn).toBeCloseTo(120 * 36, 6);
  });

  it('AC-EZD-3122-2: a 36" x 42" window with its sill at 44" takes 1.0 SF from the middle band, 9.5 SF from the top, none below', () => {
    const areas = sqft(faceZones(model(wall({ left: BANDS }), window()), ID.W1, 'left'));
    expect(areas[0]).toBeCloseTo(30, 6);
    expect(areas[1]).toBeCloseTo(10 - 1, 6);
    expect(areas[2]).toBeCloseTo(40 - 9.5, 6);
  });

  it('AC-EZD-3122-2: the window is taken from the other face too, since it goes through the wall', () => {
    const areas = sqft(faceZones(model(wall({ right: BANDS }), window()), ID.W1, 'right'));
    expect(areas[1]).toBeCloseTo(9, 6);
    expect(areas[2]).toBeCloseTo(30.5, 6);
  });

  it('AC-EZD-3122-2: a window placed by its centre only (no stored offset) is deducted the same', () => {
    const w = window();
    if (w.type !== 'opening') throw new Error('opening');
    const noOffset: ModelObject = {
      ...w,
      data: { ...w.data, geometry: { ...w.data.geometry, offset: null } },
    };
    const areas = sqft(faceZones(model(wall({ left: BANDS }), noOffset), ID.W1, 'left'));
    expect(areas[1]).toBeCloseTo(9, 6);
    expect(areas[2]).toBeCloseTo(30.5, 6);
  });

  it('a demo opening is not deducted', () => {
    const areas = sqft(faceZones(model(wall({ left: BANDS }), window('demo')), ID.W1, 'left'));
    expect(areas).toEqual([30, 10, 40].map((a) => expect.closeTo(a, 6)));
  });

  it('AC-EZD-3122-3: raising the wall height from 96" to 108" changes only the top zone (40.0 to 50.0 SF)', () => {
    const low = sqft(faceZones(model(wall({ left: BANDS })), ID.W1, 'left'));
    const high = faceZones(model(wall({ left: BANDS, height: 108 })), ID.W1, 'left');
    const areas = sqft(high);
    expect(areas[0]).toBe(low[0]);
    expect(areas[1]).toBe(low[1]);
    expect(areas[2]).toBeCloseTo(50, 6);
    expect(high?.[2]?.top).toBe(108);
  });

  it("AC-EZD-3122-3: a face with no bands is one zone of the whole face wearing the side's old finish", () => {
    for (const w of [wall({ finish: true }), wall({ finish: true, left: [], right: BANDS })]) {
      const zones = faceZones(model(w), ID.W1, 'left');
      expect(zones).toHaveLength(1);
      expect(zones?.[0]).toMatchObject({
        bandId: null,
        bottom: 0,
        top: 96,
        selectionId: null,
        finishItemId: FINISH_L,
      });
      expect(zones?.[0]?.netAreaSqFt).toBeCloseTo(80, 6);
    }
    expect(faceZones(model(wall({ finish: true })), ID.W1, 'right')?.[0]?.finishItemId).toBe(
      FINISH_R,
    );
    expect(faceZones(model(wall()), ID.W1, 'right')?.[0]?.finishItemId).toBeNull();
  });

  it('AC-EZD-3122-4: the two faces of one wall hold separate bands', () => {
    const right: WallFaceBand[] = [
      { id: B1, top: 60, selectionId: null },
      { id: B2, top: null, selectionId: SEL },
    ];
    const m = model(wall({ left: BANDS, right }));
    expect(faceZones(m, ID.W1, 'left')?.map((z) => z.top)).toEqual([36, 48, 96]);
    expect(sqft(faceZones(m, ID.W1, 'right'))).toEqual([50, 30].map((a) => expect.closeTo(a, 6)));
  });

  it('an id that is not a wall gives null', () => {
    expect(faceZones(model(wall()), ID.W2, 'left')).toBeNull();
  });
});
