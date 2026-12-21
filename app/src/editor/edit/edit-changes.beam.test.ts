// EZD-516 Duplicate and Delete of a beam set (AC-EZD-516-2 "Duplicate and Delete in More work"; S05 Controls "More
// (…): Duplicate ... Delete"; vault/build/assumptions/EZD-516.md Settled "Duplicate (paste rule, one undo step)").
// Expected values: the family room is 240" x 192" and the set is in its centred place (shift 0, 0), so the box around
// its beams is centred on the room's centre (120, 96) by symmetry; a paste at (130, 100) moves the copy by (10, 4)
// (Decided "pasteChanges": the clip's centre lands on the paste point). A real model store.
import { CURRENT_SCHEMA_VERSION, type BeamData, type Point } from '@ezdraft/geometry';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { editMenuModule } from '../shared/edit-menu-module';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createModelStore } from '../model/model-store';
import { baseObjects, F1, roomValue, uid, withWalls } from '../tools/test-utils/fixtures';
import { clipCenter, copyItems, deleteChanges, pasteChanges } from './edit-changes';
import { createEditController } from './edit-controller';

// EZD-3024: Delete waits for the edit menu module (the wall cascade) until it has loaded; the editor fetches it once
// something is selected. It is loaded before these tests, which select before the controller exists.
beforeAll(async () => {
  await editMenuModule.load();
});

const P = (x: number, y: number): Point => ({ x, y });
const ROOM_ID = uid(60);
const BEAM_ID = uid(70);
const NEW_ID = uid(100);
const FINISH = '0b8f6a52-6d3c-4d0e-9a51-3f3f0c7b9a10';
const FAMILY = [P(0, 0), P(240, 0), P(240, 192), P(0, 192)];

const BEAM: BeamData = {
  geometry: { roomId: ROOM_ID, shift: P(0, 0) },
  status: 'new',
  level: F1,
  attributes: {
    placement: 'on_flat',
    heightAff: 96,
    match: 'custom',
    matchRoomId: null,
    width: 6,
    height: 8,
    layout: { by: 'spacing', spacing: 48 },
    length: null,
    direction: 'across_ridge',
    endDetail: 'square',
    finishItemId: FINISH,
  },
};

function family(): Map<string, ObjectValue> {
  const objects = withWalls(baseObjects(), 1, FAMILY, true);
  objects.set(ROOM_ID, roomValue(FAMILY, 'Family room', null));
  objects.set(BEAM_ID, {
    type: 'beam',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: BEAM as unknown as Record<string, unknown>,
  });
  return objects;
}

const beamsIn = (objects: ReadonlyMap<string, ObjectValue>) =>
  [...objects].filter(([, v]) => v.type === 'beam');
const dataOf = (v: ObjectValue) => v.data as unknown as BeamData;

describe('EZD-516 beam set copy, paste and delete', () => {
  it('a beam set is copied, and its centre is the middle of the box around its beams', () => {
    const objects = family();
    const clip = copyItems(objects, F1, [BEAM_ID]);
    expect(clip.map((i) => i.id)).toEqual([BEAM_ID]);
    const c = clipCenter(clip, objects)!;
    expect(c.x).toBeCloseTo(120, 6);
    expect(c.y).toBeCloseTo(96, 6);
  });

  it('a paste makes one new set on the same room, moved by the paste offset, with the same fields', () => {
    const objects = family();
    const r = pasteChanges(
      objects,
      F1,
      copyItems(objects, F1, [BEAM_ID]),
      P(130, 100),
      () => NEW_ID,
      {
        window: 0,
        wall: 0,
        door: 0,
      },
    );
    expect(r.ids).toEqual([NEW_ID]);
    expect(r.changes.map((c) => c.id)).toEqual([NEW_ID]);
    const copy = dataOf(r.changes[0]!.value!);
    expect(copy.geometry.roomId).toBe(ROOM_ID);
    expect(copy.geometry.shift.x).toBeCloseTo(10, 6);
    expect(copy.geometry.shift.y).toBeCloseTo(4, 6);
    expect(copy.attributes).toEqual(BEAM.attributes);
    expect(copy.status).toBe('new');
  });

  it('Delete removes the set alone and leaves the room and walls', () => {
    const objects = family();
    expect(deleteChanges(objects, F1, [BEAM_ID], () => uid(101))).toEqual([
      { id: BEAM_ID, value: null },
    ]);
  });
});

describe('EZD-516 AC-2: Duplicate and Delete through the edit controller', () => {
  function make(canEdit = true) {
    const onCommit = vi.fn();
    const store = createModelStore({ objects: family(), onCommit });
    let ids: readonly string[] = [BEAM_ID];
    let ui = { ids, selectMore: false };
    const selection = {
      getUi: () => ui,
      subscribe: () => () => {},
      select: (next: readonly string[]) => {
        ids = [...next];
        ui = { ids, selectMore: false };
      },
      clear: () => {
        ids = [];
        ui = { ids, selectMore: false };
      },
      selectTool: () => {},
    };
    const handle = {
      getCursor: () => null,
      screenToModel: (p: Point) => p,
      getViewCenter: () => P(130, 100),
    };
    const edit = createEditController({
      store,
      selection: selection as never,
      drawing: null,
      handle: handle as never,
      canEdit,
      newId: () => NEW_ID,
    });
    return { store, edit, onCommit, selected: () => ids };
  }

  it('Duplicate adds one copy, selects it, and one Undo takes it back', () => {
    const s = make();
    s.edit.duplicate('center');
    const beams = beamsIn(s.store.getState().objects);
    expect(beams.map(([id]) => id).sort()).toEqual([BEAM_ID, NEW_ID].sort());
    expect(s.selected()).toEqual([NEW_ID]);
    expect(s.onCommit).toHaveBeenCalledTimes(1);
    s.edit.undo();
    expect(beamsIn(s.store.getState().objects).map(([id]) => id)).toEqual([BEAM_ID]);
  });

  it('Delete removes the selected set and clears the selection; Undo brings it back', () => {
    const s = make();
    s.edit.deleteSelection();
    expect(beamsIn(s.store.getState().objects)).toHaveLength(0);
    expect(s.selected()).toEqual([]);
    expect(s.onCommit).toHaveBeenCalledTimes(1);
    s.edit.undo();
    expect(dataOf(s.store.getState().objects.get(BEAM_ID)!)).toEqual(BEAM);
  });

  it('without edit rights neither does anything', () => {
    const s = make(false);
    s.edit.duplicate('center');
    s.edit.deleteSelection();
    expect(beamsIn(s.store.getState().objects).map(([id]) => id)).toEqual([BEAM_ID]);
    expect(s.onCommit).not.toHaveBeenCalled();
  });
});
