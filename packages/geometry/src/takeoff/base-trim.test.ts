// EZD-3100 (2.5D build spec "Takeoff > Finish and fixture quantities": "Base trim: inside lengths less door widths and
// floor-zone cabinet runs"; "Acceptance tests > Expected results": 25.3 LF; AC-EZD-3100-1 to -3;
// vault/build/assumptions/EZD-3100.md). Every expected number is worked by hand here, never from running the code.
//
// Sample kitchen (AC-EZD-3100-1): inside perimeter 2 x (145 1/2 + 169 1/2) = 630", less the 90" demo part of the south
// wall, less the 32" door, less the north run's floor zone (18 + 30 + 18 + 24 + 36 + 18 = 144"), less the east wall's
// REF36 and T2484 (36 + 24 = 60") = 304" / 12 = 25.33 -> 25.3 LF (to the nearest 0.1, not up to 25.4). With 10% trim
// waste: 334.4" / 12 = 27.87 -> 27.9 LF.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import {
  CURRENT_SCHEMA_VERSION,
  newRoomAttributes,
  parseStoredObject,
  type ModelObject,
  type OpeningData,
  type Point,
  type StoredObject,
} from '../schema';
import { createWallData } from '../walls/wall';
import { roomFinishTakeoff, type TakeoffSettings } from './takeoff';

const SETTINGS: TakeoffSettings = {
  waste: { tile: 10, drywall: 10, paint: 5, trim: 10 },
  pattern: { straight: 0, diagonal: 2, herringbone: 5 },
  tileBoxSqFt: 10,
  drywallSheetSqFt: 32,
  paintCoats: 2,
  paintSqFtPerGallon: 350,
};

const parse = (stored: readonly StoredObject[]): ModelObject[] =>
  stored.map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });
const sample = (): ModelObject[] => parse(sampleKitchenModel());

const trimOf = (objects: readonly ModelObject[], scope?: 'all' | 'new') => {
  const found = roomFinishTakeoff(objects, SETTINGS, scope === undefined ? {} : { scope }).filter(
    (l) => l.item === 'base_trim',
  );
  expect(found).toHaveLength(1);
  return found[0]!;
};

type Of<T extends ModelObject['type']> = Extract<ModelObject, { type: T }>;
const boxes = (objects: readonly ModelObject[]) =>
  objects.filter((o): o is Of<'cabinet_box'> => o.type === 'cabinet_box');
const byCode = (objects: readonly ModelObject[], code: string) =>
  boxes(objects).find((b) => b.data.attributes.code === code)!;
const withStatus = (o: ModelObject, status: 'existing' | 'demo' | 'new'): ModelObject =>
  ({ ...o, data: { ...o.data, status } }) as ModelObject;
const onRun = (o: ModelObject) => {
  const g = (o.data as { geometry?: { host?: { kind: string } } }).geometry;
  return g?.host?.kind === 'run';
};

describe('EZD-3100 sample kitchen base trim', () => {
  it('AC-EZD-3100-1: 630 - 90 demo - 32 door - 144 north run - 60 east wall = 304" = 25.3 LF', () => {
    const objects = sample();
    const room = objects.find((o) => o.type === 'room')!;
    const l = trimOf(objects);
    expect(l).toMatchObject({
      roomId: room.id,
      roomName: 'Kitchen',
      trade: 'trim',
      item: 'base_trim',
      unit: 'LF',
      qty: 25.3,
      waste: { material: 'trim', pct: 10 },
      total: 27.9,
      count: null,
    });
    expect(l.sourceIds[0]).toBe(room.id);
    const door = objects.find((o) => o.type === 'opening' && o.data.attributes.kind === 'door')!;
    expect(l.sourceIds).toContain(door.id);
    expect(l.sourceIds).toContain(byCode(objects, 'REF36').id);
    expect(l.sourceIds).toContain(byCode(objects, 'T2484').id);
    const demoWall = objects.find((o) => o.type === 'wall' && o.data.status === 'demo')!;
    expect(l.sourceIds).not.toContain(demoWall.id);
  });

  it('AC-EZD-3100-2: the island cabinets and the wall cabinets change nothing', () => {
    const objects = sample();
    const island = objects.filter(onRun).map((o) => o.id);
    expect(island).toHaveLength(3);
    const walls = boxes(objects)
      .filter((b) => b.data.attributes.group === 'wall')
      .map((b) => b.id);
    expect(walls.length).toBeGreaterThan(0);
    const l = trimOf(objects);
    for (const id of [...island, ...walls]) expect(l.sourceIds).not.toContain(id);
    const without = objects.filter((o) => !island.includes(o.id) && !walls.includes(o.id));
    expect(trimOf(without).qty).toBe(25.3);
  });

  it('AC-EZD-3100-2: a window takes nothing off, with the window or without it', () => {
    const objects = sample();
    const window = objects.find(
      (o): o is Of<'opening'> => o.type === 'opening' && o.data.attributes.kind === 'window',
    )!;
    expect(trimOf(objects).sourceIds).not.toContain(window.id);
    expect(trimOf(objects.filter((o) => o.id !== window.id)).qty).toBe(25.3);
  });

  it('a Demo door is not deducted: 304 + 32 = 336" = 28.0 LF', () => {
    const objects = sample().map((o) =>
      o.type === 'opening' && o.data.attributes.kind === 'door' ? withStatus(o, 'demo') : o,
    );
    expect(trimOf(objects).qty).toBe(28);
  });

  it('a Demo floor-zone cabinet is not deducted: REF36 demo gives 304 + 36 = 340" = 28.33 -> 28.3 LF', () => {
    const ref = byCode(sample(), 'REF36').id;
    const objects = sample().map((o) => (o.id === ref ? withStatus(o, 'demo') : o));
    const l = trimOf(objects);
    expect(l.qty).toBe(28.3);
    expect(l.sourceIds).not.toContain(ref);
  });
});

// AC-EZD-3100-3: a 120" x 96" room (inside faces), four walls with the thickness outside, one 32" door, no cabinets:
// (432 - 32) / 12 = 33.33 -> 33.3 LF (to the nearest 0.1, not up to 33.4); x 1.10 = 36.67 -> 36.7 LF.
describe('EZD-3100 a plain room', () => {
  const id = (n: number) => `e3100000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const LEVEL = id(1);
  const store = (n: number, type: string, data: unknown): StoredObject =>
    ({ id: id(n), type, schema_version: CURRENT_SCHEMA_VERSION, data }) as StoredObject;
  const wall = (n: number, start: Point, end: Point, thicknessSide: 'left' | 'right') => {
    const made = createWallData({ start, end, level: LEVEL, thicknessSide, status: 'new' });
    if (!made.ok) throw new Error('wall');
    return store(n, 'wall', made.data);
  };
  const opening = (
    n: number,
    kind: 'door' | 'cased_opening' | 'window',
    width: number,
    offset: number,
  ): StoredObject => {
    const data: OpeningData = {
      // On the south wall (id 2), which runs west to east from the origin, so the offset is the centre's x.
      geometry: { center: { x: offset, y: 0 }, hostWallId: id(2), axis: null, offset },
      status: 'new',
      level: LEVEL,
      attributes: {
        kind,
        width,
        height: kind === 'window' ? 36 : 80,
        roughOpening: { width: width + 2, height: 82 },
        sillHeight: kind === 'window' ? 36 : 0,
        swing: kind === 'door' ? 'left' : null,
        hand: kind === 'door' ? 'left' : null,
        impactRating: 'not_rated',
        shutterType: null,
        roughOpeningMode: 'typed',
      },
    };
    return store(n, 'opening', data);
  };
  const shell = (): StoredObject[] => [
    store(1, 'floor', { name: 'Floor 1', order: 1 }),
    wall(2, { x: 0, y: 0 }, { x: 120, y: 0 }, 'right'),
    wall(3, { x: 120, y: 0 }, { x: 120, y: 96 }, 'right'),
    wall(4, { x: 0, y: 96 }, { x: 120, y: 96 }, 'left'),
    wall(5, { x: 0, y: 0 }, { x: 0, y: 96 }, 'left'),
    store(6, 'room', {
      geometry: {
        boundary: [
          { x: 0, y: 0 },
          { x: 120, y: 0 },
          { x: 120, y: 96 },
          { x: 0, y: 96 },
        ],
      },
      status: 'new',
      level: LEVEL,
      attributes: newRoomAttributes('Bedroom'),
      closureOverride: null,
    }),
    opening(7, 'door', 32, 30),
  ];

  it('AC-EZD-3100-3: one 32" door, no cabinets: (432 - 32) / 12 = 33.33 -> 33.3 LF', () => {
    const l = trimOf(parse(shell()));
    expect(l).toMatchObject({ unit: 'LF', qty: 33.3, total: 36.7 });
    expect(l.sourceIds).toContain(id(7));
  });

  it('the same in the new-work scope', () => {
    expect(trimOf(parse(shell()), 'new').qty).toBe(33.3);
  });

  it('a 36" cased opening comes off too: 432 - 32 - 36 = 364" = 30.33 -> 30.3 LF', () => {
    expect(trimOf(parse([...shell(), opening(8, 'cased_opening', 36, 80)])).qty).toBe(30.3);
  });

  it('a window takes nothing off: still 33.3 LF', () => {
    expect(trimOf(parse([...shell(), opening(8, 'window', 24, 90)])).qty).toBe(33.3);
  });

  it('with no walls the outline has no wall face, so no base trim: 0 LF', () => {
    const noWalls = shell().filter((o) => o.type !== 'wall' && o.type !== 'opening');
    expect(trimOf(parse(noWalls)).qty).toBe(0);
  });
});
