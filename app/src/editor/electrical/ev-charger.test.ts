// EZD-671 AC-EZD-671-1, -2, -3: the EV charger on the device toolbar. Expected values come from the spec, never the code:
// - phase-58 EZD-671: "An EV charger item on the S06 device toolbar: a point placed on a wall or outdoors with the
//   View's status, on a circuit like any device (EZD-604)"; "Connection (Hard-wired, Receptacle), Receptacle and In-use
//   cover (shown for Receptacle only), Volts, Output amps, Load management, Holster height"; "A Disconnect's Serves
//   (EZD-668) may pick an EV charger"; "Plan symbol: a 12 in. by 6 in. box with EV ... in the drawing list on its
//   status layer"; "EZD-603's height note works on it".
// - vault/build/assumptions/EZD-671.md Settled "EV charger symbol": "A 12 in. by 6 in. box on its wall face with EV at
//   the centre"; Open "Which wall face": the face on the point's side of the nearest wall within 6 in., the box 12 in.
//   along it centred on the point and 6 in. out; on no wall, 12 in. along x and 6 in. along y centred on the point.
// By hand: the wall from (0, 0) to (200, 0) is 4 1/2 in. thick (drywall 1/2 + stud 3 1/2 + drywall 1/2) on its right,
// so its faces are y = 0 and y = -4 1/2. A charger at (60, 2) is on the y = 0 side: its box runs x 54 to 66 and y 0 to
// 6, EV at (60, 3). At (60, -6) it is on the other side: y -4 1/2 to -10 1/2, EV at (60, -7 1/2). A wall from (300, 0)
// to (300, 100), thick on its right (x 300 to 304 1/2): a charger at (298, 50) has its box x 294 to 300, y 44 to 56, EV
// at (297, 50). At (60, 100), 100 in. from every wall: x 54 to 66, y 97 to 103, EV at (60, 100).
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
import { createLayerSetting, type LayerPhase } from '../layers/layer-setting';
import { createModelStore } from '../model/model-store';
import { planDrawingList } from '../plan/batches';
import { PT_TO_MODEL_IN } from '../plan/glyph-atlas';
import { F1, idSeq, uid, withWalls } from '../tools/test-utils/fixtures';
import { assignCircuitChanges, deleteDeviceChanges, toolbarDeviceReceiver } from './device-toolbar';
import { servedTargetAt } from './disconnect';
import {
  evChargerEdit,
  evChargerView,
  type EvChargerEdit,
} from '../inspector/kinds/ev-charger-view';
import { heightNoteEdit } from './height-note';
import { servesPickReceiver } from './serves-pick-tool';
import { deviceValue, electricalObjects } from './test-fixture';
import { DEVICE_TOOLBAR_ITEMS, TOOLBAR_KINDS } from './toolbar-items';
import { createElectricalToolbar } from './toolbar-state';

const EV = uid(970);
const DS = uid(971);
// The fixture's Kitchen lighting circuit (test-fixture BOARD_CIRCUITS, id uid(212)).
const KITCHEN_LIGHTING = uid(212);
const P = (x: number, y: number) => ({ x, y });

const ALL_ON: PhaseEyes = { existing: true, demo: true, new: true };
const phase = (): LayerPhase => ({
  get: () => ({ eyes: ALL_ON }),
  version: () => 0,
  setEye: () => {},
  subscribe: () => () => {},
});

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

// The electrical fixture with a wall along y = 0 and one along x = 300; the EV charger placed from the toolbar at `at`.
function plan(at = P(60, 2), status: 'new' | 'existing' = 'new') {
  let objects = withWalls(electricalObjects(), 300, [P(0, 0), P(200, 0)], false);
  objects = withWalls(objects, 310, [P(300, 0), P(300, 100)], false);
  const store = createModelStore({ objects });
  const toolbar = createElectricalToolbar();
  const selected: string[][] = [];
  const place = toolbarDeviceReceiver({
    store,
    toolbar,
    chosenFloor: () => F1,
    newStatus: () => status,
    newId: idSeq(970),
    select: (ids) => selected.push([...ids]),
    onMessage: () => {},
  });
  toolbar.press('ev-charger');
  place(click(at));
  return { store, selected };
}

const edit = (store: ReturnType<typeof plan>['store'], e: EvChargerEdit) => {
  const r = evChargerEdit(store.getState().objects, EV, e);
  expect(r.ok, e.field).toBe(true);
  store.applyEdit([(r as { ok: true; change: never }).change]);
};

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
const textsOf = (items: DrawingItem[]) =>
  items.filter((i): i is Extract<DrawingItem, { kind: 'text' }> => i.kind === 'text');

describe('EZD-671 AC-EZD-671-1 an EV charger placed from the device toolbar', () => {
  it('is a toolbar item placing the ev_charger kind, before Disconnect', () => {
    expect(TOOLBAR_KINDS['ev-charger']).toEqual(['ev_charger']);
    expect(DEVICE_TOOLBAR_ITEMS.indexOf('ev-charger')).toBe(
      DEVICE_TOOLBAR_ITEMS.indexOf('disconnect') - 1,
    );
  });

  it('places an EV charger at the click with the View status, selected', () => {
    const { store, selected } = plan(P(60, 2), 'existing');
    expect(store.getState().objects.get(EV)!.data).toEqual({
      geometry: { point: P(60, 2) },
      status: 'existing',
      level: F1,
      attributes: { kind: 'ev_charger' },
    });
    expect(selected).toEqual([[EV]]);
  });

  for (const status of ['new', 'existing'] as const)
    it(`on a wall draws a 12 in. by 6 in. box on the wall face with EV at its centre, on the ${status} layer`, () => {
      const { store } = plan(P(60, 2), status);
      const items = itemsOf(store.getState().objects as Map<string, ObjectValue>, EV);
      expect(items.length).toBeGreaterThan(0);
      expect(items.every((i) => i.layer === status)).toBe(true);
      const [a, b, c, d] = [P(54, 0), P(66, 0), P(66, 6), P(54, 6)];
      expect(lineEnds(items)).toEqual([
        [a, b],
        [b, c],
        [c, d],
        [d, a],
      ]);
      const texts = textsOf(items);
      expect(texts.map((t) => [t.text, t.at])).toEqual([['EV', P(60, 3)]]);
      expect(items.filter((i) => i.kind !== 'line' && i.kind !== 'text')).toEqual([]);
    });

  it('the box sits on the face on the point side: the other side of the wall', () => {
    const { store } = plan(P(60, -6));
    const items = itemsOf(store.getState().objects as Map<string, ObjectValue>, EV);
    const [a, b, c, d] = [P(54, -4.5), P(66, -4.5), P(66, -10.5), P(54, -10.5)];
    expect(lineEnds(items)).toEqual([
      [a, b],
      [b, c],
      [c, d],
      [d, a],
    ]);
    expect(textsOf(items)[0]!.at).toEqual(P(60, -7.5));
  });

  it('on a wall along y the box runs 12 in. along that wall', () => {
    const { store } = plan(P(298, 50));
    const items = itemsOf(store.getState().objects as Map<string, ObjectValue>, EV);
    const [a, b, c, d] = [P(300, 44), P(300, 56), P(294, 56), P(294, 44)];
    expect(lineEnds(items)).toEqual([
      [a, b],
      [b, c],
      [c, d],
      [d, a],
    ]);
    expect(textsOf(items)[0]!.at).toEqual(P(297, 50));
  });

  it('outdoors, on no wall, the box is centred on the point', () => {
    const { store } = plan(P(60, 100));
    const items = itemsOf(store.getState().objects as Map<string, ObjectValue>, EV);
    const [a, b, c, d] = [P(54, 97), P(66, 97), P(66, 103), P(54, 103)];
    expect(lineEnds(items)).toEqual([
      [a, b],
      [b, c],
      [c, d],
      [d, a],
    ]);
    expect(textsOf(items)[0]!.at).toEqual(P(60, 100));
  });

  it('survives save and reload with every inspector value, its circuit and its height', () => {
    const { store } = plan();
    for (const e of [
      { field: 'connection', value: 'receptacle' },
      { field: 'receptacleRating', value: '250v_50a' },
      { field: 'inUseCover', value: true },
      { field: 'volts', value: 240 },
      { field: 'outputAmps', text: '40' },
      { field: 'loadManagement', value: 'ems' },
      { field: 'holsterHeight', text: `3'` },
    ] as const)
      edit(store, e);
    store.applyEdit(assignCircuitChanges(store.getState().objects, [EV], KITCHEN_LIGHTING)!);
    const h = heightNoteEdit(store.getState().objects, EV, { field: 'height', text: '48' });
    store.applyEdit([(h as { ok: true; change: never }).change]);
    const back = reload(store.getState().objects as Map<string, ObjectValue>);
    expect(back.find((o) => o.id === EV)!.data).toEqual({
      geometry: { point: P(60, 2) },
      status: 'new',
      level: F1,
      attributes: {
        kind: 'ev_charger',
        connection: 'receptacle',
        receptacleRating: '250v_50a',
        inUseCover: true,
        volts: 240,
        outputAmps: 40,
        loadManagement: 'ems',
        holsterHeight: 36,
        circuit: KITCHEN_LIGHTING,
        height: 48,
      },
    });
    expect(evChargerView(store.getState().objects, EV)).toEqual({
      connection: 'receptacle',
      receptacleRating: '250v_50a',
      inUseCover: true,
      volts: 240,
      outputAmps: '40',
      loadManagement: 'ems',
      // The app's length display (formatLength): 36 in. reads 3' 0".
      holsterHeight: `3' 0"`,
    });
  });
});

describe('EZD-671 AC-EZD-671-2 inspector edits, a circuit like any device', () => {
  it('reads every field as not given until set', () => {
    const { store } = plan();
    expect(evChargerView(store.getState().objects, EV)).toEqual({
      connection: null,
      receptacleRating: null,
      inUseCover: null,
      volts: null,
      outputAmps: '',
      loadManagement: null,
      holsterHeight: '',
    });
  });

  it('each inspector edit is one undo step', () => {
    const { store } = plan();
    const start = store.getState().past.length;
    edit(store, { field: 'connection', value: 'hardwired' });
    edit(store, { field: 'volts', value: 120 });
    edit(store, { field: 'outputAmps', text: '16' });
    edit(store, { field: 'holsterHeight', text: '18' });
    expect(store.getState().past.length).toBe(start + 4);
    store.undo();
    expect(evChargerView(store.getState().objects, EV)!.holsterHeight).toBe('');
    expect(evChargerView(store.getState().objects, EV)!.outputAmps).toBe('16');
    store.undo();
    expect(evChargerView(store.getState().objects, EV)!.outputAmps).toBe('');
    store.undo();
    expect(evChargerView(store.getState().objects, EV)!.volts).toBeNull();
    store.undo();
    expect(evChargerView(store.getState().objects, EV)!.connection).toBeNull();
  });

  it('a cleared text field is stored as not given; a bad one is refused with no change', () => {
    const { store } = plan();
    edit(store, { field: 'outputAmps', text: '48' });
    edit(store, { field: 'outputAmps', text: '' });
    expect((store.getState().objects.get(EV)!.data as DeviceData).attributes.outputAmps).toBeNull();
    for (const text of ['0', '-5', 'lots'])
      expect(evChargerEdit(store.getState().objects, EV, { field: 'outputAmps', text })).toEqual({
        ok: false,
        messageKey: 'office.inspector.ev_charger.amps_refused',
      });
    expect(
      evChargerEdit(store.getState().objects, EV, { field: 'holsterHeight', text: 'high' }),
    ).toEqual({ ok: false, messageKey: 'office.length.refused' });
  });

  it('a device that is not an EV charger takes no EV charger edit', () => {
    const { store } = plan();
    store.applyEdit([{ id: uid(960), value: deviceValue(P(20, 2), 'receptacle_duplex') }]);
    const objects = store.getState().objects;
    expect(evChargerView(objects, uid(960))).toBeNull();
    expect(evChargerEdit(objects, uid(960), { field: 'volts', value: 240 }).ok).toBe(false);
  });

  it('is assigned to a circuit and deleted as any device', () => {
    const { store } = plan();
    const assign = assignCircuitChanges(store.getState().objects, [EV], KITCHEN_LIGHTING);
    expect(assign).not.toBeNull();
    store.applyEdit(assign!);
    expect((store.getState().objects.get(EV)!.data as DeviceData).attributes.circuit).toBe(
      KITCHEN_LIGHTING,
    );
    expect(deleteDeviceChanges(store.getState().objects, [EV])).toEqual([{ id: EV, value: null }]);
  });
});

describe('EZD-671 AC-EZD-671-3 a Disconnect serves it; its height note', () => {
  it("a Disconnect's Serves pick on the charger's box sets it, names it EV charger and survives reload", () => {
    const { store } = plan();
    store.applyEdit([{ id: DS, value: deviceValue(P(100, 2), 'disconnect') }]);
    // Inside the box (x 54 to 66, y 0 to 6), off the point itself.
    expect(servedTargetAt(store.getState().objects, P(64, 5), F1)?.id).toBe(EV);
    let open: string | null = DS;
    const said: string[] = [];
    servesPickReceiver({
      store,
      chosenFloor: () => F1,
      disconnect: () => open,
      done: () => (open = null),
      onMessage: (k) => said.push(k),
    })(click(P(64, 5)));
    expect({ open, said }).toEqual({ open: null, said: [] });
    expect(disconnectView(store.getState().objects, DS)!.served).toEqual({
      id: EV,
      label: 'office.inspector.disconnect.served.ev_charger',
    });
    const back = reload(store.getState().objects as Map<string, ObjectValue>);
    const ds = back.find((o) => o.id === DS)!;
    expect(disconnectServes(ds.data as DeviceData, back)?.id).toBe(EV);
    // Outside the box: nothing to pick.
    expect(servedTargetAt(store.getState().objects, P(67, 5), F1)).toBeNull();
  });

  it('its height note shows right of the box when toggled, and not when off', () => {
    const { store } = plan();
    for (const e of [
      { field: 'height', text: '48' },
      { field: 'heightLabel', text: 'EV' },
    ] as const) {
      const r = heightNoteEdit(store.getState().objects, EV, e);
      store.applyEdit([(r as { ok: true; change: never }).change]);
    }
    const objects = () => store.getState().objects as Map<string, ObjectValue>;
    expect(textsOf(itemsOf(objects(), EV)).map((t) => t.text)).toEqual(['EV']);
    const on = heightNoteEdit(store.getState().objects, EV, { field: 'heightNote', value: true });
    store.applyEdit([(on as { ok: true; change: never }).change]);
    const texts = textsOf(itemsOf(objects(), EV));
    expect(texts.map((t) => t.text)).toEqual(['EV', 'EV +48"']);
    const note = texts[1]!;
    // Right of the box's right edge (x 66), on the box's centre line (y 3).
    expect(note.at.y).toBe(3);
    expect(note.at.x - (note.widthPt * PT_TO_MODEL_IN) / 2).toBeGreaterThan(66);
  });
});
