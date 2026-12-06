// EZD-647 (AC-EZD-647-3 "A loft dragged inside a room stores its polygon and that room's id, draws dashed with LOFT and
// its area"; phase-57 EZD-647 "Loft (rectangle by drag inside a room, stored as its polygon)"; vault/build/assumptions/
// EZD-647.md Open "Loft inside a room", "Starting values"). Real model store and drawing controller (as
// stair-tool.test.ts). Worked by hand: a room (0, 0) to (144, 120); a drag from (12, 12) to (132, 84) is a 120" x 72"
// loft, 8,640 sq in = 60 SF, its middle (72, 48) inside the room: stored as (12, 12), (132, 12), (132, 84), (12, 84)
// with the room's id, drawn as four dashed sides and `LOFT · 60 SF`. A drag outside the room places nothing.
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
import { createDrawingController, type DrawingHandle } from './drawing-controller';
import { placeFixture, stairsRailsChoice } from './fixture-tool';
import { fixturesModule } from './fixtures-module';
import { LOFT_DEFAULTS, placeLoft, roomAt } from './loft-tool';
import { baseObjects, F1, idSeq, roomValue, uid, WHO } from './test-utils/fixtures';

const ROOM_ID = uid(10);
const ROOM = [
  { x: 0, y: 0 },
  { x: 144, y: 0 },
  { x: 144, y: 120 },
  { x: 0, y: 120 },
];
const withRoom = () => {
  const o = baseObjects();
  o.set(ROOM_ID, roomValue(ROOM, 'Bedroom', null));
  return o;
};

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

describe('EZD-647 loft placing', () => {
  it('takes the room under the middle of the rectangle; off every room it says so', () => {
    const room = parseStoredObject({
      id: ROOM_ID,
      type: 'room',
      schema_version: withRoom().get(ROOM_ID)!.schemaVersion,
      data: withRoom().get(ROOM_ID)!.data,
    });
    if (!room.ok) throw new Error('bad room');
    expect(roomAt([room.object], F1, pt(72, 48))).toBe(ROOM_ID);
    expect(roomAt([room.object], F1, pt(200, 48))).toBeNull();
    const ok = placeLoft(pt(12, 12), pt(132, 84), {
      level: F1,
      objects: [room.object],
      newId: () => uid(1),
      status: 'new',
    });
    expect(ok.ok && ok.change.value?.data).toEqual({
      geometry: { boundary: [pt(12, 12), pt(132, 12), pt(132, 84), pt(12, 84)] },
      status: 'new',
      level: F1,
      attributes: {
        roomId: ROOM_ID,
        clearHeightAbove: 84,
        clearHeightBelow: 84,
        access: 'stair',
        sleepingLoft: false,
      },
    });
    expect(LOFT_DEFAULTS.clearHeightAbove).toBe(84);
    const off = placeLoft(pt(200, 12), pt(300, 84), {
      level: F1,
      objects: [room.object],
      newId: () => uid(1),
      status: 'new',
    });
    expect(off).toEqual({ ok: false, messageKey: 'office.fixtures.loft_outside_room' });
    expect(
      placeFixture(stairsRailsChoice('loft'), pt(0, 0), {
        level: F1,
        objects: [],
        newId: () => uid(1),
      }),
    ).toBeNull();
  });
});

describe('EZD-647 Loft tool', () => {
  it('AC-3 a loft dragged inside a room stores its polygon and the room id and draws dashed with LOFT and its area', async () => {
    const { controller, send, parsed, store, msgs } = setup(withRoom());
    controller.selectTool('fixtures');
    await loaded();
    controller.setFixtureChoice(stairsRailsChoice('loft'));
    send(ev('down', 12, 12));
    send(ev('move', 60, 40));
    expect(controller.getFrame()).toMatchObject({ rect: true, from: pt(12, 12), to: pt(60, 40) });
    send(ev('up', 132, 84));
    expect(msgs).toEqual([]);
    const loft = parsed(uid(100));
    expect(loft?.data).toEqual({
      geometry: { boundary: [pt(12, 12), pt(132, 12), pt(132, 84), pt(12, 84)] },
      status: 'existing',
      level: F1,
      attributes: {
        roomId: ROOM_ID,
        clearHeightAbove: 84,
        clearHeightBelow: 84,
        access: 'stair',
        sleepingLoft: false,
      },
    });
    const stored = store.getState().objects.get(uid(100))!;
    expect(JSON.parse(JSON.stringify(stored.data))).toEqual(loft!.data);
    const mine = drawingOf(store, parsed, uid(100));
    expect(mine.filter((i) => i.kind === 'line' && i.role === 'hidden')).toHaveLength(4);
    expect(mine.flatMap((i) => (i.kind === 'text' ? [i.text] : []))).toEqual(['LOFT \u00b7 60 SF']);
  });

  it('a drag outside every room places nothing and says so; a loft deletes like a fixture', async () => {
    const { controller, send, store, msgs } = setup(withRoom());
    controller.selectTool('fixtures');
    await loaded();
    controller.setFixtureChoice(stairsRailsChoice('loft'));
    send(ev('down', 200, 12));
    send(ev('up', 300, 84));
    expect(ofType(store.getState().objects, 'loft')).toEqual([]);
    expect(msgs).toEqual(['office.fixtures.loft_outside_room']);
    send(ev('down', 12, 12));
    send(ev('up', 132, 84));
    expect(ofType(store.getState().objects, 'loft')).toHaveLength(1);
    store.applyEdit(deleteChanges(store.getState().objects, F1, [uid(100)], idSeq(200)));
    expect(ofType(store.getState().objects, 'loft')).toEqual([]);
    const status = statusChanges(
      {
        objects: store.getState().objects,
        level: F1,
        ids: [],
        newId: idSeq(300),
        highs: store.getState().numberHighs,
      },
      'new',
    );
    expect(status.ok).toBe(true);
  });
});
