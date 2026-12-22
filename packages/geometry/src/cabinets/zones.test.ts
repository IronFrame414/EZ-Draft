// EZD-3019 (2.5D build spec "Geometry and height rules > Cabinet placement on a wall", first bullet; AC-EZD-3019-1 to
// -3). Expected values are the ACs' and the spec's: a box's span is its offset to offset + width (B18 at 0 is 0-18, at
// 12 is 12-30); a W1830 (30" high) hangs from the default 84" wall-cabinet top, so its bottom is 54; a T2484 stands
// 0 to 84 and a 48" tall cabinet 0 to 48. The sample kitchen's north base row (fixture offsets) is B18 0-18, RNG30
// 18-48, B18 48-66, DW24 66-90, SB36 90-126, B18 126-144, so its floor zone is one span 0 to 144.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { parseStoredObject, type CabinetGroup, type ModelObject } from '../schema';
import { createWallData, type WallObject } from '../walls/wall';
import type { CabinetRunMember } from './run';
import { cabinetZone, zoneConflicts, zoneSpans } from './zones';

const LEVEL = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const WALL = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f45';
let n = 0;
const nextId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const wall = (): WallObject => {
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 145.5, y: 0 },
    level: LEVEL,
    thicknessSide: 'right',
  });
  if (!made.ok) throw new Error('wall');
  return { id: WALL, type: 'wall', data: made.data };
};

const box = (
  code: string,
  width: number,
  height: number,
  group: CabinetGroup,
  offset: number,
  side: 'left' | 'right' = 'left',
): CabinetRunMember => ({
  id: nextId(),
  type: 'cabinet_box',
  data: {
    geometry: { host: { kind: 'wall', wallId: WALL, side }, offset },
    status: 'new',
    level: LEVEL,
    attributes: {
      code,
      boxType: group === 'wall' ? 'wall' : group === 'tall' ? 'tall' : 'base',
      width,
      depth: group === 'wall' ? 12 : 24,
      height,
      faceLayout: 'door_1',
      hingeSide: 'left',
      finishedEnds: 'none',
      catalogItemId: null,
      finish: null,
      group,
      counter: group === 'base',
    },
  },
});

const B18 = (offset: number) => box('B18', 18, 34.5, 'base', offset);
const W1830 = (offset: number) => box('W1830', 18, 30, 'wall', offset);
const T2484 = (offset: number) => box('T2484', 24, 84, 'tall', offset);

const ids = (objects: ModelObject[]) =>
  zoneConflicts(objects, WALL, 'left').map((c) => [c.a.id, c.b.id]);

describe('EZD-3019 cabinetZone', () => {
  it('reads floor for base, tall and appliance groups and upper for wall cabinets', () => {
    expect(cabinetZone(B18(0))).toBe('floor');
    expect(cabinetZone(T2484(0))).toBe('floor');
    expect(cabinetZone(box('DW24', 24, 34.5, 'appliance', 0))).toBe('floor');
    expect(cabinetZone(W1830(0))).toBe('upper');
  });
});

describe('EZD-3019 zoneConflicts', () => {
  it('AC-EZD-3019-1: B18s at 0 and 18 are clear; the second at 12 gives one conflict naming both', () => {
    const a = B18(0);
    const b = B18(18);
    expect(ids([wall(), a, b])).toEqual([]);
    const moved = B18(12);
    expect(ids([wall(), a, moved])).toEqual([[a.id, moved.id]]);
    expect(zoneConflicts([wall(), a, moved], WALL, 'left')[0]!.zone).toBe('floor');
  });

  it('AC-EZD-3019-1: a cabinet on the other face of the wall does not conflict', () => {
    const a = B18(0);
    const other = box('B18', 18, 34.5, 'base', 6, 'right');
    expect(ids([wall(), a, other])).toEqual([]);
  });

  it('AC-EZD-3019-2: a W1830 over a B18 is clear; a T2484 under a W1830 conflicts; a 48" tall one does not', () => {
    expect(ids([wall(), W1830(0), B18(0)])).toEqual([]);
    const tall = T2484(0);
    const upper = W1830(12);
    const found = zoneConflicts([wall(), tall, upper], WALL, 'left');
    expect(found.map((c) => [c.a.id, c.b.id])).toEqual([[tall.id, upper.id]]);
    expect(found[0]!.zone).toBe('upper');
    expect(ids([wall(), box('T2448', 24, 48, 'tall', 0), W1830(12)])).toEqual([]);
  });

  it('AC-EZD-3019-2: with the wall not in the model, the stored heights and the 84" default top give the same answer', () => {
    expect(ids([T2484(0), W1830(12)])).toHaveLength(1);
    expect(ids([box('T2448', 24, 48, 'tall', 0), W1830(12)])).toEqual([]);
  });
});

describe('EZD-3019 zoneSpans', () => {
  it('merges touching floor spans and lists the upper zone apart', () => {
    const objects = [wall(), B18(0), B18(18), B18(60), W1830(0), W1830(36)];
    expect(zoneSpans(objects, WALL, 'left', 'floor')).toEqual([
      [0, 36],
      [60, 78],
    ]);
    expect(zoneSpans(objects, WALL, 'left', 'upper')).toEqual([
      [0, 18],
      [36, 54],
    ]);
  });

  it('puts a T2484 in the upper zone beside a W1830 and leaves a 48" tall cabinet out', () => {
    expect(zoneSpans([wall(), T2484(0), W1830(30)], WALL, 'left', 'upper')).toEqual([
      [0, 24],
      [30, 48],
    ]);
    expect(
      zoneSpans([wall(), box('T2448', 24, 48, 'tall', 0), W1830(30)], WALL, 'left', 'upper'),
    ).toEqual([[30, 48]]);
  });
});

describe('EZD-3019 the sample kitchen', () => {
  const objects = sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });
  const walls = objects.filter((o): o is WallObject => o.type === 'wall');
  const runWall = (name: string) =>
    (objects.find((o) => o.type === 'cabinet_run' && o.data.attributes.name === name) as Extract<
      ModelObject,
      { type: 'cabinet_run' }
    >)!.data.geometry.hostWallId!;

  it('AC-EZD-3019-3: the north wall floor zone is one span 0 to 144', () => {
    expect(zoneSpans(objects, runWall('North wall'), 'right', 'floor')).toEqual([[0, 144]]);
  });

  it('AC-EZD-3019-3: zoneConflicts is empty for every wall and face', () => {
    expect(walls.length).toBeGreaterThan(0);
    for (const w of walls)
      for (const side of ['left', 'right'] as const)
        expect(zoneConflicts(objects, w.id, side)).toEqual([]);
  });
});
