// EZD-645 (AC-EZD-645-1, -3; phase-57 EZD-645 "Stair: click the bottom nosing, click the direction of travel, placed
// with the View's status (EZD-214)"; "Select, move, rotate, delete and undo as a fixture"; starting values and Mirror:
// vault/build/assumptions/EZD-645.md). Real model store and drawing controller; the canvas handle is a local fake (as
// pool-tool.test.ts). Expected values worked by hand:
// - a click at (24, 12) then one at (24, 200) places a stair whose bottom nosing middle is (24, 12), going up +y
//   (axis (0, 1)), with 14 risers at 7 3/4" and 10" treads: 13 nosing lines at y 12, 22, ... 132 and one UP;
// - a click at (0, 0) then (30, 40) gives the axis (30, 40) / 50 = (0.6, 0.8);
// - moved 24" east by a drag the bottom nosing is (48, 12); one undo puts it back;
// - Mirror on the stair alone flips about its own box's middle: its outline runs x 6 to 42 (24 ± 18), so the middle
//   is x 24 and the nosing stays at (24, 12); going up +y it still goes up +y. Going up +x from (0, 0) (outline x 0 to
//   130) the middle is x 65: the nosing goes to (130, 0) and the stair then goes up -x.
import { describe, expect, it } from 'vitest';
import {
  buildDrawingList,
  DEFAULT_SNAP_SETTINGS,
  parseStoredObject,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { mirrorChanges, statusChanges } from '../edit/arrange-changes';
import { deleteChanges } from '../edit/edit-changes';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import {
  createDrawingController,
  type DrawingHandle,
  type ToolKeyEvent,
} from './drawing-controller';
import { placeFixture, stairChoice } from './fixture-tool';
import { fixturesModule } from './fixtures-module';
import {
  initialStairState,
  placeStair,
  reduceStair,
  STAIR_DEFAULTS,
  STAIR_MIN_DIRECTION_IN,
} from './stair-tool';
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

const stairs = (objects: ReadonlyMap<string, ObjectValue>) =>
  [...objects.entries()].filter(([, v]) => v.type === 'stair');

describe('EZD-645 stair gesture', () => {
  it('the first click sets the bottom nosing, the next the direction; a second click on the nosing gives none', () => {
    let s = initialStairState();
    let step = reduceStair(s, { type: 'click', at: pt(10, 10) });
    expect(step).toEqual({ state: { from: pt(10, 10), at: pt(10, 10) }, place: null });
    s = step.state;
    step = reduceStair(s, { type: 'move', at: pt(10, 50) });
    expect(step.state).toEqual({ from: pt(10, 10), at: pt(10, 50) });
    step = reduceStair(step.state, { type: 'click', at: pt(10, 10 + STAIR_MIN_DIRECTION_IN / 2) });
    expect(step.place).toBeNull();
    expect(step.state.from).toEqual(pt(10, 10));
    step = reduceStair(step.state, { type: 'click', at: pt(10, 90) });
    expect(step).toEqual({ state: initialStairState(), place: [pt(10, 10), pt(10, 90)] });
    expect(reduceStair({ from: pt(1, 1), at: null }, { type: 'cancel' }).state).toEqual(
      initialStairState(),
    );
  });

  it('the direction is the unit vector toward the second click; no direction places nothing', () => {
    const change = placeStair(pt(0, 0), pt(30, 40), {
      level: F1,
      newId: () => uid(1),
      status: 'new',
    });
    expect(change?.value?.data).toEqual({
      geometry: { point: pt(0, 0), axis: pt(0.6, 0.8) },
      status: 'new',
      level: F1,
      attributes: STAIR_DEFAULTS,
    });
    expect(placeStair(pt(0, 0), pt(0.5, 0), { level: F1, newId: () => uid(1), status: 'new' })).toBeNull();
  });

  it('a click alone never places a stair through placeFixture', () => {
    expect(
      placeFixture(stairChoice(), pt(0, 0), { level: F1, objects: [], newId: () => uid(1) }),
    ).toBeNull();
  });
});

describe('EZD-645 Stair tool', () => {
  it('AC-1 two clicks place a straight stair, 14 risers at 7 3/4 in., 10 in. treads: 13 nosing lines and one UP', async () => {
    const { controller, click, parsed, store, msgs } = setup();
    expect(controller.keyDown(key('f'))).toBe(true);
    await loaded();
    controller.setFixtureChoice(stairChoice());
    click(24, 12);
    expect(stairs(store.getState().objects)).toEqual([]);
    click(24, 200);
    expect(msgs).toEqual([]);
    const stair = parsed(uid(100));
    expect(stair).toEqual({
      id: uid(100),
      type: 'stair',
      data: {
        geometry: { point: pt(24, 12), axis: pt(0, 1) },
        status: 'existing',
        level: F1,
        attributes: {
          shape: 'straight',
          width: 36,
          riserCount: 14,
          riserHeight: 7.75,
          treadDepth: 10,
          solidRisers: true,
          handrails: 'one_side',
          headroom: 80,
          topLanding: 36,
          bottomLanding: 36,
          location: 'interior',
          nosingProjection: null,
          handrailHeight: null,
          handrailProfile: null,
          underStairEnclosed: null,
          existingHandrailSound: null,
        },
      },
    });
    // The stored value reads back the same (what a reload reads; the e2e reloads the page).
    const stored = store.getState().objects.get(uid(100))!;
    expect(JSON.parse(JSON.stringify(stored.data))).toEqual(stair!.data);

    const models = [...store.getState().objects.keys()]
      .map(parsed)
      .filter((o): o is ModelObject => o !== null);
    const list = buildDrawingList(
      { objects: models },
      { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 },
    );
    const mine = list.items.filter((i) => i.objectId === uid(100));
    expect(mine.every((i) => i.layer === 'existing')).toBe(true);
    const nosings = mine.flatMap((i) =>
      i.kind === 'line' && i.from.y === i.to.y && i.from.x === 6 && i.to.x === 42 && i.from.y < 142
        ? [i.from.y]
        : [],
    );
    expect(nosings).toEqual([12, 22, 32, 42, 52, 62, 72, 82, 92, 102, 112, 122, 132]);
    expect(mine.flatMap((i) => (i.kind === 'text' ? [i.text] : []))).toEqual(['UP']);
  });

  it('a touch places on the lift; between the clicks the frame shows the line and the outline; Esc drops it', async () => {
    const { controller, send, store } = setup();
    controller.selectTool('fixtures');
    await loaded();
    controller.setFixtureChoice(stairChoice());
    send(ev('down', 0, 0, 'touch'));
    expect(controller.getFrame()).toMatchObject({ from: null });
    send(ev('up', 0, 0, 'touch'));
    send(ev('move', 0, 40));
    const frame = controller.getFrame();
    expect(frame).toMatchObject({
      rect: false,
      from: pt(0, 0),
      to: pt(0, 40),
      preview: [{ kind: 'quad', points: [pt(-18, 0), pt(18, 0), pt(18, 130), pt(-18, 130)] }],
    });
    controller.keyDown(key('Escape'));
    expect(controller.getUi().tool).toBe('fixtures');
    expect(controller.getFrame()).toMatchObject({ from: null });
    expect(stairs(store.getState().objects)).toEqual([]);
    send(ev('down', 0, 0, 'touch'));
    send(ev('up', 0, 0, 'touch'));
    send(ev('down', 100, 0, 'touch'));
    send(ev('up', 100, 0, 'touch'));
    expect(stairs(store.getState().objects)).toHaveLength(1);
  });

  it('AC-3 the stair moves by a drag as one undo step, takes Set status, and deletes like a fixture', async () => {
    const { controller, click, parsed, store } = setup();
    controller.selectTool('fixtures');
    await loaded();
    controller.setFixtureChoice(stairChoice());
    click(24, 12);
    click(24, 200);
    const before = parsed(uid(100))!;
    controller.selectTool(null);
    controller.startDrag([uid(100)], pt(24, 60));
    controller.dragPointer(ev('move', 36, 60));
    controller.dragPointer(ev('up', 48, 60));
    const moved = parsed(uid(100))!;
    expect(moved.data).toMatchObject({
      geometry: { point: pt(48, 12), axis: pt(0, 1) },
      attributes: (before.data as { attributes: unknown }).attributes,
    });
    store.undo();
    expect(parsed(uid(100))).toEqual(before);
    store.redo();

    const { numberHighs } = store.getState();
    const ctx = {
      objects: store.getState().objects,
      level: F1,
      ids: [uid(100)],
      newId: idSeq(300),
      highs: numberHighs,
    };
    const status = statusChanges(ctx, 'demo');
    expect(status.ok && status.changes).toHaveLength(1);
    if (status.ok) store.applyEdit(status.changes);
    expect(parsed(uid(100))?.data).toMatchObject({ status: 'demo' });
    store.undo();

    store.applyEdit(deleteChanges(store.getState().objects, F1, [uid(100)], idSeq(200)));
    expect(stairs(store.getState().objects)).toEqual([]);
    store.undo();
    expect(parsed(uid(100))).toEqual(moved);
  });

  it('AC-3 Mirror turns a stair to its mirror image, as one undo step', async () => {
    const { controller, click, parsed, store } = setup();
    controller.selectTool('fixtures');
    await loaded();
    controller.setFixtureChoice(stairChoice());
    click(0, 0);
    click(100, 0);
    const before = parsed(uid(100))!;
    expect(before.data).toMatchObject({ geometry: { point: pt(0, 0), axis: pt(1, 0) } });
    const r = mirrorChanges({
      objects: store.getState().objects,
      level: F1,
      ids: [uid(100)],
      newId: idSeq(300),
      highs: store.getState().numberHighs,
    });
    expect(r.ok && r.changes).toHaveLength(1);
    if (r.ok) store.applyEdit(r.changes);
    expect(parsed(uid(100))?.data).toMatchObject({
      geometry: { point: pt(130, 0), axis: pt(-1, 0) },
    });
    store.undo();
    expect(parsed(uid(100))).toEqual(before);
  });
});
