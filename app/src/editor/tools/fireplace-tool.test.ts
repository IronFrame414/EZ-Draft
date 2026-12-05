// EZD-653 (AC-EZD-653-1, -3; phase-57 EZD-653 "Masonry fireplace, Factory-built fireplace, Masonry heater, placed
// against a wall like a fixture with the View's status"; starting values, placement and Mirror:
// vault/build/assumptions/EZD-653.md). Real model store and drawing controller; the canvas handle is a local fake (as
// stair-tool.test.ts). The snap reach is 10 px at 8/3 px per inch, 3 3/4". Expected values worked by hand:
// - a wall (0, 0) to (240, 0), 4 1/2" thick on its right, so its left face is y = 0. A Masonry fireplace click at
//   (120, 3) is on its left: the back on y = 0, 28" behind the opening (20" firebox drawn, 8" masonry), so the opening
//   middle is (120, 28), axis (-1, 0) (the front, the right of the axis, is +y);
// - its drawing: the masonry U x 94 to 146, y 0 to 28, hatched; the hearth extension dashed at x 90 and 150 from y 28
//   to 48 and across y 48;
// - dragged 24" east it is at (144, 28); one undo puts it back;
// - a wall (0, 0) to (0, 240), 4 1/2" thick on its right (+x side, face x = 4 1/2): a click at (3, 120) is on its
//   right; the opening middle is (32 1/2, 120), axis (0, 1), facing +x. Its pick box runs x 4 1/2 to 52 1/2 (back to
//   the 20" hearth), middle x 28 1/2: Mirror puts the opening middle at (24 1/2, 120) and the axis at (0, -1), so it
//   faces -x;
// - a click at (120, 40) is 40" from the wall, past the reach: nothing placed, and the panel says so.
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
import { createDrawingController, type DrawingHandle } from './drawing-controller';
import { FIREPLACE_DEFAULTS, placeFireplace } from './fireplace-tool';
import { fireplaceChoice, placeFixture } from './fixture-tool';
import { fixturesModule } from './fixtures-module';
import { baseObjects, F1, idSeq, uid, WHO, withWalls } from './test-utils/fixtures';

const PPI = 8 / 3;
const pt = (x: number, y: number): Point => ({ x, y });
const toScreen = (p: Point): Point => ({ x: p.x * PPI, y: -p.y * PPI });
const NO_SNAP = () => ({ ...DEFAULT_SNAP_SETTINGS, enabled: false });
const FP = uid(100);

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

const HORIZONTAL = () => withWalls(baseObjects(), 1, [pt(0, 0), pt(240, 0)], false);
const VERTICAL = () => withWalls(baseObjects(), 1, [pt(0, 0), pt(0, 240)], false);

function setup(objects: Map<string, ObjectValue>) {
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
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    return r.ok ? r.object : null;
  };
  return { store, controller, send, click, msgs, parsed };
}

const loaded = async () => {
  await fixturesModule.load();
  await new Promise((r) => setTimeout(r, 0));
};

const fireplaces = (objects: ReadonlyMap<string, ObjectValue>) =>
  [...objects.entries()].filter(([, v]) => v.type === 'fireplace');

const close = (got: Point, want: Point) => {
  expect(got.x).toBeCloseTo(want.x, 9);
  expect(got.y).toBeCloseTo(want.y, 9);
};

async function placedOn(objects: Map<string, ObjectValue>, x: number, y: number) {
  const s = setup(objects);
  s.controller.selectTool('fixtures');
  await loaded();
  s.controller.setFixtureChoice(fireplaceChoice('masonry'));
  s.click(x, y);
  return s;
}

describe('EZD-653 fireplace placing', () => {
  it('starts each construction with a 36 x 24 in. wood opening, the RC-089 hearth extension and no Code values', () => {
    for (const k of ['masonry', 'factory_built', 'masonry_heater'] as const) {
      expect(FIREPLACE_DEFAULTS[k]).toMatchObject({
        construction: k,
        fuel: 'wood',
        openingWidth: 36,
        openingHeight: 24,
        hearthFront: 20,
        hearthSides: 12,
        fireboxDepth: null,
        rumford: null,
        hearthThickness: null,
        extensionThickness: null,
        fireboxFloorAbove: null,
        mantelHeight: null,
        mantelProjection: null,
        nearestTrim: null,
        manufacturerModel: null,
      });
    }
    expect(FIREPLACE_DEFAULTS.masonry.chimney).toBe('masonry');
    expect(FIREPLACE_DEFAULTS.factory_built.chimney).toBe('factory_built');
  });

  it('a click alone never places a fireplace through placeFixture; off every wall placeFireplace places nothing', () => {
    expect(
      placeFixture(fireplaceChoice('masonry'), pt(0, 0), { level: F1, objects: [], newId: () => uid(1) }),
    ).toBeNull();
    expect(
      placeFireplace('masonry', pt(0, 0), {
        level: F1,
        objects: [],
        newId: () => uid(1),
        captureIn: 12,
        status: 'new',
      }),
    ).toBeNull();
  });
});

describe('EZD-653 Fireplace tool', () => {
  it('AC-1 a masonry fireplace clicked on a wall places against it, with the View status, and draws its hatched firebox and dashed hearth extension', async () => {
    const { parsed, store, msgs } = await placedOn(HORIZONTAL(), 120, 3);
    expect(msgs).toEqual([]);
    const f = parsed(FP);
    expect(f?.type).toBe('fireplace');
    if (f?.type !== 'fireplace') return;
    close(f.data.geometry.center, pt(120, 28));
    close(f.data.geometry.axis, pt(-1, 0));
    expect(f.data.status).toBe('existing');
    expect(f.data.level).toBe(F1);
    expect(f.data.attributes).toEqual(FIREPLACE_DEFAULTS.masonry);
    // The stored value reads back the same (what a reload reads; the e2e reloads the page).
    const stored = store.getState().objects.get(FP)!;
    expect(JSON.parse(JSON.stringify(stored.data))).toEqual(f.data);

    const models = [...store.getState().objects.keys()]
      .map(parsed)
      .filter((o): o is ModelObject => o !== null);
    const list = buildDrawingList(
      { objects: models },
      { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 },
    );
    const mine = list.items.filter((i) => i.objectId === FP);
    expect(mine.every((i) => i.layer === 'existing')).toBe(true);
    const hatch = mine.find((i) => i.kind === 'hatch');
    expect(hatch?.kind === 'hatch' && hatch.segments.length > 0).toBe(true);
    const dashed = mine.flatMap((i) => (i.kind === 'line' && i.role === 'hidden' ? [i] : []));
    expect(dashed).toHaveLength(3);
    const ys = dashed.flatMap((l) => [l.from.y, l.to.y]);
    const xs = dashed.flatMap((l) => [l.from.x, l.to.x]);
    for (const y of ys) expect([28, 48].some((w) => Math.abs(y - w) < 1e-9)).toBe(true);
    for (const x of xs) expect([90, 150].some((w) => Math.abs(x - w) < 1e-9)).toBe(true);
  });

  it('a click off every wall places nothing and says so', async () => {
    const { store, msgs } = await placedOn(HORIZONTAL(), 120, 40);
    expect(fireplaces(store.getState().objects)).toEqual([]);
    expect(msgs).toEqual(['office.fixtures.fireplace_invalid']);
  });

  it('a touch places on the lift', async () => {
    const s = setup(HORIZONTAL());
    s.controller.selectTool('fixtures');
    await loaded();
    s.controller.setFixtureChoice(fireplaceChoice('factory_built'));
    s.send(ev('down', 120, 3, 'touch'));
    expect(fireplaces(s.store.getState().objects)).toEqual([]);
    s.send(ev('up', 120, 3, 'touch'));
    expect(s.parsed(FP)?.data).toMatchObject({ attributes: { construction: 'factory_built' } });
  });

  it('AC-3 the fireplace moves by a drag as one undo step, takes Set status, and deletes like a fixture', async () => {
    const { controller, parsed, store } = await placedOn(HORIZONTAL(), 120, 3);
    const before = parsed(FP)!;
    controller.selectTool(null);
    controller.startDrag([FP], pt(120, 40));
    controller.dragPointer(ev('move', 132, 40));
    controller.dragPointer(ev('up', 144, 40));
    const moved = parsed(FP)!;
    if (moved.type !== 'fireplace') throw new Error('not a fireplace');
    close(moved.data.geometry.center, pt(144, 28));
    expect(moved.data.attributes).toEqual(FIREPLACE_DEFAULTS.masonry);
    store.undo();
    expect(parsed(FP)).toEqual(before);
    store.redo();

    const ctx = {
      objects: store.getState().objects,
      level: F1,
      ids: [FP],
      newId: idSeq(300),
      highs: store.getState().numberHighs,
    };
    const status = statusChanges(ctx, 'demo');
    expect(status.ok && status.changes).toHaveLength(1);
    if (status.ok) store.applyEdit(status.changes);
    expect(parsed(FP)?.data).toMatchObject({ status: 'demo' });
    store.undo();

    store.applyEdit(deleteChanges(store.getState().objects, F1, [FP], idSeq(200)));
    expect(fireplaces(store.getState().objects)).toEqual([]);
    store.undo();
    expect(parsed(FP)).toEqual(moved);
  });

  it('AC-3 Mirror turns a fireplace to its mirror image, as one undo step', async () => {
    const { parsed, store } = await placedOn(VERTICAL(), 3, 120);
    const before = parsed(FP)!;
    if (before.type !== 'fireplace') throw new Error('not a fireplace');
    close(before.data.geometry.center, pt(32.5, 120));
    close(before.data.geometry.axis, pt(0, 1));
    const r = mirrorChanges({
      objects: store.getState().objects,
      level: F1,
      ids: [FP],
      newId: idSeq(300),
      highs: store.getState().numberHighs,
    });
    expect(r.ok && r.changes).toHaveLength(1);
    if (r.ok) store.applyEdit(r.changes);
    const after = parsed(FP)!;
    if (after.type !== 'fireplace') throw new Error('not a fireplace');
    close(after.data.geometry.center, pt(24.5, 120));
    close(after.data.geometry.axis, pt(0, -1));
    store.undo();
    expect(parsed(FP)).toEqual(before);
  });
});
