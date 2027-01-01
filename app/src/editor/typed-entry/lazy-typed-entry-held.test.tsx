// EZD-3052 (found by e2e/ezd-2027-touch-text-16.spec.ts under load: W, then "12" typed while the dimension bar's module
// was still loading, gave "2"): the held keys' listener, restarted when the editor draws again with a new tool object
// for the same tool, goes on from the keys already held, so the first digit is not lost. Expected values: the typed
// keys themselves ("1" then "2" make "12"); a different tool starts closed and empty.
import { describe, expect, it } from 'vitest';
import { heldAction, resumeHeld } from './LazyTypedEntry';
import { reduceTypedEntry, WALL_LENGTH_FIELD, type TypedEntryState, type TypedTool } from './typed-entry';

const wall = (): TypedTool => ({ id: 'wall', icon: 'wall' as TypedTool['icon'], fields: [WALL_LENGTH_FIELD] });
const key = (k: string) => ({ key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, target: null }) as unknown as KeyboardEvent;

function type(tool: TypedTool, state: TypedEntryState, k: string): TypedEntryState {
  const action = heldAction(state, key(k));
  if (action === null) throw new Error(`key ${k} not taken`);
  return reduceTypedEntry(tool, state, action).state;
}

describe('EZD-3052 held typed keys across a restart', () => {
  it('"1", a redraw with a new tool object for the same tool, then "2" holds "12"', () => {
    const first = wall();
    let state = resumeHeld(null, first, undefined);
    state = type(first, state, '1');
    const held = { toolId: first.id, state };
    const again = wall();
    expect(again).not.toBe(first);
    state = type(again, resumeHeld(held, again, undefined), '2');
    expect(state.open).toBe(true);
    expect(state.texts[0]).toBe('12');
  });

  it('a different tool starts from a closed, empty bar', () => {
    const first = wall();
    const held = { toolId: first.id, state: type(first, resumeHeld(null, first, undefined), '1') };
    const other: TypedTool = { ...wall(), id: 'room-line' };
    const state = resumeHeld(held, other, undefined);
    expect(state.open).toBe(false);
    expect(state.texts).toEqual(['']);
  });
});
