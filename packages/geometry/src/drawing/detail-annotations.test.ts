// EZD-805 (AC-EZD-805-1 "Moving a part moves its attached leader."; vault/build/assumptions/EZD-805.md Settled "Text and
// dimension sizes", "Dimension kinds", "Leader and keynote", "Break"; Q-0207 detail dimensions to 1/16"; S10 Tool:
// Dimension "spacing ("16" o.c.")"). Expected values are worked by hand from the spec:
// - A part moved by (3, -1 1/2): its attached leader's end at (1, 2) goes to (4, 1/2); the label end and the other
//   leaders stay.
// - Text at 1 1/2" = 1'-0": model size = paper × 12 ÷ scale, so a 3/32" note is 3/32 × 12 ÷ 1.5 = 3/4" of the detail
//   and a 1/8" label is 1". On a sheet, a 3/32" note is 6.75 pt and a 1/8" label 9 pt.
// - 5 3/16" reads 5 3/16" at the 1/16" default (the plan's 1/2" would read 5"); at 1/4" it reads 5 1/4".
// - Studs 16" apart centre to centre read 16" o.c.
import { describe, expect, it } from 'vitest';
import { detailPrintItems, KEYNOTES_HEADING, keynoteLines } from '../detail/steps';
import { newDetailData, type DetailData, type DetailLeader, type DetailShape } from '../schema';
import { detailDataSchema } from '../schema/detail';
import {
  breakPoints,
  detailAnnotationItems,
  detailDimensionText,
  dimensionOffsetThrough,
  formatDetailLength,
  leaderLabel,
  mirrorShapesWith,
  movePart,
  moveShapesBy,
  spacingPoints,
  thicknessPoints,
  withDimensionOverride,
  withoutKeynote,
  withPlacedKeynote,
} from './detail-annotations';

const L = '00000000-0000-4000-8000-0000000000aa';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P = (x: number, y: number) => ({ x, y });
const rect = (n: number, a: [number, number], b: [number, number]): DetailShape => ({
  id: id(n),
  role: 'cut',
  layer: L,
  kind: 'rectangle',
  a: P(...a),
  b: P(...b),
});
const leader = (
  n: number,
  points: [number, number][],
  attachedTo: string | null,
  over: Partial<DetailLeader> = {},
): DetailLeader => ({
  id: id(n),
  points: points.map(([x, y]) => P(x, y)),
  attachedTo,
  text: '',
  partId: null,
  keynoteId: null,
  layer: L,
  ...over,
});

function detail(over: Partial<DetailData> = {}): DetailData {
  return {
    ...newDetailData({
      number: 3,
      title: 'Floating shelf at range wall',
      scale: '1-1/2',
      start: 'blank',
      layerId: L,
      layerName: 'Layer 1',
    }),
    ...over,
  };
}

// A part of two studs (1 and 2), a block (3) outside it.
const studs = () =>
  detail({
    shapes: [rect(1, [0, 0], [1.5, 3.5]), rect(2, [16, 0], [17.5, 3.5]), rect(3, [40, 0], [44, 4])],
    parts: [
      {
        id: id(10),
        name: '2x4 stud',
        size: '1 1/2 x 3 1/2',
        qty: 2,
        existing: false,
        libraryPartId: null,
        shapeIds: [id(1), id(2)],
      },
    ],
    leaders: [
      leader(
        20,
        [
          [1, 2],
          [-10, 12],
        ],
        id(1),
        { partId: id(10) },
      ),
      leader(
        21,
        [
          [42, 2],
          [50, 12],
        ],
        id(3),
        { text: 'Blocking' },
      ),
      leader(
        22,
        [
          [30, 30],
          [35, 35],
        ],
        null,
        { text: 'Free' },
      ),
    ],
  });

describe('EZD-805 AC-EZD-805-1 moving a part moves its attached leader', () => {
  it('the attached end moves by the part offset; the label end and other leaders stay', () => {
    const d = studs();
    const moved = movePart(d, id(10), 3, -1.5)!;
    const l = (n: number) => moved.leaders.find((x) => x.id === id(n))!;
    expect(l(20).points[0]).toEqual(P(4, 0.5));
    expect(l(20).points[1]).toEqual(P(-10, 12));
    expect(l(21).points).toEqual(d.leaders[1]!.points);
    expect(l(22).points).toEqual(d.leaders[2]!.points);
    // The part's shapes moved; the block did not.
    expect(moved.shapes[0]).toMatchObject({ a: P(3, -1.5), b: P(4.5, 2) });
    expect(moved.shapes[1]).toMatchObject({ a: P(19, -1.5), b: P(20.5, 2) });
    expect(moved.shapes[2]).toEqual(d.shapes[2]);
    expect(detailDataSchema.safeParse(moved).success).toBe(true);
  });

  it('moving the shape under a leader carries the leader; a free leader never moves', () => {
    const d = studs();
    const moved = moveShapesBy(d, [id(3)], -2, 0.5)!;
    expect(moved.leaders[1]!.points[0]).toEqual(P(40, 2.5));
    expect(moved.leaders[0]!.points).toEqual(d.leaders[0]!.points);
    expect(moved.leaders[2]!.points).toEqual(d.leaders[2]!.points);
    expect(movePart(d, id(99), 1, 1)).toBeNull();
  });

  it('a mirror carries the attached end with the shape', () => {
    // Mirror about x = 22: the end at (42, 2) goes to (2, 2).
    const moved = mirrorShapesWith(studs(), [id(3)], 22);
    expect(moved.leaders[1]!.points[0]).toEqual(P(2, 2));
  });
});

describe('EZD-805 keynotes and leader labels', () => {
  it('placing keynotes numbers them 1, 2, 3 with a bubble leader each', () => {
    let d = detail({ shapes: [rect(1, [0, 0], [4, 4])] });
    for (const n of [1, 2, 3])
      d = withPlacedKeynote(d, {
        keynoteId: id(100 + n),
        leaderId: id(200 + n),
        target: P(n, 1),
        attachedTo: id(1),
        bubble: P(10, n * 3),
        layer: L,
      });
    expect(d.keynotes.map((k) => k.number)).toEqual([1, 2, 3]);
    expect(d.keynotes[1]!.bubble).toEqual(P(10, 6));
    expect(d.leaders[1]).toMatchObject({
      points: [P(2, 1), P(10, 6)],
      keynoteId: id(102),
      attachedTo: id(1),
    });
    expect(leaderLabel(d, d.leaders[2]!)).toBe('3');
    expect(detailDataSchema.safeParse(d).success).toBe(true);

    // Delete #2 of three: the rest renumber 1, 2 and #2's bubble leader goes.
    const after = withoutKeynote(d, id(102));
    expect(after.keynotes.map((k) => [k.id, k.number])).toEqual([
      [id(101), 1],
      [id(103), 2],
    ]);
    expect(after.leaders.map((l) => l.id)).toEqual([id(201), id(203)]);
    expect(leaderLabel(after, after.leaders[1]!)).toBe('2');
  });

  it('a label reads the part name, else the typed text', () => {
    const d = studs();
    expect(leaderLabel(d, d.leaders[0]!)).toBe('2x4 stud');
    expect(leaderLabel(d, d.leaders[1]!)).toBe('Blocking');
  });

  it('the keynote list prints beside the detail in number order', () => {
    const d = detail({
      shapes: [rect(1, [0, 0], [4, 4])],
      keynotes: [
        { id: id(2), number: 2, text: 'Blocking', bubble: null },
        { id: id(1), number: 1, text: 'Shelf bracket', bubble: null },
      ],
    });
    expect(keynoteLines(d)).toEqual(['1. Shelf bracket', '2. Blocking']);
    const texts = detailPrintItems(d, 0.125).flatMap((i) => (i.kind === 'text' ? [i.text] : []));
    expect(texts).toEqual([KEYNOTES_HEADING, '1. Shelf bracket', '2. Blocking']);
  });
});

describe('EZD-805 dimensions', () => {
  const dim = (kind: 'linear' | 'angular' | 'spacing', pts: [number, number][], over = {}) => ({
    id: id(50),
    kind,
    points: pts.map(([x, y]) => P(x, y)),
    offset: 0,
    override: null,
    layer: L,
    ...over,
  });

  it('lengths round to the detail rounding (1/16" by default) and read in inches', () => {
    expect(formatDetailLength(5.1875)).toBe('5 3/16"');
    expect(formatDetailLength(5.1875, 0.25)).toBe('5 1/4"');
    expect(formatDetailLength(0.5)).toBe('1/2"');
    expect(formatDetailLength(16)).toBe('16"');
    expect(
      detailDimensionText(
        dim('linear', [
          [0, 0],
          [5.1875, 0],
        ]),
      ),
    ).toBe('5 3/16"');
  });

  it('spacing between two like shapes reads "{distance} o.c."', () => {
    const d = studs();
    const pts = spacingPoints(d.shapes[0]!, d.shapes[1]!)!;
    expect(pts).toEqual([P(0.75, 1.75), P(16.75, 1.75)]);
    expect(
      detailDimensionText(
        dim('spacing', [
          [0.75, 1.75],
          [16.75, 1.75],
        ]),
      ),
    ).toBe('16" o.c.');
    // A stud and a 4x4 block are not alike.
    expect(spacingPoints(d.shapes[0]!, d.shapes[2]!)).toBeNull();
  });

  it('thickness measures across a closed shape’s thinner side', () => {
    const gyp = rect(5, [0, 0], [0.5, 48]);
    expect(thicknessPoints(gyp, P(0.2, 10))).toEqual([P(0, 10), P(0.5, 10)]);
    expect(
      detailDimensionText(
        dim('linear', [
          [0, 10],
          [0.5, 10],
        ]),
      ),
    ).toBe('1/2"');
  });

  it('angular reads the smaller angle in whole degrees; an override replaces the text', () => {
    expect(
      detailDimensionText(
        dim('angular', [
          [0, 0],
          [10, 0],
          [0, 10],
        ]),
      ),
    ).toBe('90°');
    expect(
      detailDimensionText(
        dim('angular', [
          [0, 0],
          [10, 0],
          [10, 10],
        ]),
      ),
    ).toBe('45°');
    const d = detail({
      dimensions: [
        dim('linear', [
          [0, 0],
          [16, 0],
        ]),
      ],
    });
    const over = withDimensionOverride(d, id(50), ' VERIFY ');
    expect(detailDimensionText(over.dimensions[0]!)).toBe('VERIFY');
    expect(withDimensionOverride(over, id(50), '  ').dimensions[0]!.override).toBeNull();
  });

  it('the offset puts the line through the last click', () => {
    expect(dimensionOffsetThrough(P(0, 0), P(16, 0), P(5, 6))).toBe(6);
    expect(dimensionOffsetThrough(P(0, 0), P(16, 0), P(5, -2))).toBe(-2);
  });
});

describe('EZD-805 drawing items', () => {
  // 1 1/2" = 1'-0" on a sheet: 72 pt per paper inch, model inches per point = 12 / (72 × 1.5).
  const scale = { paperPtPerIn: 72, modelInPerPt: 12 / (72 * 1.5) };
  const shown = new Set([L]);

  it('notes print 3/32", labels and dimensions 1/8", on the thinnest pen', () => {
    const d = detail({
      texts: [
        { id: id(60), position: P(0, 0), text: 'Seal all edges', paperSize: '3/32', layer: L },
      ],
      dimensions: [
        {
          id: id(61),
          kind: 'linear',
          points: [P(0, 0), P(16, 0)],
          offset: 4,
          override: null,
          layer: L,
        },
      ],
      leaders: [
        leader(
          62,
          [
            [1, 1],
            [8, 8],
          ],
          null,
          { text: 'Blocking' },
        ),
      ],
    });
    const items = detailAnnotationItems(d, shown, scale);
    const text = (oid: string) => items.find((i) => i.kind === 'text' && i.objectId === oid);
    expect(text(id(60))).toMatchObject({ text: 'Seal all edges', sizePt: 6.75 });
    expect(text(id(61))).toMatchObject({ text: '16"', sizePt: 9 });
    expect(text(id(62))).toMatchObject({ text: 'Blocking', sizePt: 9 });
    // Model size = paper × 12 ÷ scale: a 3/32" note is 3/4" of the detail.
    expect(6.75 * scale.modelInPerPt).toBeCloseTo(0.75, 10);
    for (const i of items)
      if (i.kind === 'line' || i.kind === 'arc') expect(i.role).toBe('dimension');
    // A hidden layer's annotations do not draw.
    expect(detailAnnotationItems(d, new Set(), scale)).toEqual([]);
  });

  it('a keynote leader ends at a bubble holding its number', () => {
    const d = withPlacedKeynote(detail(), {
      keynoteId: id(70),
      leaderId: id(71),
      target: P(0, 0),
      attachedTo: null,
      bubble: P(10, 0),
      layer: L,
    });
    const items = detailAnnotationItems(d, shown, scale);
    // The bubble: radius one em of the 1/8" number, 1" of the detail at 1 1/2".
    expect(items.find((i) => i.kind === 'arc')).toMatchObject({ center: P(10, 0), radius: 1 });
    expect(items.find((i) => i.kind === 'text')).toMatchObject({ text: '1', at: P(10, 0) });
    expect(items.find((i) => i.kind === 'line')).toMatchObject({ from: P(0, 0), to: P(9, 0) });
  });

  it('a break is a straight line with a zigzag at its middle', () => {
    const pts = breakPoints(P(0, 0), P(24, 0), 2, 1);
    expect(pts).toHaveLength(6);
    expect(pts[0]).toEqual(P(0, 0));
    expect(pts[1]).toEqual(P(11, 0));
    expect(pts[2]!.y).toBe(1);
    expect(pts[3]!.y).toBe(-1);
    expect(pts[4]).toEqual(P(13, 0));
    expect(pts[5]).toEqual(P(24, 0));
    // 1/4" by 1/8" of paper at 1 1/2" = 1'-0" is 2" by 1" of the detail.
    const d = detail({ breaks: [{ id: id(80), a: P(0, 0), b: P(24, 0), layer: L }] });
    const lines = detailAnnotationItems(d, shown, scale).filter((i) => i.kind === 'line');
    expect(lines).toHaveLength(5);
    expect(lines[1]).toMatchObject({ from: P(11, 0) });
  });
});

// EZD-807 (AC-EZD-807-1 "Switching to NTS underlines overridden dims."; S10 Tool: Dimension "Typed overrides on NTS
// details are underlined"; vault/build/assumptions/EZD-807.md Settled "Typed overrides when the scale is not NTS":
// underlined only on NTS details; switching to a true scale removes the underlines, switching back restores them).
// Worked by hand: a linear dimension from (0, 0) to (16, 0) set 4" off draws two extension lines, two dimension line
// halves either side of its text and two ticks (6 lines); its underline is a 7th line, as wide as the text, parallel
// to the dimension line and below the text's middle (UNDERLINE_EM of an em). A measured dimension never has one.
describe('EZD-807 NTS underlines typed overrides', () => {
  const scale = { paperPtPerIn: 72, modelInPerPt: 12 / (72 * 1.5) };
  const shown = new Set([L]);
  const dim = (n: number, override: string | null) => ({
    id: id(n),
    kind: 'linear' as const,
    points: [P(0, 0), P(16, 0)] as [ReturnType<typeof P>, ReturnType<typeof P>],
    offset: 4,
    override,
    layer: L,
  });
  const lines = (d: DetailData, oid: string) =>
    detailAnnotationItems(d, shown, scale).filter((i) => i.kind === 'line' && i.objectId === oid);
  const typed = (s: DetailData['scale']) =>
    detail({ scale: s, dimensions: [dim(90, '16" o.c.'), dim(91, null)] });

  it('switching to NTS underlines the overridden dimension, and only it', () => {
    expect(lines(typed('1-1/2'), id(90))).toHaveLength(6);
    const nts = lines(typed('nts'), id(90));
    expect(nts).toHaveLength(7);
    // The underline runs along x (parallel to the dimension line) under the text at y = 4.
    const u = nts.find(
      (i) => i.kind === 'line' && i.from.y === i.to.y && i.from.y < 4 && i.from.y > 3,
    );
    expect(u).toBeDefined();
    // A measured dimension is never underlined.
    expect(lines(typed('nts'), id(91))).toHaveLength(6);
  });

  it('switching back to a true scale removes the underline; NTS again restores it', () => {
    for (const s of ['3/4', '1', '1-1/2', '3', '6', 'full'] as const)
      expect(lines(typed(s), id(90))).toHaveLength(6);
    expect(lines(typed('nts'), id(90))).toHaveLength(7);
    // The override text itself shows at any scale.
    const text = (d: DetailData) =>
      detailAnnotationItems(d, shown, scale).find((i) => i.kind === 'text' && i.objectId === id(90));
    expect(text(typed('3'))).toMatchObject({ text: '16" o.c.' });
    expect(text(typed('nts'))).toMatchObject({ text: '16" o.c.' });
  });

  it('the printed detail carries the same underline (NTS prints as 1 1/2" = 1\'-0")', () => {
    const count = (d: DetailData) =>
      detailPrintItems(d, 1.5 / 12).filter((i) => i.kind === 'line' && i.objectId === id(90)).length;
    expect(count(typed('nts'))).toBe(count(typed('1-1/2')) + 1);
  });
});
