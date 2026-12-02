// EZD-804 (AC-EZD-804-1 "A closed region takes the active hatch"; AC-EZD-804-2 "Hidden lines print dashed.";
// vault/build/assumptions/EZD-804.md Settled "Closed region for Hatch and Extrude" (a rectangle, circle, closed
// polyline, or a loop of lines and arcs whose ends meet within 1/64"; a click fills the smallest closed shape holding
// the point), "The ten standard hatches", "Dash patterns on paper" (Hidden 3/32" dash, 1/16" gap)).
// Worked by hand: 1 1/2" = 1'-0" is 1.5/12 = 0.125 paper inch per model inch, so Steel's 1/32" paper spacing is
// 0.25" of the detail; a 4" square has area 16; a half disk of radius 2 has area 2π ≈ 6.283.
import { describe, expect, it } from 'vitest';
import { detailPrintItems } from '../detail/steps';
import { newDetailData, type DetailData, type DetailShape } from '../schema';
import {
  HATCH_PAPER_IN,
  closedRegions,
  detailHatchItems,
  detailPaperPerModelIn,
  hatchPatternSegments,
  hatchPolygon,
  polygonArea,
  regionAt,
  withHatch,
} from './detail-hatch';
import { sheetSvg } from './sheet-svg';
import { DETAIL_HATCHES, DETAIL_SCALE_IN_PER_FT } from '../schema/detail';

const L = '00000000-0000-4000-8000-0000000000aa';
const L2 = '00000000-0000-4000-8000-0000000000bb';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const base = { role: 'cut' as const, layer: L };
const P = (x: number, y: number) => ({ x, y });
const line = (n: number, a: [number, number], b: [number, number]): DetailShape => ({
  ...base,
  id: id(n),
  kind: 'line',
  a: P(...a),
  b: P(...b),
});
const rect = (n: number, a: [number, number], b: [number, number]): DetailShape => ({
  ...base,
  id: id(n),
  kind: 'rectangle',
  a: P(...a),
  b: P(...b),
});
const SCALE = 0.125;

function detail(shapes: DetailShape[], over: Partial<DetailData> = {}): DetailData {
  return {
    ...newDetailData({
      number: 3,
      title: 'Floating shelf at range wall',
      scale: '1-1/2',
      start: 'blank',
      layerId: L,
      layerName: 'Layer 1',
    }),
    shapes,
    ...over,
  };
}

// A 4" square of four separate lines, drawn in a jumbled order and direction.
const square = [
  line(1, [0, 0], [4, 0]),
  line(2, [4, 4], [4, 0]),
  line(3, [4, 4], [0, 4]),
  line(4, [0, 0], [0, 4]),
];

describe('EZD-804 closed regions', () => {
  it('area is positive counter-clockwise, negative clockwise', () => {
    expect(polygonArea([P(0, 0), P(1, 0), P(1, 1), P(0, 1)])).toBe(1);
    expect(polygonArea([P(0, 0), P(0, 1), P(1, 1), P(1, 0)])).toBe(-1);
  });

  it('a rectangle, a circle and a closed polyline are closed; an open polyline is not', () => {
    const shapes: DetailShape[] = [
      rect(1, [0, 0], [10, 1.75]),
      { ...base, id: id(2), kind: 'circle', center: P(20, 0), radius: 2 },
      {
        ...base,
        id: id(3),
        kind: 'polyline',
        points: [P(30, 0), P(34, 0), P(32, 3)],
        closed: true,
      },
      {
        ...base,
        id: id(4),
        kind: 'polyline',
        points: [P(40, 0), P(44, 0), P(42, 3)],
        closed: false,
      },
    ];
    expect(closedRegions(shapes).map((r) => r.shapeId)).toEqual([id(1), id(2), id(3)]);
    expect(regionAt(shapes, P(5, 1))?.shapeId).toBe(id(1));
    expect(regionAt(shapes, P(20.5, 0.5))?.shapeId).toBe(id(2));
    expect(regionAt(shapes, P(32, 1))?.shapeId).toBe(id(3));
    expect(regionAt(shapes, P(42, 1))).toBeNull();
    expect(regionAt(shapes, P(5, 5))).toBeNull();
  });

  it('four lines whose ends meet make a loop; its edges are the four lines', () => {
    const r = regionAt(square, P(2, 2));
    expect(r).not.toBeNull();
    expect([...(r!.edges ?? [])].sort()).toEqual([id(1), id(2), id(3), id(4)]);
    expect(Math.abs(polygonArea(r!.polygon))).toBeCloseTo(16, 9);
    expect(regionAt(square, P(5, 2))).toBeNull();
  });

  it('ends within 1/64" still meet; ends 1/16" apart do not', () => {
    const near = [...square.slice(0, 3), line(4, [0.01, 0], [0, 4.01])];
    expect(regionAt(near, P(2, 2))?.edges).toHaveLength(4);
    const gap = [...square.slice(0, 3), line(4, [0.0625, 0], [0, 4])];
    expect(regionAt(gap, P(2, 2))).toBeNull();
  });

  it('a line and an arc make a loop (a half disk of radius 2)', () => {
    const shapes: DetailShape[] = [
      line(1, [0, 0], [4, 0]),
      { ...base, id: id(2), kind: 'arc', center: P(2, 0), radius: 2, start: 0, end: Math.PI },
    ];
    const r = regionAt(shapes, P(2, 1));
    expect([...(r?.edges ?? [])].sort()).toEqual([id(1), id(2)]);
    expect(Math.abs(polygonArea(r!.polygon))).toBeCloseTo(2 * Math.PI, 1);
    expect(regionAt(shapes, P(2, -1))).toBeNull();
  });

  it('a click fills the smallest closed region holding the point', () => {
    const shapes = [...square, rect(9, [1, 1], [2, 2])];
    expect(regionAt(shapes, P(1.5, 1.5))?.shapeId).toBe(id(9));
    expect(regionAt(shapes, P(3, 3))?.edges).toHaveLength(4);
    // A line across the square, ends meeting the ends of the halved top and bottom, splits it: the click takes the
    // half it is in.
    const split = [
      line(1, [0, 0], [2, 0]),
      line(6, [2, 0], [4, 0]),
      square[1]!,
      line(3, [4, 4], [2, 4]),
      line(7, [2, 4], [0, 4]),
      square[3]!,
      line(5, [2, 0], [2, 4]),
    ];
    const left = regionAt(split, P(1, 2));
    expect(Math.abs(polygonArea(left!.polygon))).toBeCloseTo(8, 9);
    expect(left!.edges).toContain(id(5));
    expect(left!.edges).not.toContain(id(2));
  });
});

describe('EZD-804 AC-EZD-804-1 a closed region takes the active hatch', () => {
  it('withHatch adds the active hatch to the region on the given layer', () => {
    const d = detail([rect(1, [0, 0], [10, 2])]);
    const region = regionAt(d.shapes, P(5, 1))!;
    const next = withHatch(
      d,
      region,
      { pattern: 'steel', libraryHatchId: null },
      { id: id(50), layer: L },
    );
    expect(next.hatches).toEqual([
      { id: id(50), pattern: 'steel', libraryHatchId: null, shapeId: id(1), layer: L },
    ]);
    // The same region again takes the new pattern; it does not stack a second hatch.
    const again = withHatch(
      next,
      region,
      { pattern: 'wood', libraryHatchId: null },
      { id: id(51), layer: L },
    );
    expect(again.hatches).toHaveLength(1);
    expect(again.hatches[0]).toMatchObject({ id: id(50), pattern: 'wood' });
  });

  it('a loop keeps its edges; the hatch follows the lines when they move and stops when the loop opens', () => {
    const d = detail(square);
    const region = regionAt(d.shapes, P(2, 2))!;
    const next = withHatch(
      d,
      region,
      { pattern: 'cmu', libraryHatchId: null },
      { id: id(50), layer: L },
    );
    const h = next.hatches[0]!;
    expect(h.shapeId).toBe(h.edges![0]);
    expect(Math.abs(polygonArea(hatchPolygon(h, next.shapes)!))).toBeCloseTo(16, 9);
    const moved = next.shapes.map((s) =>
      s.kind === 'line' ? { ...s, a: P(s.a.x + 10, s.a.y), b: P(s.b.x + 10, s.b.y) } : s,
    );
    const poly = hatchPolygon(h, moved)!;
    expect(Math.min(...poly.map((p) => p.x))).toBeCloseTo(10, 9);
    const opened = next.shapes.map((s) => (s.id === id(2) ? { ...s, a: P(5, 4), b: P(5, 0) } : s));
    expect(hatchPolygon(h, opened)).toBeNull();
    expect(detailHatchItems({ ...next, shapes: opened }, new Set([L]), SCALE)).toEqual([]);
  });

  it('Steel draws 45° lines 1/32" apart on paper, inside the region', () => {
    expect(detailPaperPerModelIn(DETAIL_SCALE_IN_PER_FT['1-1/2'])).toBe(SCALE);
    expect(detailPaperPerModelIn(DETAIL_SCALE_IN_PER_FT.nts)).toBe(SCALE);
    const d = withHatch(
      detail([rect(1, [0, 0], [10, 2])]),
      { shapeId: id(1), edges: null },
      { pattern: 'steel', libraryHatchId: null },
      { id: id(50), layer: L },
    );
    const [item] = detailHatchItems(d, new Set([L]), SCALE);
    expect(item).toMatchObject({ kind: 'hatch', objectId: id(50), role: 'beyond', layer: 'new' });
    if (item?.kind !== 'hatch') throw new Error('hatch item');
    expect(item.segments.length).toBeGreaterThan(10);
    const across = (p: { x: number; y: number }) => (-p.x + p.y) / Math.SQRT2;
    const offsets = [
      ...new Set(item.segments.map((s) => Math.round(across(s.from) * 1e6) / 1e6)),
    ].sort((a, b) => a - b);
    for (const s of item.segments) {
      expect(s.to.x - s.from.x).toBeCloseTo(s.to.y - s.from.y, 9);
      for (const p of [s.from, s.to]) {
        expect(p.x).toBeGreaterThanOrEqual(-1e-9);
        expect(p.x).toBeLessThanOrEqual(10 + 1e-9);
        expect(p.y).toBeGreaterThanOrEqual(-1e-9);
        expect(p.y).toBeLessThanOrEqual(2 + 1e-9);
      }
    }
    // 1/32" of paper at 0.125 paper inch per inch is 0.25" between lines.
    for (let i = 1; i < offsets.length; i++)
      expect(offsets[i]! - offsets[i - 1]!).toBeCloseTo(0.25, 6);
    expect(HATCH_PAPER_IN.steel / SCALE).toBe(0.25);
  });

  it('every standard pattern marks a region and stays inside it', () => {
    const tri = [P(0, 0), P(12, 0), P(0, 6)];
    for (const pattern of DETAIL_HATCHES) {
      const r = hatchPatternSegments(pattern, tri, SCALE);
      expect(r.solid, pattern).toBe(pattern === 'epoxy_grout');
      expect(r.segments.length, pattern).toBeGreaterThan(0);
      for (const s of r.segments)
        for (const p of [s.from, s.to]) {
          expect(p.x, pattern).toBeGreaterThanOrEqual(-1e-6);
          expect(p.y, pattern).toBeGreaterThanOrEqual(-1e-6);
          // The hypotenuse x/12 + y/6 <= 1, give or take a stipple dot's 1/128" of paper (1/16" of the detail).
          expect(p.x / 12 + p.y / 6, pattern).toBeLessThanOrEqual(1 + 0.0625 / 6 + 1e-6);
        }
    }
  });

  it('a pattern draws the same every time (no randomness)', () => {
    const sq = [P(0, 0), P(8, 0), P(8, 8), P(0, 8)];
    expect(hatchPatternSegments('concrete', sq, SCALE)).toEqual(
      hatchPatternSegments('concrete', sq, SCALE),
    );
  });

  // Settled "solid dark fill": 1/64" = 0.015625" of paper between lines is less than the Cut pen's 0.50 mm =
  // 0.0197", so the lines overlap and print solid black; at 0.125 paper inch per inch that is 0.125" of the detail.
  it("Epoxy/grout prints solid dark: Cut-pen lines closer than the pen is wide; a hidden layer's hatch does not draw", () => {
    const d = withHatch(
      detail([rect(1, [0, 0], [4, 4])]),
      { shapeId: id(1), edges: null },
      { pattern: 'epoxy_grout', libraryHatchId: null },
      { id: id(50), layer: L },
    );
    const [item] = detailHatchItems(d, new Set([L]), SCALE);
    expect(item).toMatchObject({ kind: 'hatch', role: 'cut', objectId: id(50) });
    expect(HATCH_PAPER_IN.solid).toBe(1 / 64);
    expect(HATCH_PAPER_IN.solid).toBeLessThan(0.5 / 25.4);
    if (item?.kind !== 'hatch') throw new Error('hatch item');
    const across = (p: { x: number; y: number }) => (-p.x + p.y) / Math.SQRT2;
    const offsets = [
      ...new Set(item.segments.map((s) => Math.round(across(s.from) * 1e6) / 1e6)),
    ].sort((a, b) => a - b);
    for (let i = 1; i < offsets.length; i++)
      expect(offsets[i]! - offsets[i - 1]!).toBeCloseTo(0.125, 6);
    const other = { ...d, hatches: d.hatches.map((h) => ({ ...h, layer: L2 })) };
    expect(detailHatchItems(other, new Set([L]), SCALE)).toEqual([]);
  });

  it('a hatch prints under the linework', () => {
    const d = withHatch(
      detail([rect(1, [0, 0], [10, 2])]),
      { shapeId: id(1), edges: null },
      { pattern: 'steel', libraryHatchId: null },
      { id: id(50), layer: L },
    );
    const kinds = detailPrintItems(d, SCALE).map((i) => i.kind);
    expect(kinds[0]).toBe('hatch');
    expect(kinds.slice(1).every((k) => k === 'line')).toBe(true);
  });
});

describe('EZD-804 AC-EZD-804-2 hidden lines print dashed', () => {
  it('a detail\'s Hidden line prints 3/32" on, 1/16" off; its Cut line prints solid', () => {
    const d = detail([
      { ...line(1, [0, 0], [24, 0]), role: 'hidden' },
      { ...line(2, [0, 6], [24, 6]), role: 'cut' },
      { ...line(3, [0, 12], [24, 12]), role: 'center' },
    ]);
    const svg = sheetSvg(
      { level: '', items: detailPrintItems(d, SCALE), omitted: [] },
      { scale: SCALE, area: { x: 0, y: 0, width: 10, height: 10 } },
    ).markup;
    const lineOf = (n: number) =>
      svg.split('/>').find((s) => s.includes(`data-object-id="${id(n)}"`)) ?? '';
    expect(lineOf(1)).toContain('stroke-dasharray="0.09375 0.0625"');
    expect(lineOf(1)).toContain('data-role="hidden"');
    expect(lineOf(2)).not.toContain('stroke-dasharray');
    expect(lineOf(3)).toContain('stroke-dasharray="0.5 0.125 0.0625 0.125"');
  });
});
