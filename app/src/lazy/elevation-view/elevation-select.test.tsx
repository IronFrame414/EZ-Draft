// EZD-3051 (AC-EZD-3051-1 to -4; 2.5D build spec "Input and editing > Placement behavior": a device "is then dragged
// to adjust offset and height in 1" steps"; "Editing": "Clicking selects; the inspector shows editable fields for the
// selection", "Dragging moves ... devices on the wall face", "Undo and redo cover every model change, including drags as
// one step", "Delete removes, Esc cancels"): Select in the Elevation screen, as its press, drag, release, Esc and
// Delete on the session's model store (node environment). The pointer in the browser is e2e/elevation-view.spec.ts.
// Expected values: the AC rows (a receptacle at offset 30, height 16 dragged 5.4" along and 26.6" up stores 35 and 43;
// past the wall's end it stops at the inside length, below the floor at 1"), the spec's mounting table (receptacle
// 16"), the over-counter row (counter top + 6", 42" at a 36" counter, as a GFCI), and the sample kitchen
// (packages/geometry/src/fixtures/sample-kitchen.ts): the west wall runs south to north along x 0 from (0, 0) with the
// room on its right face (not mirrored) and no cabinets, 169 1/2" inside; the north wall runs west to east with a B18
// under a counter at 0-18 and the range space (no counter) at 18-48.
import { describe, expect, it, vi } from 'vitest';
import { parseStoredObject, SAMPLE_KITCHEN_INSIDE_DEPTH, type ModelObject } from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import { elevationFaces, faceDevices, type ElevationFace } from '@ezdraft/geometry/elevations';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { feature } from '../../editor/features/elevation';
import type { EditorFeatureContext } from '../../editor/features/types';
import { deviceFieldsView } from '../../editor/inspector/kinds/device-fields';
import { createModelStore, type ModelStore } from '../../editor/model/model-store';
import { createDeviceDrag, DRAG_PX, pickFaceDevice } from './elevation-drag';
import { deleteInElevation, ElevationInspector, elevationDeleteKey, placeInElevation } from './ElevationView';

const D = SAMPLE_KITCHEN_INSIDE_DEPTH;
const NEW = 'd0000000-0000-4000-8000-0000000000c1';

function parsed(store: Pick<ModelStore, 'getState'>): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of store.getState().objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}

function kitchen() {
  const store = createModelStore({
    objects: new Map(
      sampleKitchenModel().map((o) => [
        o.id,
        { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
      ]),
    ),
  });
  const model = parsed(store);
  const level = model.find((o) => o.type === 'floor')!.id;
  const faces = elevationFaces(model, level);
  const wallWhere = (test: (g: { start: { x: number; y: number }; end: { x: number; y: number } }) => boolean) =>
    model.find((o) => o.type === 'wall' && test(o.data.geometry as never))!.id;
  const faceOf = (wallId: string) => faces.find((f) => f.wallId === wallId)!;
  const north = faceOf(wallWhere((g) => g.start.y === D && g.end.y === D));
  const west = faceOf(wallWhere((g) => g.start.x === 0 && g.end.x === 0));
  let ui = { ids: [] as readonly string[], selectMore: false };
  const selection = {
    getUi: () => ui,
    subscribe: () => () => {},
    select: vi.fn((ids: readonly string[]) => {
      ui = { ...ui, ids };
    }),
    clear: vi.fn(() => {
      ui = { ...ui, ids: [] };
    }),
    selectTool: vi.fn(),
  };
  let n = 0;
  const base = {
    store,
    newId: () => (n++ === 0 ? NEW : `d0000000-0000-4000-8000-0000000000d${n}`),
    newStatus: () => 'new' as const,
    select: () => {},
    onMessage: () => {},
  };
  const place = (face: ElevationFace, x: number) =>
    placeInElevation(face, x, 'receptacle_duplex', { base, mounting: {} });
  const drag = createDeviceDrag({ store, selection });
  const drawn = (face: ElevationFace) => faceDevices(parsed(store), face);
  return { store, north, west, selection, place, drag, drawn };
}

const hostOf = (store: Pick<ModelStore, 'getState'>, id: string) => {
  const v = store.getState().objects.get(id)!;
  return {
    host: (v.data.geometry as { host: { offset: number; height: number } }).host,
    attributes: v.data.attributes as Record<string, unknown>,
  };
};

// A press on the device's centre, then moves by (dx, dy) elevation inches, the screen point far enough to drag.
function dragBy(k: ReturnType<typeof kitchen>, face: ElevationFace, id: string, dx: number, dy: number) {
  const at = k.drawn(face).find((d) => d.objectId === id)!.center;
  expect(k.drag.press(face, k.drawn(face), at, { x: 0, y: 0 }, true)).toBe(id);
  return k.drag.move({ x: at.x + dx, y: at.y + dy }, { x: 50, y: 50 });
}

describe('EZD-3051 dragging a device in elevation', () => {
  it('AC-EZD-3051-1: a receptacle at (30, 16) dragged 5.4" along and 26.6" up stores 35 and 43, and the Plan shows it at 35', () => {
    const k = kitchen();
    k.place(k.west, 30);
    expect(hostOf(k.store, NEW).host).toMatchObject({ offset: 30, height: 16 });
    expect(dragBy(k, k.west, NEW, 5.4, 26.6)).toEqual({ id: NEW, place: { offset: 35, height: 43 } });
    // The model is not changed until the release.
    expect(hostOf(k.store, NEW).host).toMatchObject({ offset: 30, height: 16 });
    expect(k.drag.release()).toBe(NEW);
    expect(hostOf(k.store, NEW).host).toEqual({
      kind: 'wall',
      wallId: k.west.wallId,
      side: k.west.side,
      offset: 35,
      height: 43,
    });
    // The west wall's room face is its line, x 0, from (0, 0) north.
    const model = parsed(k.store);
    expect(devicePlanPoint(model.find((o) => o.id === NEW) as never, model)).toEqual({ x: 0, y: 35 });
  });

  it('AC-EZD-3051-2: the drag is one change, and one undo puts the device back at (30, 16)', () => {
    const k = kitchen();
    k.place(k.west, 30);
    const before = k.store.getState().past.length;
    dragBy(k, k.west, NEW, 5.4, 26.6);
    // More moves before the release are still one change.
    k.drag.move({ x: 40, y: 50 }, { x: 80, y: 80 });
    k.drag.move({ x: 35.4, y: 42.6 }, { x: 90, y: 90 });
    k.drag.release();
    expect(k.store.getState().past.length).toBe(before + 1);
    expect(hostOf(k.store, NEW).host).toMatchObject({ offset: 35, height: 43 });
    k.store.undo();
    expect(hostOf(k.store, NEW).host).toMatchObject({ offset: 30, height: 16 });
  });

  it('AC-EZD-3051-3: past the wall\'s end it stops at the inside length; below the floor at 1"', () => {
    const k = kitchen();
    k.place(k.west, 30);
    expect(dragBy(k, k.west, NEW, 500, 0)?.place).toEqual({ offset: k.west.insideLength, height: 16 });
    k.drag.release();
    expect(hostOf(k.store, NEW).host).toMatchObject({ offset: k.west.insideLength, height: 16 });
    dragBy(k, k.west, NEW, 0, -100);
    k.drag.release();
    expect(hostOf(k.store, NEW).host).toMatchObject({ offset: k.west.insideLength, height: 1 });
  });

  it('AC-EZD-3051-3: Esc during a drag leaves the model unchanged, and the release after it writes nothing', () => {
    const k = kitchen();
    k.place(k.west, 30);
    const before = k.store.getState();
    dragBy(k, k.west, NEW, 20, 20);
    expect(k.drag.preview()).not.toBeNull();
    expect(k.drag.cancel()).toBe(true);
    expect(k.drag.preview()).toBeNull();
    expect(k.drag.release()).toBeNull();
    expect(k.store.getState().objects).toBe(before.objects);
    expect(k.store.getState().past.length).toBe(before.past.length);
    // With no drag in progress Esc is not taken.
    expect(k.drag.cancel()).toBe(false);
  });

  it('a press and release that never moved the drag distance is a click: it selects and writes nothing', () => {
    const k = kitchen();
    k.place(k.west, 30);
    const before = k.store.getState().past.length;
    const at = k.drawn(k.west).find((d) => d.objectId === NEW)!.center;
    k.drag.press(k.west, k.drawn(k.west), at, { x: 0, y: 0 }, true);
    expect(k.drag.move({ x: at.x + 3, y: at.y }, { x: DRAG_PX - 1, y: 0 })).toBeNull();
    expect(k.drag.release()).toBeNull();
    expect(k.store.getState().past.length).toBe(before);
    expect(k.selection.getUi().ids).toEqual([NEW]);
  });

  it('a viewer who may not edit selects but does not drag', () => {
    const k = kitchen();
    k.place(k.west, 30);
    const at = k.drawn(k.west).find((d) => d.objectId === NEW)!.center;
    expect(k.drag.press(k.west, k.drawn(k.west), at, { x: 0, y: 0 }, false)).toBe(NEW);
    expect(k.drag.move({ x: at.x + 20, y: at.y }, { x: 50, y: 0 })).toBeNull();
    expect(k.drag.release()).toBeNull();
    expect(hostOf(k.store, NEW).host).toMatchObject({ offset: 30, height: 16 });
  });
});

describe('EZD-3051 selecting and deleting in elevation', () => {
  it('AC-EZD-3051-4: clicking a device selects it and the inspector shows its fields; clicking empty wall clears it', () => {
    const k = kitchen();
    k.place(k.west, 30);
    const at = k.drawn(k.west).find((d) => d.objectId === NEW)!.center;
    k.drag.press(k.west, k.drawn(k.west), at, { x: 0, y: 0 }, true);
    k.drag.release();
    expect(k.selection.getUi().ids).toEqual([NEW]);
    // The device's inspector fields (EZD-3065), as the inspector panel shows them for the selection.
    const view = deviceFieldsView(k.store.getState().objects, NEW);
    expect(view?.height).toBe('16"');
    expect(view?.fromWallStart).toBe('2\' 6"');
    // A press on the wall away from every device clears the selection.
    expect(k.drag.press(k.west, k.drawn(k.west), { x: 100, y: 60 }, { x: 0, y: 0 }, true)).toBeNull();
    expect(k.selection.getUi().ids).toEqual([]);
  });

  it('AC-EZD-3051-4: on the Elevation screen the inspector place holds the inspector panel on the session\'s selection', () => {
    const k = kitchen();
    const ctx = (ids: readonly string[]) =>
      ({
        projectId: 'p',
        mayEdit: true,
        chosenView: 'elevation',
        page: {},
        ready: {
          session: { store: k.store },
          controllers: { selection: { ...k.selection, getUi: () => ({ ids, selectMore: false }) } },
        },
      }) as unknown as EditorFeatureContext;
    // Off the screen there is none; on it the panel is there with nothing selected too (no resize on a first click).
    expect(feature.screenInspector?.({ ...ctx([NEW]), chosenView: 'plan' })).toBeFalsy();
    expect(feature.screenInspector?.(ctx([]))).toBeTruthy();
    const part = feature.screenInspector?.(ctx([NEW])) as { props: Record<string, unknown> } | null;
    expect(part?.props.part).toBe('inspector');
    expect(part?.props.Panel).toBeDefined();
    // The lazy part: the given inspector panel on the session's selection and model.
    const Panel = () => null;
    const panel = ElevationInspector({ ctx: ctx([NEW]), Panel }) as { type: unknown; props: Record<string, unknown> } | null;
    expect(panel?.type).toBe(Panel);
    expect((panel?.props.selection as { getUi(): { ids: readonly string[] } }).getUi().ids).toEqual([NEW]);
    expect(panel?.props.store).toBe(k.store);
    expect(panel?.props.canEdit).toBe(true);
  });

  it('AC-EZD-3051-4: Delete removes the selected device as one undo step', () => {
    const k = kitchen();
    k.place(k.west, 30);
    const at = k.drawn(k.west).find((d) => d.objectId === NEW)!.center;
    k.drag.press(k.west, k.drawn(k.west), at, { x: 0, y: 0 }, true);
    k.drag.release();
    const del = { key: 'Delete', defaultPrevented: false, target: null, ctrlKey: false, metaKey: false, altKey: false };
    expect(elevationDeleteKey(del)).toBe(true);
    expect(elevationDeleteKey({ ...del, key: 'Backspace' })).toBe(true);
    expect(elevationDeleteKey({ ...del, ctrlKey: true })).toBe(false);
    expect(elevationDeleteKey({ ...del, key: 'x' })).toBe(false);
    const edit = { deleteSelection: vi.fn() };
    const before = k.store.getState().past.length;
    deleteInElevation({ routed: k.store, selection: k.selection, edit });
    expect(k.store.getState().objects.has(NEW)).toBe(false);
    expect(k.store.getState().past.length).toBe(before + 1);
    expect(k.selection.getUi().ids).toEqual([]);
    expect(edit.deleteSelection).not.toHaveBeenCalled();
    k.store.undo();
    expect(k.store.getState().objects.has(NEW)).toBe(true);
  });

  it('Delete with no device selected goes to the editor\'s Delete', () => {
    const k = kitchen();
    const edit = { deleteSelection: vi.fn() };
    const before = k.store.getState().objects;
    deleteInElevation({ routed: k.store, selection: k.selection, edit });
    expect(edit.deleteSelection).toHaveBeenCalledTimes(1);
    expect(k.store.getState().objects).toBe(before);
  });

  it('AC-EZD-3051-4: a GFCI dragged from over the counter to bare wall stays a GFCI at its dragged height', () => {
    const k = kitchen();
    // North x 9 is over the first B18's 36" counter: a GFCI at 42" (EZD-3049).
    k.place(k.north, 9);
    expect(hostOf(k.store, NEW)).toMatchObject({ host: { offset: 9, height: 42 }, attributes: { kind: 'receptacle_gfci' } });
    // 24" along is offset 33, over the range space (no counter): a receptacle placed there is a duplex at 16".
    const bare = k.place(k.north, 33)!;
    expect(hostOf(k.store, bare)).toMatchObject({ host: { offset: 33, height: 16 }, attributes: { kind: 'receptacle_duplex' } });
    k.store.undo();
    expect(dragBy(k, k.north, NEW, 24, -10)?.place).toEqual({ offset: 33, height: 32 });
    k.drag.release();
    expect(hostOf(k.store, NEW)).toMatchObject({ host: { offset: 33, height: 32 }, attributes: { kind: 'receptacle_gfci' } });
  });

  it('a press picks the nearest drawn device within 6"', () => {
    const k = kitchen();
    k.place(k.west, 30);
    const drawn = k.drawn(k.west);
    // The kitchen's own west receptacle is at offset 37 3/4", 16".
    expect(pickFaceDevice(drawn, { x: 31, y: 19 })?.objectId).toBe(NEW);
    expect(pickFaceDevice(drawn, { x: 36, y: 17 })?.objectId).not.toBe(NEW);
    expect(pickFaceDevice(drawn, { x: 100, y: 60 })).toBeNull();
  });
});
