// EZD-811 (S03 Detail callout; vault/build/assumptions/EZD-811.md Settled "X on the plan both places a callout (S03)
// and opens the editor (S10)": a click places a bubble, a two-point line draws a section line, a click on an existing
// bubble opens its detail, read-only where editing is not allowed).
import { describe, expect, it } from 'vitest';
import type { DetailCalloutData } from '@ezdraft/geometry';
import {
  CALLOUT_HIT_IN,
  initialCalloutState,
  reduceCallout,
  type CalloutInput,
} from './detail-callout-tool';

const LEVEL = '00000000-0000-4000-8000-000000000001';
const DETAIL = '00000000-0000-4000-8000-000000000002';
const existing: { id: string; data: DetailCalloutData } = {
  id: '00000000-0000-4000-8000-000000000003',
  data: {
    geometry: { points: [{ x: 100, y: 100 }] },
    level: LEVEL,
    attributes: { kind: 'bubble', detailId: DETAIL },
  },
};

function run(inputs: CalloutInput[], canPlace = true) {
  let s = initialCalloutState();
  const asks = [];
  for (const i of inputs) {
    const step = reduceCallout(s, i, { callouts: [existing], canPlace });
    s = step.state;
    if (step.ask !== null) asks.push(step.ask);
  }
  return asks;
}

const click = (x: number, y: number): CalloutInput[] => [
  { type: 'down', at: { x, y }, screen: { x, y } },
  { type: 'up', at: { x, y }, screen: { x, y } },
];

describe('EZD-811 Detail callout tool', () => {
  it('a bubble is 1/4" of paper at the 1/4" plan scale: 12" of model', () => {
    expect(CALLOUT_HIT_IN).toBe(12);
  });

  it('a click away from bubbles places a bubble there', () => {
    expect(run(click(0, 0))).toEqual([{ kind: 'bubble', at: { x: 0, y: 0 } }]);
  });

  it('a press, drag and lift draws a section line from the press to the lift', () => {
    expect(
      run([
        { type: 'down', at: { x: 0, y: 10 }, screen: { x: 0, y: 0 } },
        { type: 'move', at: { x: 0, y: 0 } },
        { type: 'up', at: { x: 0, y: -20 }, screen: { x: 0, y: 40 } },
      ]),
    ).toEqual([{ kind: 'section', a: { x: 0, y: 10 }, b: { x: 0, y: -20 } }]);
  });

  it('a click on an existing bubble opens its detail, even without editing', () => {
    expect(run(click(105, 95))).toEqual([{ kind: 'open', detailId: DETAIL }]);
    expect(run(click(105, 95), false)).toEqual([{ kind: 'open', detailId: DETAIL }]);
  });

  it('without editing nothing is placed', () => {
    expect(run(click(0, 0), false)).toEqual([]);
    expect(
      run(
        [
          { type: 'down', at: { x: 0, y: 0 }, screen: { x: 0, y: 0 } },
          { type: 'up', at: { x: 0, y: 50 }, screen: { x: 0, y: 50 } },
        ],
        false,
      ),
    ).toEqual([]);
  });

  it('Esc drops a started line, then ends the tool', () => {
    let s = reduceCallout(
      initialCalloutState(),
      { type: 'down', at: { x: 0, y: 0 }, screen: { x: 0, y: 0 } },
      { callouts: [], canPlace: true },
    ).state;
    const first = reduceCallout(s, { type: 'escape' }, { callouts: [], canPlace: true });
    expect(first.exit).toBe(false);
    expect(first.state.press).toBeNull();
    s = first.state;
    expect(reduceCallout(s, { type: 'escape' }, { callouts: [], canPlace: true }).exit).toBe(true);
  });
});
