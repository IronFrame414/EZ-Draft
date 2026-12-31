// EZD-3056 (AC-EZD-3056-1 to -3; 2.5D build spec "UI requirements > Behavior": "Touch: tap to select, drag to move,
// pinch to zoom"; "Accessibility": "Every action has a keyboard path"; ticket record: the arrow keys move a selected
// device 1" along the wall or in height per press, each press one undo step; with a placing tool on and the wall
// focused, the arrows move a placing cursor 1" and Enter places at it): the zoom box, the arrow keys on a device and
// the placing cursor as functions on the session's model store (node environment). The touches and keys in the
// browser are e2e/elevation-view.spec.ts.
// Expected values, worked by hand:
// - Zoom: a fitted box 200 x 100 at (0, 0) zoomed 2x about (50, 50) is 100 x 50 at (25, 25): (50 - 0) / 2 = 25 from
//   the point, so the point keeps its fraction 1/4 of the width. The Plan's step 1.25 about the centre (100, 50) gives
//   160 x 80 at (100 - 80, 50 - 40) = (20, 10). The zoom stays from 1/2 (400 wide) to 16 (12.5 wide) times the fit.
// - Pinch: fingers 40 px apart about screen (300, 200) over SVG point (50, 50) at 4 px a unit (the box's left at
//   screen 300 - 50 x 4 = 100) spread to 80 px: twice the zoom about (50, 50), the box above. The centre moved 40 px
//   right: at 8 px a unit, 5 units, so the box's x is 25 - 5 = 20, and the point (50, 50) is at 100 + (50 - 20) x 8 =
//   340 = 300 + 40, under the fingers' centre.
// - The sample kitchen (packages/geometry/src/fixtures/sample-kitchen.ts): the west wall runs south to north along x 0,
//   seen from the room (east of it, looking west) its start is at the viewer's left, so elevation x is its offset; the
//   east wall also runs south to north, along x 145 1/2, but seen from the room (looking east) its start is at the
//   viewer's right, so it is mirrored: Arrow Right takes 1" off its offset. Neither has cabinets, so a receptacle
//   placed there gets the spec's mounting table height, 16" (no over-counter rule). The west wall is 169 1/2" inside,
//   96" high: the placing cursor starts at its middle, x 169.5 / 2 = 84.75, to the inch 85, and y 48.
import { describe, expect, it, vi } from 'vitest';
import { parseStoredObject, SAMPLE_KITCHEN_INSIDE_DEPTH, SAMPLE_KITCHEN_INSIDE_WIDTH, type ModelObject } from '@ezdraft/geometry';
import { elevationFaces, faceDevices, type ElevationFace } from '@ezdraft/geometry/elevations';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { createModelStore, type ModelStore } from '../../editor/model/model-store';
import { dragChange, nudgeChange } from './elevation-drag';
import {
  cursorStart,
  elevationArrowKey,
  elevationUndoKey,
  moveCursor,
  placeInElevation,
} from './ElevationView';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  pinchBox,
  zoomAbout,
  zoomCentre,
  zoomOf,
  ZOOM_STEP,
} from './elevation-zoom';

const D = SAMPLE_KITCHEN_INSIDE_DEPTH;
const W = SAMPLE_KITCHEN_INSIDE_WIDTH;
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
  const west = faceOf(wallWhere((g) => g.start.x === 0 && g.end.x === 0));
  const east = faceOf(wallWhere((g) => g.start.x === W && g.end.x === W && g.end.y === D));
  let ui = { ids: [] as readonly string[] };
  const selection = {
    getUi: () => ui,
    select: vi.fn((ids: readonly string[]) => {
      ui = { ids };
    }),
  };
  let n = 0;
  const base = {
    store,
    newId: () => (n++ === 0 ? NEW : `d0000000-0000-4000-8000-0000000000d${n}`),
    newStatus: () => 'new' as const,
    select: (ids: readonly string[]) => selection.select(ids),
    onMessage: () => {},
  };
  const place = (face: ElevationFace, x: number) =>
    placeInElevation(face, x, 'receptacle_duplex', { base, mounting: {} });
  const drawn = (face: ElevationFace) => faceDevices(parsed(store), face);
  return { store, west, east, selection, place, drawn };
}

const hostOf = (store: Pick<ModelStore, 'getState'>, id: string) =>
  (store.getState().objects.get(id)!.data.geometry as { host: { offset: number; height: number } }).host;

const key = (k: string, more: Partial<KeyboardEvent> = {}) => ({
  key: k,
  defaultPrevented: false,
  target: null,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...more,
});

describe('EZD-3056 the Elevation zoom box', () => {
  const fit = { x: 0, y: 0, w: 200, h: 100 };

  it('zooms about a point, which keeps its fraction of the box', () => {
    expect(zoomAbout(fit, fit, 2, { x: 50, y: 50 })).toEqual({ x: 25, y: 25, w: 100, h: 50 });
    expect(zoomOf(fit, zoomAbout(fit, fit, 2, { x: 50, y: 50 }))).toBe(2);
  });

  it('the zoom buttons step by the Plan\'s 1.25 about the centre and stay from 1/2 to 16 times the fit', () => {
    expect(ZOOM_STEP).toBe(1.25);
    expect(zoomCentre(fit, fit, ZOOM_STEP)).toEqual({ x: 20, y: 10, w: 160, h: 80 });
    expect(zoomOf(fit, zoomCentre(fit, zoomCentre(fit, fit, ZOOM_STEP), 1 / ZOOM_STEP))).toBeCloseTo(1, 9);
    expect(MIN_ZOOM).toBe(0.5);
    expect(MAX_ZOOM).toBe(16);
    expect(zoomAbout(fit, fit, 100, { x: 0, y: 0 }).w).toBe(12.5);
    expect(zoomAbout(fit, fit, 0.01, { x: 0, y: 0 }).w).toBe(400);
  });

  it('AC-EZD-3056-1: a pinch spread from 40 to 80 px zooms 2x and keeps the point under its centre under it', () => {
    const start = { box: fit, distance: 40, centre: { x: 300, y: 200 }, at: { x: 50, y: 50 }, scale: 4 };
    // Spread in place: twice the zoom about the point.
    expect(pinchBox(fit, start, 80, { x: 300, y: 200 })).toEqual({ x: 25, y: 25, w: 100, h: 50 });
    // Spread while the centre moves 40 px right: the point follows the centre.
    const moved = pinchBox(fit, start, 80, { x: 340, y: 200 });
    expect(moved).toEqual({ x: 20, y: 25, w: 100, h: 50 });
    expect(100 + (50 - moved.x) * 8).toBe(340);
  });
});

describe('EZD-3056 the arrow keys on a selected device', () => {
  it('AC-EZD-3056-2: Arrow Right adds 1" to the offset on the west face, Arrow Up 1" to the height, each press one undo step', () => {
    const k = kitchen();
    k.place(k.west, 30);
    expect(hostOf(k.store, NEW)).toMatchObject({ offset: 30, height: 16 });
    expect(k.selection.getUi().ids).toEqual([NEW]);
    const c = {
      routed: k.store,
      selection: k.selection,
      face: k.west,
      drawn: k.drawn(k.west),
      mayEdit: true,
      placing: false,
    };
    const before = k.store.getState().past.length;
    expect(elevationArrowKey(c, key('ArrowRight'))).toBe(true);
    expect(hostOf(k.store, NEW)).toMatchObject({ offset: 31, height: 16 });
    expect(elevationArrowKey(c, key('ArrowUp'))).toBe(true);
    expect(hostOf(k.store, NEW)).toMatchObject({ offset: 31, height: 17 });
    expect(k.store.getState().past.length).toBe(before + 2);
    k.store.undo();
    expect(hostOf(k.store, NEW)).toMatchObject({ offset: 31, height: 16 });
    k.store.undo();
    expect(hostOf(k.store, NEW)).toMatchObject({ offset: 30, height: 16 });
    // Left and Down go back the other way.
    elevationArrowKey(c, key('ArrowLeft'));
    elevationArrowKey(c, key('ArrowDown'));
    expect(hostOf(k.store, NEW)).toMatchObject({ offset: 29, height: 15 });
  });

  it('AC-EZD-3056-2: on the mirrored east face Arrow Right takes 1" off the stored offset', () => {
    const k = kitchen();
    k.place(k.east, 40);
    // At a whole-inch offset first, so the 1" steps read exactly.
    k.store.applyEdit([dragChange(k.store.getState().objects, NEW, { offset: 100, height: 16 })!]);
    const c = {
      routed: k.store,
      selection: k.selection,
      face: k.east,
      drawn: k.drawn(k.east),
      mayEdit: true,
      placing: false,
    };
    elevationArrowKey(c, key('ArrowRight'));
    expect(hostOf(k.store, NEW)).toMatchObject({ offset: 99, height: 16 });
    elevationArrowKey(c, key('ArrowLeft'));
    elevationArrowKey(c, key('ArrowLeft'));
    expect(hostOf(k.store, NEW)).toMatchObject({ offset: 101, height: 16 });
    // The same key on the west face adds 1".
    expect(nudgeChange(k.store.getState().objects, k.west, NEW, 'ArrowRight')).not.toBeNull();
  });

  it('is not used in a text field, with Ctrl, without Edit model, while placing, or for a device not drawn here', () => {
    const k = kitchen();
    k.place(k.west, 30);
    const c = {
      routed: k.store,
      selection: k.selection,
      face: k.west,
      drawn: k.drawn(k.west),
      mayEdit: true,
      placing: false,
    };
    const input = { tagName: 'INPUT' };
    expect(elevationArrowKey(c, key('ArrowRight', { target: input as never }))).toBe(false);
    expect(elevationArrowKey(c, key('ArrowRight', { ctrlKey: true }))).toBe(false);
    expect(elevationArrowKey({ ...c, mayEdit: false }, key('ArrowRight'))).toBe(false);
    expect(elevationArrowKey({ ...c, placing: true }, key('ArrowRight'))).toBe(false);
    expect(elevationArrowKey({ ...c, drawn: [] }, key('ArrowRight'))).toBe(false);
    expect(elevationArrowKey(c, key('Enter'))).toBe(false);
    expect(hostOf(k.store, NEW)).toMatchObject({ offset: 30, height: 16 });
  });
});

describe('EZD-3056 the placing cursor', () => {
  it('AC-EZD-3056-3: the cursor starts mid-face, three Arrow Rights take it to 88, and Enter places a receptacle at 88 and 16"', () => {
    const k = kitchen();
    const b = { x0: 0, x1: k.west.insideLength, y0: 0, y1: k.west.height };
    expect(b.x1).toBe(D);
    let at = cursorStart(b);
    expect(at).toEqual({ x: 85, y: 48 });
    for (let i = 0; i < 3; i++) at = moveCursor(at, 'ArrowRight', b)!;
    at = moveCursor(at, 'ArrowUp', b)!;
    expect(at).toEqual({ x: 88, y: 49 });
    // Enter places at the cursor's x (on the west face, its offset), at the kind's height, not the cursor's.
    expect(k.place(k.west, at.x)).toBe(NEW);
    expect(hostOf(k.store, NEW)).toMatchObject({ offset: 88, height: 16 });
  });

  it('stays inside the face and reads only the arrows', () => {
    const b = { x0: 0, x1: 10, y0: 0, y1: 5 };
    expect(moveCursor({ x: 0, y: 0 }, 'ArrowLeft', b)).toEqual({ x: 0, y: 0 });
    expect(moveCursor({ x: 10, y: 5 }, 'ArrowUp', b)).toEqual({ x: 10, y: 5 });
    expect(moveCursor({ x: 3, y: 3 }, 'Enter', b)).toBeNull();
  });
});

describe('EZD-3056 Undo and Redo keys on the Elevation screen', () => {
  it('Ctrl+Z (the key map\'s Mod+Z) takes back an arrow press and Ctrl+Shift+Z puts it back, only with Edit model and outside a text field', () => {
    const k = kitchen();
    k.place(k.west, 30);
    const c = {
      routed: k.store,
      selection: k.selection,
      face: k.west,
      drawn: k.drawn(k.west),
      mayEdit: true,
      placing: false,
    };
    elevationArrowKey(c, key('ArrowUp'));
    expect(hostOf(k.store, NEW)).toMatchObject({ height: 17 });
    const edit = { undo: () => void k.store.undo(), redo: () => void k.store.redo() };
    const z = (more: Partial<KeyboardEvent> = {}) => ({ ...key('z', { ctrlKey: true }), shiftKey: false, ...more });
    expect(elevationUndoKey(edit, z(), false)).toBe(false);
    expect(elevationUndoKey(edit, z({ target: { tagName: 'INPUT' } as never }), true)).toBe(false);
    expect(hostOf(k.store, NEW)).toMatchObject({ height: 17 });
    expect(elevationUndoKey(edit, z(), true)).toBe(true);
    expect(hostOf(k.store, NEW)).toMatchObject({ height: 16 });
    expect(elevationUndoKey(edit, z({ shiftKey: true, key: 'Z' }), true)).toBe(true);
    expect(hostOf(k.store, NEW)).toMatchObject({ height: 17 });
    expect(elevationUndoKey(edit, { ...key('z'), shiftKey: false }, true)).toBe(false);
  });
});
