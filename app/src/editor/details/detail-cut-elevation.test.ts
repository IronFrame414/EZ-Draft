// EZD-2035 (AC-EZD-2035-1 "a two-point line opens New detail with Cut from model chosen, as the plan cut does";
// AC-EZD-2035-2 "A vertical section line across a wall in elevation gives the same closed regions as EZD-811's
// perpendicular plan cut of that wall: a 4 1/2" wall gives three rectangles 1/2", 3 1/2" and 1/2" wide by 96" high;
// each cabinet box ... the line crosses adds one closed region of its stored depth by its height"). Expected values:
// the AC, and board S04's run (B15 at 3" to 18" of the run, 24" deep by 34 1/2"; W1530 at 0 to 15", 12" by 30").
import { describe, expect, it } from 'vitest';
import { detailCalloutDataSchema } from '@ezdraft/geometry';
import { boardModel, CAB_FLOOR, CAB_WALL } from '../cabinets/test-utils/board-run';
import { calloutChange, cutShapes, startsFor } from './detail-cut';
import { calloutHref, calloutRequestOf, type CalloutRequest } from './detail-rail';

const P = '00000000-0000-4000-8000-0000000000aa';
const LAYER = '00000000-0000-4000-8000-000000000004';
const DETAIL = '00000000-0000-4000-8000-000000000003';
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

// A vertical line 10" along the board's back wall, on its left face (the run's face), from 60" down to 10".
const cut = (s: number): CalloutRequest => ({
  kind: 'section',
  points: [
    { x: s, y: 60 },
    { x: s, y: 10 },
  ],
  level: CAB_FLOOR,
  elevation: { wallId: CAB_WALL, side: 'left' },
});

const size = (s: ReturnType<typeof cutShapes>[number]) =>
  s.kind === 'rectangle' ? [Math.round(Math.abs(s.b.x - s.a.x) * 1e6) / 1e6, Math.abs(s.b.y - s.a.y)] : null;

describe('EZD-2035 Cut from model from an elevation', () => {
  it('the address carries the wall face, and New detail opens with Cut from model chosen', () => {
    const href = calloutHref(P, cut(10));
    expect(href.startsWith(`/projects/${P}/details/new?`)).toBe(true);
    const back = calloutRequestOf(href.slice(href.indexOf('?')));
    expect(back).toEqual(cut(10));
    expect(startsFor(back).initial).toBe('cut');
    // A bubble is never cut from an elevation, and a face needs both its wall and its side.
    const q = new URLSearchParams(href.slice(href.indexOf('?') + 1));
    q.set('side', 'top');
    expect(calloutRequestOf(`?${q.toString()}`)).toBeNull();
    q.set('side', 'left');
    q.set('callout', 'bubble');
    q.set('at', '10,60');
    expect(calloutRequestOf(`?${q.toString()}`)).toBeNull();
  });

  it('past the run the cut is the wall\'s three layers, 1/2", 3 1/2", 1/2" by 96"', () => {
    const shapes = cutShapes(boardModel(), cut(117), LAYER, newId);
    expect(shapes.map(size)).toEqual([
      [0.5, 96],
      [3.5, 96],
      [0.5, 96],
    ]);
    for (const s of shapes) expect(s).toMatchObject({ kind: 'rectangle', role: 'cut', layer: LAYER });
  });

  it('through B15 and W1530 each box adds its depth by its height', () => {
    const shapes = cutShapes(boardModel(), cut(10), LAYER, newId);
    const sizes = shapes.map(size);
    expect(sizes).toHaveLength(5);
    expect(sizes).toContainEqual([24, 34.5]);
    expect(sizes).toContainEqual([12, 30]);
    expect(sizes.filter((s) => s !== null && s[1] === 96)).toEqual([
      [0.5, 96],
      [3.5, 96],
      [0.5, 96],
    ]);
  });

  it('the callout stored with the detail names the wall face, in wall terms', () => {
    const change = calloutChange(newId(), cut(10), DETAIL);
    expect(change).not.toBeNull();
    expect(change!.value!.type).toBe('detail_callout');
    const parsed = detailCalloutDataSchema.safeParse(change!.value!.data);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.attributes).toEqual({
      kind: 'section',
      detailId: DETAIL,
      elevation: { wallId: CAB_WALL, side: 'left' },
    });
    expect(parsed.data?.geometry.points).toEqual([
      { x: 10, y: 60 },
      { x: 10, y: 10 },
    ]);
  });
});
