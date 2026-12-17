// EZD-2188 (found by the gate's e2e/ezd-2134-arrow-key-order.spec.ts:193, AC-EZD-2134-2 "the focus stays on its
// handle"; vault/build/assumptions/EZD-2188.md): the Send composer gives the focus back to a moved row's handle one
// frame after the arrow key. When the user had already gone on to another control within that frame, the late call
// took the focus away from it. Now the handle gets the focus back only when the move left it nowhere.
import { describe, expect, it } from 'vitest';
import { restoreHandleFocus } from './arrow-move';

type Handle = { dataset: { handleFor: string }; focused: number; focus(): void };
const handle = (id: string): Handle => ({
  dataset: { handleFor: id },
  focused: 0,
  focus() {
    this.focused += 1;
  },
});
const list = (handles: Handle[]) => ({ querySelectorAll: () => handles }) as unknown as ParentNode;
const el = (h: Handle | object) => h as unknown as Element;

describe('EZD-2188 the focus after an arrow-key move', () => {
  const body = {};

  it('goes back to the moved row when the move left it nowhere (on the body, or on nothing)', () => {
    const hardware = handle('hardware');
    const backsplash = handle('backsplash');
    restoreHandleFocus(list([backsplash, hardware]), 'hardware', el(body), el(body));
    expect(hardware.focused).toBe(1);
    restoreHandleFocus(list([backsplash, hardware]), 'hardware', null, el(body));
    expect(hardware.focused).toBe(2);
    expect(backsplash.focused).toBe(0);
  });

  it('stays on another control the user has gone on to since the key', () => {
    const hardware = handle('hardware');
    const backsplash = handle('backsplash');
    restoreHandleFocus(list([hardware, backsplash]), 'hardware', el(backsplash), el(body));
    expect(hardware.focused).toBe(0);
    expect(backsplash.focused).toBe(0);
  });

  it('is left alone when the moved handle still has it', () => {
    const hardware = handle('hardware');
    restoreHandleFocus(list([hardware]), 'hardware', el(hardware), el(body));
    expect(hardware.focused).toBe(0);
  });

  it('does nothing without a list or for a row that is gone', () => {
    const hardware = handle('hardware');
    restoreHandleFocus(null, 'hardware', null, el(body));
    restoreHandleFocus(list([hardware]), 'tile', null, el(body));
    expect(hardware.focused).toBe(0);
  });
});
