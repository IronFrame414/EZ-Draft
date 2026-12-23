// EZD-602 AC-EZD-602-1 "Each device type places with its attributes." Expected kinds and attributes come from the
// spec, never the code: S06 Controls "Receptacle ... Attributes: circuit, GFCI/AFCI, type (duplex, 240V)", "Switch |
// Places single, 3-way, dimmer switches", "Light | Places lights (same objects as RCP)", "Low voltage | Places data,
// TV, doorbell, speakers", "Smoke/CO, Fan | Places detectors and fans | Same objects as RCP"; phase-06 EZD-602 "low
// voltage (data, TV, doorbell, speakers, cameras, Wi-Fi APs)"; "right-click (assign circuit, GFCI/AFCI, delete)".
import { describe, expect, it } from 'vitest';
import { SAMPLE_KITCHEN_INSIDE_DEPTH, sampleKitchenModel } from '@ezdraft/geometry';
import { MOUNTING_DEFAULTS } from '@ezdraft/geometry/electrical';
import { createT } from '../../lib/messages';
import type { MessageParams } from '../../lib/messages/types';
import { en, type MessageKey } from '../../server/messages/catalogs/en';
import { effectiveDefaults } from '../../lib/defaults/values';
import { createModelStore } from '../model/model-store';
import { F1, idSeq, uid } from '../tools/test-utils/fixtures';
import {
  assignCircuitChanges,
  deleteDeviceChanges,
  placeToolbarDevice,
  protectionChanges,
  toolbarDeviceReceiver,
} from './device-toolbar';
import { electricalObjects } from './test-fixture';
import { chosenKind, DEVICE_TOOLBAR_ITEMS, type DeviceToolbarItem } from './toolbar-items';
import { createElectricalToolbar } from './toolbar-state';

const AT = { x: 40, y: 60 };

// Every toolbar item and the kinds the spec names for it.
const SPEC_KINDS: readonly (readonly [DeviceToolbarItem, readonly string[]])[] = [
  ['receptacle', ['receptacle_duplex', 'receptacle_240v']],
  ['switch', ['switch_single', 'switch_3way', 'switch_dimmer']],
  ['light', ['recessed_light']],
  ['low-voltage', ['data', 'tv', 'doorbell', 'speaker', 'camera', 'wifi_ap']],
  ['detector', ['smoke_detector', 'co_detector', 'smoke_co_detector']],
  ['fan', ['ceiling_fan']],
  // EZD-671 (phase-58 EZD-671 "An EV charger item on the S06 device toolbar").
  ['ev-charger', ['ev_charger']],
  // EZD-668 (phase-58 EZD-668 "A Disconnect item on the S06 device toolbar beside Panel").
  ['disconnect', ['disconnect']],
];

// EZD-3022: the spec table's heights to centre, by toolbar kind (receptacle 16, 240 V as a dedicated receptacle 48,
// switches 48); the other toolbar kinds have none.
const SPEC_HEIGHT: Readonly<Record<string, number>> = {
  receptacle_duplex: 16,
  receptacle_240v: 48,
  switch_single: 48,
  switch_3way: 48,
  switch_dimmer: 48,
};

const place = (
  item: DeviceToolbarItem,
  kind: string,
  protection: 'gfci' | 'afci' | 'dual' | null = null,
) =>
  placeToolbarDevice(item, kind, AT, {
    level: F1,
    newId: () => uid(900),
    status: 'new',
    protection,
  });

describe('EZD-602 device toolbar placement', () => {
  it('the toolbar has Receptacle, Switch, Light, Low voltage, Smoke/CO, Fan, (EZD-671) EV charger and (EZD-668) Disconnect', () => {
    expect([...DEVICE_TOOLBAR_ITEMS]).toEqual(SPEC_KINDS.map(([i]) => i));
  });

  it('AC-1: each device type places as a device with its kind, at the click, on the floor, with the status', () => {
    for (const [item, kinds] of SPEC_KINDS)
      for (const kind of kinds) {
        const c = place(item, kind);
        expect(c, `${item} ${kind}`).not.toBeNull();
        expect(c!.id).toBe(uid(900));
        expect(c!.value).toEqual({
          type: 'device',
          schemaVersion: 9,
          // EZD-3022: a kind with a default mounting height stores it (spec "Device mounting defaults").
          data: {
            geometry: { point: AT },
            status: 'new',
            level: F1,
            attributes: SPEC_HEIGHT[kind] === undefined ? { kind } : { kind, height: SPEC_HEIGHT[kind] },
          },
        });
      }
  });

  it('AC-1: a receptacle places with its GFCI/AFCI', () => {
    for (const p of ['gfci', 'afci', 'dual'] as const) {
      const c = place('receptacle', 'receptacle_duplex', p);
      expect(c!.value!.data.attributes).toEqual({ kind: 'receptacle_duplex', protection: p, height: 16 });
    }
    expect(place('receptacle', 'receptacle_240v', 'gfci')!.value!.data.attributes).toEqual({
      kind: 'receptacle_240v',
      protection: 'gfci',
      height: 48,
    });
  });

  it('only a receptacle takes the toolbar GFCI/AFCI', () => {
    expect(place('switch', 'switch_single', 'gfci')!.value!.data.attributes).toEqual({
      kind: 'switch_single',
      height: 48,
    });
  });

  it('a kind of another item is refused', () => {
    expect(place('switch', 'receptacle_duplex')).toBeNull();
    expect(place('light', 'ceiling_fan')).toBeNull();
  });

  it('a click with an item armed places that item’s chosen kind and selects it, one undo step', () => {
    const store = createModelStore({ objects: electricalObjects() });
    const toolbar = createElectricalToolbar();
    const selected: string[][] = [];
    const receive = toolbarDeviceReceiver({
      store,
      toolbar,
      chosenFloor: () => F1,
      newStatus: () => 'demo',
      newId: idSeq(950),
      select: (ids) => selected.push([...ids]),
      onMessage: () => {},
    });
    const click = { kind: 'click', model: AT, screen: AT } as never;
    receive(click);
    expect(store.getState().objects.has(uid(950))).toBe(false); // nothing armed: nothing placed
    toolbar.press('switch');
    toolbar.set({ kinds: { switch: 'switch_3way' } });
    receive(click);
    const placed = store.getState().objects.get(uid(950))!;
    expect(placed.data).toEqual({
      geometry: { point: AT },
      status: 'demo',
      level: F1,
      attributes: { kind: 'switch_3way', height: 48 },
    });
    expect(selected).toEqual([[uid(950)]]);
    store.undo(); // one undo removes it
    expect(store.getState().objects.has(uid(950))).toBe(false);
  });

  it('pressing the armed item again disarms it; each item starts on its first kind', () => {
    const t = createElectricalToolbar();
    t.press('receptacle');
    expect(t.get().armed).toBe('receptacle');
    expect(chosenKind(t.get().kinds, 'receptacle')).toBe('receptacle_duplex');
    expect(chosenKind(t.get().kinds, 'switch')).toBe('switch_single');
    t.press('receptacle');
    expect(t.get().armed).toBeNull();
  });
});

describe('EZD-602 right-click edits', () => {
  // test-fixture: device uid(303) is a CO detector on no circuit; circuit uid(202) is 14 Small appl. 2.
  const objects = electricalObjects();
  const DEV = uid(303);

  it('assign to circuit sets the circuit, and No circuit clears it', () => {
    const on = assignCircuitChanges(objects, [DEV], uid(202))!;
    expect(on[0]!.value!.data.attributes).toEqual({ kind: 'co_detector', circuit: uid(202) });
    const off = assignCircuitChanges(objects, [uid(301)], null)!;
    expect(off[0]!.value!.data.attributes).toMatchObject({ circuit: null });
  });

  it('assign refuses an id that is not a circuit', () => {
    expect(assignCircuitChanges(objects, [DEV], uid(301))).toBeNull();
  });

  it('set GFCI/AFCI sets the device’s own protection', () => {
    const c = protectionChanges(objects, [DEV], 'afci')!;
    expect(c[0]!.value!.data.attributes).toEqual({ kind: 'co_detector', protection: 'afci' });
    expect(protectionChanges(objects, [DEV], null)![0]!.value!.data.attributes).toEqual({
      kind: 'co_detector',
      protection: null,
    });
  });

  it('delete removes the devices only', () => {
    expect(deleteDeviceChanges(objects, [DEV, uid(202)])).toEqual([{ id: DEV, value: null }]);
  });
});

// EZD-3022 AC-EZD-3022-2 and AC-EZD-3022-3: the project's mounting_switch (a per-project Defaults row, EZD-3003) is the height a
// switch placed in that project stores; another project of the same company keeps the spec's 48". Expected numbers:
// the AC's 44 and the spec's 48.
describe('EZD-3022 placed devices store the project default height', () => {
  const company = {};
  const placeSwitch = (mounting: () => Readonly<Record<string, unknown>>, id: number) => {
    const store = createModelStore({ objects: electricalObjects() });
    const toolbar = createElectricalToolbar();
    const receive = toolbarDeviceReceiver({
      store,
      toolbar,
      chosenFloor: () => F1,
      newStatus: () => 'new',
      newId: idSeq(id),
      select: () => {},
      onMessage: () => {},
      mounting,
    });
    toolbar.press('switch');
    receive({ kind: 'click', model: AT, screen: AT } as never);
    return store;
  };
  const heightOf = (store: ReturnType<typeof createModelStore>, id: number) =>
    (store.getState().objects.get(uid(id))!.data.attributes as { height?: number }).height;

  it('AC-EZD-3022-2: mounting_switch 44 in one project; the other project of the same company stays at 48', () => {
    const a = effectiveDefaults(company, { mounting_switch: 44 });
    const b = effectiveDefaults(company, {});
    expect(heightOf(placeSwitch(() => a, 960), 960)).toBe(44);
    expect(heightOf(placeSwitch(() => b, 970), 970)).toBe(48);
  });

  it('AC-EZD-3022-3: changing the default after placing leaves the placed device’s height', () => {
    let current = effectiveDefaults(company, { mounting_switch: 44 });
    const store = createModelStore({ objects: electricalObjects() });
    const toolbar = createElectricalToolbar();
    const receive = toolbarDeviceReceiver({
      store,
      toolbar,
      chosenFloor: () => F1,
      newStatus: () => 'new',
      newId: idSeq(980),
      select: () => {},
      onMessage: () => {},
      mounting: () => current,
    });
    toolbar.press('switch');
    receive({ kind: 'click', model: AT, screen: AT } as never);
    current = effectiveDefaults(company, { mounting_switch: 50 });
    receive({ kind: 'click', model: AT, screen: AT } as never);
    expect(heightOf(store, 980)).toBe(44);
    expect(heightOf(store, 981)).toBe(50);
  });

  it('the registry rows start at the numbers the lookup falls back to', () => {
    const none = effectiveDefaults({}, {});
    for (const [key, inches] of Object.entries(MOUNTING_DEFAULTS)) expect(none[key], key).toBe(inches);
  });
});

// EZD-3023 AC-EZD-3023-1 to -4: the over-counter rule at the toolbar's click, on the sample kitchen. Expected values
// are the spec's: "Receptacle over a counter | Counter top + 6" (42" at a 36" counter), and type becomes GFCI",
// receptacle 16" AFF, counter top = base box + 1 1/2" (so 37 1/2 at a 36" base, + 6 = 43 1/2), and the placement
// message "Over the counter: set to 42" and changed to GFCI" (UI requirements > Behavior). The sample kitchen's north
// wall runs west to east along y 169 1/2 with the room on its south (right) face; its base row is B18 0-18, RNG30
// 18-48 (no counter), B18 48-66 ...; the west wall runs south to north along x 0 with no cabinets.
describe('EZD-3023 over-counter receptacle at placement', () => {
  const D = SAMPLE_KITCHEN_INSIDE_DEPTH;
  const kitchenStore = () =>
    createModelStore({
      objects: new Map(
        sampleKitchenModel().map((o) => [
          o.id,
          {
            type: o.type,
            schemaVersion: o.schema_version,
            data: o.data as Record<string, unknown>,
          },
        ]),
      ),
    });
  const wallAt = (
    store: ReturnType<typeof createModelStore>,
    test: (g: { start: { x: number; y: number }; end: { x: number; y: number } }) => boolean,
  ) => {
    for (const [id, v] of store.getState().objects)
      if (v.type === 'wall' && test((v.data as { geometry: Parameters<typeof test>[0] }).geometry))
        return { id, value: v };
    throw new Error('wall');
  };
  const northOf = (store: ReturnType<typeof createModelStore>) =>
    wallAt(store, (g) => g.start.y === D && g.end.y === D);
  const levelOf = (store: ReturnType<typeof createModelStore>) =>
    (northOf(store).value.data as { level: string }).level;
  const placeAt = (
    store: ReturnType<typeof createModelStore>,
    at: { x: number; y: number },
    id: number,
  ) => {
    const toolbar = createElectricalToolbar();
    const messages: unknown[][] = [];
    const receive = toolbarDeviceReceiver({
      store,
      toolbar,
      chosenFloor: () => levelOf(store),
      newStatus: () => 'new',
      newId: idSeq(id),
      select: () => {},
      onMessage: (...args) => messages.push(args),
      mounting: () => ({}),
    });
    toolbar.press('receptacle');
    receive({ kind: 'click', model: at, screen: at } as never);
    const placed = store.getState().objects.get(uid(id));
    return { attributes: placed?.data.attributes as Record<string, unknown> | undefined, messages };
  };

  it('AC-EZD-3023-1: a duplex placed on the north wall over the first B18 is 42" as receptacle_gfci, with the notice', () => {
    const store = kitchenStore();
    const r = placeAt(store, { x: 9, y: D - 1.5 }, 990);
    expect(r.attributes).toEqual({ kind: 'receptacle_gfci', height: 42 });
    expect(r.messages).toEqual([['office.ceiling.device.over_counter', { height: '42' }]]);
    // The editor's toast writes it through the app's formatter (ToastList: t(message, params)).
    const [key, params] = r.messages[0] as [MessageKey, MessageParams];
    expect(createT('en', en)(key, params)).toBe('Over the counter: set to 42" and changed to GFCI');
  });

  it('AC-EZD-3023-2: a duplex placed on the west wall away from any counter is 16" as receptacle_duplex, with no notice', () => {
    const store = kitchenStore();
    const r = placeAt(store, { x: 1, y: 37.75 }, 991);
    expect(r.attributes).toEqual({ kind: 'receptacle_duplex', height: 16 });
    expect(r.messages).toEqual([]);
  });

  it('AC-EZD-3023-3: over RNG30 it is 16" and a duplex; at a 36" north base height it lands at 43 1/2"', () => {
    const store = kitchenStore();
    const r = placeAt(store, { x: 33, y: D - 1.5 }, 992);
    expect(r.attributes).toEqual({ kind: 'receptacle_duplex', height: 16 });
    expect(r.messages).toEqual([]);
    setNorthBase(store, 36);
    const high = placeAt(store, { x: 9, y: D - 1.5 }, 993);
    expect(high.attributes).toEqual({ kind: 'receptacle_gfci', height: 43.5 });
    expect(high.messages).toEqual([['office.ceiling.device.over_counter', { height: '43 1/2' }]]);
  });

  it("AC-EZD-3023-4: changing the wall's base height to 36 afterwards leaves the receptacle at 42 and its kind", () => {
    const store = kitchenStore();
    placeAt(store, { x: 9, y: D - 1.5 }, 994);
    setNorthBase(store, 36);
    expect(store.getState().objects.get(uid(994))!.data.attributes).toEqual({
      kind: 'receptacle_gfci',
      height: 42,
    });
  });

  it('a click on no wall keeps the default; the wall face found is the one nearer the click', () => {
    const store = kitchenStore();
    expect(placeAt(store, { x: 70, y: 100 }, 995).attributes).toEqual({
      kind: 'receptacle_duplex',
      height: 16,
    });
    // Just past the north wall's outside face (4 1/2" thick, laid outside): the outside face, no counter there.
    expect(placeAt(store, { x: 9, y: D + 6 }, 996).attributes).toEqual({
      kind: 'receptacle_duplex',
      height: 16,
    });
  });

  function setNorthBase(store: ReturnType<typeof createModelStore>, base: number) {
    const north = northOf(store);
    const data = north.value.data as { attributes: Record<string, unknown> };
    store.applyEdit([
      {
        id: north.id,
        value: {
          ...north.value,
          data: {
            ...north.value.data,
            attributes: { ...data.attributes, cabinetHeights: { base, wallTop: 84 } },
          },
        },
      },
    ]);
  }
});
