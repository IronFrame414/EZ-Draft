// EZD-668 AC-EZD-668-1, -2, -3: the Disconnect on the device toolbar. Expected values come from the spec, never the code:
// - phase-58 EZD-668: "A Disconnect item on the S06 device toolbar beside Panel"; "a point placed on a wall or outdoors
//   with the View's status, on a circuit like any device (EZD-604)"; "Serves (set by clicking an air handler or
//   condenser (EZD-731) or a fixture after choosing Serves; it names the served object), Lockable, height"; "Plan
//   symbol: a 6 in. by 4 in. box with one diagonal and the tag DS ... in the drawing list on its status layer";
//   "Moving a served object lists the disconnect to move, as EZD-234's utility points; deleting it leaves the
//   disconnect serving nothing".
// - vault/build/assumptions/EZD-668.md Settled "Disconnect symbol": the box and DS beside it at the device point, no
//   line to the served object; "What a disconnect may serve": an air handler or condenser or a fixture, one object,
//   a dangling id serves nothing.
// By hand: a disconnect at (60, 0) has its box corners at (57, -2), (63, -2), (63, 2), (57, 2) and its diagonal from
// (57, -2) to (63, 2). A condenser 30 in. square centred at (60, -40) (EZD-731 starting size 30 x 30) has its outline
// from y = -55 to y = -25; moved 48 in. along x to (108, -40) its outline runs x 93 to 123, so the disconnect left at
// (60, 0) is 33 in. from it in x and 25 in. in y: sqrt(33^2 + 25^2) = sqrt(1714) = 41.4004... in.
import {
  disconnectServes,
  parseStoredObject,
  type DeviceData,
  type DrawingItem,
  type ModelObject,
  type StoredObject,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { planDetailItems } from '../../lazy/room-fields/details-drawing';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { PhaseEyes } from '../../lib/plan/phase-view';
import { disconnectView } from '../inspector/kinds/disconnect-view';
import { levelModelObjects } from '../inspector/inspector-edits';
import { createLayerSetting, type LayerPhase } from '../layers/layer-setting';
import { createModelStore } from '../model/model-store';
import { planDrawingList } from '../plan/batches';
import { PT_TO_MODEL_IN } from '../plan/glyph-atlas';
import { utilitiesToMove } from '../tools/fixture-geometry';
import { fixtureChoice, mechanicalChoice, placeFixture } from '../tools/fixture-tool';
import { applyChanges, F1, idSeq, uid, withWalls } from '../tools/test-utils/fixtures';
import { assignCircuitChanges, deleteDeviceChanges, toolbarDeviceReceiver } from './device-toolbar';
import { disconnectChange, servedTargetAt } from './disconnect';
import { servesPickReceiver } from './serves-pick-tool';
import { deviceValue, electricalObjects } from './test-fixture';
import { DEVICE_TOOLBAR_ITEMS, TOOLBAR_KINDS } from './toolbar-items';
import { createElectricalToolbar } from './toolbar-state';

const DS_AT = { x: 60, y: 0 };
const CONDENSER_AT = { x: 60, y: -40 };
const DISCONNECT = uid(950);
// The fixture's Kitchen lighting circuit (test-fixture BOARD_CIRCUITS, id uid(212)).
const KITCHEN_LIGHTING = uid(212);

const ALL_ON: PhaseEyes = { existing: true, demo: true, new: true };
const phase = (): LayerPhase => ({
  get: () => ({ eyes: ALL_ON }),
  version: () => 0,
  setEye: () => {},
  subscribe: () => () => {},
});

// Save and reload: the stored value as JSON, read back through the schema.
function reload(objects: Map<string, ObjectValue>): ModelObject[] {
  const saved = JSON.parse(
    JSON.stringify(
      [...objects].map(([id, v]) => ({
        id,
        type: v.type,
        schema_version: v.schemaVersion,
        data: v.data,
      })),
    ),
  ) as StoredObject[];
  return saved.map((s) => {
    const r = parseStoredObject(s);
    expect(r.ok, s.type).toBe(true);
    return (r as { ok: true; object: ModelObject }).object;
  });
}

const click = (model: { x: number; y: number }) =>
  ({ kind: 'click', model, screen: model }) as never;

// The electrical fixture (panel, circuits, two rooms), a wall along y = 0 and a condenser outside it.
function plan(status: 'new' | 'existing' = 'new') {
  let objects = withWalls(
    electricalObjects(),
    300,
    [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ],
    false,
  );
  const condenser = placeFixture(mechanicalChoice('condenser'), CONDENSER_AT, {
    level: F1,
    objects: levelModelObjects(objects, F1),
    newId: idSeq(800),
    status: 'new',
  });
  expect(condenser).not.toBeNull();
  objects = applyChanges(objects, [condenser!]);
  const store = createModelStore({ objects });
  const toolbar = createElectricalToolbar();
  const selected: string[][] = [];
  const place = toolbarDeviceReceiver({
    store,
    toolbar,
    chosenFloor: () => F1,
    newStatus: () => status,
    newId: idSeq(950),
    select: (ids) => selected.push([...ids]),
    onMessage: () => {},
  });
  toolbar.press('disconnect');
  place(click(DS_AT));
  return { store, condenser: condenser!.id, selected };
}

const itemsOf = (objects: Map<string, ObjectValue>, id: string): DrawingItem[] =>
  planDrawingList(
    objects,
    { extraItems: planDetailItems },
    createLayerSetting(phase()),
    null,
  )!.items.filter((i) => i.objectId.toLowerCase() === id.toLowerCase());

const lineEnds = (items: DrawingItem[]) =>
  items
    .filter((i): i is Extract<DrawingItem, { kind: 'line' }> => i.kind === 'line')
    .map((l) => [l.from, l.to]);

describe('EZD-668 AC-EZD-668-1 a Disconnect placed from the device toolbar', () => {
  it('is the last device item, beside Panel, and places one disconnect', () => {
    expect(DEVICE_TOOLBAR_ITEMS.at(-1)).toBe('disconnect');
    expect(TOOLBAR_KINDS.disconnect).toEqual(['disconnect']);
  });

  it('places a disconnect at the click on the wall with the View status, selected', () => {
    const { store, selected } = plan('existing');
    expect(store.getState().objects.get(DISCONNECT)!.data).toEqual({
      geometry: { point: DS_AT },
      status: 'existing',
      level: F1,
      attributes: { kind: 'disconnect' },
    });
    expect(selected).toEqual([[DISCONNECT]]);
  });

  for (const status of ['new', 'existing'] as const)
    it(`draws a 6 in. by 4 in. box with one diagonal and DS beside it, on the ${status} layer`, () => {
      const { store } = plan(status);
      const items = itemsOf(store.getState().objects as Map<string, ObjectValue>, DISCONNECT);
      expect(items.every((i) => i.layer === status)).toBe(true);
      const a = { x: 57, y: -2 };
      const b = { x: 63, y: -2 };
      const c = { x: 63, y: 2 };
      const d = { x: 57, y: 2 };
      expect(lineEnds(items)).toEqual([
        [a, b],
        [b, c],
        [c, d],
        [d, a],
        [a, c],
      ]);
      const texts = items.filter(
        (i): i is Extract<DrawingItem, { kind: 'text' }> => i.kind === 'text',
      );
      expect(texts.map((t) => t.text)).toEqual(['DS']);
      // Beside the box: to the right of its right edge, on its centre line.
      expect(texts[0]!.at.y).toBe(0);
      expect(texts[0]!.at.x - (texts[0]!.widthPt * PT_TO_MODEL_IN) / 2).toBeGreaterThan(63);
      // No line to the served object.
      expect(items.filter((i) => i.kind !== 'line' && i.kind !== 'text')).toEqual([]);
    });

  it('survives save and reload with every inspector value: Serves, Lockable, height and its circuit', () => {
    const { store, condenser } = plan();
    for (const patch of [{ servesObjectId: condenser }, { lockable: true }] as const)
      store.applyEdit([disconnectChange(store.getState().objects, DISCONNECT, patch)!]);
    store.applyEdit(
      assignCircuitChanges(store.getState().objects, [DISCONNECT], KITCHEN_LIGHTING)!,
    );
    const v = store.getState().objects.get(DISCONNECT)!;
    store.applyEdit([
      {
        id: DISCONNECT,
        value: {
          ...v,
          data: { ...v.data, attributes: { ...(v.data as DeviceData).attributes, height: 48 } },
        },
      },
    ]);
    const back = reload(store.getState().objects as Map<string, ObjectValue>);
    const ds = back.find((o) => o.id === DISCONNECT)!;
    expect(ds.data).toEqual({
      geometry: { point: DS_AT },
      status: 'new',
      level: F1,
      attributes: {
        kind: 'disconnect',
        servesObjectId: condenser,
        lockable: true,
        circuit: KITCHEN_LIGHTING,
        height: 48,
      },
    });
    expect(disconnectServes(ds.data as DeviceData, back)?.id).toBe(condenser);
  });

  it('Lockable reads Not set until chosen, and takes No as well as Yes', () => {
    const { store } = plan();
    expect(disconnectView(store.getState().objects, DISCONNECT)).toEqual({
      served: null,
      lockable: null,
    });
    store.applyEdit([disconnectChange(store.getState().objects, DISCONNECT, { lockable: false })!]);
    expect(disconnectView(store.getState().objects, DISCONNECT)!.lockable).toBe(false);
    store.applyEdit([disconnectChange(store.getState().objects, DISCONNECT, { lockable: null })!]);
    expect(disconnectView(store.getState().objects, DISCONNECT)!.lockable).toBeNull();
  });

  it('a device that is not a disconnect has no disconnect section and takes no Serves', () => {
    const { store } = plan();
    store.applyEdit([{ id: uid(960), value: deviceValue({ x: 20, y: 0 }, 'receptacle_duplex') }]);
    const objects = store.getState().objects;
    expect(disconnectView(objects, uid(960))).toBeNull();
    expect(disconnectChange(objects, uid(960), { lockable: true })).toBeNull();
    expect(disconnectChange(objects, KITCHEN_LIGHTING, { lockable: true })).toBeNull();
  });
});

describe('EZD-668 AC-EZD-668-2 Serves', () => {
  const pick = (store: ReturnType<typeof plan>['store'], at: { x: number; y: number }) => {
    let open: string | null = DISCONNECT;
    const said: string[] = [];
    servesPickReceiver({
      store,
      chosenFloor: () => F1,
      disconnect: () => open,
      done: () => (open = null),
      onMessage: (k) => said.push(k),
    })(click(at));
    return { open, said };
  };

  it('a click on the condenser sets the link in one change, names it, ends the pick and survives reload', () => {
    const { store, condenser } = plan();
    const before = store.getState().past.length;
    const r = pick(store, { x: 70, y: -30 });
    expect(r).toEqual({ open: null, said: [] });
    expect(store.getState().past.length).toBe(before + 1);
    expect(disconnectView(store.getState().objects, DISCONNECT)).toEqual({
      served: { id: condenser, label: 'office.inspector.disconnect.served.condenser' },
      lockable: null,
    });
    const back = reload(store.getState().objects as Map<string, ObjectValue>);
    const ds = back.find((o) => o.id === DISCONNECT)!;
    expect(disconnectServes(ds.data as DeviceData, back)?.id).toBe(condenser);
    // Undo takes the link off again.
    store.undo();
    expect(disconnectView(store.getState().objects, DISCONNECT)!.served).toBeNull();
  });

  it('a click on nothing it may serve keeps the pick and says what to click', () => {
    const { store } = plan();
    expect(pick(store, { x: 60, y: 100 })).toEqual({
      open: DISCONNECT,
      said: ['office.electrical.disconnect.pick_hint'],
    });
    expect(disconnectView(store.getState().objects, DISCONNECT)!.served).toBeNull();
  });

  it('an air handler and a fixture may be served; the smallest under the click is picked', () => {
    const { store } = plan();
    for (const [kind, at, n] of [
      ['air_handler', { x: 150, y: 100 }, 820],
      ['refrigerator', { x: 30, y: 100 }, 830],
    ] as const) {
      const choice = kind === 'air_handler' ? mechanicalChoice(kind) : fixtureChoice(kind);
      const change = placeFixture(choice, at, {
        level: F1,
        objects: levelModelObjects(store.getState().objects, F1),
        newId: idSeq(n),
        status: 'new',
      });
      expect(change, kind).not.toBeNull();
      store.applyEdit([change!]);
      expect(servedTargetAt(store.getState().objects, at, F1)?.id).toBe(change!.id);
    }
  });

  it('moving the condenser lists the disconnect to move with its distance from the new outline', () => {
    const { store, condenser } = plan();
    pick(store, CONDENSER_AT);
    const before = reload(store.getState().objects as Map<string, ObjectValue>);
    const after = before.map((o) =>
      o.id === condenser && o.type === 'hvac'
        ? {
            ...o,
            data: { ...o.data, geometry: { ...o.data.geometry, center: { x: 108, y: -40 } } },
          }
        : o,
    ) as ModelObject[];
    const moved = utilitiesToMove(before, after);
    expect(moved).toHaveLength(1);
    expect(moved[0]!.fixtureId).toBe(condenser);
    expect(moved[0]!.utilities).toHaveLength(1);
    expect(moved[0]!.utilities[0]!.pointId).toBe(DISCONNECT);
    expect(moved[0]!.utilities[0]!.kind).toBe('disconnect');
    expect(moved[0]!.utilities[0]!.distance).toBeCloseTo(Math.sqrt(33 * 33 + 25 * 25), 6);
    // Moved along with it, it is not listed.
    const both = after.map((o) =>
      o.id === DISCONNECT && o.type === 'device'
        ? { ...o, data: { ...o.data, geometry: { point: { x: 108, y: 0 } } } }
        : o,
    ) as ModelObject[];
    expect(utilitiesToMove(before, both)).toEqual([]);
  });

  it('deleting the condenser leaves the disconnect in place serving nothing', () => {
    const { store, condenser } = plan();
    pick(store, CONDENSER_AT);
    store.applyEdit([{ id: condenser, value: null }]);
    const objects = store.getState().objects;
    expect(objects.has(DISCONNECT)).toBe(true);
    expect(disconnectView(objects, DISCONNECT)!.served).toBeNull();
    const back = reload(objects as Map<string, ObjectValue>);
    const ds = back.find((o) => o.id === DISCONNECT)!;
    expect(disconnectServes(ds.data as DeviceData, back)).toBeNull();
  });
});

describe('EZD-668 AC-EZD-668-3 one undo step per edit, a circuit like any device', () => {
  it('each Serves and Lockable edit is one undo step', () => {
    const { store, condenser } = plan();
    const start = store.getState().past.length;
    store.applyEdit([
      disconnectChange(store.getState().objects, DISCONNECT, { servesObjectId: condenser })!,
    ]);
    store.applyEdit([disconnectChange(store.getState().objects, DISCONNECT, { lockable: true })!]);
    expect(store.getState().past.length).toBe(start + 2);
    store.undo();
    expect(disconnectView(store.getState().objects, DISCONNECT)).toEqual({
      served: { id: condenser, label: 'office.inspector.disconnect.served.condenser' },
      lockable: null,
    });
    store.undo();
    expect(disconnectView(store.getState().objects, DISCONNECT)).toEqual({
      served: null,
      lockable: null,
    });
  });

  it('is assigned to a circuit and deleted as any device', () => {
    const { store } = plan();
    const assign = assignCircuitChanges(store.getState().objects, [DISCONNECT], KITCHEN_LIGHTING);
    expect(assign).not.toBeNull();
    store.applyEdit(assign!);
    expect((store.getState().objects.get(DISCONNECT)!.data as DeviceData).attributes.circuit).toBe(
      KITCHEN_LIGHTING,
    );
    expect(deleteDeviceChanges(store.getState().objects, [DISCONNECT])).toEqual([
      { id: DISCONNECT, value: null },
    ]);
  });
});
