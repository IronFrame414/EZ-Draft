// EZD-2044 (Q-0921, Q-0923; AC-EZD-2044-1, -2, -5; vault/build/assumptions/EZD-2044.md). Real model store; the canvas
// handle is a local fake (as blocking-tool.test.ts). Expected values worked by hand: wall uid(1) runs (0,0) to
// (120,0), 4.5" thick centred on its line, so its left face (+y, walking start to end) is y = 2.25 and its right face
// y = -2.25. A shower head or handle is a 6" circle whose back sits on the face, so its centre is 3" off the face
// (y = ±5.25); on the left its axis runs -x so its back (the left of its axis) faces the wall. Wall uid(2) runs
// (0,0) to (0,96); its right face (+x) is x = 2.25. At 8/3 px per inch the 10 px capture is 3.75".
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_SNAP_SETTINGS,
  moveSelection,
  NO_NUMBERS,
  parseStoredObject,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { deleteChanges } from '../edit/edit-changes';
import { wallFixtureHeightEdit, wallFixtureView } from '../edit/wall-fixture-edit';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { createDrawingController, type DrawingHandle } from './drawing-controller';
import { fixtureChoice, placeFixture } from './fixture-tool';
import { fixturesModule } from './fixtures-module';
import { looseOn, moveEditChanges, wallEditChanges } from './model-changes';
import {
  applyChanges,
  baseObjects,
  F1,
  idSeq,
  objs as wallsAndOpenings,
  uid,
  WHO,
  withWalls,
} from './test-utils/fixtures';

const PPI = 8 / 3;
const pt = (x: number, y: number): Point => ({ x, y });
const toScreen = (p: Point): Point => ({ x: p.x * PPI, y: -p.y * PPI });
const W = uid(1);
const W2 = uid(2);
const SH = uid(100);
const V = uid(101);

const WALL = () => withWalls(baseObjects(), 1, [pt(0, 0), pt(120, 0)], false, 'center');
const TWO = () => withWalls(WALL(), 2, [pt(0, 0), pt(0, 96)], false, 'center');
const objs = (o: ReturnType<typeof WALL>): ModelObject[] => [...wallsAndOpenings(o), ...looseOn(o, F1)];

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

function setup() {
  const store = createModelStore({ objects: WALL() });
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
    snapSettings: () => ({ ...DEFAULT_SNAP_SETTINGS, enabled: false }),
  });
  const send = (e: PlanPointerEvent) => {
    if (receiver === null) throw new Error('no pointer receiver set');
    receiver(e);
  };
  return { store, controller, send, msgs };
}

const loaded = async () => {
  await fixturesModule.load();
  await new Promise((r) => setTimeout(r, 0));
};

// A head on wall 1's left at x 30 and a handle on wall 2's right at y 40: one shower, two walls.
function withShower() {
  const o = TWO();
  const head = placeFixture(fixtureChoice('shower_head'), pt(30, 2), {
    level: F1,
    objects: objs(o),
    newId: () => SH,
    captureIn: 3.75,
    status: 'new',
  });
  const handle = placeFixture(fixtureChoice('shower_handle'), pt(2, 40), {
    level: F1,
    objects: objs(o),
    newId: () => V,
    captureIn: 3.75,
    status: 'new',
  });
  if (head === null || handle === null) throw new Error('not placed');
  return applyChanges(o, [head, handle]);
}

const geometryOf = (o: ReturnType<typeof WALL>, id: string) =>
  (o.get(id)?.data as { geometry: unknown } | undefined)?.geometry;

describe('EZD-2044 shower head and shower handle in the Fixtures tool', () => {
  it('AC-EZD-2044-1 each starts 6" across at its mounting height: head 80", handle 48"', () => {
    expect(fixtureChoice('shower_head')).toEqual({
      type: 'fixture',
      kind: 'shower_head',
      width: 6,
      depth: 6,
      facing: 'down',
      height: 80,
    });
    expect(fixtureChoice('shower_handle')).toMatchObject({ kind: 'shower_handle', height: 48 });
    expect(fixtureChoice('toilet')).not.toHaveProperty('height');
  });

  it('AC-EZD-2044-1, AC-EZD-2044-5 a click near a wall stores one fixture on that wall with the View status; open floor places nothing', async () => {
    const { controller, send, store, msgs } = setup();
    controller.selectTool('fixtures');
    await loaded();
    controller.setFixtureChoice(fixtureChoice('shower_head'));
    send(ev('down', 30, 2));
    const v = store.getState().objects.get(SH);
    expect(v?.type).toBe('fixture');
    expect(v?.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(v?.data).toMatchObject({
      geometry: { center: pt(30, 5.25), axis: pt(-1, 0), hostWallId: W },
      // No View given: the controller's default status for new objects.
      status: 'existing',
      level: F1,
      attributes: { kind: 'shower_head', width: 6, depth: 6, height: 80 },
    });
    const before = store.getState().objects.size;
    send(ev('down', 30, 40));
    expect(store.getState().objects.size).toBe(before);
    expect(msgs).toEqual(['office.fixtures.wall_fixture_invalid']);
  });

  it('AC-EZD-2044-1 a placement takes the status it is given (the View)', () => {
    const ctx = { level: F1, objects: objs(WALL()), newId: () => SH, captureIn: 3.75 };
    expect(placeFixture(fixtureChoice('shower_handle'), pt(30, -2), { ...ctx, status: 'demo' })?.value?.data).toMatchObject({
      status: 'demo',
      geometry: { center: pt(30, -5.25), axis: pt(1, 0), hostWallId: W },
      attributes: { height: 48 },
    });
    const handle = fixtureChoice('shower_handle');
    if (handle.type !== 'fixture') throw new Error('not a fixture choice');
    expect(placeFixture({ ...handle, height: null }, pt(30, -2), ctx)).toBeNull();
    expect(placeFixture({ ...handle, height: 0 }, pt(30, -2), ctx)).toBeNull();
  });

  it('AC-EZD-2044-2 head and handle sit on different walls; moving or deleting one leaves the other where it is', () => {
    const o = withShower();
    expect(geometryOf(o, SH)).toEqual({ center: pt(30, 5.25), axis: pt(-1, 0), hostWallId: W });
    // Wall 2 runs +y; its right (+x) face is 2.25, so the handle sits at x 5.25 with its axis +y.
    expect(geometryOf(o, V)).toEqual({ center: pt(5.25, 40), axis: pt(0, 1), hostWallId: W2 });
    const r = moveSelection(objs(o), [SH], pt(20, 0));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const moved = applyChanges(o, moveEditChanges(o, F1, r.changed, idSeq(200), NO_NUMBERS));
    expect(geometryOf(moved, SH)).toEqual({ center: pt(50, 5.25), axis: pt(-1, 0), hostWallId: W });
    expect(geometryOf(moved, V)).toEqual(geometryOf(o, V));
    const gone = applyChanges(o, deleteChanges(o, F1, [SH], idSeq(200)));
    expect(gone.has(SH)).toBe(false);
    expect(geometryOf(gone, V)).toEqual(geometryOf(o, V));
  });

  it('AC-EZD-2044-5 its wall moved alone carries it (one undo step, one change for it)', () => {
    const o = withShower();
    const r = moveSelection(objs(o), [W], pt(0, 24));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const changes = moveEditChanges(o, F1, r.changed, idSeq(200), NO_NUMBERS);
    expect(changes.filter((c) => c.id === SH)).toHaveLength(1);
    const next = applyChanges(o, changes);
    expect(geometryOf(next, SH)).toEqual({ center: pt(30, 29.25), axis: pt(-1, 0), hostWallId: W });
  });

  it('AC-EZD-2044-5 moved together with its wall it is written once, moved by the delta', () => {
    const o = withShower();
    const r = moveSelection(objs(o), [W, SH], pt(0, 24));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const changes = moveEditChanges(o, F1, r.changed, idSeq(200), NO_NUMBERS);
    expect(changes.filter((c) => c.id === SH)).toHaveLength(1);
    expect(geometryOf(applyChanges(o, changes), SH)).toEqual({ center: pt(30, 29.25), axis: pt(-1, 0), hostWallId: W });
  });

  it('AC-EZD-2044-5 a wall edit that shortens its wall keeps it on the wall', () => {
    const o = withShower();
    const wall = objs(o).find((x) => x.id === W);
    if (wall?.type !== 'wall') throw new Error('no wall');
    const shorter = { ...wall, data: { ...wall.data, geometry: { start: pt(0, 0), end: pt(20, 0) } } };
    const next = applyChanges(o, wallEditChanges(o, F1, [shorter], idSeq(300), NO_NUMBERS));
    // 20" long: its centre is kept 3" in from the end.
    expect(geometryOf(next, SH)).toEqual({ center: pt(17, 5.25), axis: pt(-1, 0), hostWallId: W });
  });

  it('AC-EZD-2044-5 deleting its wall leaves it where it stands, flagged Not on a wall, as openings and blocking', () => {
    const o = withShower();
    const gone = applyChanges(o, deleteChanges(o, F1, [W], idSeq(200)));
    expect(geometryOf(gone, SH)).toEqual({ center: pt(30, 5.25), axis: pt(-1, 0), hostWallId: null });
    expect(geometryOf(gone, V)).toEqual(geometryOf(o, V));
    const v = gone.get(SH)!;
    expect(parseStoredObject({ id: SH, type: v.type, schema_version: v.schemaVersion, data: v.data }).ok).toBe(true);
    expect(wallFixtureView(gone, SH)).toMatchObject({ flagged: true });
  });

  it('AC-EZD-2044-1 its mounting height is editable in the inspector', () => {
    const o = withShower();
    expect(wallFixtureView(o, SH)).toEqual({ id: SH, kind: 'shower_head', height: `6' 8"`, flagged: false });
    expect(wallFixtureView(o, V)?.height).toBe(`4' 0"`);
    const r = wallFixtureHeightEdit(o, V, '42');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const next = applyChanges(o, [r.change]);
    expect((next.get(V)?.data as { attributes: { height: number } }).attributes.height).toBe(42);
    expect(wallFixtureHeightEdit(o, V, '0')).toEqual({ ok: false, messageKey: 'office.length.refused' });
    expect(wallFixtureView(o, W)).toBeNull();
  });
});
