// EZD-1613 (AC-EZD-1613-1; vault/build/assumptions/EZD-1613.md Settled "Line click"): a line press shows each source
// object on the plan (showObject turns on the eye of a status the phase view hides, EZD-214), ending on the first, and
// only then selects them, since the selection holds only objects the view shows.
import { describe, expect, it } from 'vitest';
import { createTakeoffUi, highlightLine } from './takeoff-ui';

describe('EZD-1613 takeoff ui', () => {
  it('shows every source, the first last, then selects them all', () => {
    const calls: string[] = [];
    const shown = highlightLine(
      { sourceIds: ['a', 'b', 'c'] },
      {
        showObject: (id) => {
          calls.push(`show ${id}`);
          return id === 'a';
        },
        select: (ids) => void calls.push(`select ${ids.join(',')}`),
      },
    );
    expect(calls).toEqual(['show c', 'show b', 'show a', 'select a,b,c']);
    expect(shown).toBe(true);
  });

  it('a line with no source clears the selection', () => {
    const calls: string[] = [];
    expect(
      highlightLine({ sourceIds: [] }, { showObject: () => true, select: (ids) => void calls.push(ids.join(',')) }),
    ).toBe(false);
    expect(calls).toEqual(['']);
  });

  it('the shared state tells its listeners of each change', () => {
    const ui = createTakeoffUi();
    let n = 0;
    const off = ui.subscribe(() => (n += 1));
    ui.update({ groupBy: 'trade' });
    expect(ui.get().groupBy).toBe('trade');
    off();
    ui.update({ groupBy: 'room' });
    expect(n).toBe(1);
  });
});
