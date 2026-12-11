// EZD-1413 (AC-EZD-1413-1 "Approving updates the model and lists conflicts"; vault/build/assumptions/EZD-1413.md
// Settled "What Approve changes", "Test numbers"). Expected values come from the Settled rows and EZD-310's rules, not
// from running the code:
// - The back wall of a 11' 9 1/2" (141.5") by 10' (120") room, measured 11' 9 1/8" (141.125"): the wall keeps its
//   start and its end moves 3/8" back along it, to (141.125, 0).
// - EZD-310's room walk from the first corner (0, 0): the walls after the shortened one move with it, so the walk ends
//   3/8" short of the first corner: a red gap of 3/8" at the southwest corner (+y north, the corner left of and below
//   the middle (70.75, 60)). The door on the far wall (running west) moves 3/8" along it: an amber offset of 3/8".
//   The door on the east wall (running north) moves 0 along it and is not listed. Tolerance 1/8" (the fixture).
// - An opening keeps its centre and takes the field width; an Auto rough opening is a door's width + 2" (EZD-204a).
// - A cabinet keeps its place and takes the field width: SB36 at 36" becomes 36 1/4" (board S21).
// - A fixture keeps the side nearest point A: a 30" range centred at (60, 13) running east has its west side at
//   x = 45; measured 30 1/2" with A at (45, 0), its centre moves to 45 + 15.25 = 60.25.
import { describe, expect, it } from 'vitest';
import {
  createOpeningData,
  createWallData,
  newRoomAttributes,
  parseStoredObject,
  type ModelObject,
  type WallObject,
} from '@ezdraft/geometry';
import v8 from '../../../../packages/geometry/src/schema/samples/v8.json';
import { approveChange, approveConflicts, approvedData, measuredObject } from './approve-change';

const LEVEL = '11111111-1111-4111-8111-111111111111';
const ids = {
  south: '22222222-2222-4222-8222-222222222201',
  east: '22222222-2222-4222-8222-222222222202',
  north: '22222222-2222-4222-8222-222222222203',
  west: '22222222-2222-4222-8222-222222222204',
  room: '22222222-2222-4222-8222-222222222205',
  doorNorth: '22222222-2222-4222-8222-222222222206',
  doorEast: '22222222-2222-4222-8222-222222222207',
};

function wall(id: string, start: { x: number; y: number }, end: { x: number; y: number }): WallObject {
  const r = createWallData({ start, end, level: LEVEL });
  if (!r.ok) throw new Error(r.reason);
  return { id, type: 'wall', data: r.data } as WallObject;
}

const W = 141.5;
const H = 120;
const south = wall(ids.south, { x: 0, y: 0 }, { x: W, y: 0 });
const east = wall(ids.east, { x: W, y: 0 }, { x: W, y: H });
const north = wall(ids.north, { x: W, y: H }, { x: 0, y: H });
const west = wall(ids.west, { x: 0, y: H }, { x: 0, y: 0 });
const room = {
  id: ids.room,
  type: 'room',
  data: {
    geometry: { boundary: [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }] },
    status: 'existing',
    level: LEVEL,
    attributes: newRoomAttributes('Kitchen'),
    closureOverride: null,
  },
} as unknown as ModelObject;
const doorNorth = {
  id: ids.doorNorth,
  type: 'opening',
  data: { ...createOpeningData({ kind: 'door', host: north, center: { x: 70, y: H } }) },
} as ModelObject;
(doorNorth.data as { attributes: { number?: number } }).attributes.number = 1;
const doorEast = {
  id: ids.doorEast,
  type: 'opening',
  data: { ...createOpeningData({ kind: 'door', host: east, center: { x: W, y: 60 } }) },
} as ModelObject;
(doorEast.data as { attributes: { number?: number } }).attributes.number = 2;

const MODEL: ModelObject[] = [south, east, north, west, room, doorNorth, doorEast];

const sample = (type: string): ModelObject => {
  const raw = (v8 as { objects: { id: string; type: string; schema_version: number; data: unknown }[] }).objects.find(
    (o) => o.type === type,
  )!;
  const parsed = parseStoredObject(raw);
  if (!parsed.ok) throw new Error(`sample ${type}`);
  return parsed.object;
};

describe('EZD-1413 Approve: the model change', () => {
  it('a wall keeps its start and its end moves to the field length (11\' 9 1/2" to 11\' 9 1/8": 3/8")', () => {
    const m = measuredObject(MODEL, ids.south)!;
    expect(m.kind).toBe('wall');
    expect(m.modelValue).toBe(141.5);
    const data = approvedData(m, 141.125, { x: 0, y: 0 }) as { geometry: { start: unknown; end: { x: number; y: number } } };
    expect(data.geometry.start).toEqual({ x: 0, y: 0 });
    expect(data.geometry.end.x).toBeCloseTo(141.125, 9);
    expect(data.geometry.end.y).toBeCloseTo(0, 9);
    expect(W - data.geometry.end.x).toBeCloseTo(0.375, 9);
  });

  it('the save change names the object, its seq and the current schema version, and parses', () => {
    const m = measuredObject(MODEL, ids.south.toUpperCase())!;
    const c = approveChange(m, 141.125, { x: 0, y: 0 }, 7);
    expect(c).toMatchObject({ id: ids.south, baseSeq: 7, deleted: false, type: 'wall' });
    if (c.deleted) throw new Error('deleted');
    expect(parseStoredObject({ id: c.id, type: c.type, schema_version: c.schemaVersion, data: c.data }).ok).toBe(true);
  });

  it('an opening keeps its centre and takes the field width; an Auto rough opening follows it', () => {
    const m = measuredObject(MODEL, ids.doorNorth)!;
    expect(m).toMatchObject({ kind: 'opening' });
    const before = (doorNorth.data as { attributes: { height: number; roughOpeningMode: string } }).attributes;
    expect(before.roughOpeningMode).toBe('auto');
    const data = approvedData(m, 36.25, { x: 0, y: 0 }) as {
      geometry: { center: unknown };
      attributes: { width: number; roughOpening: { width: number; height: number } };
    };
    expect(data.geometry.center).toEqual({ x: 70, y: H });
    expect(data.attributes.width).toBe(36.25);
    expect(data.attributes.roughOpening).toEqual({ width: 38.25, height: before.height + 2.5 });
  });

  it('a cabinet takes the field width: SB36 opening set to 36 1/4"', () => {
    const box = sample('cabinet_box');
    const m = measuredObject([box], box.id)!;
    expect(m).toMatchObject({ kind: 'cabinet', modelValue: 36 });
    const data = approvedData(m, 36.25, { x: 0, y: 0 }) as { attributes: { width: number; code: string } };
    expect(data.attributes).toMatchObject({ width: 36.25, code: 'SB36' });
  });

  it('a fixture keeps the side nearest point A and takes the field width', () => {
    const range = sample('fixture');
    const m = measuredObject([range], range.id)!;
    expect(m).toMatchObject({ kind: 'fixture', modelValue: 30 });
    const data = approvedData(m, 30.5, { x: 45, y: 0 }) as {
      geometry: { center: { x: number; y: number } };
      attributes: { width: number };
    };
    expect(data.attributes.width).toBe(30.5);
    expect(data.geometry.center.x).toBeCloseTo(60.25, 9);
    expect(data.geometry.center.y).toBeCloseTo(13, 9);
  });

  it('no object, or one the model no longer has, measures nothing', () => {
    expect(measuredObject(MODEL, null)).toBeNull();
    expect(measuredObject(MODEL, '99999999-9999-4999-8999-999999999999')).toBeNull();
  });
});

describe('EZD-1413 Approve: the conflicts it creates (EZD-310 list)', () => {
  it('the shortened back wall leaves a 3/8" gap at the southwest corner and moves the far wall\'s door 3/8"', () => {
    const m = measuredObject(MODEL, ids.south)!;
    const conflicts = approveConflicts(MODEL, m, 141.125, 0.125);
    expect(conflicts).toHaveLength(2);
    const [gap, offset] = conflicts;
    expect(gap).toMatchObject({ kind: 'gap', severity: 'error', id: ids.room, corner: 'southwest' });
    expect(gap!.inches).toBeCloseTo(0.375, 9);
    expect(offset).toMatchObject({
      kind: 'opening_offset',
      severity: 'warning',
      id: ids.doorNorth,
      opening: { kind: 'door', number: 1 },
    });
    expect(offset!.inches).toBeCloseTo(0.375, 9);
  });

  it('a value within the tolerance creates none (at 1/8" it is within)', () => {
    const m = measuredObject(MODEL, ids.south)!;
    expect(approveConflicts(MODEL, m, 141.5 - 0.125, 0.125)).toEqual([]);
  });

  it('a cabinet or fixture lists none (EZD-310 lists walls and openings)', () => {
    const box = sample('cabinet_box');
    expect(approveConflicts([box], measuredObject([box], box.id)!, 40, 0.125)).toEqual([]);
  });
});
