// EZD-647 (AC-EZD-647-2 "A ramp with 6 in. rise and 72 in. run draws its outline, an arrow and the label 1:12 in the
// drawing list"; phase-57 EZD-647 "Ramp (rectangle by drag, bottom edge first)"; vault/build/assumptions/EZD-644.md
// Open "Ramp outline"; vault/build/assumptions/EZD-647.md Open "Ramp gesture"). Real model store and drawing
// controller (as stair-tool.test.ts). Worked by hand: a drag from (0, 0) to (36, 0) draws the bottom edge; a click at
// (10, 72) is 72" up from it, so the ramp is (0, 0), (36, 0), (36, 72), (0, 72): 36" wide, 72" run, and its rise
// starts at 72 / 12 = 6" (the 1:12 of R3-111), so the plan reads 1:12. A click below the edge at (10, -24) turns it
// the other way: (0, 0), (36, 0), (36, -24), (0, -24).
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
import { initialRampState, placeRamp, rampBoundary, reduceRamp, RAMP_MIN_IN } from './ramp-tool';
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

const S = (p: Point) => toScreen(p);

describe('EZD-647 ramp gesture', () => {
  it('a drag draws the bottom edge, the next click places; a press that does not move takes a second click', () => {
    let step = reduceRamp(initialRampState(), { type: 'down', at: pt(0, 0), screen: S(pt(0, 0)) });
    step = reduceRamp(step.state, { type: 'up', at: pt(36, 0), screen: S(pt(36, 0)) });
    expect(step.state.bottom).toEqual([pt(0, 0), pt(36, 0)]);
    step = reduceRamp(step.state, { type: 'down', at: pt(10, 72), screen: S(pt(10, 72)) });
    expect(step.place).toBeNull();
    step = reduceRamp(step.state, { type: 'up', at: pt(10, 72), screen: S(pt(10, 72)) });
    expect(step.place).toEqual({ bottom: [pt(0, 0), pt(36, 0)], toward: pt(10, 72) });
    expect(step.state).toEqual(initialRampState());

    let c = reduceRamp(initialRampState(), { type: 'down', at: pt(0, 0), screen: S(pt(0, 0)) });
    c = reduceRamp(c.state, { type: 'up', at: pt(0, 0), screen: S(pt(0, 0)) });
    expect(c.state.bottom).toBeNull();
    c = reduceRamp(c.state, { type: 'down', at: pt(0, 48), screen: S(pt(0, 48)) });
    c = reduceRamp(c.state, { type: 'up', at: pt(0, 48), screen: S(pt(0, 48)) });
    expect(c.state.bottom).toEqual([pt(0, 0), pt(0, 48)]);
    expect(reduceRamp(c.state, { type: 'cancel' }).state).toEqual(initialRampState());
  });

  it('the ramp runs up toward the click, as deep as the click is from the edge; too small places nothing', () => {
    expect(rampBoundary([pt(0, 0), pt(36, 0)], pt(10, 72))).toEqual([
      pt(0, 0),
      pt(36, 0),
      pt(36, 72),
      pt(0, 72),
    ]);
    expect(rampBoundary([pt(0, 0), pt(36, 0)], pt(10, -24))).toEqual([
      pt(0, 0),
      pt(36, 0),
      pt(36, -24),
      pt(0, -24),
    ]);
    expect(rampBoundary([pt(0, 0), pt(36, 0)], pt(10, RAMP_MIN_IN - 1))).toBeNull();
    expect(rampBoundary([pt(0, 0), pt(RAMP_MIN_IN - 1, 0)], pt(0, 72))).toBeNull();
    const change = placeRamp([pt(0, 0), pt(36, 0)], pt(10, 72), {
      level: F1,
      newId: () => uid(1),
      status: 'new',
    });
    expect(change?.value?.data).toMatchObject({
      attributes: {
        width: 36,
        rise: 6,
        run: 72,
        servesEgressDoor: false,
        handrails: 'none',
        handrailHeight: null,
        topLanding: 36,
        bottomLanding: 36,
      },
    });
    expect(
      placeFixture(stairsRailsChoice('ramp'), pt(0, 0), {
        level: F1,
        objects: [],
        newId: () => uid(1),
      }),
    ).toBeNull();
  });
});

describe('EZD-647 Ramp tool', () => {
  it('AC-2 a ramp with 6 in. rise and 72 in. run draws its outline, an arrow and 1:12, and reads back', async () => {
    const { controller, send, click, parsed, store, msgs } = setup();
    controller.selectTool('fixtures');
    await loaded();
    controller.setFixtureChoice(stairsRailsChoice('ramp'));
    send(ev('down', 0, 0));
    send(ev('move', 20, 0));
    send(ev('up', 36, 0));
    send(ev('move', 10, 72));
    expect(controller.getFrame()).toMatchObject({
      from: pt(0, 0),
      to: pt(36, 0),
      preview: [{ kind: 'ring', points: [pt(0, 0), pt(36, 0), pt(36, 72), pt(0, 72)] }],
    });
    click(10, 72);
    expect(msgs).toEqual([]);
    const ramp = parsed(uid(100));
    expect(ramp?.data).toEqual({
      geometry: { boundary: [pt(0, 0), pt(36, 0), pt(36, 72), pt(0, 72)] },
      status: 'existing',
      level: F1,
      attributes: {
        width: 36,
        rise: 6,
        run: 72,
        servesEgressDoor: false,
        handrails: 'none',
        handrailHeight: null,
        topLanding: 36,
        bottomLanding: 36,
      },
    });
    const stored = store.getState().objects.get(uid(100))!;
    expect(JSON.parse(JSON.stringify(stored.data))).toEqual(ramp!.data);
    const mine = drawingOf(store, parsed, uid(100));
    expect(mine.filter((i) => i.kind === 'line')).toHaveLength(7);
    expect(mine.flatMap((i) => (i.kind === 'text' ? [i.text] : []))).toEqual(['1:12']);
  });

  it('Esc drops a ramp half drawn; it moves, takes Set status and deletes like a fixture', async () => {
    const { controller, send, click, parsed, store } = setup();
    controller.selectTool('fixtures');
    await loaded();
    controller.setFixtureChoice(stairsRailsChoice('ramp'));
    send(ev('down', 0, 0));
    send(ev('up', 36, 0));
    controller.keyDown(key('Escape'));
    expect(controller.getUi().tool).toBe('fixtures');
    expect(controller.getFrame()).toMatchObject({ from: null });
    expect(ofType(store.getState().objects, 'ramp')).toEqual([]);
    send(ev('down', 0, 0));
    send(ev('up', 36, 0));
    click(10, 72);
    const before = parsed(uid(100))!;
    controller.selectTool(null);
    controller.startDrag([uid(100)], pt(18, 36));
    controller.dragPointer(ev('up', 30, 36));
    expect(parsed(uid(100))?.data).toMatchObject({
      geometry: { boundary: [pt(12, 0), pt(48, 0), pt(48, 72), pt(12, 72)] },
    });
    store.undo();
    expect(parsed(uid(100))).toEqual(before);
    const status = statusChanges(
      {
        objects: store.getState().objects,
        level: F1,
        ids: [uid(100)],
        newId: idSeq(300),
        highs: store.getState().numberHighs,
      },
      'new',
    );
    expect(status.ok && status.changes).toHaveLength(1);
    store.applyEdit(deleteChanges(store.getState().objects, F1, [uid(100)], idSeq(200)));
    expect(ofType(store.getState().objects, 'ramp')).toEqual([]);
  });
});
