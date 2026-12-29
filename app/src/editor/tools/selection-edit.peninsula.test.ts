// EZD-3059 (2.5D build spec "Model data > Island or peninsula run": attachedWallId, peninsulas only; ticket spec_ref:
// an island run dragged with an end within 8" of a wall's inside face snaps flush, square, and stores attachedWallId;
// more than 8" away clears it; "Input and editing > Editing": a drag is one undo step; AC-EZD-3059-1 to -3). A real
// model store and drawing controller; a Select drag handed over by the selection controller (startDrag) with snapping
// off, as host-drag-undo.test.ts. Worked by hand: ROOM's west wall W (uid(4), (0, 120) to (0, 0), thickness outside)
// has its inside face on x = 0. The island run starts at (30, 48) along +x with two 24" x 24" boxes centred (42, 60)
// and (66, 60); its start end face is x = 30. Dragged (-24, 0) that end is 6" from the face: it snaps to x = 0 (start
// (0, 48), boxes (12, 60) and (36, 60)), stays along +x (square to W), and attachedWallId = W. Dragged (-21, 0) it is
// 9" away: dropped at (9, 48), no attached wall. A peninsula at (0, 48) dragged (20, 0) is 20" away: (20, 48), island.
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
import { F1, ROOM, idSeq, uid, WHEN, WHO } from './test-utils/fixtures';

const PPI = 8 / 3;
const pt = (x: number, y: number): Point => ({ x, y });
const W = uid(4);
const RUN = uid(70);
const A = uid(71);
const B = uid(72);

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

const value = (type: string, data: Record<string, unknown>): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data,
});

const boxData = (offset: number, position: Point) => ({
  geometry: { host: { kind: 'run', runId: RUN }, offset, position, rotation: 0 },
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

function model(start: Point, peninsula: boolean): Map<string, ObjectValue> {
  const m = new Map(ROOM);
  m.set(
    RUN,
    value('cabinet_run', {
      geometry: { hostWallId: null, start, axis: pt(1, 0) },
      level: F1,
      attributes: {
        name: 'Island',
        base: [A, B],
        upper: [],
        baseHeight: 34.5,
        ...(peninsula ? { kind: 'peninsula', attachedWallId: W } : { kind: 'island' }),
      },
    }),
  );
  m.set(A, value('cabinet_box', boxData(0, pt(start.x + 12, start.y + 12))));
  m.set(B, value('cabinet_box', boxData(24, pt(start.x + 36, start.y + 12))));
  for (const [id, v] of m) {
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (!r.ok) throw new Error(`fixture ${v.type} ${id} does not parse: ${r.issue.issue}`);
  }
  return m;
}

function setup(start: Point, peninsula = false) {
  const store = createModelStore({ objects: model(start, peninsula) });
  const controller = createDrawingController({
    handle,
    store,
    viewer: { appUserId: WHO, canEdit: true },
    onMessage: () => {},
    newId: idSeq(100),
    now: () => WHEN,
    snapSettings: () => NO_SNAP,
  });
  const data = (id: string) =>
    store.getState().objects.get(id)!.data as {
      geometry: { start: Point; axis: Point; position: Point };
      attributes: Record<string, unknown>;
    };
  const drag = (from: Point, delta: Point) => {
    controller.startDrag([RUN], from);
    for (const f of [0.25, 0.5, 0.75, 1])
      controller.dragPointer(ev('move', pt(from.x + delta.x * f, from.y + delta.y * f)));
    controller.dragPointer(ev('up', pt(from.x + delta.x, from.y + delta.y)));
  };
  return { store, data, drag };
}

const near = (got: Point, want: Point) => {
  expect(got.x).toBeCloseTo(want.x, 9);
  expect(got.y).toBeCloseTo(want.y, 9);
};

describe('EZD-3059 a Plan drag of an island run attaches it to a wall as a peninsula', () => {
  it('AC-EZD-3059-1 dragged to 6" from the west wall: flush, square, attachedWallId W; one undo restores it', () => {
    const a = setup(pt(30, 48));
    a.drag(pt(54, 60), pt(-24, 0));
    near(a.data(RUN).geometry.start, pt(0, 48));
    expect(a.data(RUN).geometry.axis).toEqual({ x: 1, y: 0 });
    expect(a.data(RUN).attributes.kind).toBe('peninsula');
    expect(a.data(RUN).attributes.attachedWallId).toBe(W);
    near(a.data(A).geometry.position, pt(12, 60));
    near(a.data(B).geometry.position, pt(36, 60));
    expect(a.store.getState().past).toHaveLength(1);
    a.store.undo();
    near(a.data(RUN).geometry.start, pt(30, 48));
    expect(a.data(RUN).attributes.attachedWallId).toBeUndefined();
    expect(a.data(RUN).attributes.kind).toBe('island');
    near(a.data(A).geometry.position, pt(42, 60));
    near(a.data(B).geometry.position, pt(66, 60));
    expect(a.store.getState().past).toHaveLength(0);
  });

  it('AC-EZD-3059-2 dragged to 9" from the face: no attached wall, kept where it was dropped', () => {
    const a = setup(pt(30, 48));
    a.drag(pt(54, 60), pt(-21, 0));
    near(a.data(RUN).geometry.start, pt(9, 48));
    expect(a.data(RUN).attributes.attachedWallId).toBeUndefined();
    expect(a.data(RUN).attributes.kind).toBe('island');
    near(a.data(A).geometry.position, pt(21, 60));
  });

  it('AC-EZD-3059-3 a peninsula dragged 20" from its wall clears attachedWallId', () => {
    const a = setup(pt(0, 48), true);
    a.drag(pt(24, 60), pt(20, 0));
    near(a.data(RUN).geometry.start, pt(20, 48));
    expect(a.data(RUN).attributes.attachedWallId).toBeUndefined();
    expect(a.data(RUN).attributes.kind).toBe('island');
    near(a.data(A).geometry.position, pt(32, 60));
  });
});
