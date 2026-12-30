// EZD-2226 (AC-EZD-2226-1, AC-EZD-2226-2): the cause of the now-and-then failure of e2e/left-panel.spec.ts B1. Delete, Copy and
// Duplicate ride in the lazy edit menu module (EZD-2212), fetched once something is selected; one pressed before it
// has arrived waits for it and runs again. It ran again on what was selected when the module landed, not on what was
// selected when the key was pressed: in B1 a Delete with only the room selected (which removes nothing) waited, Esc
// and a click selected the north wall, and the late Delete then removed that wall and emptied the selection (line 190:
// the selection was empty; line 198: no wall was found once the Walls eye was back on). Each case loads its own copy
// of the module (vi.resetModules), so "before it has arrived" holds in every case.
// Numbers: the fixture room is 144 x 120 inside its four walls (test-utils/fixtures.ts): wall 1 runs (0,0) -> (144,0),
// wall 2 (144,0) -> (144,120).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createModelStore } from '../model/model-store';
import { ROOM, dataOf, idSeq, uid, wallOnF2, withOpenings } from './test-utils/fixtures';

type Store = ReturnType<typeof createModelStore>;

const ROOM_ID = [...ROOM].find(([, v]) => v.type === 'room')![0];
const walls = (store: Store) =>
  [...store.getState().objects].filter(([, v]) => v.type === 'wall') as [string, ObjectValue][];

// A selection whose ids the test changes, as a click on the plan does, with its select and clear calls recorded. As
// the real one (selection-controller.ts, store.subscribe), it drops the ids an edit removes, inside the edit.
function selectionOf(initial: string[], store: Store) {
  let ids = initial;
  store.subscribe((state, prev) => {
    if (state.objects !== prev.objects) ids = ids.filter((id) => state.objects.has(id));
  });
  const sel = {
    set: (next: string[]) => {
      ids = next;
    },
    getUi: () => ({ ids, selectMore: false }),
    subscribe: () => () => {},
    select: vi.fn((next: readonly string[]) => {
      ids = [...next];
    }),
    clear: vi.fn(() => {
      ids = [];
    }),
    selectTool: vi.fn(),
  };
  return sel;
}

async function make(initial: string[], objects = ROOM, confirm?: () => Promise<'confirm'>) {
  const { createEditController } = await import('./edit-controller');
  const { editMenuModule } = await import('../shared/edit-menu-module');
  const store = createModelStore({ objects });
  const selection = selectionOf(initial, store);
  const edit = createEditController({
    store,
    selection: selection as never,
    drawing: null,
    handle: {
      getCursor: () => null,
      screenToModel: (s) => s,
      getViewCenter: () => ({ x: 72, y: -96 }),
    },
    canEdit: true,
    newId: idSeq(100),
    ...(confirm === undefined ? {} : { confirm }),
  });
  return { store, selection, edit, editMenuModule };
}

beforeEach(() => {
  vi.resetModules();
});

describe('EZD-2226 a Delete, Copy or Duplicate before the edit menu module has loaded acts on the ids of its press', () => {
  it('B1: Delete with only the room selected, then a click on wall 1: wall 1 stays, still selected', async () => {
    const { store, selection, edit, editMenuModule } = await make([ROOM_ID]);
    expect(editMenuModule.peek()).toBeUndefined();
    edit.deleteSelection();
    // Esc, then the click on the wall, while the module is on its way.
    selection.set([]);
    selection.set([uid(1)]);
    await editMenuModule.load();
    await Promise.resolve();
    expect(editMenuModule.peek()).toBeDefined();
    expect(walls(store)).toHaveLength(4);
    expect(store.getState().objects.has(uid(1))).toBe(true);
    expect(store.getState().objects.has(ROOM_ID)).toBe(true);
    expect(store.getState().past).toHaveLength(0);
    expect(selection.getUi().ids).toEqual([uid(1)]);
    expect(selection.clear).not.toHaveBeenCalled();
  });

  it('Delete with wall 1 selected, then a click on wall 2: wall 1 goes, wall 2 stays selected', async () => {
    const { store, selection, edit, editMenuModule } = await make([uid(1)]);
    expect(editMenuModule.peek()).toBeUndefined();
    edit.deleteSelection();
    selection.set([uid(2)]);
    expect(store.getState().objects.has(uid(1))).toBe(true);
    await vi.waitFor(() => expect(store.getState().objects.has(uid(1))).toBe(false));
    expect(store.getState().objects.has(uid(2))).toBe(true);
    expect(walls(store)).toHaveLength(3);
    expect(store.getState().past).toHaveLength(1);
    expect(selection.getUi().ids).toEqual([uid(2)]);
    expect(selection.clear).not.toHaveBeenCalled();
  });

  it('Delete with wall 1 selected and no click meanwhile: wall 1 goes and the selection is emptied, as before', async () => {
    const { store, selection, edit, editMenuModule } = await make([uid(1)]);
    expect(editMenuModule.peek()).toBeUndefined();
    edit.deleteSelection();
    await vi.waitFor(() => expect(store.getState().objects.has(uid(1))).toBe(false));
    expect(selection.clear).toHaveBeenCalledTimes(1);
    expect(selection.getUi().ids).toEqual([]);
  });

  it('Delete with wall 1 (hosting the door) selected, then a click on wall 2: asked, wall 1 and the door go, wall 2 stays selected', async () => {
    const confirm = vi.fn(async () => 'confirm' as const);
    const { store, selection, edit, editMenuModule } = await make(
      [uid(1)],
      withOpenings(ROOM, 'door'),
      confirm,
    );
    expect(editMenuModule.peek()).toBeUndefined();
    edit.deleteSelection();
    selection.set([uid(2)]);
    await vi.waitFor(() => expect(store.getState().objects.has(uid(1))).toBe(false));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(store.getState().objects.has(uid(50))).toBe(false);
    expect(store.getState().objects.has(uid(2))).toBe(true);
    expect(selection.getUi().ids).toEqual([uid(2)]);
    expect(selection.clear).not.toHaveBeenCalled();
  });

  it('Delete with the module loaded, of the door and the room (which Delete leaves): the selection is emptied, as before', async () => {
    const { store, selection, edit, editMenuModule } = await make(
      [uid(50), ROOM_ID],
      withOpenings(ROOM, 'door'),
    );
    await editMenuModule.load();
    edit.deleteSelection();
    expect(store.getState().objects.has(uid(50))).toBe(false);
    expect(store.getState().objects.has(ROOM_ID)).toBe(true);
    expect(selection.clear).toHaveBeenCalledTimes(1);
    expect(selection.getUi().ids).toEqual([]);
  });

  it('Delete with the module loaded, of wall 1 (hosting the door) and a wall on the other floor: asked, then the selection is emptied', async () => {
    const confirm = vi.fn(async () => 'confirm' as const);
    const objects = new Map(withOpenings(ROOM, 'door')).set(uid(60), wallOnF2());
    const { store, selection, edit, editMenuModule } = await make(
      [uid(1), uid(60)],
      objects,
      confirm,
    );
    await editMenuModule.load();
    edit.deleteSelection();
    await vi.waitFor(() => expect(store.getState().objects.has(uid(1))).toBe(false));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(store.getState().objects.has(uid(60))).toBe(true);
    expect(selection.clear).toHaveBeenCalledTimes(1);
    expect(selection.getUi().ids).toEqual([]);
  });

  it('Duplicate with wall 1 (144 long) selected, then a click on wall 2 (120 long): the copy is of wall 1', async () => {
    const { store, selection, edit, editMenuModule } = await make([uid(1)]);
    expect(editMenuModule.peek()).toBeUndefined();
    const before = new Set(walls(store).map(([id]) => id));
    edit.duplicate('center');
    selection.set([uid(2)]);
    await vi.waitFor(() => expect(walls(store)).toHaveLength(5));
    const added = walls(store).filter(([id]) => !before.has(id));
    expect(added).toHaveLength(1);
    const g = dataOf(added[0]![1]).geometry;
    expect(Math.hypot(g.end.x - g.start.x, g.end.y - g.start.y)).toBeCloseTo(144, 9);
  });

  it('Copy with wall 1 (144 long) selected, then a click on wall 2 (120 long): Paste adds a copy of wall 1', async () => {
    const { store, selection, edit, editMenuModule } = await make([uid(1)]);
    expect(editMenuModule.peek()).toBeUndefined();
    const before = new Set(walls(store).map(([id]) => id));
    edit.copy();
    selection.set([uid(2)]);
    await editMenuModule.load();
    await Promise.resolve();
    edit.paste('center');
    await vi.waitFor(() => expect(walls(store)).toHaveLength(5));
    const added = walls(store).filter(([id]) => !before.has(id));
    expect(added).toHaveLength(1);
    const g = dataOf(added[0]![1]).geometry;
    expect(Math.hypot(g.end.x - g.start.x, g.end.y - g.start.y)).toBeCloseTo(144, 9);
  });
});
