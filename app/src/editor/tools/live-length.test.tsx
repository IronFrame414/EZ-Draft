// EZD-3067 (AC-EZD-3067-2, -3; 2.5D build spec "Behavior": "While a wall is being drawn, the hint bar shows the typed
// or measured length live"). The measured length is the last corner to the cursor; the typed text takes its place;
// Enter places the corner the typed length along the cursor's direction.
import type { Point } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { TypedBar, TypedEntryLayer } from '../typed-entry/TypedEntryLayer';
import {
  initialTypedEntryState,
  reduceTypedEntry,
  type TypedEntryState,
  type TypedValues,
} from '../typed-entry/typed-entry';
import type { DrawingFrame } from './drawing-controller';
import { segmentLength, wallLiveLength } from './live-length';
import { WALL_TOOL } from './tool-defs';
import { initialWallChainState, reduceWallChain } from './wall-chain';

const frame = (from: Point | null, to: Point | null, rect = false): DrawingFrame => ({
  rect,
  from,
  to,
  marker: null,
  anchor: from,
  referenceDirection: null,
  wallDirection: null,
  opening: null,
});

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );
const tagOf = (html: string, id: string) =>
  html.match(new RegExp(`<[^>]*data-testid="${id}"[^>]*>`))?.[0] ?? '';
const textOf = (html: string, id: string) =>
  (html.match(new RegExp(`<(\\w+)[^>]*data-testid="${id}"[^>]*>(.*?)</\\1>`))?.[2] ?? '').replace(
    /&#x27;/g,
    "'",
  );

function typed(text: string): { state: TypedEntryState; commit: TypedValues | null } {
  let state = initialTypedEntryState(WALL_TOOL);
  state = reduceTypedEntry(WALL_TOOL, state, {
    type: 'open',
    text: text[0]!,
    anchor: 'cursor',
  }).state;
  for (const ch of text.slice(1))
    state = reduceTypedEntry(WALL_TOOL, state, { type: 'append', text: ch }).state;
  return { state, commit: reduceTypedEntry(WALL_TOOL, state, { type: 'enter' }).commit };
}

describe('EZD-3067 live length in the bar', () => {
  it('AC-EZD-3067-2 the measured length runs from the last corner to the cursor', () => {
    expect(segmentLength(frame({ x: 10, y: 20 }, { x: 160, y: 20 }))).toBe(150);
    expect(segmentLength(frame({ x: 10, y: 20 }, { x: 44.5, y: 20 }))).toBe(34.5);
    expect(segmentLength(frame(null, { x: 160, y: 20 }))).toBeNull();
    expect(segmentLength(frame({ x: 0, y: 0 }, null))).toBeNull();
    expect(segmentLength(frame({ x: 0, y: 0 }, { x: 30, y: 40 }, true))).toBeNull();
    expect(segmentLength(null)).toBeNull();
  });

  it('AC-EZD-3067-2 the bar is told the current frame at once and then each frame', () => {
    let listener: ((f: DrawingFrame | null) => void) | null = null;
    const seen: (number | null)[] = [];
    const off = wallLiveLength({
      getFrame: () => frame({ x: 0, y: 0 }, { x: 150, y: 0 }),
      onFrame: (l) => {
        listener = l;
        return () => {
          listener = null;
        };
      },
    })((inches) => seen.push(inches));
    listener!(frame({ x: 0, y: 0 }, { x: 34.5, y: 0 }));
    listener!(frame(null, null));
    off();
    expect(listener).toBeNull();
    expect(seen).toEqual([150, 34.5, null]);
  });

  it("AC-EZD-3067-3 typing 12'6 shows the typed text in place of the measured length", () => {
    const { state, commit } = typed("12'6");
    const html = render(
      <TypedBar tool={WALL_TOOL} state={state} lastValues={{}} onFieldPress={() => {}} live />,
    );
    expect(textOf(html, 'typed-bar-typed')).toBe("12'6");
    expect(tagOf(html, 'typed-bar-measured')).toContain('hidden');
    expect(commit).toEqual({ length: 150, angle: null });
    const idle = render(
      <TypedBar
        tool={WALL_TOOL}
        state={initialTypedEntryState(WALL_TOOL)}
        lastValues={{}}
        onFieldPress={() => {}}
        live
      />,
    );
    expect(idle).not.toContain('data-testid="typed-bar-typed"');
    expect(tagOf(idle, 'typed-bar-measured')).not.toContain('hidden');
  });

  it('AC-EZD-3067-2 the readout is in the bar only when the layer is given a live length', () => {
    const props = {
      tool: WALL_TOOL,
      canEdit: true,
      lastValues: {},
      getCursor: () => null,
      onCommit: () => {},
    };
    expect(render(<TypedEntryLayer {...props} />)).not.toContain('typed-bar-length');
    expect(render(<TypedEntryLayer {...props} liveLength={() => () => {}} />)).toContain(
      'data-testid="typed-bar-length"',
    );
  });

  it('AC-EZD-3067-3 Enter places the corner 150" along the cursor\'s direction', () => {
    const { commit } = typed("12'6");
    let n = 0;
    const ctx = { level: 'Floor 1', newId: () => `w${++n}`, objects: [] };
    let state = initialWallChainState();
    state = reduceWallChain(state, { type: 'press', at: { x: 10, y: 20 } }, ctx).state;
    // The cursor 30" right and 40" down of the corner: the direction (0.6, 0.8).
    state = reduceWallChain(state, { type: 'move', at: { x: 40, y: 60 } }, ctx).state;
    const step = reduceWallChain(state, { type: 'typed', values: commit! }, ctx);
    expect(step.walls).toHaveLength(1);
    const g = step.walls[0]!.data.geometry;
    expect(g.start).toEqual({ x: 10, y: 20 });
    expect(g.end.x).toBeCloseTo(10 + 0.6 * 150, 9);
    expect(g.end.y).toBeCloseTo(20 + 0.8 * 150, 9);
  });
});
