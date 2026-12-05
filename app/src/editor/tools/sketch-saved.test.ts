// EZD-2037 (Q-0916 "916 A"; S03 Sketch "Freehand pen on a markup layer"; AC-EZD-2037-1..3;
// vault/build/assumptions/EZD-2037.md): the Sketch tool saves its strokes with the project. Real model store and
// drawing controller; the markup routes are a fake fetch that keeps rows in memory (tests never call live services).
// - AC-1: the saved strokes are read when the controller is made and drawn on their own floor only; a lift posts the
//   stroke with its floor and the lock epoch; a refused save takes the stroke away with "Changes not saved".
// - AC-2: a tap selects a saved stroke, Delete removes its row, Undo saves it again; the model is never changed.
// - AC-3: a viewer (no editing) still sees the saved strokes.
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_SNAP_SETTINGS,
  type Point,
  type SketchShape,
} from '@ezdraft/geometry';
import { createFloorView } from '../floors/floors';
import { createEditController } from '../edit/edit-controller';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import {
  createDrawingController,
  type DrawingHandle,
  type ToolKeyEvent,
} from './drawing-controller';
import { createToolOverlay, type OverlayElement } from './overlay';
import { shapeForSave } from './sketch-save';
import { sketchModule } from './sketch-module';
import { SKETCH_MAX_POINTS } from '../../server/markup/sketch-limits';
import { baseObjects, F1, F2, WHO } from './test-utils/fixtures';

const PPI = 8 / 3;
const PROJECT = '55555555-5555-4555-8555-555555555555';
const pt = (x: number, y: number): Point => ({ x, y });
const toScreen = (p: Point): Point => ({ x: p.x * PPI, y: -p.y * PPI });
const NO_SNAP = () => ({ ...DEFAULT_SNAP_SETTINGS, enabled: false });
const flush = () => new Promise((r) => setTimeout(r, 0));

const RECT_F1: SketchShape = {
  kind: 'rectangle',
  corners: [pt(0, 0), pt(48, 0), pt(48, 36), pt(0, 36)],
};
const LINE_F2: SketchShape = { kind: 'line', from: pt(10, 10), to: pt(106, 34) };
// A straight 96" stroke drawn freehand: it cleans to a line from its first to its last point.
const STROKE = Array.from({ length: 33 }, (_, i) =>
  pt(200 + i * 3, 100 + i * 0.75 + (i % 2 ? 0.3 : -0.3)),
);

type Row = { id: string; floorId: string; shape: SketchShape };
type Call = { method: string; url: string; body: Record<string, unknown> | null };

// The markup routes in memory: GET ?target=plan, POST kind sketch, DELETE /{id}. `refuse` answers the next writes 409.
function fakeRoutes(initial: Row[]) {
  const rows = [...initial];
  const calls: Call[] = [];
  let n = 0;
  const state = { refuse: false, canAdd: true };
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ method, url, body });
    if (method === 'GET')
      return Response.json(
        {
          markups: rows.map((r) => ({
            id: r.id,
            kind: 'sketch',
            geometry: { shape: r.shape },
            floorId: r.floorId,
          })),
          canAdd: state.canAdd,
          me: WHO,
        },
        { status: 200 },
      );
    if (state.refuse)
      return Response.json({ error: { code: 'stale_lock_epoch' } }, { status: 409 });
    if (method === 'POST') {
      const id = `00000000-0000-4000-8000-${(++n).toString().padStart(12, '0')}`;
      const g = body?.geometry as { shape: SketchShape };
      rows.push({ id, floorId: String(body?.floorId), shape: g.shape });
      return Response.json({ id }, { status: 201 });
    }
    const id = url.slice(url.lastIndexOf('/') + 1);
    const at = rows.findIndex((r) => r.id === id);
    if (at < 0) return Response.json({ error: { code: 'markup_not_found' } }, { status: 404 });
    rows.splice(at, 1);
    return Response.json({}, { status: 200 });
  }) as typeof fetch;
  return { rows, calls, state, fetchImpl };
}

function ev(kind: PlanPointerEvent['kind'], p: Point): PlanPointerEvent {
  return {
    kind,
    model: p,
    screen: toScreen(p),
    pointerType: 'mouse',
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
  };
}

const key = (k: string, mod = false): ToolKeyEvent => ({
  key: k,
  ctrlKey: mod,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  defaultPrevented: false,
  target: null,
});

function setup(initial: Row[], canEdit = true) {
  const objects = baseObjects();
  objects.set(F2, {
    type: 'floor',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: { name: 'Floor 2', order: 2 },
  });
  const store = createModelStore({ objects });
  const floors = createFloorView();
  const routes = fakeRoutes(initial);
  const messages: string[] = [];
  let receiver: PlanPointerReceiver | null = null;
  let now = 1000;
  const handle: DrawingHandle = {
    getCursor: () => null,
    getPixelsPerInch: () => PPI,
    modelToScreen: toScreen,
    onCameraChange: () => () => {},
    setPointerReceiver: (r) => void (receiver = r),
    setHoverMode: () => {},
    getHoveredWallId: () => null,
    wallAt: () => null,
  };
  const controller = createDrawingController({
    handle,
    store,
    viewer: { appUserId: WHO, canEdit },
    onMessage: (k) => messages.push(k),
    snapSettings: NO_SNAP,
    clock: () => now,
    floors,
    sketchSave: { projectId: PROJECT, lockEpoch: () => 7, fetch: routes.fetchImpl },
  });
  const send = (e: PlanPointerEvent) => {
    if (receiver === null) throw new Error('no pointer receiver set');
    receiver(e);
  };
  const stroke = (points: readonly Point[]) => {
    send(ev('down', points[0]!));
    for (const p of points.slice(1)) {
      now += 10;
      send(ev('move', p));
    }
    send(ev('up', points[points.length - 1]!));
  };
  const tap = (p: Point) => {
    send(ev('down', p));
    send(ev('up', p));
  };
  const shapes = () => controller.getFrame()?.sketch?.shapes ?? [];
  return { store, floors, routes, messages, controller, stroke, tap, shapes };
}

const ROW_F1: Row = { id: '00000000-0000-4000-8000-0000000000a1', floorId: F1, shape: RECT_F1 };
const ROW_F2: Row = { id: '00000000-0000-4000-8000-0000000000a2', floorId: F2, shape: LINE_F2 };

describe('EZD-2037 Sketch strokes are saved with the project', () => {
  beforeAll(async () => {
    await sketchModule.load();
  });

  it('AC-EZD-2037-1 saved strokes are read when the plan opens and drawn on their own floor only', async () => {
    const { routes, floors, shapes } = setup([ROW_F1, ROW_F2]);
    await flush();
    expect(routes.calls[0]).toMatchObject({
      method: 'GET',
      url: `/api/projects/${PROJECT}/markups?target=plan`,
    });
    expect(shapes()).toEqual([RECT_F1]);
    floors.setOpenFloor(F2);
    expect(shapes()).toEqual([LINE_F2]);
    floors.setOpenFloor(F1);
    expect(shapes()).toEqual([RECT_F1]);
  });

  it('AC-EZD-2037-1 the overlay draws a saved stroke where it was (the same path as before the reload)', async () => {
    const { shapes } = setup([ROW_F1]);
    await flush();
    const attrs = new Map<string, string>();
    const el: OverlayElement = {
      setAttribute: (k: string, v: string) => void attrs.set(k, v),
      removeAttribute: (k: string) => void attrs.delete(k),
    } as OverlayElement;
    const blank = {
      setAttribute: () => {},
      removeAttribute: () => {},
    } as unknown as OverlayElement;
    createToolOverlay({ band: blank, marker: blank, sketch: el }, toScreen).draw({
      rect: false,
      from: null,
      to: null,
      marker: null,
      anchor: null,
      referenceDirection: null,
      wallDirection: null,
      opening: null,
      sketch: { shapes: shapes(), live: null },
    });
    // The 48" x 36" rectangle at 8/3 px per inch, y up: (0,0) (128,0) (128,-96) (0,-96), closed.
    expect(attrs.get('d')).toBe('M 0 0 L 128 0 L 128 -96 L 0 -96 L 0 0');
  });

  it('AC-EZD-2037-1 a lift shows the stroke at once and posts it with its floor and the lock epoch', async () => {
    const { routes, controller, stroke, shapes, store, floors } = setup([]);
    await flush();
    const before = store.getState().objects;
    floors.setOpenFloor(F2);
    controller.selectTool('sketch');
    stroke(STROKE);
    expect(shapes()).toHaveLength(1);
    const drawn = shapes()[0]!;
    expect(drawn).toEqual({ kind: 'line', from: STROKE[0], to: STROKE[STROKE.length - 1] });
    await flush();
    const post = routes.calls.find((c) => c.method === 'POST');
    expect(post).toEqual({
      method: 'POST',
      url: `/api/projects/${PROJECT}/markups`,
      body: { kind: 'sketch', floorId: F2, geometry: { shape: shapeForSave(drawn) }, lockEpoch: 7 },
    });
    expect(routes.rows).toHaveLength(1);
    expect(routes.rows[0]?.floorId).toBe(F2);
    // A sketch never changes a model object.
    expect(store.getState().objects).toBe(before);
  });

  it('AC-EZD-2037-3 a refused save (the lock elsewhere) takes the stroke away with "Changes not saved"', async () => {
    const { routes, controller, stroke, shapes, messages } = setup([]);
    await flush();
    routes.state.refuse = true;
    controller.selectTool('sketch');
    stroke(STROKE);
    expect(shapes()).toHaveLength(1);
    await flush();
    expect(shapes()).toHaveLength(0);
    expect(messages).toEqual(['office.editor.save_failed']);
  });

  it('AC-EZD-2037-2 a tap selects a saved stroke, Delete removes its row, Undo brings it back', async () => {
    const { routes, controller, tap, shapes, store } = setup([ROW_F1]);
    await flush();
    const before = store.getState().objects;
    controller.selectTool('sketch');
    // A tap on the rectangle's bottom edge selects it; nothing new is drawn.
    tap(pt(24, 0.5));
    expect(shapes()).toEqual([RECT_F1]);
    expect(controller.getFrame()?.sketch?.selected).toEqual(RECT_F1);
    expect(controller.keyDown(key('Delete'))).toBe(true);
    expect(shapes()).toEqual([]);
    await flush();
    expect(routes.calls.find((c) => c.method === 'DELETE')).toEqual({
      method: 'DELETE',
      url: `/api/projects/${PROJECT}/markups/${ROW_F1.id}`,
      body: { lockEpoch: 7 },
    });
    expect(routes.rows).toEqual([]);
    // Undo (Ctrl+Z) saves it again on its floor.
    expect(controller.keyDown(key('z', true))).toBe(true);
    expect(shapes()).toEqual([RECT_F1]);
    await flush();
    expect(routes.rows).toHaveLength(1);
    expect(routes.rows[0]).toMatchObject({ floorId: F1, shape: shapeForSave(RECT_F1) });
    expect(store.getState().objects).toBe(before);
    // Nothing left to take back: the key goes on to the model's Undo.
    expect(controller.keyDown(key('z', true))).toBe(false);
  });

  it('AC-EZD-2037-2 Undo after a stroke removes its row', async () => {
    const { routes, controller, stroke, shapes } = setup([]);
    await flush();
    controller.selectTool('sketch');
    stroke(STROKE);
    await flush();
    expect(routes.rows).toHaveLength(1);
    expect(controller.keyDown(key('z', true))).toBe(true);
    expect(shapes()).toEqual([]);
    await flush();
    expect(routes.rows).toEqual([]);
  });

  it('AC-EZD-2037-2 with Sketch on, the edit controller leaves Delete and Undo to it and the model is not undone', async () => {
    const { controller, tap, shapes, store, floors } = setup([ROW_F1]);
    await flush();
    const edit = createEditController({
      store,
      selection: {
        getUi: () => ({ ids: [] }) as never,
        subscribe: () => () => {},
        select: () => {},
        clear: () => {},
        selectTool: () => {},
      },
      drawing: controller,
      handle: {
        getCursor: () => null,
        screenToModel: (p: Point) => p,
        getViewCenter: () => pt(0, 0),
      },
      canEdit: true,
      newStatus: () => 'existing',
      floors,
    });
    const before = store.getState().objects;
    controller.selectTool('sketch');
    tap(pt(24, 0.5));
    expect(edit.keyDown(key('Delete'))).toBe(true);
    expect(shapes()).toEqual([]);
    await flush();
    expect(edit.keyDown(key('z', true))).toBe(true);
    expect(shapes()).toEqual([RECT_F1]);
    expect(store.getState().objects).toBe(before);
    edit.dispose();
  });

  it('AC-EZD-2037-3 a viewer (no editing) still sees the saved strokes and cannot turn Sketch on', async () => {
    const { controller, shapes } = setup([ROW_F1], false);
    await flush();
    expect(shapes()).toEqual([RECT_F1]);
    controller.selectTool('sketch');
    expect(controller.getUi().tool).toBeNull();
  });

  it('EZD-2037 a long raw stroke is saved thinned to SKETCH_MAX_POINTS points, first and last kept, at 1/100 inch', () => {
    const points = Array.from({ length: 1000 }, (_, i) => pt(i * 0.123456, -i * 0.654321));
    const saved = shapeForSave({ kind: 'raw', points });
    if (saved.kind !== 'raw') throw new Error('raw expected');
    expect(saved.points).toHaveLength(SKETCH_MAX_POINTS);
    expect(saved.points[0]).toEqual(pt(0, -0));
    expect(saved.points[SKETCH_MAX_POINTS - 1]).toEqual(pt(123.33, -653.67));
  });
});
