// EZD-3111 (2.5D build spec "Takeoff > Building materials": "Electrical boxes: one per device by box type";
// AC-EZD-3111-1 to -3; vault/build/assumptions/EZD-3111.md). Expected counts are the ACs'.
import { describe, expect, it } from 'vitest';
import { createdItems } from '../cabinets/created-items';
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type ModelObject,
  type StoredObject,
} from '../schema';
import { LEVEL_1, wallObj } from '../walls/test-utils/fixtures';
import {
  countTakeoff,
  deviceBoxType,
  TAKEOFF_BOX_TYPES,
  type TakeoffCountLine,
  type TakeoffCountSettings,
} from './counts';
import { deviceDiscipline } from '../electrical/device-kinds';

const SETTINGS: TakeoffCountSettings = { countertopWaste: null, wireSlack: 15 };
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const stored = (o: ModelObject): StoredObject =>
  ({
    id: o.id,
    type: o.type,
    schema_version: CURRENT_SCHEMA_VERSION,
    data: o.data,
  }) as StoredObject;
const valid = (objects: readonly ModelObject[]): ModelObject[] =>
  objects.map((o) => {
    const r = parseStoredObject(stored(o));
    if (!r.ok) throw new Error(`fixture object ${o.id} does not parse`);
    return r.object;
  });

const boxes = (lines: readonly TakeoffCountLine[]) => lines.filter((l) => l.item === 'box');
const boxQty = (lines: readonly TakeoffCountLine[], type: string) =>
  boxes(lines)
    .filter((l) => l.key === type)
    .reduce((s, l) => s + l.qty, 0);
const totalBoxes = (lines: readonly TakeoffCountLine[]) =>
  boxes(lines).reduce((s, l) => s + l.qty, 0);

// One wall (0,0) to (240,0), 4 1/2" thick to its right; the room side is its left face (north).
const WALL = uid(0x3111_01);
const wall = wallObj(WALL, { x: 0, y: 0 }, { x: 240, y: 0 }, { thicknessSide: 'right' });

type Host = 'wall' | 'ceiling' | 'floor' | 'none';
const device = (
  n: number,
  kind: string,
  host: Host,
  x: number,
  opts: { status?: 'new' | 'existing' | 'demo'; catalogItemId?: string } = {},
) =>
  ({
    id: uid(n),
    type: 'device',
    data: {
      geometry:
        host === 'wall'
          ? {
              host: {
                kind: 'wall',
                wallId: WALL,
                side: 'left',
                offset: x,
                height: kind.startsWith('switch') ? 48 : 16,
              },
            }
          : host === 'none'
            ? { point: { x, y: 60 } }
            : { point: { x, y: 60 }, host: { kind: host } },
      status: opts.status ?? 'new',
      level: LEVEL_1,
      attributes: {
        kind,
        ...(opts.catalogItemId === undefined ? {} : { catalogItemId: opts.catalogItemId }),
      },
    },
  }) as ModelObject;

const acOneModel = () =>
  valid([
    wall,
    device(0x10, 'receptacle_duplex', 'wall', 20),
    device(0x11, 'receptacle_duplex', 'wall', 80),
    device(0x12, 'receptacle_duplex', 'wall', 140),
    device(0x13, 'switch_single', 'wall', 30),
    device(0x14, 'switch_3way', 'wall', 200),
    device(0x20, 'recessed_light', 'ceiling', 40),
    device(0x21, 'recessed_light', 'ceiling', 90),
    device(0x22, 'recessed_light', 'ceiling', 150),
    device(0x23, 'recessed_light', 'ceiling', 200),
    device(0x30, 'ceiling_fan', 'ceiling', 120),
    device(0x40, 'receptacle_floor', 'floor', 100),
  ]);

describe('EZD-3111 AC-EZD-3111-1: boxes by box type', () => {
  it('three wall receptacles, two switches, four recessed lights, a ceiling fan and a floor receptacle give 5 wall, 4 ceiling, 1 fan-rated and 1 floor box', () => {
    const lines = countTakeoff(acOneModel(), SETTINGS);
    expect(boxQty(lines, 'wall')).toBe(5);
    expect(boxQty(lines, 'ceiling')).toBe(4);
    expect(boxQty(lines, 'fan_rated')).toBe(1);
    expect(boxQty(lines, 'floor')).toBe(1);
    expect(totalBoxes(lines)).toBe(11);
  });

  it('each box line is the electrician’s, counted each, with its devices as sources, in box type order', () => {
    const lines = boxes(countTakeoff(acOneModel(), SETTINGS));
    expect(lines.map((l) => l.key)).toEqual(['wall', 'ceiling', 'fan_rated', 'floor']);
    for (const l of lines) {
      expect(l.trade).toBe('electrical');
      expect(l.unit).toBe('EA');
      expect(l.total).toBe(l.qty);
      expect(l.sourceIds.length).toBe(l.qty);
    }
    expect(lines.find((l) => l.key === 'fan_rated')!.sourceIds).toEqual([uid(0x30)]);
    expect(lines.find((l) => l.key === 'floor')!.sourceIds).toEqual([uid(0x40)]);
  });

  it('a run-side device takes a wall box', () => {
    const d = {
      id: uid(0x50),
      type: 'device',
      data: {
        geometry: {
          host: { kind: 'run_side', runId: uid(0x51), side: 'back', offset: 12, height: 40 },
        },
        status: 'new',
        level: LEVEL_1,
        attributes: { kind: 'receptacle_gfci' },
      },
    } as Extract<ModelObject, { type: 'device' }>;
    expect(deviceBoxType(d)).toBe('wall');
  });

  it('a device stored with no host reads as on the first host its kind may take', () => {
    const [light, duplex] = valid([
      device(0x60, 'recessed_light', 'none', 10),
      device(0x61, 'receptacle_duplex', 'none', 20),
    ]) as Extract<ModelObject, { type: 'device' }>[];
    expect(deviceBoxType(light!)).toBe('ceiling');
    expect(deviceBoxType(duplex!)).toBe('wall');
  });

  it('a catalog item that names its own box type gives that box instead', () => {
    const ITEM = uid(0x70);
    const objects = valid([
      wall,
      device(0x71, 'recessed_light', 'ceiling', 40, { catalogItemId: ITEM }),
      device(0x72, 'recessed_light', 'ceiling', 90),
    ]);
    const lines = countTakeoff(objects, {
      ...SETTINGS,
      boxTypeByItem: { [ITEM.toLowerCase()]: 'fan_rated' },
    });
    expect(boxQty(lines, 'fan_rated')).toBe(1);
    expect(boxQty(lines, 'ceiling')).toBe(1);
  });
});

describe('EZD-3111 AC-EZD-3111-2: a dishwasher’s created items', () => {
  it('the dedicated connection a placed dishwasher creates adds 1 wall box; its supply and drain add none', () => {
    const base = valid([wall, device(0x80, 'receptacle_duplex', 'wall', 200)]);
    const appliance = {
      id: uid(0x81),
      type: 'fixture',
      data: {
        geometry: { center: { x: 60, y: 12 }, axis: { x: -1, y: 0 } },
        status: 'new',
        level: LEVEL_1,
        attributes: { kind: 'dishwasher', width: 24, depth: 24, catalogItemId: null },
      },
    } as Extract<ModelObject, { type: 'fixture' }>;
    let n = 0;
    const made = createdItems({
      appliance,
      creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
      electrical: { va: 1200, volts: 120, dedicated: true },
      objects: base,
      circuitName: 'Dishwasher',
      newId: () => uid(0x90 + ++n),
      status: 'new',
    });
    const placed = valid([...base, appliance, ...made]);
    const before = countTakeoff(base, SETTINGS);
    const after = countTakeoff(placed, SETTINGS);
    expect(boxQty(before, 'wall')).toBe(1);
    expect(boxQty(after, 'wall')).toBe(2);
    expect(totalBoxes(after) - totalBoxes(before)).toBe(1);
    // The new wall box is the created dedicated receptacle's, not the supply's or the drain's.
    const receptacle = made.find(
      (o) => o.type === 'device' && o.data.attributes.kind === 'receptacle_dedicated',
    )!;
    const points = made.filter((o) => o.type === 'utility_point').map((o) => o.id);
    expect(points.length).toBe(2);
    const sources = boxes(after).flatMap((l) => l.sourceIds);
    expect(sources).toContain(receptacle.id);
    for (const id of points) expect(sources).not.toContain(id);
  });
});

describe('EZD-3111 AC-EZD-3111-3: Demo devices add no box; one box per electrical and lighting device', () => {
  it('a Demo device adds no box', () => {
    const live = valid([wall, device(0xa0, 'receptacle_duplex', 'wall', 20)]);
    const withDemo = valid([
      ...live,
      device(0xa1, 'receptacle_duplex', 'wall', 60, { status: 'demo' }),
      device(0xa2, 'recessed_light', 'ceiling', 60, { status: 'demo' }),
    ]);
    const lines = countTakeoff(withDemo, SETTINGS);
    expect(totalBoxes(lines)).toBe(totalBoxes(countTakeoff(live, SETTINGS)));
    expect(totalBoxes(lines)).toBe(1);
    const sources = boxes(lines).flatMap((l) => l.sourceIds);
    expect(sources).not.toContain(uid(0xa1));
    expect(sources).not.toContain(uid(0xa2));
  });

  it('the number of boxes equals the number of non-demo electrical and lighting devices; a plumbing device (ice maker box) gets none', () => {
    const objects = valid([
      ...acOneModel(),
      device(0xb0, 'receptacle_gfci', 'wall', 60, { status: 'existing' }),
      device(0xb1, 'wall_sconce', 'wall', 110),
      device(0xb2, 'smoke_detector', 'ceiling', 20),
      device(0xb3, 'pendant', 'ceiling', 180),
      device(0xb4, 'data', 'wall', 170, { status: 'demo' }),
      device(0xb5, 'ice_maker_box', 'wall', 220),
    ]);
    const counted = objects.filter(
      (o) =>
        o.type === 'device' &&
        o.data.status !== 'demo' &&
        deviceDiscipline(o.data.attributes.kind) !== 'plumbing',
    );
    // 11 (AC 1) + the existing GFCI, the sconce, the smoke detector and the pendant.
    expect(counted.length).toBe(15);
    const lines = countTakeoff(objects, SETTINGS);
    expect(totalBoxes(lines)).toBe(15);
    expect(boxes(lines).flatMap((l) => l.sourceIds)).not.toContain(uid(0xb5));
    for (const l of boxes(lines)) expect(TAKEOFF_BOX_TYPES).toContain(l.key);
  });

  it('in the New scope, only New devices have boxes', () => {
    const objects = valid([
      wall,
      device(0xc0, 'receptacle_duplex', 'wall', 20),
      device(0xc1, 'receptacle_duplex', 'wall', 60, { status: 'existing' }),
    ]);
    expect(totalBoxes(countTakeoff(objects, SETTINGS, { scope: 'new' }))).toBe(1);
    expect(totalBoxes(countTakeoff(objects, SETTINGS))).toBe(2);
  });
});
