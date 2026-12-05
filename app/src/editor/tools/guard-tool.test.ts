// EZD-647 (AC-EZD-647-1 "A guard drawn with three clicks and a double-click is one guard object with three points; it
// draws as a line with ticks in the drawing list and survives reload"; phase-57 EZD-647 "Guard (click points along an
// open edge, double-click to end; snaps to stair sides and loft edges)"; starting values: R3-113 36 in., vault/build/
// assumptions/EZD-647.md). Real model store and drawing controller; the canvas handle is a local fake (as
// stair-tool.test.ts). Worked by hand: clicks at (0, 0), (48, 0), (48, 30), then a double-click on (48, 30) (a browser
// sends down, up, click, down, up, click, dblclick) give one guard through those three points. Length 48 + 30 = 78",
// so ticks at 12, 24, 36, 48 (the corner, the first segment's end) and 60, 72 (second segment): 2 lines and 6 ticks.
import { describe, expect, it } from 'vitest';
import {
  buildDrawingList,
  DEFAULT_SNAP_SETTINGS,
  parseStoredObject,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { statusChanges } from '../edit/arrange-changes';
import { deleteChanges } from '../edit/edit-changes';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import {
  createDrawingController,
  type DrawingHandle,
  type ToolKeyEvent,
} from './drawing-controller';
import { placeFixture, stairsRailsChoice } from './fixture-tool';
import { fixturesModule } from './fixtures-module';
import {
  GUARD_DEFAULTS,
  guardSnap,
  guardSnapTargets,
  initialGuardState,
  placeGuard,
  reduceGuard,
} from './guard-tool';
import { baseObjects, F1, idSeq, uid, WHO } from './test-utils/fixtures';

const PPI = 8 / 3;
const pt = (x: number, y: number): Point => ({ x, y });
const toScreen = (p: Point): Point => ({ x: p.x * PPI, y: -p.y * PPI });
const NO_SNAP = () => ({ ...DEFAULT_SNAP_SETTINGS, enabled: false });

function ev(kind: PlanPointerEvent['kind'], x: number, y: number, pointerType = 'mouse') {
  return {
    kind,
    model: pt(x, y),
    screen: toScreen(pt(x, y)),
    pointerType,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
  } as PlanPointerEvent;
}

const key = (k: string): ToolKeyEvent => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  defaultPrevented: false,
  target: null,
});

function setup(objects: Map<string, ObjectValue> = baseObjects()) {
  const store = createModelStore({ objects });
  let receiver: PlanPointerReceiver | null = null;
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
  const msgs: string[] = [];
  const controller = createDrawingController({
    handle,
    store,
    viewer: { appUserId: WHO, canEdit: true },
    onMessage: (k) => void msgs.push(k),
    newId: idSeq(100),
    snapSettings: NO_SNAP,
  });
  const send = (e: PlanPointerEvent) => {
    if (receiver === null) throw new Error('no pointer receiver set');
    receiver(e);
  };
  const click = (x: number, y: number) => {
    send(ev('down', x, y));
    send(ev('up', x, y));
  };
  const parsed = (id: string): ModelObject | null => {
    const v = store.getState().objects.get(id);
    if (v === undefined) return null;
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    return r.ok ? r.object : null;
  };
  return { store, controller, send, click, msgs, parsed };
}

const loaded = async () => {
  await fixturesModule.load();
  await new Promise((r) => setTimeout(r, 0));
};

const ofType = (objects: ReadonlyMap<string, ObjectValue>, type: string) =>
  [...objects.entries()].filter(([, v]) => v.type === type);

function drawingOf(
  store: ReturnType<typeof setup>['store'],
  parsed: ReturnType<typeof setup>['parsed'],
  id: string,
) {
  const models = [...store.getState().objects.keys()]
    .map(parsed)
    .filter((o): o is ModelObject => o !== null);
  const list = buildDrawingList(
    { objects: models },
    { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 },
  );
  return list.items.filter((i) => i.objectId === id);
}

describe('EZD-647 guard gesture', () => {
  it('each press adds a point, a press on the last point adds none, a double-click places two or more', () => {
    let s = initialGuardState();
    for (const at of [pt(0, 0), pt(10, 0), pt(10, 0), pt(10, 5)])
      s = reduceGuard(s, { type: 'press', at }).state;
    expect(s.points).toEqual([pt(0, 0), pt(10, 0), pt(10, 5)]);
    const step = reduceGuard(s, { type: 'double' });
    expect(step.place).toEqual([pt(0, 0), pt(10, 0), pt(10, 5)]);
    expect(step.state.points).toEqual([]);
    const one = reduceGuard(
      reduceGuard(initialGuardState(), { type: 'press', at: pt(1, 1) }).state,
      {
        type: 'enter',
      },
    );
    expect(one.place).toBeNull();
    expect(one.state.points).toEqual([]);
    expect(reduceGuard(s, { type: 'cancel' }).state).toEqual(initialGuardState());
  });

  it('places a guard 36 in. high with balusters and its Code values not set; never through placeFixture', () => {
    const change = placeGuard([pt(0, 0), pt(10, 0)], {
      level: F1,
      newId: () => uid(1),
      status: 'new',
    });
    expect(change?.value?.data).toEqual({
      geometry: { points: [pt(0, 0), pt(10, 0)] },
      status: 'new',
      level: F1,
      attributes: {
        height: 36,
        infill: 'balusters',
        largestOpening: null,
        dropHeight: null,
        existingSound: null,
      },
    });
    expect(GUARD_DEFAULTS.height).toBe(36);
    expect(placeGuard([pt(0, 0)], { level: F1, newId: () => uid(1), status: 'new' })).toBeNull();
    expect(
      placeFixture(stairsRailsChoice('guard'), pt(0, 0), {
        level: F1,
        objects: [],
        newId: () => uid(1),
      }),
    ).toBeNull();
  });

  it('snaps to a stair side or a loft edge within the capture, a corner first', () => {
    const stair = {
      id: uid(7),
      type: 'stair',
      data: {
        geometry: { point: pt(0, 0), axis: pt(0, 1) },
        status: 'new',
        level: F1,
        attributes: { width: 36, riserCount: 14, treadDepth: 10 },
      },
    } as unknown as ModelObject;
    const loft = {
      id: uid(8),
      type: 'loft',
      data: {
        geometry: { boundary: [pt(100, 0), pt(200, 0), pt(200, 50), pt(100, 50)] },
        level: F1,
      },
    } as unknown as ModelObject;
    const t = guardSnapTargets([stair, loft], F1);
    // The stair's sides run x = -18 and x = 18 from y 0 to 130; its outline corners are (±18, 0) and (±18, 130).
    expect(guardSnap(t, pt(20, 60), 3)).toEqual(pt(18, 60));
    expect(guardSnap(t, pt(-19, 129), 3)).toEqual(pt(-18, 130));
    expect(guardSnap(t, pt(150, 52), 3)).toEqual(pt(150, 50));
    expect(guardSnap(t, pt(60, 60), 3)).toBeNull();
    expect(guardSnapTargets([stair, loft], uid(99))).toEqual({ corners: [], edges: [] });
  });
});

describe('EZD-647 Guard tool', () => {
  it('AC-1 three clicks and a double-click make one guard with three points, drawn as a line with ticks', async () => {
    const { controller, click, send, parsed, store, msgs } = setup();
    expect(controller.keyDown(key('f'))).toBe(true);
    await loaded();
    controller.setFixtureChoice(stairsRailsChoice('guard'));
    click(0, 0);
    click(48, 0);
    click(48, 30);
    expect(ofType(store.getState().objects, 'guard')).toEqual([]);
    send(ev('click', 48, 30));
    send(ev('down', 48, 30));
    send(ev('up', 48, 30));
    send(ev('click', 48, 30));
    send(ev('dblclick', 48, 30));
    expect(msgs).toEqual([]);
    expect(ofType(store.getState().objects, 'guard')).toHaveLength(1);
    const guard = parsed(uid(100));
    expect(guard).toEqual({
      id: uid(100),
      type: 'guard',
      data: {
        geometry: { points: [pt(0, 0), pt(48, 0), pt(48, 30)] },
        status: 'existing',
        level: F1,
        attributes: {
          height: 36,
          infill: 'balusters',
          largestOpening: null,
          dropHeight: null,
          existingSound: null,
        },
      },
    });
    // The stored value reads back the same (what a reload reads; the e2e reloads the page).
    const stored = store.getState().objects.get(uid(100))!;
    expect(JSON.parse(JSON.stringify(stored.data))).toEqual(guard!.data);
    const mine = drawingOf(store, parsed, uid(100));
    expect(mine).toHaveLength(8);
    expect(mine.every((i) => i.kind === 'line' && i.layer === 'existing')).toBe(true);
  });

  it('Enter places the guard; between clicks the frame shows the segment to the pointer; Esc drops it', async () => {
    const { controller, click, send, store } = setup();
    controller.selectTool('fixtures');
    await loaded();
    controller.setFixtureChoice(stairsRailsChoice('guard'));
    click(0, 0);
    send(ev('move', 0, 40));
    expect(controller.getFrame()).toMatchObject({
      from: pt(0, 0),
      to: pt(0, 40),
      preview: [{ kind: 'ring', points: [pt(0, 0), pt(0, 40)] }],
    });
    controller.keyDown(key('Escape'));
    expect(controller.getUi().tool).toBe('fixtures');
    expect(controller.getFrame()).toMatchObject({ from: null });
    click(0, 0);
    click(60, 0);
    controller.keyDown(key('Enter'));
    expect(ofType(store.getState().objects, 'guard')).toHaveLength(1);
  });

  it('a guard moves by a drag as one undo step, takes Set status, and deletes like a fixture', async () => {
    const { controller, click, send, parsed, store } = setup();
    controller.selectTool('fixtures');
    await loaded();
    controller.setFixtureChoice(stairsRailsChoice('guard'));
    click(0, 0);
    click(48, 0);
    send(ev('dblclick', 48, 0));
    const before = parsed(uid(100))!;
    controller.selectTool(null);
    controller.startDrag([uid(100)], pt(24, 0));
    controller.dragPointer(ev('move', 30, 0));
    controller.dragPointer(ev('up', 48, 0));
    expect(parsed(uid(100))?.data).toMatchObject({ geometry: { points: [pt(24, 0), pt(72, 0)] } });
    store.undo();
    expect(parsed(uid(100))).toEqual(before);
    const ctx = {
      objects: store.getState().objects,
      level: F1,
      ids: [uid(100)],
      newId: idSeq(300),
      highs: store.getState().numberHighs,
    };
    const status = statusChanges(ctx, 'demo');
    expect(status.ok && status.changes).toHaveLength(1);
    store.applyEdit(deleteChanges(store.getState().objects, F1, [uid(100)], idSeq(200)));
    expect(ofType(store.getState().objects, 'guard')).toEqual([]);
    store.undo();
    expect(parsed(uid(100))).toEqual(before);
  });
});
