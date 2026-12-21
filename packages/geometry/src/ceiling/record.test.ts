// EZD-3010 one ceiling record per room (2.5D build spec "Model data > Ceiling"; AC-EZD-3010-1..3). Expected values
// are worked by hand from the ACs: a 16' x 12' room (192" x 144") whose walls' inner faces are its outline, walls 96"
// (walls/wall.ts DEFAULT_WALL_HEIGHT_IN), as in scene3d/ceiling-mesh.test.ts. A soffit dropping 12" has its underside
// at 96 - 12 = 84". A vault ridge at 144" over 96" walls gives low 96 and high 144.
import { describe, expect, it } from 'vitest';
import * as geometry from '../index';
import { chain, roomObj, uid } from '../rooms/test-utils/fixtures';
import type { CeilingType, ModelObject, Point, RoomCeiling } from '../schema';
import { roomCeilingRecord } from './record';

const LEVEL = '11111111-1111-4111-8111-111111111111';
const OTHER_LEVEL = '22222222-2222-4222-8222-222222222222';
const ROOM = uid(600);
const BOX: Point[] = [
  { x: 0, y: 0 },
  { x: 192, y: 0 },
  { x: 192, y: 144 },
  { x: 0, y: 144 },
];
const walls = (height = 96) =>
  chain(1, BOX, 'right', LEVEL).map((w) => {
    w.data.attributes.height = height;
    return w;
  });

function room(type: CeilingType | null = null, ceiling: RoomCeiling | null = null) {
  const r = roomObj(ROOM, BOX, 'Family room', LEVEL);
  r.data.attributes.ceilingType = type;
  r.data.attributes.ceiling = ceiling;
  return r;
}

const SOFFIT_RING: Point[] = [
  { x: 0, y: 0 },
  { x: 192, y: 0 },
  { x: 192, y: 24 },
  { x: 0, y: 24 },
];
function soffit(id: number, ring: Point[], dropHeight: number, level = LEVEL): ModelObject {
  return {
    id: uid(id),
    type: 'soffit',
    data: { geometry: { boundary: ring }, status: 'new', level, attributes: { dropHeight } },
  } as unknown as ModelObject;
}

const TRAY_RING: Point[] = [
  { x: 24, y: 24 },
  { x: 168, y: 24 },
  { x: 168, y: 120 },
  { x: 24, y: 120 },
];
function shape(id: number, kind: 'tray' | 'coffer' | 'crown', depth: number, roomId = ROOM) {
  return {
    id: uid(id),
    type: 'ceiling_shape',
    data: {
      geometry: { roomId, boundary: TRAY_RING },
      status: 'new',
      level: LEVEL,
      attributes: { kind, depth },
    },
  } as unknown as ModelObject;
}

describe('EZD-3010 roomCeilingRecord', () => {
  it('is exported from the package', () => {
    expect(geometry.roomCeilingRecord).toBe(roomCeilingRecord);
  });

  it('AC-EZD-3010-1: no ceiling data and 96" walls is flat at 96 with no soffits, tray or vault', () => {
    const r = room();
    expect(roomCeilingRecord(r, [...walls(), r])).toEqual({
      roomId: ROOM,
      kind: 'flat',
      height: 96,
      soffits: [],
      tray: null,
      vault: null,
    });
  });

  it('the flat height is the wall height when nothing is stored, and the stored per-wall height when there is one', () => {
    const r = room();
    expect(roomCeilingRecord(r, [...walls(108), r]).height).toBe(108);
    const ws = walls();
    const stored = room('flat', {
      heightsBy: 'wall',
      wallHeights: ws.map((w) => ({ wall: w.id, height: 100 })),
      pointHeights: [],
      pitch: null,
      ridge: null,
    });
    expect(roomCeilingRecord(stored, [...ws, stored]).height).toBe(100);
  });

  it('AC-EZD-3010-2: a flat room holding a 12" soffit is kind soffit, its underside at 84" with its outline', () => {
    const r = room();
    const rec = roomCeilingRecord(r, [...walls(), r, soffit(3, SOFFIT_RING, 12)]);
    expect(rec.kind).toBe('soffit');
    expect(rec.height).toBe(96);
    expect(rec.soffits).toEqual([
      { soffitId: uid(3), outline: SOFFIT_RING, dropHeight: 12, underside: 84 },
    ]);
    expect(rec.tray).toBeNull();
    expect(rec.vault).toBeNull();
  });

  it('AC-EZD-3010-2: a soffit outside the room, or on another level, is not in its record', () => {
    const r = room();
    const outside: Point[] = [
      { x: 300, y: 0 },
      { x: 400, y: 0 },
      { x: 400, y: 24 },
      { x: 300, y: 24 },
    ];
    const rec = roomCeilingRecord(r, [
      ...walls(),
      r,
      soffit(4, outside, 12),
      soffit(5, SOFFIT_RING, 12, OTHER_LEVEL),
    ]);
    expect(rec.kind).toBe('flat');
    expect(rec.soffits).toEqual([]);
  });

  it('AC-EZD-3010-3: a vault with its ridge at 144" over 96" walls is low 96, high 144', () => {
    const ridge = { start: { x: 0, y: 72 }, end: { x: 192, y: 72 }, height: 144 };
    const r = room('vaulted', {
      heightsBy: 'pitch',
      wallHeights: [],
      pointHeights: [],
      pitch: 8,
      ridge,
    });
    const rec = roomCeilingRecord(r, [...walls(), r]);
    expect(rec.kind).toBe('vaulted');
    expect(rec.vault).toEqual({
      ridge: { start: { x: 0, y: 72 }, end: { x: 192, y: 72 } },
      lowHeight: 96,
      highHeight: 144,
    });
  });

  it('a single slope reads as vaulted', () => {
    const r = room('single_slope', {
      heightsBy: 'pitch',
      wallHeights: [],
      pointHeights: [],
      pitch: 4,
      ridge: { start: { x: 0, y: 144 }, end: { x: 192, y: 144 }, height: 144 },
    });
    const rec = roomCeilingRecord(r, [...walls(), r]);
    expect(rec.kind).toBe('vaulted');
    expect(rec.vault?.lowHeight).toBe(96);
    expect(rec.vault?.highHeight).toBe(144);
  });

  it('AC-EZD-3010-3: a room with a tray ceiling_shape is kind tray with its outline and step height', () => {
    const r = room();
    const rec = roomCeilingRecord(r, [...walls(), r, shape(7, 'tray', 10)]);
    expect(rec.kind).toBe('tray');
    expect(rec.tray).toEqual({ shapeId: uid(7), inset: TRAY_RING, stepHeight: 10 });
    expect(rec.vault).toBeNull();
  });

  it('a tray, coffer or crown of another room, or a coffer or crown of this one, gives no tray', () => {
    const r = room();
    const rec = roomCeilingRecord(r, [
      ...walls(),
      r,
      shape(8, 'tray', 10, uid(999)),
      shape(9, 'coffer', 6),
      shape(10, 'crown', 4),
    ]);
    expect(rec.kind).toBe('flat');
    expect(rec.tray).toBeNull();
  });

  it('a tray or coffered ceiling type is kind tray; with a tray drawn it beats a soffit', () => {
    for (const t of ['tray', 'coffered'] as const) {
      const r = room(t);
      expect(roomCeilingRecord(r, [...walls(), r]).kind).toBe('tray');
    }
    const r = room();
    const rec = roomCeilingRecord(r, [...walls(), r, soffit(3, SOFFIT_RING, 12), shape(7, 'tray', 10)]);
    expect(rec.kind).toBe('tray');
    expect(rec.soffits).toHaveLength(1);
  });
});
