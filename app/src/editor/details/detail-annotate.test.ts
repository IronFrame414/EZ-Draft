// EZD-805 (S10 Controls Tool: Text, Keynote, Leader, Dimension, Break; Canvas drag "attached leaders follow";
// AC-EZD-805-1; vault/build/assumptions/EZD-805.md Settled rows): the annotation tools' clicks, worked by hand:
// - a leader clicked on a stud of the part "2x4 stud" takes the part's label and stays on the stud when the part moves
//   by (3, -1 1/2): its end (1, 2) goes to (4, 1/2);
// - studs 16" apart read 16" o.c.; a 1/2" gypsum board's thickness reads 1/2".
import { beforeEach, describe, expect, it } from 'vitest';
import {
  detailDimensionText,
  leaderLabel,
  movePart,
  newDetailData,
  withoutKeynote,
  type DetailData,
  type DetailShape,
} from '@ezdraft/geometry';
import {
  cancelAnnotation,
  clickAnnotation,
  commitAnnotationText,
  dimensionAt,
  startAnnotation,
  type AnnotationContext,
  type AnnotationState,
  type DimensionKind,
} from './detail-annotate';
import { mirrorShapes, alignShapes } from './detail-arrange';
import { detailEdit } from './detail-model';

const L = '00000000-0000-4000-8000-0000000000aa';
const D = '00000000-0000-4000-8000-0000000000dd';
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

function detail(): DetailData {
  return {
    ...newDetailData({
      number: 3,
      title: 'Floating shelf at range wall',
      scale: '1-1/2',
      start: 'blank',
      layerId: L,
      layerName: 'Layer 1',
    }),
    shapes: [
      rect(1, [0, 0], [1.5, 3.5]),
      rect(2, [16, 0], [17.5, 3.5]),
      rect(3, [30, 0], [30.5, 48]),
    ],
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
  };
}

// New ids from 501 on, across every click of a test (reset before each).
let next = 500;
beforeEach(() => {
  next = 500;
});
function ctxFor(d: DetailData, dimensionKind: DimensionKind = 'linear'): AnnotationContext {
  return { detail: d, newId: () => id(++next), layer: L, dimensionKind, textSize: '3/32' };
}

// Clicks run one after another, each on the detail the last one left.
function run(
  tool: AnnotationState['tool'],
  clicks: [number, number, number | null][],
  d = detail(),
  kind: DimensionKind = 'linear',
) {
  let state = startAnnotation(tool);
  let data = d;
  for (const [x, y, hit] of clicks) {
    const st = clickAnnotation(state, P(x, y), hit === null ? null : id(hit), ctxFor(data, kind));
    state = st.state;
    if (st.data !== null) data = st.data;
  }
  return { state, data };
}

describe('EZD-805 Leader', () => {
  it('on a part’s shape: attached, labelled with the part name, and it follows the part (AC-EZD-805-1)', () => {
    const { state, data } = run('leader', [
      [1, 2, 1],
      [-10, 12, null],
    ]);
    expect(state.points).toEqual([]);
    const l = data.leaders[0]!;
    expect(l).toMatchObject({ points: [P(1, 2), P(-10, 12)], attachedTo: id(1), partId: id(10) });
    expect(leaderLabel(data, l)).toBe('2x4 stud');
    expect(detailEdit(D, data)).not.toBeNull();
    const moved = movePart(data, id(10), 3, -1.5)!;
    expect(moved.leaders[0]!.points).toEqual([P(4, 0.5), P(-10, 12)]);
  });

  it('elsewhere: a box takes the typed label; in empty space it is a free arrow', () => {
    const { state, data } = run('leader', [
      [30, 10, 3],
      [40, 20, null],
    ]);
    expect(state.box).toEqual({ at: P(40, 20), kind: 'leader' });
    expect(data.leaders).toEqual([]);
    const done = commitAnnotationText(state, 'Gypsum board', ctxFor(data));
    expect(done.data!.leaders[0]).toMatchObject({
      attachedTo: id(3),
      text: 'Gypsum board',
      partId: null,
    });

    const free = run('leader', [
      [50, 50, null],
      [60, 60, null],
    ]);
    const arrow = commitAnnotationText(free.state, '', ctxFor(free.data)).data!.leaders[0]!;
    expect(arrow).toMatchObject({ attachedTo: null, text: '' });
  });

  it('a Mirror or Align of the shape carries its leader', () => {
    const { data } = run('leader', [
      [1, 2, 1],
      [-10, 12, null],
    ]);
    // Mirror stud 1 about its own middle x = 0.75: the end (1, 2) goes to (0.5, 2).
    expect(mirrorShapes(data, [id(1)])!.leaders[0]!.points[0]).toEqual(P(0.5, 2));
    // Align stud 1's right edge with gypsum's (30.5): it moves 29, and so does the end.
    expect(alignShapes(data, [id(1), id(3)], 'right')!.leaders[0]!.points[0]).toEqual(P(30, 2));
  });
});

describe('EZD-805 Keynote, Text, Break', () => {
  it('Keynote: target then bubble; numbered 1, then 2', () => {
    let { data } = run('keynote', [
      [1, 2, 1],
      [10, 20, null],
    ]);
    ({ data } = run(
      'keynote',
      [
        [16, 1, 2],
        [20, 20, null],
      ],
      data,
    ));
    expect(data.keynotes.map((k) => [k.number, k.bubble])).toEqual([
      [1, P(10, 20)],
      [2, P(20, 20)],
    ]);
    expect(data.leaders.map((l) => leaderLabel(data, l))).toEqual(['1', '2']);
    expect(data.leaders[1]!.attachedTo).toBe(id(2));
  });

  it('a Leader ending on a keynote bubble reads its number; the keynote delete takes both leaders', () => {
    let { data } = run('keynote', [
      [1, 2, 1],
      [10, 20, null],
    ]);
    // At 1 1/2" = 1'-0" the bubble's radius is 1/8 × 12 ÷ 1.5 = 1": (10.5, 20.5) is inside it.
    ({ data } = run(
      'leader',
      [
        [16, 1, 2],
        [10.5, 20.5, null],
      ],
      data,
    ));
    const second = data.leaders[1]!;
    expect(second).toMatchObject({
      keynoteId: data.keynotes[0]!.id,
      points: [P(16, 1), P(10, 20)],
    });
    expect(leaderLabel(data, second)).toBe('1');
    expect(withoutKeynote(data, data.keynotes[0]!.id).leaders).toEqual([]);
  });

  it('Text: a click opens the box; the text is placed at the picked size; blank places nothing', () => {
    const { state, data } = run('text', [[5, 5, null]]);
    expect(state.box).toEqual({ at: P(5, 5), kind: 'text' });
    const st = commitAnnotationText(state, 'Seal all\nedges ', {
      ...ctxFor(data),
      textSize: '1/8',
    });
    expect(st.data!.texts[0]).toMatchObject({
      position: P(5, 5),
      text: 'Seal all\nedges',
      paperSize: '1/8',
    });
    expect(detailEdit(D, st.data!)).not.toBeNull();
    expect(commitAnnotationText(state, '   ', ctxFor(data)).data).toBeNull();
  });

  it('Break: two clicks', () => {
    const { data } = run('break', [
      [0, 10, null],
      [24, 10, null],
    ]);
    expect(data.breaks).toEqual([{ id: id(501), a: P(0, 10), b: P(24, 10), layer: L }]);
  });

  it('Esc drops the clicks so far, then leaves the tool to the caller', () => {
    const { state } = run('break', [[0, 10, null]]);
    const st = cancelAnnotation(state);
    expect(st.handled).toBe(true);
    expect(st.state.points).toEqual([]);
    expect(cancelAnnotation(st.state).handled).toBe(false);
  });
});

describe('EZD-805 Dimension', () => {
  it('Linear: two points, then the line through the third click', () => {
    const { data } = run('dimension', [
      [0, 0, null],
      [5.1875, 0, null],
      [2, -6, null],
    ]);
    expect(data.dimensions[0]).toMatchObject({
      kind: 'linear',
      points: [P(0, 0), P(5.1875, 0)],
      offset: -6,
    });
    expect(detailDimensionText(data.dimensions[0]!)).toBe('5 3/16"');
  });

  it('Spacing: two like shapes, then the line; reads 16" o.c.', () => {
    const { data } = run(
      'dimension',
      [
        [1, 1, 1],
        [16.5, 1, 2],
        [8, 8, null],
      ],
      detail(),
      'spacing',
    );
    expect(data.dimensions[0]).toMatchObject({
      kind: 'spacing',
      points: [P(0.75, 1.75), P(16.75, 1.75)],
    });
    expect(detailDimensionText(data.dimensions[0]!)).toBe('16" o.c.');
    // A stud and the gypsum board are not alike: the second click is ignored.
    const odd = run(
      'dimension',
      [
        [1, 1, 1],
        [30.2, 1, 3],
      ],
      detail(),
      'spacing',
    );
    expect(odd.state.points).toHaveLength(1);
  });

  it('Thickness: one click across a closed shape', () => {
    const { data } = run('dimension', [[30.25, 10, 3]], detail(), 'thickness');
    expect(data.dimensions[0]).toMatchObject({ kind: 'linear', points: [P(30, 10), P(30.5, 10)] });
    expect(detailDimensionText(data.dimensions[0]!)).toBe('1/2"');
  });

  it('Angular: vertex and a point on each leg', () => {
    const { data } = run(
      'dimension',
      [
        [0, 0, null],
        [10, 0, null],
        [10, 10, null],
      ],
      detail(),
      'angular',
    );
    expect(detailDimensionText(data.dimensions[0]!)).toBe('45°');
  });

  it('a double-click finds the dimension under the point (for its typed override)', () => {
    const { data } = run('dimension', [
      [0, 0, null],
      [16, 0, null],
      [8, 4, null],
    ]);
    const shown = new Set([L]);
    expect(dimensionAt(data, P(8, 4.05), 0.1, shown)).toBe(data.dimensions[0]!.id);
    expect(dimensionAt(data, P(8, 2), 0.1, shown)).toBeNull();
    expect(dimensionAt(data, P(8, 4), 0.1, new Set())).toBeNull();
  });
});
