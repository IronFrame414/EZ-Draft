// EZD-803 (AC-EZD-803-1 "A rectangle drawn by typed lengths has exact size."; AC-EZD-803-2 "Each of the five tools
// draws its shape"; AC-EZD-803-3 "mirror and undo work."; S10 Controls; vault/build/assumptions/EZD-803.md Settled
// "Shape tools", "Mirror, copy, align, select, undo", "Numbers for AC-EZD-803-1"). Expected values are worked by hand
// from the typed 10" × 1 3/4" profile and the 1/16" grain (Q-0207).
import { describe, expect, it } from 'vitest';
import {
  detailDataSchema,
  newDetailData,
  type DetailData,
  type DetailShape,
} from '@ezdraft/geometry';
import { createModelStore } from '../model/model-store';
import {
  alignShapes,
  clickPick,
  shiftPick,
  copyShapes,
  deleteShapes,
  drawLayer,
  mirrorShapes,
  pasteShapes,
  withShape,
} from './detail-arrange';
import {
  DETAIL_TYPED_TOOLS,
  reduceDraw,
  snapDetail,
  startDraw,
  type DrawContext,
  type DrawEvent,
  type DrawState,
} from './detail-draw';
import { detailChange, detailOf } from './detail-model';
import { DETAIL_TOOLS } from './detail-tools';

const L = '22222222-2222-4222-8222-222222222222';
const D = '33333333-3333-4333-8333-333333333333';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function ctx(): DrawContext {
  let n = 100;
  return { newId: () => id((n += 1)), role: 'cut', layer: L };
}

/** Runs events through the reducer and returns the shapes made. */
function run(
  tool: DrawState['tool'],
  events: DrawEvent[],
): { shapes: DetailShape[]; state: DrawState } {
  const c = ctx();
  let state = startDraw(tool);
  const shapes: DetailShape[] = [];
  for (const e of events) {
    const step = reduceDraw(state, e, c);
    state = step.state;
    if (step.shape !== null) shapes.push(step.shape);
  }
  return { shapes, state };
}
const click = (x: number, y: number): DrawEvent => ({ type: 'click', at: { x, y }, ppi: 12 });
const typed = (values: Record<string, number | null>, cursor = { x: 0, y: 0 }): DrawEvent => ({
  type: 'typed',
  values,
  cursor,
});

const detail = (shapes: DetailShape[] = []): DetailData => ({
  ...newDetailData({
    number: 3,
    title: 'Floating shelf',
    scale: '1-1/2',
    start: 'blank',
    layerId: L,
    layerName: 'Layer 1',
  }),
  shapes,
});

describe('EZD-803 AC-EZD-803-1 a rectangle drawn by typed lengths has exact size', () => {
  it('a corner click, then 10" × 1 3/4" typed: the stored rectangle is exactly 10 by 1.75', () => {
    const { shapes, state } = run('rectangle', [
      click(3, 6),
      typed({ width: 10, height: 1.75 }, { x: 3, y: 6 }),
    ]);
    expect(shapes).toEqual([
      {
        id: id(101),
        role: 'cut',
        layer: L,
        kind: 'rectangle',
        a: { x: 3, y: 6 },
        b: { x: 13, y: 4.25 },
      },
    ]);
    const r = shapes[0] as Extract<DetailShape, { kind: 'rectangle' }>;
    expect(Math.abs(r.b.x - r.a.x)).toBe(10);
    expect(Math.abs(r.b.y - r.a.y)).toBe(1.75);
    // The tool stays on for the next shape.
    expect(state).toEqual(startDraw('rectangle'));
    // The detail schema keeps it.
    expect(detailDataSchema.safeParse(detail(shapes)).success).toBe(true);
  });

  it('the typed bar reads 1 3/4 as 1.75 (the plan typed bar, EZD-209)', () => {
    const fields = DETAIL_TYPED_TOOLS.rectangle.fields;
    expect(fields.map((f) => f.id)).toEqual(['width', 'height']);
    expect(fields.every((f) => f.kind === 'length' && f.lengthKind === 'positive')).toBe(true);
  });
});

describe('EZD-803 AC-EZD-803-2 each of the five tools draws its shape', () => {
  it("the five shape tools are the tool bar's first five (S10 Decision 7)", () => {
    expect(DETAIL_TOOLS.slice(0, 5).map((t) => t.id)).toEqual([
      'line',
      'polyline',
      'rectangle',
      'circle',
      'arc',
    ]);
  });

  it('Line: two clicks, or a click and a typed length and angle', () => {
    expect(run('line', [click(0, 0), click(12, 0)]).shapes).toMatchObject([
      { kind: 'line', a: { x: 0, y: 0 }, b: { x: 12, y: 0 } },
    ]);
    expect(
      run('line', [click(1, 1), typed({ length: 24, angle: 90 }, { x: 1, y: 9 })]).shapes,
    ).toMatchObject([{ kind: 'line', a: { x: 1, y: 1 }, b: { x: 1, y: 25 } }]);
    // A second click on the first point makes nothing and keeps the start.
    expect(run('line', [click(1, 1), click(1, 1)]).state.points).toEqual([{ x: 1, y: 1 }]);
  });

  it('Polyline: clicks; Enter or double-click ends it open; a click on the first point closes it', () => {
    const open = run('polyline', [click(0, 0), click(10, 0), click(10, 5), { type: 'finish' }]);
    expect(open.shapes).toMatchObject([
      {
        kind: 'polyline',
        closed: false,
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 5 },
        ],
      },
    ]);
    // A double-click fires two clicks on one spot, then the double-click.
    const dbl = run('polyline', [click(0, 0), click(10, 0), click(10, 0), { type: 'finish' }]);
    expect(dbl.shapes).toMatchObject([
      {
        kind: 'polyline',
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
      },
    ]);
    // 1/2" off the first point at 12 px per inch is 6 px, inside the 10 px capture.
    const closed = run('polyline', [click(0, 0), click(10, 0), click(10, 5), click(0.5, 0)]);
    expect(closed.shapes).toMatchObject([
      {
        kind: 'polyline',
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 5 },
        ],
      },
    ]);
    // A typed length and angle adds the next point from the last.
    const t = run('polyline', [
      click(0, 0),
      typed({ length: 6, angle: 0 }, { x: 9, y: 0 }),
      { type: 'finish' },
    ]);
    expect(t.shapes).toMatchObject([
      {
        points: [
          { x: 0, y: 0 },
          { x: 6, y: 0 },
        ],
      },
    ]);
  });

  it('Rectangle: two corners', () => {
    expect(run('rectangle', [click(0, 0), click(4, 2)]).shapes).toMatchObject([
      { kind: 'rectangle', a: { x: 0, y: 0 }, b: { x: 4, y: 2 } },
    ]);
  });

  it('Circle: the centre, then a rim click or a typed radius', () => {
    expect(run('circle', [click(0, 0), click(3, 4)]).shapes).toMatchObject([
      { kind: 'circle', center: { x: 0, y: 0 }, radius: 5 },
    ]);
    expect(run('circle', [click(2, 2), typed({ radius: 0.75 })]).shapes).toMatchObject([
      { kind: 'circle', center: { x: 2, y: 2 }, radius: 0.75 },
    ]);
  });

  it('Arc: three points, or two and a typed radius', () => {
    const three = run('arc', [click(4, 0), click(-4, 0), click(0, 4)]).shapes;
    expect(three).toMatchObject([{ kind: 'arc', center: { x: 0, y: 0 }, radius: 4, start: 0 }]);
    expect((three[0] as { end: number }).end).toBeCloseTo(Math.PI, 12);
    const typedArc = run('arc', [
      click(0, 0),
      click(6, 0),
      typed({ radius: 5 }, { x: 3, y: -1 }),
    ]).shapes;
    expect(typedArc).toMatchObject([{ kind: 'arc', center: { x: 3, y: 4 }, radius: 5 }]);
    // A radius under half the chord draws nothing and keeps both points.
    const small = run('arc', [click(0, 0), click(6, 0), typed({ radius: 2 })]);
    expect(small.shapes).toEqual([]);
    expect(small.state.points).toHaveLength(2);
  });

  it('Esc drops the shape in progress first; with nothing started it is left to the tool (off)', () => {
    const c = ctx();
    const started = reduceDraw(startDraw('line'), click(1, 1), c).state;
    const esc = reduceDraw(started, { type: 'cancel' }, c);
    expect(esc).toMatchObject({ state: startDraw('line'), shape: null, handled: true });
    expect(reduceDraw(esc.state, { type: 'cancel' }, c).handled).toBe(false);
  });

  it('snaps: an endpoint within 10 px, then the 1/2" increment, on the 1/16" grain', () => {
    const shapes: DetailShape[] = [
      { id: id(1), role: 'cut', layer: L, kind: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } },
    ];
    // 12 px per inch: 10 px is 0.833". (9.5, 0.3) is 0.58" from (10, 0).
    expect(snapDetail(shapes, { x: 9.5, y: 0.3 }, 12, null)).toEqual({ x: 10, y: 0 });
    // Far from every shape: the 1/2" increment.
    expect(snapDetail(shapes, { x: 20.2, y: 7.3 }, 12, null)).toEqual({ x: 20, y: 7.5 });
  });
});

describe('EZD-803 AC-EZD-803-3 mirror and undo work', () => {
  const r: DetailShape = {
    id: id(1),
    role: 'cut',
    layer: L,
    kind: 'rectangle',
    a: { x: 0, y: 0 },
    b: { x: 10, y: 1.75 },
  };
  const l: DetailShape = {
    id: id(2),
    role: 'beyond',
    layer: L,
    kind: 'line',
    a: { x: 0, y: 4 },
    b: { x: 2, y: 6 },
  };

  it('Mirror flips the selection about the middle of its box (the plan rule)', () => {
    // The box of both spans x 0..10, so the axis is x = 5: the line (0,4)-(2,6) goes to (10,4)-(8,6).
    const next = mirrorShapes(detail([r, l]), [r.id, l.id])!;
    expect(next.shapes).toEqual([
      { ...r, a: { x: 10, y: 0 }, b: { x: 0, y: 1.75 } },
      { ...l, a: { x: 10, y: 4 }, b: { x: 8, y: 6 } },
    ]);
    expect(mirrorShapes(detail([r]), [])).toBeNull();
  });

  it('a drawn shape and a mirror are each one undo step in the model store', () => {
    const store = createModelStore({ objects: new Map() });
    const empty = detail();
    store.applyEdit([detailChange(D, empty)]);
    const drawn = withShape(empty, r);
    store.applyEdit([detailChange(D, drawn)]);
    store.applyEdit([detailChange(D, mirrorShapes(drawn, [r.id])!)]);
    // The rectangle's own box mirror: a and b swap x, same box.
    expect(detailOf(store.getState().objects, D)?.shapes[0]).toMatchObject({
      a: { x: 10, y: 0 },
      b: { x: 0, y: 1.75 },
    });
    store.undo();
    expect(detailOf(store.getState().objects, D)?.shapes).toEqual([r]);
    store.undo();
    expect(detailOf(store.getState().objects, D)?.shapes).toEqual([]);
    store.redo();
    expect(detailOf(store.getState().objects, D)?.shapes).toEqual([r]);
  });

  it('Align lines up the selected edges (2 or more)', () => {
    const next = alignShapes(detail([r, l]), [r.id, l.id], 'right')!;
    // Right edge of all: x = 10; the line (x 0..2) moves 8 right.
    expect(next.shapes[1]).toMatchObject({ a: { x: 8, y: 4 }, b: { x: 10, y: 6 } });
    expect(alignShapes(detail([r, l]), [r.id], 'left')).toBeNull();
  });

  it('Copy and Paste place new copies centred on the point', () => {
    const d = detail([r]);
    const clip = copyShapes(d, [r.id]);
    const pasted = pasteShapes(d, clip, { x: 20, y: 20 }, () => id(9))!;
    expect(pasted.ids).toEqual([id(9)]);
    // Box centre (5, 0.875) to (20, 20): moved by (15, 19.125).
    expect(pasted.data.shapes[1]).toEqual({
      ...r,
      id: id(9),
      a: { x: 15, y: 19.125 },
      b: { x: 25, y: 20.875 },
    });
  });

  it('Delete removes the shapes and the hatches on them', () => {
    const d: DetailData = {
      ...detail([r, l]),
      hatches: [{ id: id(5), pattern: 'wood', libraryHatchId: null, shapeId: r.id, layer: L }],
    };
    const next = deleteShapes(d, [r.id])!;
    expect(next.shapes).toEqual([l]);
    expect(next.hatches).toEqual([]);
  });

  it('a click picks the smallest shape; a repeat click cycles outward', () => {
    const small: DetailShape = { ...r, id: id(3), a: { x: 1, y: 0.25 }, b: { x: 3, y: 1.5 } };
    const d = detail([r, small]);
    expect(clickPick(d, { x: 2, y: 1 }, 0.5, [])).toBe(small.id);
    expect(clickPick(d, { x: 2, y: 1 }, 0.5, [small.id])).toBe(r.id);
    expect(clickPick(d, { x: 2, y: 1 }, 0.5, [r.id])).toBe(small.id);
    expect(clickPick(d, { x: 50, y: 50 }, 0.5, [])).toBeNull();
  });

  it('Shift+click adds a shape to the selection, takes it out again, and keeps it on empty space', () => {
    const small: DetailShape = { ...r, id: id(3), a: { x: 1, y: 0.25 }, b: { x: 3, y: 1.5 } };
    const d = detail([r, small]);
    expect(shiftPick(d, { x: 2, y: 1 }, 0.5, [r.id])).toEqual([r.id, small.id]);
    expect(shiftPick(d, { x: 2, y: 1 }, 0.5, [r.id, small.id])).toEqual([r.id]);
    expect(shiftPick(d, { x: 50, y: 50 }, 0.5, [r.id])).toEqual([r.id]);
  });

  it('new shapes go on the first shown, unlocked layer', () => {
    const d = detail();
    expect(drawLayer(d)).toBe(L);
    expect(drawLayer({ ...d, layers: [{ ...d.layers[0]!, locked: true }] })).toBeNull();
  });
});
