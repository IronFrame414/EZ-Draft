// EZD-3070 (AC-EZD-3070-1 to -3; 2.5D build spec "Input and editing > Editing": "Undo and redo cover every model
// change, including drags as one step"; behavior test 11 "Undo after a drag restores the item's position in one
// step"). A real model store and drawing controller; a Select drag handed over by the selection controller (startDrag)
// runs press, several pointer moves and release, then one Undo and one Redo. Snapping is off so the pointer is where
// the test puts it. Expected values worked by hand from the ACs: ROOM's walls have their inside faces on y = 0 (S,
// uid(1), inside length 0 to 144) and x = 144 (E, uid(2), 0 to 120). The pointer moved 30" along and 20" away from
// the wall moves a hosted item 30" along: the door on E from 60 to 90, the B24 on S from offset 24 to 54, the
// receptacle on S from 50 to 80 (its 16" height kept). The island cabinet at (60, 60) and the ceiling light at
// (50, 50) move freely by the delta (30, 20). Past the end, the door's edge stops at E's inside end (centre 102).
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_SNAP_SETTINGS,
  parseStoredObject,
  type Point,
} from '@ezdraft/geometry';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent } from '../plan/input';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createDrawingController, type DrawingHandle } from './drawing-controller';
import { DOOR, F1, idSeq, uid, WHEN, WHO } from './test-utils/fixtures';

const PPI = 8 / 3;
const pt = (x: number, y: number): Point => ({ x, y });

const handle: DrawingHandle = {
  getCursor: () => null,
  getPixelsPerInch: () => PPI,
  modelToScreen: (p) => ({ x: p.x * PPI, y: -p.y * PPI }),
  onCameraChange: () => () => {},
  setPointerReceiver: () => {},
  setHoverMode: () => {},
  getHoveredWallId: () => null,
  wallAt: () => null,
};

const ev = (kind: PlanPointerEvent['kind'], at: Point): PlanPointerEvent => ({
  kind,
  model: at,
  screen: { x: at.x * PPI, y: -at.y * PPI },
  pointerType: 'mouse',
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
});

const NO_SNAP = {
  ...DEFAULT_SNAP_SETTINGS,
  endpoints: false,
  midpoints: false,
  faces: false,
  angles: false,
  increment: false,
};

const B24 = uid(60);
const REC = uid(61);
const ISL = uid(62);
const LIGHT = uid(63);
const RUN = uid(64);

const value = (type: string, data: Record<string, unknown>): ObjectValue => {
  const v: ObjectValue = { type, schemaVersion: CURRENT_SCHEMA_VERSION, data };
  return v;
};

const boxData = (geometry: Record<string, unknown>) => ({
  geometry,
  status: 'new',
  level: F1,
  attributes: {
    code: 'B24',
    boxType: 'base',
    width: 24,
    depth: 24,
    height: 34.5,
    faceLayout: 'door_1',
    hingeSide: 'left',
    finishedEnds: 'none',
    catalogItemId: null,
    finish: null,
    group: 'base',
    counter: true,
  },
});

function model(): Map<string, ObjectValue> {
  const m = new Map(DOOR);
  m.set(B24, value('cabinet_box', boxData({ host: { kind: 'wall', wallId: uid(1), side: 'left' }, offset: 24 })));
  m.set(
    ISL,
    value(
      'cabinet_box',
      boxData({ host: { kind: 'run', runId: RUN }, offset: 0, position: pt(60, 60), rotation: 0 }),
    ),
  );
  m.set(
    REC,
    value('device', {
      geometry: { host: { kind: 'wall', wallId: uid(1), side: 'left', offset: 50, height: 16 } },
      status: 'new',
      level: F1,
      attributes: { kind: 'receptacle_duplex' },
    }),
  );
  m.set(
    LIGHT,
    value('device', {
      geometry: { point: pt(50, 50), host: { kind: 'ceiling' } },
      status: 'new',
      level: F1,
      attributes: { kind: 'recessed_light' },
    }),
  );
  for (const [id, v] of m) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (!r.ok) throw new Error(`fixture ${v.type} ${id} does not parse: ${r.issue.issue}`);
  }
  return m;
}

function setup() {
  const store = createModelStore({ objects: model() });
  const controller = createDrawingController({
    handle,
    store,
    viewer: { appUserId: WHO, canEdit: true },
    onMessage: () => {},
    newId: idSeq(100),
    now: () => WHEN,
    snapSettings: () => NO_SNAP,
  });
  const geometry = (id: string) =>
    (store.getState().objects.get(id)!.data as { geometry: Record<string, unknown> }).geometry;
  // Press on the item, several moves toward the end point, release: one drag.
  const drag = (id: string, from: Point, delta: Point) => {
    controller.startDrag([id], from);
    for (const f of [0.25, 0.5, 0.75, 1]) {
      controller.dragPointer(ev('move', pt(from.x + delta.x * f, from.y + delta.y * f)));
    }
    controller.dragPointer(ev('up', pt(from.x + delta.x, from.y + delta.y)));
  };
  return { store, controller, geometry, drag };
}

const near = (got: unknown, want: Point) => {
  const p = got as Point;
  expect(p.x).toBeCloseTo(want.x, 9);
  expect(p.y).toBeCloseTo(want.y, 9);
};

describe('EZD-3070 a Plan drag along the host is one undo step', () => {
  it('AC-EZD-3070-1, AC-EZD-3070-2 a door on its wall: 30" along and 20" away moves it 30" along; undo and redo each take one step', () => {
    const a = setup();
    // E runs +y; 20" away from it is toward -x (into the room).
    a.drag(uid(50), pt(144, 60), pt(-20, 30));
    near(a.geometry(uid(50)).center, pt(144, 90));
    expect(a.geometry(uid(50)).hostWallId).toBe(uid(2));
    expect(a.geometry(uid(50)).offset).toBeCloseTo(90, 9);
    expect(a.store.getState().past).toHaveLength(1);
    a.store.undo();
    near(a.geometry(uid(50)).center, pt(144, 60));
    expect(a.geometry(uid(50)).offset).toBeCloseTo(60, 9);
    expect(a.store.getState().past).toHaveLength(0);
    a.store.redo();
    near(a.geometry(uid(50)).center, pt(144, 90));
    expect(a.geometry(uid(50)).offset).toBeCloseTo(90, 9);
  });

  it('AC-EZD-3070-3 a door dragged past the wall end stops with its edge at the inside end', () => {
    const a = setup();
    a.drag(uid(50), pt(144, 60), pt(-20, 200));
    near(a.geometry(uid(50)).center, pt(144, 120 - 18));
    expect(a.geometry(uid(50)).hostWallId).toBe(uid(2));
    expect(a.geometry(uid(50)).offset).toBeCloseTo(102, 9);
  });

  it('AC-EZD-3070-1, AC-EZD-3070-2 a wall cabinet: its offset changes by 30"; one undo restores 24, one redo returns 54', () => {
    const a = setup();
    a.drag(B24, pt(36, 12), pt(30, 20));
    expect(a.geometry(B24)).toEqual({ host: { kind: 'wall', wallId: uid(1), side: 'left' }, offset: 54 });
    expect(a.store.getState().past).toHaveLength(1);
    a.store.undo();
    expect(a.geometry(B24).offset).toBe(24);
    a.store.redo();
    expect(a.geometry(B24).offset).toBe(54);
  });

  it('AC-EZD-3070-1, AC-EZD-3070-2, AC-EZD-3070-3 a wall receptacle: its offset changes by 30" and its height stays 16"; one undo, one redo', () => {
    const a = setup();
    a.drag(REC, pt(50, 0), pt(30, 20));
    expect(a.geometry(REC)).toEqual({
      host: { kind: 'wall', wallId: uid(1), side: 'left', offset: 80, height: 16 },
    });
    expect(a.store.getState().past).toHaveLength(1);
    a.store.undo();
    expect(a.geometry(REC)).toEqual({
      host: { kind: 'wall', wallId: uid(1), side: 'left', offset: 50, height: 16 },
    });
    a.store.redo();
    expect((a.geometry(REC).host as { offset: number }).offset).toBe(80);
  });

  it('AC-EZD-3070-3 a wall receptacle dragged past the end stops at the inside end, its height unchanged', () => {
    const a = setup();
    a.drag(REC, pt(50, 0), pt(200, 20));
    expect(a.geometry(REC)).toEqual({
      host: { kind: 'wall', wallId: uid(1), side: 'left', offset: 144, height: 16 },
    });
  });

  it('AC-EZD-3070-2 an island cabinet moves freely; one undo restores its position, one redo returns the drop', () => {
    const a = setup();
    a.drag(ISL, pt(60, 60), pt(30, 20));
    near(a.geometry(ISL).position, pt(90, 80));
    expect(a.store.getState().past).toHaveLength(1);
    a.store.undo();
    near(a.geometry(ISL).position, pt(60, 60));
    a.store.redo();
    near(a.geometry(ISL).position, pt(90, 80));
  });

  it('AC-EZD-3070-2 a ceiling light moves freely; one undo restores its point, one redo returns the drop', () => {
    const a = setup();
    a.drag(LIGHT, pt(50, 50), pt(30, 20));
    near(a.geometry(LIGHT).point, pt(80, 70));
    expect(a.store.getState().past).toHaveLength(1);
    a.store.undo();
    near(a.geometry(LIGHT).point, pt(50, 50));
    a.store.redo();
    near(a.geometry(LIGHT).point, pt(80, 70));
  });
});
