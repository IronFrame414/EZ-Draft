// EZD-3105 (2.5D build spec "Takeoff": "Demo walls are excluded from new-work quantities and counted separately for
// demo"; "Finish and fixture quantities": "Demo: demo wall length and area, demo openings and items"; AC-EZD-3105-1 to
// -3; vault/build/assumptions/EZD-3105.md). Every expected number is worked by hand here, never from running the code.
//
// Sample kitchen ("Acceptance tests > Sample model": "The south wall's west 90" is marked demo", walls 96" high; the
// wall lines are the inside faces): demo wall length 90" / 12 = 7.5 LF; demo wall area 90 x 96 = 8,640 sq in / 144 =
// 60.0 SF. With no demo work in the model the gross wall, openings, flooring and cabinet lines are the spec's (360.0,
// 28.3, 123.4 SF), and adding a Demo door and two Demo B24 cabinets leaves them so.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel, SAMPLE_KITCHEN_DEMO_WALL_LENGTH } from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject, type StoredObject } from '../schema';
import { demoTakeoff, takeoff, type TakeoffAllSettings, type TakeoffAnyLine } from './index';

const SETTINGS: TakeoffAllSettings = {
  waste: { tile: 10, drywall: 10, paint: 5, trim: 10 },
  pattern: { straight: 0, diagonal: 2, herringbone: 5 },
  tileBoxSqFt: 10,
  drywallSheetSqFt: 32,
  paintCoats: 2,
  paintSqFtPerGallon: 350,
  countertopWaste: 10,
  wireSlack: 15,
};

const parse = (o: StoredObject): ModelObject => {
  const r = parseStoredObject(o);
  if (!r.ok) throw new Error(`${o.id} ${o.type}`);
  return r.object;
};
const uid = (n: number) => `00000000-0000-4000-8000-${(0xd000 + n).toString(16).padStart(12, '0')}`;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

const storedSample = (): StoredObject[] => sampleKitchenModel();
const sample = (): ModelObject[] => storedSample().map(parse);
const demoLines = (lines: readonly TakeoffAnyLine[]) => lines.filter((l) => l.trade === 'demo');
const status = (o: StoredObject) => (o.data as { status?: string }).status;

// The sample kitchen's south kept wall, the existing door, a base B24 box.
function parts(stored: readonly StoredObject[]) {
  const walls = stored.filter((o) => o.type === 'wall');
  const south = walls.find(
    (o) =>
      status(o) !== 'demo' &&
      (o.data as { geometry: { start: { x: number; y: number } } }).geometry.start.x ===
        SAMPLE_KITCHEN_DEMO_WALL_LENGTH,
  )!;
  const door = stored.find(
    (o) =>
      o.type === 'opening' &&
      (o.data as { attributes: { kind: string } }).attributes.kind === 'door',
  )!;
  const b24 = stored.find(
    (o) =>
      o.type === 'cabinet_box' &&
      (o.data as { attributes: { code: string } }).attributes.code === 'B24',
  )!;
  const level = (south.data as { level: string }).level;
  return { south, door, b24, level };
}

// A Demo door on the south kept wall (30" from its start, so its centre is at x = 120) and a free run of two Demo B24
// boxes in the open floor south of the island.
function withDemoDoorAndCabinets(stored: readonly StoredObject[]): StoredObject[] {
  const { south, door, b24, level } = parts(stored);
  const demoDoor = clone(door);
  demoDoor.id = uid(1);
  Object.assign(demoDoor.data as object, {
    status: 'demo',
    geometry: { center: { x: 120, y: 0 }, hostWallId: south.id, axis: null, offset: 30 },
  });
  const boxes = [uid(2), uid(3)].map((id) => {
    const b = clone(b24);
    b.id = id;
    const data = b.data as Record<string, unknown>;
    delete data.geometry;
    data.status = 'demo';
    return b;
  });
  const run: StoredObject = {
    ...clone(stored.find((o) => o.type === 'cabinet_run')!),
    id: uid(4),
    data: {
      geometry: { hostWallId: null, start: { x: 40, y: 30 }, axis: { x: 1, y: 0 } },
      level,
      attributes: { name: 'Demo run', base: boxes.map((b) => b.id), upper: [] },
    },
  } as StoredObject;
  return [...stored, demoDoor, ...boxes, run];
}

describe('EZD-3105 demo quantities', () => {
  it('AC-EZD-3105-1: sample kitchen demo wall length is 7.5 LF and area 60.0 SF, in the Kitchen', () => {
    const objects = sample();
    const room = objects.find((o) => o.type === 'room')!;
    const demoWall = objects.find((o) => o.type === 'wall' && o.data.status === 'demo')!;
    const lines = demoLines(takeoff(objects, SETTINGS));
    expect(lines).toEqual([
      {
        roomId: room.id,
        roomName: 'Kitchen',
        trade: 'demo',
        item: 'demo_wall_length',
        key: '',
        unit: 'LF',
        qty: 7.5,
        waste: null,
        total: 7.5,
        count: null,
        sourceIds: [demoWall.id],
      },
      {
        roomId: room.id,
        roomName: 'Kitchen',
        trade: 'demo',
        item: 'demo_wall_area',
        key: '',
        unit: 'SF',
        qty: 60,
        waste: null,
        total: 60,
        count: null,
        sourceIds: [demoWall.id],
      },
    ]);
  });

  it('AC-EZD-3105-1: the demo lines are the same in the new-work-only scope', () => {
    const objects = sample();
    expect(demoLines(takeoff(objects, SETTINGS, { scope: 'new' }))).toEqual(
      demoLines(takeoff(objects, SETTINGS)),
    );
  });

  it('AC-EZD-3105-2: a Demo door and two Demo B24s give 1 door and 2 B24, and change no other line', () => {
    const stored = storedSample();
    const { door } = parts(stored);
    const before = takeoff(stored.map(parse), SETTINGS);
    const after = takeoff(withDemoDoorAndCabinets(stored).map(parse), SETTINGS);
    const room = stored.find((o) => o.type === 'room')!;

    const opening = after.filter((l) => l.item === 'demo_opening');
    expect(opening).toHaveLength(1);
    expect(opening[0]).toMatchObject({
      roomId: room.id,
      trade: 'demo',
      key: 'door',
      unit: 'EA',
      qty: 1,
      total: 1,
      sourceIds: [uid(1)],
    });
    const items = after.filter((l) => l.item === 'demo_item');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      roomId: room.id,
      trade: 'demo',
      key: 'cabinet:B24',
      unit: 'EA',
      qty: 2,
      total: 2,
      sourceIds: [uid(2), uid(3)],
    });
    expect(opening[0]!.sourceIds).not.toContain(door.id);

    // Every line that is not Demo is the same with or without them: gross wall, openings, flooring, cabinets and all.
    const notDemo = (ls: readonly TakeoffAnyLine[]) => ls.filter((l) => l.trade !== 'demo');
    expect(notDemo(after)).toEqual(notDemo(before));
    const qty = (item: string) => notDemo(after).find((l) => l.item === item)?.qty;
    expect(qty('wall_gross')).toBe(360);
    expect(qty('openings')).toBe(28.3);
    expect(qty('flooring')).toBe(123.4);
    const cabinetKeys = (ls: readonly TakeoffAnyLine[]) =>
      ls.flatMap((l) => (l.item === 'cabinet' && 'key' in l ? [l.key] : []));
    expect(cabinetKeys(after)).toEqual(cabinetKeys(before));
    // The demo wall lines are as in AC-EZD-3105-1, last in the room.
    expect(demoLines(after).map((l) => l.item)).toEqual([
      'demo_wall_length',
      'demo_wall_area',
      'demo_opening',
      'demo_item',
    ]);
    const inRoom = after.filter((l) => l.roomId === room.id);
    expect(inRoom.slice(-4)).toEqual(demoLines(after));
  });

  it('AC-EZD-3105-3: a model with nothing Demo has no demo line', () => {
    const stored = storedSample().filter((o) => status(o) !== 'demo');
    expect(stored.some((o) => status(o) === 'demo')).toBe(false);
    const objects = stored.map(parse);
    expect(demoTakeoff(objects)).toEqual([]);
    for (const scope of ['all', 'new'] as const)
      expect(demoLines(takeoff(objects, SETTINGS, { scope }))).toEqual([]);
  });

  it('a demo wall along no room is "Not in a room", its stored line long', () => {
    // A 60" Demo wall 96" high well outside the kitchen: 60 / 12 = 5.0 LF; 60 x 96 = 5,760 sq in / 144 = 40.0 SF.
    const stored = storedSample();
    const demoWall = clone(stored.find((o) => o.type === 'wall' && status(o) === 'demo')!);
    demoWall.id = uid(9);
    Object.assign((demoWall.data as { geometry: object }).geometry, {
      start: { x: 400, y: 400 },
      end: { x: 460, y: 400 },
    });
    const lines = demoTakeoff([...stored, demoWall].map(parse));
    const loose = lines.filter((l) => l.roomId === null);
    expect(loose.map((l) => [l.item, l.unit, l.qty, l.sourceIds])).toEqual([
      ['demo_wall_length', 'LF', 5, [uid(9)]],
      ['demo_wall_area', 'SF', 40, [uid(9)]],
    ]);
    // The kitchen's own demo wall lines are unchanged.
    expect(lines.filter((l) => l.roomId !== null).map((l) => l.qty)).toEqual([7.5, 60]);
  });

  it('a Demo device counts by device type in its room', () => {
    const stored = storedSample();
    const light = clone(
      stored.find(
        (o) =>
          o.type === 'device' &&
          (o.data as { attributes: { kind: string } }).attributes.kind === 'recessed_light',
      )!,
    );
    light.id = uid(10);
    (light.data as { status: string }).status = 'demo';
    const objects = [...stored, light].map(parse);
    const room = objects.find((o) => o.type === 'room')!;
    const items = demoTakeoff(objects).filter((l) => l.item === 'demo_item');
    expect(items).toEqual([
      expect.objectContaining({
        roomId: room.id,
        key: 'device:recessed_light',
        qty: 1,
        sourceIds: [uid(10)],
      }),
    ]);
    // The device line counts only the sample's own recessed lights, as before.
    const count = (os: readonly ModelObject[]) =>
      takeoff(os, SETTINGS).find(
        (l) => l.item === 'device' && 'key' in l && l.key === 'recessed_light',
      )?.qty;
    expect(count(objects)).toBe(count(stored.map(parse)));
  });
});
