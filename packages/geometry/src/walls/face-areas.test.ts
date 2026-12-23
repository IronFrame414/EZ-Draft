// EZD-3123 (AC-EZD-3123-1 to -4): a wall face's area zones, a backsplash worked out from the cabinets and a stored
// area. Hand figures: a wall from (0, 0) to (120, 0), 96" high. A base box 34 1/2" high takes the 1 1/2" counter, so
// the counter top is 36" (EZD-3017 rule 6); a 30" wall box hangs from the wall's 84" wall-cabinet top, its bottom at
// 54" (rule 3), and from 90" its bottom is at 60". A 36" x 42" window with its sill at 44", centred 60" along, covers
// 42" to 78" along and 44" to 86" up.
import { describe, expect, it } from 'vitest';
import type { ModelDocument, ModelObject, WallFaceArea, WallFaceBand } from '../schema';
import { faceZones, type FaceZone } from './face-zones';
import { ID, LEVEL_1, wallObj } from './test-utils/fixtures';
import type { WallObject } from './wall';

const BS = '00000000-0000-4000-8000-0000000000f1';
const AR = '00000000-0000-4000-8000-0000000000f2';
const SEL = '00000000-0000-4000-8000-0000000000d1';
const B1 = '00000000-0000-4000-8000-0000000000c1';
const B2 = '00000000-0000-4000-8000-0000000000c2';
const B3 = '00000000-0000-4000-8000-0000000000c3';
let n = 0;
const nextId = () => `00000000-0000-4000-8000-1${String(++n).padStart(11, '0')}`;

function wall(
  opts: {
    left?: WallFaceArea[];
    bands?: WallFaceBand[];
    wallTop?: number;
  } = {},
): WallObject {
  const w = wallObj(ID.W1, { x: 0, y: 0 }, { x: 120, y: 0 }, { thicknessSide: 'right' });
  const attributes = {
    ...w.data.attributes,
    height: 96,
    ...(opts.left === undefined ? {} : { faceAreas: { left: opts.left, right: [] } }),
    ...(opts.bands === undefined ? {} : { faces: { left: opts.bands, right: [] } }),
    ...(opts.wallTop === undefined
      ? {}
      : { cabinetHeights: { base: 34.5, wallTop: opts.wallTop } }),
  };
  return { ...w, data: { ...w.data, attributes } };
}

function box(
  group: 'base' | 'wall',
  offset: number,
  width: number,
  opts: { side?: 'left' | 'right'; counter?: boolean; status?: 'new' | 'demo' } = {},
): ModelObject {
  return {
    id: nextId(),
    type: 'cabinet_box',
    data: {
      geometry: { host: { kind: 'wall', wallId: ID.W1, side: opts.side ?? 'left' }, offset },
      status: opts.status ?? 'new',
      level: LEVEL_1,
      attributes: {
        code: group === 'base' ? `B${width}` : `W${width}30`,
        boxType: group === 'base' ? 'base' : 'wall',
        width,
        depth: group === 'base' ? 24 : 12,
        height: group === 'base' ? 34.5 : 30,
        faceLayout: 'doors_2',
        hingeSide: 'left',
        finishedEnds: 'none',
        catalogItemId: null,
        finish: null,
        group,
        ...(group === 'base' ? { counter: opts.counter ?? true } : {}),
      },
    },
  };
}

function window(): ModelObject {
  return {
    id: ID.N1,
    type: 'opening',
    data: {
      geometry: { center: { x: 60, y: 0 }, hostWallId: ID.W1, axis: null, offset: 60 },
      status: 'new',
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

const backsplash = (setTop: number): WallFaceArea => ({
  id: BS,
  kind: 'backsplash',
  setTop,
  selectionId: SEL,
});
const model = (...objects: ModelObject[]): ModelDocument => ({ objects });
const zonesOf = (m: ModelDocument): FaceZone[] => faceZones(m, ID.W1, 'left') ?? [];
const areaZone = (m: ModelDocument, id = BS): FaceZone | undefined =>
  zonesOf(m).find((z) => z.areaId === id);
const total = (zones: FaceZone[]) => zones.reduce((s, z) => s + z.netAreaSqFt, 0);

// A 96" counter run from 12" to 108" (two 48" base boxes) with two 48" wall boxes above it.
const kitchen = () => [
  box('base', 12, 48),
  box('base', 60, 48),
  box('wall', 12, 48),
  box('wall', 60, 48),
];

describe('EZD-3123 backsplash zone', () => {
  it('AC-EZD-3123-1: counter top 36" under wall cabinet bottoms at 54" over 96" is 12.0 SF; a wall-cabinet top of 90" makes it 16.0 SF', () => {
    const cabinets = kitchen();
    const at84 = areaZone(model(wall({ left: [backsplash(54)] }), ...cabinets));
    expect(at84).toMatchObject({ kind: 'backsplash', areaId: BS, selectionId: SEL, bandId: null });
    expect(at84?.start).toBe(12);
    expect(at84?.end).toBe(108);
    expect(at84?.bottom).toBe(36);
    expect(at84?.top).toBe(54);
    expect(at84?.netAreaSqIn).toBeCloseTo(96 * 18, 6);
    expect(at84?.netAreaSqFt).toBeCloseTo(12, 6);

    // The same zone, only the wall's wall-cabinet top changed.
    const at90 = areaZone(model(wall({ left: [backsplash(54)], wallTop: 90 }), ...cabinets));
    expect(at90?.top).toBe(60);
    expect(at90?.netAreaSqFt).toBeCloseTo(16, 6);
  });

  it('AC-EZD-3123-1: the face behind loses the backsplash, so the zones still sum to the face (80.0 SF)', () => {
    const zones = zonesOf(model(wall({ left: [backsplash(54)] }), ...kitchen()));
    expect(zones.map((z) => z.kind)).toEqual(['band', 'backsplash']);
    expect(zones[0]?.netAreaSqFt).toBeCloseTo(80 - 12, 6);
    expect(total(zones)).toBeCloseTo(80, 6);
  });

  it('AC-EZD-3123-2: moving the counter cabinet 6" along the wall moves the zone start and end 6"', () => {
    const before = areaZone(model(wall({ left: [backsplash(54)] }), box('base', 12, 96)));
    const after = areaZone(model(wall({ left: [backsplash(54)] }), box('base', 18, 96)));
    expect([before?.start, before?.end]).toEqual([12, 108]);
    expect([after?.start, after?.end]).toEqual([18, 114]);
    expect(after?.netAreaSqFt).toBeCloseTo(before?.netAreaSqFt ?? NaN, 6);
  });

  it('AC-EZD-3123-2: deleting the last counter cabinet leaves the zone with zero area and no error', () => {
    const m = model(wall({ left: [backsplash(54)] }), box('wall', 12, 48));
    const zones = zonesOf(m);
    const z = zones.find((x) => x.areaId === BS);
    expect(z).toBeDefined();
    expect(z?.netAreaSqIn).toBe(0);
    expect(z?.pieces).toEqual([]);
    expect(zones[0]?.netAreaSqFt).toBeCloseTo(80, 6);
  });

  it('AC-EZD-3123-3: with no wall cabinet the zone runs to its set top; the window is deducted by its part inside', () => {
    // 96" x (60 - 36) = 16.0 SF; the window's part inside is 36" x (60 - 44) = 4.0 SF, so 12.0 SF.
    const m = model(
      wall({ left: [backsplash(60)] }),
      box('base', 12, 48),
      box('base', 60, 48),
      window(),
    );
    const z = areaZone(m);
    expect(z?.top).toBe(60);
    expect(z?.netAreaSqFt).toBeCloseTo(16 - 4, 6);
    // The face is 80.0 less the 10.5 SF window, 69.5 SF in all.
    expect(total(zonesOf(m))).toBeCloseTo(69.5, 6);
  });

  it('AC-EZD-3123-3: where a wall cabinet covers only part of the counter, the rest runs to the set top', () => {
    // 48" x (54 - 36) under the wall box plus 48" x (60 - 36) beside it: 6.0 + 8.0 = 14.0 SF.
    const m = model(
      wall({ left: [backsplash(60)] }),
      box('base', 12, 48),
      box('base', 60, 48),
      box('wall', 12, 48),
    );
    expect(areaZone(m)?.netAreaSqFt).toBeCloseTo(14, 6);
  });

  it('only counters on this face count: no counter flag, a demo cabinet or the other face give no backsplash', () => {
    const m = model(
      wall({ left: [backsplash(54)] }),
      box('base', 12, 48, { counter: false }),
      box('base', 60, 48, { status: 'demo' }),
      box('base', 0, 48, { side: 'right' }),
    );
    expect(areaZone(m)?.netAreaSqIn).toBe(0);
  });
});

describe('EZD-3123 area zone', () => {
  const area: WallFaceArea = { id: AR, kind: 'area', start: 0, end: 60, top: 84, selectionId: SEL };
  const BANDS: WallFaceBand[] = [
    { id: B1, top: 36, selectionId: null },
    { id: B2, top: 48, selectionId: null },
    { id: B3, top: null, selectionId: null },
  ];

  it('AC-EZD-3123-4: offset 0 to 60" with a top of 84" is 35.0 SF and the bands behind lose exactly that', () => {
    const zones = zonesOf(model(wall({ left: [area], bands: BANDS })));
    expect(zones.map((z) => z.kind)).toEqual(['band', 'band', 'band', 'area']);
    const a = zones[3];
    expect(a).toMatchObject({
      areaId: AR,
      start: 0,
      end: 60,
      bottom: 0,
      top: 84,
      selectionId: SEL,
    });
    expect(a?.netAreaSqFt).toBeCloseTo(35, 6);
    // Bands 30, 10 and 40 SF lose 60 x 36, 60 x 12 and 60 x 36: 15, 5 and 25 SF.
    expect(zones[0]?.netAreaSqFt).toBeCloseTo(15, 6);
    expect(zones[1]?.netAreaSqFt).toBeCloseTo(5, 6);
    expect(zones[2]?.netAreaSqFt).toBeCloseTo(25, 6);
    expect(total(zones)).toBeCloseTo(80, 6);
  });

  it('AC-EZD-3123-4: a window inside both the area and the bands is taken once, so the zones sum to 69.5 SF', () => {
    const zones = zonesOf(model(wall({ left: [area], bands: BANDS }), window()));
    // The window's part inside the area: 18" x (84 - 44) = 5.0 SF.
    expect(zones[3]?.netAreaSqFt).toBeCloseTo(35 - 5, 6);
    expect(total(zones)).toBeCloseTo(80 - 10.5, 6);
  });

  it('an area past the end of the wall is clipped to the wall', () => {
    const long: WallFaceArea = { ...area, start: 100, end: 200 };
    const z = areaZone(model(wall({ left: [long] })), AR);
    expect([z?.start, z?.end]).toEqual([100, 120]);
    expect(z?.netAreaSqFt).toBeCloseTo((20 * 84) / 144, 6);
  });

  it('a face with no area zones gives the same zones as before', () => {
    const zones = zonesOf(model(wall({ bands: BANDS })));
    expect(zones.map((z) => z.netAreaSqFt)).toEqual([30, 10, 40].map((x) => expect.closeTo(x, 6)));
  });
});
