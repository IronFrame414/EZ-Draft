// EZD-2216 (AC-EZD-2216-2): Copy and Paste ride in the lazy edit menu module (EZD-2212), fetched once something is
// selected. A Ctrl+C pressed before that module has arrived waits for it and runs again; the Ctrl+V pressed after it
// must wait too and paste what was copied, not find the clip still empty and drop the key. This is the cause of
// e2e/edit-commands.spec.ts B2 ("copy and paste at the cursor") still showing 4 walls 5 s after Ctrl+V on a busy Mac.
// Its own file, so the module is not loaded before the test.
// Numbers: the fixture's wall 1 runs (0,0) -> (144,0) (test-utils/fixtures.ts); the view is the e2e one, model (0,0)
// at screen (128, 384) with 8/3 px per inch, so the cursor at screen (320, 640) is model (72, -96) and the pasted copy
// of the wall, centred there (Decided "Paste point", K5 in edit-controller.test.ts), runs (0,-96) -> (144,-96).
import { describe, expect, it, vi } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createModelStore } from '../model/model-store';
import type { ToolKeyEvent } from '../tools/drawing-controller';
import { editMenuModule } from '../shared/edit-menu-module';
import { createEditController } from './edit-controller';
import { ROOM, dataOf, idSeq, uid } from './test-utils/fixtures';

const VIEW = { x: -48, y: 144, ppi: 8 / 3 };

const ctrl = (k: string): ToolKeyEvent => ({
  key: k,
  ctrlKey: true,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  defaultPrevented: false,
  target: null,
});

function make(selected: string[]) {
  const store = createModelStore({ objects: ROOM });
  const edit = createEditController({
    store,
    selection: {
      getUi: () => ({ ids: selected, selectMore: false }),
      subscribe: () => () => {},
      select: vi.fn(),
      clear: vi.fn(),
      selectTool: vi.fn(),
    } as never,
    drawing: null,
    handle: {
      getCursor: () => ({ x: 320, y: 640 }),
      screenToModel: (s) => ({ x: VIEW.x + s.x / VIEW.ppi, y: VIEW.y - s.y / VIEW.ppi }),
      getViewCenter: () => null,
    },
    canEdit: true,
    newId: idSeq(100),
  });
  return { store, edit };
}

const walls = (store: ReturnType<typeof createModelStore>) =>
  [...store.getState().objects].filter(([, v]) => v.type === 'wall') as [string, ObjectValue][];

describe('EZD-2216 Copy then Paste before the edit menu module has loaded', () => {
  it('pastes the copied wall at the cursor once the module arrives, in one change', async () => {
    expect(editMenuModule.peek()).toBeUndefined();
    const { store, edit } = make([uid(1)]);
    const before = new Set(walls(store).map(([id]) => id));
    expect(before.size).toBe(4);

    expect(edit.keyDown(ctrl('c'))).toBe(true);
    expect(edit.keyDown(ctrl('v'))).toBe(true);
    // Nothing is pasted while the module is on its way.
    expect(walls(store)).toHaveLength(4);

    await vi.waitFor(() => expect(walls(store)).toHaveLength(5));
    const added = walls(store).filter(([id]) => !before.has(id));
    expect(added).toHaveLength(1);
    const g = dataOf(added[0]![1]).geometry;
    expect(g.start.x).toBeCloseTo(0, 9);
    expect(g.start.y).toBeCloseTo(-96, 9);
    expect(g.end.x).toBeCloseTo(144, 9);
    expect(g.end.y).toBeCloseTo(-96, 9);
    expect(store.getState().past).toHaveLength(1);
  });

  it('a Paste with nothing copied still adds nothing', async () => {
    const { store, edit } = make([uid(1)]);
    edit.keyDown(ctrl('v'));
    await editMenuModule.load();
    await Promise.resolve();
    expect(walls(store)).toHaveLength(4);
    expect(store.getState().past).toHaveLength(0);
  });
});
