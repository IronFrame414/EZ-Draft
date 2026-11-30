// EZD-620 AC-EZD-620-2: a work area over 50% of the building reports Level 3. Rules from
// vault/build/assumptions/EZD-620.md Settled row 2 (catalog EB-004, EB-018, EB-019, EB-020): the work area is the
// rooms holding a New or Demo wall, door or window; the building area is every room on every floor; no reconfigured
// room is Level 1; a work area of at most 50 % is Level 2; over 50 % is Level 3. Its tests: 50 % exactly gives Level 2,
// 50 % + 1 SF gives Level 3. Areas are whole square feet (a 120" × 120" room is 100 SF; 120" × 121.2" is 101 SF).
import { describe, expect, it } from 'vitest';
import type { ModelDocument, ModelObject, Point } from '../schema';
import { alterationLevel, workArea } from './alteration-level';

const FLOOR_1 = '00000000-0000-4000-8000-00000000a001';
const FLOOR_2 = '00000000-0000-4000-8000-00000000a002';
const ROOM_A = '00000000-0000-4000-8000-00000000b001';
const ROOM_B = '00000000-0000-4000-8000-00000000b002';
const ROOM_C = '00000000-0000-4000-8000-00000000b003';
const WALL_A = '00000000-0000-4000-8000-00000000d001';
const DOOR = '00000000-0000-4000-8000-00000000e001';
const DEVICE = '00000000-0000-4000-8000-00000000c001';

const rect = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

function room(id: string, boundary: Point[], level = FLOOR_1): ModelObject {
  return {
    id,
    type: 'room',
    data: {
      geometry: { boundary },
      status: 'existing',
      level,
      attributes: { name: id.slice(-4) },
      closureOverride: null,
    },
  } as unknown as ModelObject;
}

// A 4.5" wall whose inside face is room A's left edge (x = 0, y 0 to the room's depth).
function wallA(status: string, depth = 120): ModelObject {
  return {
    id: WALL_A,
    type: 'wall',
    data: {
      geometry: { start: { x: -2.25, y: 0 }, end: { x: -2.25, y: depth } },
      status,
      level: FLOOR_1,
      attributes: { thickness: 4.5 },
    },
  } as unknown as ModelObject;
}

function door(status: string): ModelObject {
  return {
    id: DOOR,
    type: 'opening',
    data: {
      geometry: { center: { x: -2.25, y: 60 }, hostWallId: WALL_A, axis: null },
      status,
      level: FLOOR_1,
      attributes: { kind: 'door' },
    },
  } as unknown as ModelObject;
}

const doc = (...objects: ModelObject[]): ModelDocument => ({ objects });
const A100 = room(ROOM_A, rect(0, 0, 120, 120));
const B100 = room(ROOM_B, rect(400, 0, 120, 120));

describe('EZD-620 AC-EZD-620-2: alteration level from the work area', () => {
  it('a work area over 50 % of the building reports Level 3 (150 SF of 250 SF)', () => {
    const a150 = room(ROOM_A, rect(0, 0, 120, 180));
    const r = workArea(doc(a150, B100, wallA('new', 180)));
    expect(r.workAreaSqFt).toBe(150);
    expect(r.buildingAreaSqFt).toBe(250);
    expect(r.percent).toBe(60);
    expect(r.level).toBe(3);
    expect(r.roomIds).toEqual([ROOM_A]);
  });

  it('50 % exactly is Level 2 (100 SF of 200 SF)', () => {
    const r = workArea(doc(A100, B100, wallA('new')));
    expect([r.workAreaSqFt, r.buildingAreaSqFt, r.percent, r.level]).toEqual([100, 200, 50, 2]);
  });

  it('50 % + 1 SF is Level 3 (101 SF of 201 SF)', () => {
    const a101 = room(ROOM_A, rect(0, 0, 120, 121.2));
    const r = workArea(doc(a101, B100, wallA('demo', 121.2)));
    expect([r.workAreaSqFt, r.buildingAreaSqFt, r.level]).toEqual([101, 201, 3]);
  });

  it('no reconfigured room is Level 1', () => {
    expect(alterationLevel(doc(A100, B100, wallA('existing')))).toBe(1);
    expect(alterationLevel(doc(A100, B100))).toBe(1);
  });

  it('a New door on an existing wall reconfigures the rooms that wall borders', () => {
    expect(workArea(doc(A100, B100, wallA('existing'), door('new'))).roomIds).toEqual([ROOM_A]);
  });

  it('a New device does not reconfigure its room (only walls, doors and windows do)', () => {
    const device = {
      id: DEVICE,
      type: 'device',
      data: {
        geometry: { point: { x: 60, y: 60 } },
        status: 'new',
        level: FLOOR_1,
        attributes: { kind: 'receptacle_duplex' },
      },
    } as unknown as ModelObject;
    expect(alterationLevel(doc(A100, B100, device))).toBe(1);
  });

  it('the building area counts rooms on every floor', () => {
    const c100 = room(ROOM_C, rect(0, 0, 120, 120), FLOOR_2);
    const r = workArea(doc(A100, B100, c100, wallA('new')));
    expect([r.workAreaSqFt, r.buildingAreaSqFt, r.level]).toEqual([100, 300, 2]);
  });
});
