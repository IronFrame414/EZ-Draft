// EZD-659 (AC-EZD-659-1, -2, -3; phase-57 EZD-659 "Pool and Spa or hot tub, a rectangle by drag (its inside wall),
// stored as a polygon"; gesture, smallest size and Indoor start: vault/build/assumptions/EZD-659.md). Real model store
// and drawing controller; the canvas handle is a local fake (as fixtures-tool.test.ts). Expected values worked by hand:
// - the bath is the room (0,0) to (144,120); a spa dragged from (24,84) to (108,24) has its inside wall
//   (24,24), (108,24), (108,84), (24,84), 84" x 60", its middle (66,54) in the bath, so it starts Indoor;
// - a pool dragged from (200,-100) to (392,-484) is outside every room: (200,-484), (392,-484), (392,-100), (200,-100),
//   Outdoor, on the open floor F1;
// - moved 24" east the spa is (48,24) to (132,84); one undo puts it back;
// - its drawing list holds its 4 inside wall lines, 4 coping lines 6" outside, the water hatch and SPA.
import { describe, expect, it } from 'vitest';
import {
  buildDrawingList,
  DEFAULT_SNAP_SETTINGS,
  parseStoredObject,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { deleteChanges } from '../edit/edit-changes';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import {
  createDrawingController,
  type DrawingHandle,
  type ToolKeyEvent,
} from './drawing-controller';
import { placeFixture, poolChoice } from './fixture-tool';
import { fixturesModule } from './fixtures-module';
import {
  initialPoolState,
  placePool,
  POOL_MIN_IN,
  poolBoundary,
  reducePool,
  type PoolToolState,
} from './pool-tool';
import { baseObjects, F1, idSeq, roomValue, uid, WHO } from './test-utils/fixtures';

const PPI = 8 / 3;
const pt = (x: number, y: number): Point => ({ x, y });
const toScreen = (p: Point): Point => ({ x: p.x * PPI, y: -p.y * PPI });
const NO_SNAP = () => ({ ...DEFAULT_SNAP_SETTINGS, enabled: false });
const BATH = [pt(0, 0), pt(144, 0), pt(144, 120), pt(0, 120)];

function ev(kind: PlanPointerEvent['kind'], x: number, y: number) {
  return {
    kind,
    model: pt(x, y),
    screen: toScreen(pt(x, y)),
    pointerType: 'mouse',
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

function withBath(): Map<string, ObjectValue> {
  const objects = baseObjects();
  objects.set(uid(50), roomValue(BATH, 'Bath', null));
  return objects;
}

function setup(objects: Map<string, ObjectValue> = withBath()) {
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
  const drag = (a: Point, b: Point) => {
    send(ev('down', a.x, a.y));
    send(ev('move', (a.x + b.x) / 2, (a.y + b.y) / 2));
    send(ev('move', b.x, b.y));
    send(ev('up', b.x, b.y));
  };
  return { store, controller, send, drag, msgs, parsed };
}

const loaded = async () => {
  await fixturesModule.load();
  await new Promise((r) => setTimeout(r, 0));
};

const pools = (objects: ReadonlyMap<string, ObjectValue>) =>
  [...objects.entries()].filter(([, v]) => v.type === 'pool');

describe('EZD-659 pool and spa gesture', () => {
  const start = (): PoolToolState => initialPoolState();

  it('a press, a drag and the lift give the two corners', () => {
    let s = reducePool(start(), {
      type: 'down',
      at: pt(24, 84),
      screen: toScreen(pt(24, 84)),
    }).state;
    s = reducePool(s, { type: 'move', at: pt(60, 50) }).state;
    const step = reducePool(s, { type: 'up', at: pt(108, 24), screen: toScreen(pt(108, 24)) });
    expect(step.place).toEqual([pt(24, 84), pt(108, 24)]);
    expect(step.state).toEqual(initialPoolState());
  });

  it('a click sets the first corner and the next click the other; Esc drops a started one, then ends the tool', () => {
    let s = reducePool(start(), { type: 'down', at: pt(0, 0), screen: pt(0, 0) }).state;
    const lift = reducePool(s, { type: 'up', at: pt(1, 0), screen: pt(1, 0) });
    expect(lift.place).toBeNull();
    s = lift.state;
    expect(s.corner?.at).toEqual(pt(0, 0));
    s = reducePool(s, { type: 'down', at: pt(84, 60), screen: toScreen(pt(84, 60)) }).state;
    expect(
      reducePool(s, { type: 'up', at: pt(84, 60), screen: toScreen(pt(84, 60)) }).place,
    ).toEqual([pt(0, 0), pt(84, 60)]);
    const dropped = reducePool(s, { type: 'escape' });
    expect(dropped).toEqual({ state: initialPoolState(), place: null, exit: false });
    expect(reducePool(initialPoolState(), { type: 'escape' }).exit).toBe(true);
  });

  it(`a side under ${POOL_MIN_IN}" places nothing`, () => {
    expect(poolBoundary(pt(0, 0), pt(84, 11.9))).toBeNull();
    expect(poolBoundary(pt(0, 0), pt(12, 12))).toEqual([
      pt(0, 0),
      pt(12, 0),
      pt(12, 12),
      pt(0, 12),
    ]);
    expect(
      placePool('spa', pt(0, 0), pt(6, 60), {
        level: F1,
        objects: [],
        newId: () => uid(1),
        status: 'new',
      }),
    ).toBeNull();
  });

  it('a click alone never places a pool through placeFixture', () => {
    expect(
      placeFixture(poolChoice('pool'), pt(0, 0), { level: F1, objects: [], newId: () => uid(1) }),
    ).toBeNull();
  });
});

describe('EZD-659 Pool and spa tool', () => {
  it('AC-1 a spa dragged in a room is stored as its polygon, Indoor, and draws its double outline and SPA', async () => {
    const { controller, drag, parsed, store, msgs } = setup();
    expect(controller.keyDown(key('f'))).toBe(true);
    await loaded();
    controller.setFixtureChoice(poolChoice('spa'));
    drag(pt(24, 84), pt(108, 24));
    expect(msgs).toEqual([]);
    const spa = parsed(uid(100));
    expect(spa).toEqual({
      id: uid(100),
      type: 'pool',
      data: {
        geometry: { boundary: [pt(24, 24), pt(108, 24), pt(108, 84), pt(24, 84)] },
        status: 'existing',
        level: F1,
        attributes: {
          kind: 'spa',
          indoor: true,
          selfContained: false,
          integralGfci: null,
          rimHeight: null,
        },
      },
    });
    // The stored value reads back the same (what a reload reads; the e2e reloads the page).
    const stored = store.getState().objects.get(uid(100))!;
    expect(JSON.parse(JSON.stringify(stored.data))).toEqual(spa!.data);

    const models = [...store.getState().objects.keys()]
      .map(parsed)
      .filter((o): o is ModelObject => o !== null);
    const list = buildDrawingList(
      { objects: models },
      { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 },
    );
    const mine = list.items.filter((i) => i.objectId === uid(100));
    expect(mine.map((i) => i.kind)).toEqual([...Array(8).fill('line'), 'hatch', 'text']);
    expect(mine.every((i) => i.layer === 'existing')).toBe(true);
    const lines = mine.flatMap((i) => (i.kind === 'line' ? [i.from] : []));
    expect(lines).toEqual([
      ...[pt(24, 24), pt(108, 24), pt(108, 84), pt(24, 84)],
      ...[pt(18, 18), pt(114, 18), pt(114, 90), pt(18, 90)],
    ]);
    expect(mine.flatMap((i) => (i.kind === 'text' ? [i.text] : []))).toEqual(['SPA']);
  });

  it('AC-EZD-659-2 a pool dragged outside every room is stored on the floor level, Outdoor, and draws POOL', async () => {
    const { controller, drag, parsed } = setup();
    controller.selectTool('fixtures');
    await loaded();
    controller.setFixtureChoice(poolChoice('pool'));
    drag(pt(200, -100), pt(392, -484));
    const pool = parsed(uid(100));
    expect(pool?.type).toBe('pool');
    expect(pool?.data).toMatchObject({
      geometry: { boundary: [pt(200, -484), pt(392, -484), pt(392, -100), pt(200, -100)] },
      level: F1,
      attributes: { kind: 'pool', indoor: false },
    });
    const list = buildDrawingList(
      { objects: [pool!, { id: F1, type: 'floor', data: { name: 'Floor 1', order: 1 } }] },
      { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 },
    );
    expect(
      list.items.flatMap((i) => (i.objectId === uid(100) && i.kind === 'text' ? [i.text] : [])),
    ).toEqual(['POOL']);
  });

  it('AC-3 the spa moves by a drag as one undo step and deletes like a fixture', async () => {
    const { controller, drag, parsed, store } = setup();
    controller.selectTool('fixtures');
    await loaded();
    controller.setFixtureChoice(poolChoice('spa'));
    drag(pt(24, 84), pt(108, 24));
    const before = parsed(uid(100))!;
    controller.selectTool(null);
    controller.startDrag([uid(100)], pt(66, 54));
    controller.dragPointer(ev('move', 78, 54));
    controller.dragPointer(ev('up', 90, 54));
    const moved = parsed(uid(100))!;
    expect(moved.data).toMatchObject({
      geometry: { boundary: [pt(48, 24), pt(132, 24), pt(132, 84), pt(48, 84)] },
      attributes: (before.data as { attributes: unknown }).attributes,
    });
    store.undo();
    expect(parsed(uid(100))).toEqual(before);
    store.redo();

    store.applyEdit(deleteChanges(store.getState().objects, F1, [uid(100)], idSeq(200)));
    expect(pools(store.getState().objects)).toEqual([]);
    store.undo();
    expect(parsed(uid(100))).toEqual(moved);
  });

  it('a too-small drag places nothing; Esc drops a started pool and keeps the tool', async () => {
    const { controller, drag, send, store } = setup();
    controller.selectTool('fixtures');
    await loaded();
    controller.setFixtureChoice(poolChoice('pool'));
    drag(pt(0, 0), pt(60, 6));
    expect(pools(store.getState().objects)).toEqual([]);
    send(ev('down', 0, 0));
    send(ev('move', 40, 40));
    expect(controller.getFrame()).toMatchObject({ rect: true, from: pt(0, 0), to: pt(40, 40) });
    controller.keyDown(key('Escape'));
    expect(controller.getUi().tool).toBe('fixtures');
    expect(controller.getFrame()).toMatchObject({ rect: false, from: null });
    expect(pools(store.getState().objects)).toEqual([]);
  });
});
