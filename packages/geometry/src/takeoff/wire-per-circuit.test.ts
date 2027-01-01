// EZD-3112 (2.5D build spec "Takeoff > Building materials" wire; audit decision on spec Q2: one homerun per circuit to
// the panel and device-to-device runs within it, never a panel run per device; AC-EZD-3112-1 to -4). Every expected
// number is the ACs' or worked by hand here from the wire rule (path along the walls from the panel through the
// circuit's devices, the panel's rise once, each device's rise twice, x (1 + slack)), never from running the code.
import { describe, expect, it } from 'vitest';
import { createdItems } from '../cabinets/created-items';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type ModelObject,
  type StoredObject,
} from '../schema';
import { LEVEL_1, wallObj } from '../walls/test-utils/fixtures';
import { countTakeoff, type TakeoffCountLine, type TakeoffCountSettings } from './counts';

const SETTINGS: TakeoffCountSettings = { countertopWaste: null, wireSlack: 15 };
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

type Device = Extract<ModelObject, { type: 'device' }>;
type Circuit = Extract<ModelObject, { type: 'circuit' }>;
type Panel = Extract<ModelObject, { type: 'panel' }>;

const stored = (o: ModelObject): StoredObject =>
  ({
    id: o.id,
    type: o.type,
    schema_version: CURRENT_SCHEMA_VERSION,
    data: o.data,
  }) as StoredObject;
const valid = (objects: readonly (ModelObject | StoredObject)[]): ModelObject[] =>
  objects.map((o) => {
    const r = parseStoredObject('schema_version' in o ? o : stored(o));
    if (!r.ok) throw new Error(`fixture object ${o.id} does not parse: ${r.issue.issue}`);
    return r.object;
  });
const wires = (lines: readonly TakeoffCountLine[]) => lines.filter((l) => l.item === 'wire');

const panel = (id: string, point: { x: number; y: number }, level = LEVEL_1): Panel =>
  ({
    id,
    type: 'panel',
    data: {
      geometry: { point },
      status: 'new',
      level,
      attributes: {
        name: 'Panel A',
        parentPanel: null,
        serviceSize: null,
        mainBreaker: null,
        spaces: null,
      },
    },
  }) as Panel;
const circuit = (
  id: string,
  panelId: string,
  space: number,
  order: string[],
  status: 'new' | 'existing' | 'demo' = 'new',
  level = LEVEL_1,
): Circuit =>
  ({
    id,
    type: 'circuit',
    data: {
      status,
      level,
      attributes: {
        panel: panelId,
        space,
        poles: 1,
        name: `Circuit ${space}`,
        breaker: 20,
        protection: null,
        dedicated: false,
        load: 0,
        order,
      },
    },
  }) as Circuit;

// AC-1's wall: (0,0) to (240,0), 96" high, its thickness to the right so its left face is the stored line.
const WALL = uid(0x3112_01);
const wall = (() => {
  const w = wallObj(WALL, { x: 0, y: 0 }, { x: 240, y: 0 }, { thicknessSide: 'right' });
  w.data.attributes.height = 96;
  return w;
})();
const PANEL = uid(0x3112_02);
const receptacle = (n: number, offset: number, circuitId: string | null): Device =>
  ({
    id: uid(n),
    type: 'device',
    data: {
      geometry: { host: { kind: 'wall', wallId: WALL, side: 'left', offset, height: 16 } },
      status: 'new',
      level: LEVEL_1,
      attributes: {
        kind: 'receptacle_duplex',
        ...(circuitId === null ? {} : { circuit: circuitId }),
      },
    },
  }) as Device;

// One wall, the panel at 24" along it, receptacles at the given offsets on one circuit.
const C1 = uid(0x3112_a1);
const oneCircuit = (offsets: readonly number[]) => {
  const devs = offsets.map((x, i) => receptacle(0x3112_d1 + i, x, C1));
  return {
    devs,
    objects: valid([
      wall,
      panel(PANEL, { x: 24, y: 0 }),
      ...devs,
      circuit(
        C1,
        PANEL,
        1,
        devs.map((d) => d.id),
      ),
    ]),
  };
};

describe('EZD-3112 AC-EZD-3112-1: one wire line per circuit, one homerun', () => {
  it('a panel at 24" and receptacles at 72", 120" and 168" at 16" on one circuit give one line of 55.0 LF, 64 LF with slack', () => {
    // Path 48 + 48 + 48 = 144"; panel rise 96 - 60 = 36"; device rises 3 x 2 x (96 - 16) = 480"; 660" = 55.0 LF;
    // x 1.15 = 63.25 -> 64 LF. A run per device would be 48 + 96 + 144 = 288" of path: 804" = 67.0 LF, not this.
    const { devs, objects } = oneCircuit([72, 120, 168]);
    expect(wires(countTakeoff(objects, SETTINGS))).toEqual<TakeoffCountLine[]>([
      {
        roomId: null,
        roomName: null,
        trade: 'electrical',
        item: 'wire',
        key: C1,
        unit: 'LF',
        qty: 55,
        waste: { material: 'wire', pct: 15 },
        total: 64,
        count: null,
        sourceIds: [C1, PANEL, ...devs.map((d) => d.id)],
      },
    ]);
    expect(wires(countTakeoff(objects, SETTINGS))[0]!.qty).not.toBe(67);
  });
});

describe('EZD-3112 AC-EZD-3112-2: two circuits give two lines; a circuit with no device none', () => {
  it('each circuit on the same panel has its own single run', () => {
    // Circuit 1: receptacles at 72" and 120": path 48 + 48 = 96", rise 36 + 2 x 2 x 80 = 356"; 452" = 37.67 -> 37.7
    // LF; x 1.15 = 43.32 -> 44 LF. Circuit 2: the receptacle at 168": path 144", rise 36 + 160 = 196"; 340" = 28.33
    // -> 28.4 LF; x 1.15 = 32.58 -> 33 LF. Circuit 3 has no device.
    const C2 = uid(0x3112_a2);
    const C3 = uid(0x3112_a3);
    const a = receptacle(0x3112_e1, 72, C1);
    const b = receptacle(0x3112_e2, 120, C1);
    const c = receptacle(0x3112_e3, 168, C2);
    const objects = valid([
      wall,
      panel(PANEL, { x: 24, y: 0 }),
      a,
      b,
      c,
      circuit(C1, PANEL, 1, [a.id, b.id]),
      circuit(C2, PANEL, 2, [c.id]),
      circuit(C3, PANEL, 3, []),
    ]);
    const w = wires(countTakeoff(objects, SETTINGS));
    expect(w.map((l) => [l.key, l.qty, l.total, l.sourceIds])).toEqual([
      [C1, 37.7, 44, [C1, PANEL, a.id, b.id]],
      [C2, 28.4, 33, [C2, PANEL, c.id]],
    ]);
    expect(w.some((l) => l.key === C3)).toBe(false);
  });
});

describe('EZD-3112 AC-EZD-3112-4: moving a receptacle', () => {
  it('12" farther between its neighbours leaves the line; the last one 12" farther adds 1.0 LF before slack', () => {
    const base = wires(countTakeoff(oneCircuit([72, 120, 168]).objects, SETTINGS))[0]!;
    const middle = wires(countTakeoff(oneCircuit([72, 132, 168]).objects, SETTINGS))[0]!;
    const last = wires(countTakeoff(oneCircuit([72, 120, 180]).objects, SETTINGS))[0]!;
    expect(middle.qty).toBe(base.qty);
    expect(middle.total).toBe(base.total);
    // 672" = 56.0 LF; x 1.15 = 64.4 -> 65 LF.
    expect(base.qty).toBe(55);
    expect(last.qty).toBe(56);
    expect(last.total).toBe(65);
  });
});

describe('EZD-3112: heights on the run', () => {
  it('a ceiling-hosted device has no rise, even of a kind usually on the wall', () => {
    // The panel at 24", a ceiling-hosted duplex receptacle (usually 16") at (72,0): path 48", panel rise 36"; the
    // receptacle is at the ceiling, no rise. 84" = 7.0 LF; x 1.15 = 8.05 -> 9 LF.
    const ceilingBox = {
      id: uid(0x3112_f1),
      type: 'device',
      data: {
        geometry: { point: { x: 72, y: 0 }, host: { kind: 'ceiling' } },
        status: 'new',
        level: LEVEL_1,
        attributes: { kind: 'receptacle_duplex', circuit: C1 },
      },
    } as Device;
    const objects = valid([
      wall,
      panel(PANEL, { x: 24, y: 0 }),
      ceilingBox,
      circuit(C1, PANEL, 1, [ceilingBox.id]),
    ]);
    const [line] = wires(countTakeoff(objects, SETTINGS));
    expect([line!.qty, line!.total]).toEqual([7, 9]);
  });

  it("a wall-hosted device takes its host height, not its kind's usual height", () => {
    // A switch (usual 48") hosted at 16" at 72": path 48", rises 36 + 2 x 80 = 196"; 244" = 20.33 -> 20.4 LF.
    const sw = {
      ...receptacle(0x3112_f2, 72, C1),
    } as Device;
    sw.data.attributes.kind = 'switch_single';
    const objects = valid([
      wall,
      panel(PANEL, { x: 24, y: 0 }),
      sw,
      circuit(C1, PANEL, 1, [sw.id]),
    ]);
    expect(wires(countTakeoff(objects, SETTINGS))[0]!.qty).toBe(20.4);
  });
});

describe('EZD-3112 AC-EZD-3112-3: the sample kitchen with its circuits', () => {
  // The sample kitchen's devices in model order: north GFCI x 4, west switch, west receptacles at 79.75 and 37.75,
  // east refrigerator receptacle, south 3-way switch, south receptacle, recessed lights x 4.
  const build = () => {
    const kitchen = valid(sampleKitchenModel() as StoredObject[]);
    const level = kitchen.find((o) => o.type === 'floor')!.id;
    const devs = kitchen.filter((o): o is Device => o.type === 'device');
    expect(devs.length).toBe(14);
    const id = (n: number) => uid(0x3112_100 + n);
    const P = id(0);
    // On the east wall's line, below the refrigerator receptacle.
    const pnl = panel(P, { x: 145.5, y: 100 }, level);
    const counter = id(1);
    const west = id(2);
    const lights = id(3);
    const fridge = id(4);
    const empty = id(5);
    const on = (ds: Device[], c: string) => ds.forEach((d) => (d.data.attributes.circuit = c));
    // The counter circuit in a stored order that is not model order: last GFCI first.
    const counterOrder = [devs[3]!, devs[2]!, devs[1]!, devs[0]!];
    on(counterOrder, counter);
    const westDevs = [devs[5]!, devs[6]!, devs[9]!];
    on(westDevs, west);
    // Lights: no stored order, so model order.
    const lightDevs = [devs[4]!, devs[8]!, ...devs.slice(10)];
    on(lightDevs, lights);
    on([devs[7]!], fridge);
    const circuits = [
      circuit(
        counter,
        P,
        1,
        counterOrder.map((d) => d.id),
        'new',
        level,
      ),
      circuit(
        west,
        P,
        2,
        westDevs.map((d) => d.id),
        'existing',
        level,
      ),
      circuit(lights, P, 3, [], 'new', level),
      circuit(fridge, P, 4, [devs[7]!.id], 'demo', level),
      circuit(empty, P, 5, [], 'new', level),
    ];
    const base = valid([...kitchen, pnl, ...circuits]);
    // A dishwasher against the north wall creates its own circuit on the panel and a dedicated receptacle on it.
    const appliance = {
      id: id(6),
      type: 'fixture',
      data: {
        geometry: { center: { x: 100, y: 169.5 - 12 }, axis: { x: 1, y: 0 } },
        status: 'new',
        level,
        attributes: { kind: 'dishwasher', width: 24, depth: 24, catalogItemId: null },
      },
    } as Extract<ModelObject, { type: 'fixture' }>;
    let n = 10;
    const made = createdItems({
      appliance,
      creates: [{ kind: 'circuit' }],
      electrical: { va: 1200, volts: 120, dedicated: true },
      objects: base,
      circuitName: 'Dishwasher',
      newId: () => id(++n),
      status: 'new',
    });
    const created = made.find((o): o is Circuit => o.type === 'circuit')!;
    const dedicated = made.find((o): o is Device => o.type === 'device')!;
    expect(created).toBeDefined();
    expect(dedicated).toBeDefined();
    const objects = valid([...base, appliance, ...made]);
    return {
      objects,
      P,
      expected: [
        [counter, P, ...counterOrder.map((d) => d.id)],
        [west, P, ...westDevs.map((d) => d.id)],
        [lights, P, ...lightDevs.map((d) => d.id)],
        [created.id, P, dedicated.id],
      ],
    };
  };

  it('one wire line per non-demo circuit with a device, each sourced from the circuit, the panel and its devices in order', () => {
    const { objects, expected } = build();
    const w = wires(countTakeoff(objects, SETTINGS));
    const withDevice = objects.filter(
      (c) =>
        c.type === 'circuit' &&
        c.data.status !== 'demo' &&
        objects.some(
          (d) =>
            d.type === 'device' && d.data.status !== 'demo' && d.data.attributes.circuit === c.id,
        ),
    );
    expect(withDevice.length).toBe(4);
    expect(w.length).toBe(withDevice.length);
    expect(w.map((l) => l.sourceIds).sort()).toEqual(expected.map((e) => e).sort());
    for (const l of w) {
      expect(l.key).toBe(l.sourceIds[0]);
      expect(l.qty).toBeGreaterThan(0);
    }
  });

  it('in the new-work scope the Existing circuit gives no line', () => {
    const { objects, expected } = build();
    const w = wires(countTakeoff(objects, SETTINGS, { scope: 'new' }));
    expect(w.map((l) => l.key).sort()).toEqual(
      [expected[0]![0], expected[2]![0], expected[3]![0]].sort(),
    );
  });
});
