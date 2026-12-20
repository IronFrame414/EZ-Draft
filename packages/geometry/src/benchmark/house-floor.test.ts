// EZD-3002 (AC-EZD-3002-1 to -4). Expected values: the ticket and spec additions 2026-12-19 2.5D build spec
// "Performance targets for one floor of a house (about 40 walls and 300 items)" (40 walls, 300 other items, one
// floor); the mix chosen in vault/build/assumptions/EZD-3002.md (4 x 4 rooms; 36 openings, 4 runs, 36 boxes, 32
// fixtures, 192 devices); EZD-236 G1 for the 3,000-object model (3,000; 2 floors, 1,516 walls, 762 openings, 720
// rooms).
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  findRoomOutlines,
  isCabinetRunOffWall,
  parseModelDocument,
  parseStoredObject,
  type ModelObject,
  type WallObject,
} from '../index';
import { BENCHMARK_MIX, BENCHMARK_OBJECT_COUNT, generateBenchmarkModel } from './benchmark';
import {
  HOUSE_FLOOR_MIX,
  HOUSE_FLOOR_OBJECT_COUNT,
  generateHouseFloorModel,
  houseFloorObjectId,
} from './house-floor';

const parsed = (): ModelObject[] => {
  const doc = parseModelDocument({ objects: generateHouseFloorModel() });
  if (!doc.ok) throw new Error(JSON.stringify(doc.issues.slice(0, 3)));
  return doc.document.objects;
};
const countByType = (objects: readonly { type: string }[]) => {
  const counts: Record<string, number> = {};
  for (const o of objects) counts[o.type] = (counts[o.type] ?? 0) + 1;
  return counts;
};

describe('EZD-3002 one-floor house benchmark model', () => {
  it('AC-EZD-3002-1 mix: exactly 40 walls, 300 other drawn items and one floor, equal to HOUSE_FLOOR_MIX', () => {
    const objects = generateHouseFloorModel();
    const counts = countByType(objects);
    expect(counts.wall).toBe(40);
    expect(counts.floor).toBe(1);
    const others = objects.filter((o) => o.type !== 'wall' && o.type !== 'floor');
    expect(others).toHaveLength(300);
    expect(objects).toHaveLength(341);
    expect(HOUSE_FLOOR_OBJECT_COUNT).toBe(341);
    expect(counts).toEqual({ ...HOUSE_FLOOR_MIX });
    expect(HOUSE_FLOOR_MIX).toEqual({
      floor: 1,
      wall: 40,
      opening: 36,
      cabinet_run: 4,
      cabinet_box: 36,
      fixture: 32,
      device: 192,
    });
    expect(Object.isFrozen(HOUSE_FLOOR_MIX)).toBe(true);
    // The 300 are openings, cabinets, devices and fixtures only: no room objects.
    expect(new Set(others.map((o) => o.type))).toEqual(
      new Set(['opening', 'cabinet_run', 'cabinet_box', 'fixture', 'device']),
    );
    const kinds = objects
      .filter((o) => o.type === 'opening')
      .map((o) => (o.data as { attributes: { kind: string } }).attributes.kind);
    expect(kinds.filter((k) => k === 'door')).toHaveLength(24);
    expect(kinds.filter((k) => k === 'window')).toHaveLength(12);
  });

  it('AC-EZD-3002-2 deterministic and valid: two calls deeply equal, every object parses at CURRENT_SCHEMA_VERSION', () => {
    const a = generateHouseFloorModel();
    const b = generateHouseFloorModel();
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    expect(a.map((o) => o.id)).toEqual(
      Array.from({ length: 341 }, (_, i) => houseFloorObjectId(i + 1)),
    );
    expect(new Set(a.map((o) => o.id)).size).toBe(341);
    expect(a[0]!.id).toBe('b1000000-0000-4000-8000-000000000001');
    for (const o of a) {
      expect(o.schema_version).toBe(CURRENT_SCHEMA_VERSION);
      expect(parseStoredObject(o).ok).toBe(true);
    }
    expect(parseModelDocument({ objects: a }).ok).toBe(true);
    for (const n of [0, 342, 1.5])
      expect(() => houseFloorObjectId(n)).toThrow(
        expect.objectContaining({ name: 'RangeError', message: 'house_floor_id_range' }),
      );
  });

  it('AC-EZD-3002-3 closed rooms: every wall is on a room outline and every opening host is a wall in the model', () => {
    const objects = parsed();
    const floor = objects.find((o) => o.type === 'floor')!;
    const walls = objects.filter((o): o is WallObject => o.type === 'wall');
    const outlines = findRoomOutlines(walls, floor.id);
    expect(outlines.length).toBeGreaterThanOrEqual(1);
    expect(outlines).toHaveLength(16);
    const onOutline = new Set(outlines.flatMap((o) => o.wallIds));
    for (const w of walls) expect(onOutline.has(w.id)).toBe(true);
    const wallIds = new Set(walls.map((w) => w.id));
    for (const o of objects)
      if (o.type === 'opening') expect(wallIds.has(o.data.geometry.hostWallId!)).toBe(true);
    // Every object stands on the one floor.
    for (const o of objects)
      if (o.type !== 'floor') expect((o.data as { level: string }).level).toBe(floor.id);
  });

  it('AC-EZD-3002-3 cabinets: each run stands on its host wall and each box is in exactly one run', () => {
    const objects = parsed();
    const runs = objects.filter((o) => o.type === 'cabinet_run');
    const boxIds = objects.filter((o) => o.type === 'cabinet_box').map((o) => o.id);
    for (const run of runs) expect(isCabinetRunOffWall(run, objects)).toBe(false);
    const members = runs.flatMap((r) => [...r.data.attributes.base, ...r.data.attributes.upper]);
    expect([...members].sort()).toEqual([...boxIds].sort());
  });

  it('AC-EZD-3002-4 the 3,000-object model is unchanged', () => {
    const objects = generateBenchmarkModel();
    expect(objects).toHaveLength(BENCHMARK_OBJECT_COUNT);
    expect(BENCHMARK_OBJECT_COUNT).toBe(3000);
    expect(BENCHMARK_MIX).toEqual({ floor: 2, wall: 1516, opening: 762, room: 720 });
    expect(countByType(objects)).toEqual({ ...BENCHMARK_MIX });
  });
});
