// EZD-3153 (AC-EZD-3153-1): Confirm builds the layout as model objects. The 120 in. x 96 in. rectangle with one door
// (top and right sides written 10' and 8'; decision 1: written lengths are inside lengths) becomes four walls 4 1/2 in.
// thick (1/2" drywall + 3 1/2" stud + 1/2" drywall) and 96 in. high (the level's default wall height), one door on its
// wall at its offset, and one room of 80.0 SF (120 x 96 = 11,520 sq in / 144), all Existing.
import {
  parseStoredObject,
  roomAreaTenthsSqFt,
  type ModelObject,
  type OpeningData,
  type RoomData,
  type WallData,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { layoutItems, type LayoutCorrections } from '../../lib/imports/layout-review';
import { layoutObjects } from './finish-layout';

const LEVEL = '00000000-0000-4000-8000-0000000000f1';

const RECTANGLE = layoutItems({
  corners: [
    { id: 'a', x: 0, y: 0 },
    { id: 'b', x: 100, y: 0 },
    { id: 'c', x: 100, y: 80 },
    { id: 'd', x: 0, y: 80 },
  ],
  walls: [
    { id: 'top', from: 'a', to: 'b' },
    { id: 'right', from: 'b', to: 'c' },
    { id: 'bottom', from: 'c', to: 'd' },
    { id: 'left', from: 'd', to: 'a' },
  ],
  openings: [{ kind: 'door', wall: 'top', at: 0.5, widthText: null, widthIn: null }],
  dimensions: [
    { text: "10'", inches: 120, measures: { wall: 'top' } },
    { text: "8'", inches: 96, measures: { wall: 'right' } },
  ],
});

const ids = () => {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
};

const build = (corrections: LayoutCorrections = {}, status: 'existing' | 'new' = 'existing') =>
  layoutObjects(
    { items: RECTANGLE, corrections },
    { level: LEVEL, status, wallHeight: 96, existing: [], newId: ids() },
  );

const parsed = (objects: { id: string; type: string; schema_version: number; data: unknown }[]) =>
  objects.map((o) => {
    const p = parseStoredObject(o);
    if (!p.ok) throw new Error('not a stored object');
    return p.object;
  });

describe('EZD-3153 layoutObjects', () => {
  it('AC-EZD-3153-1: four walls 4 1/2" thick and 96" high, one door on its wall, one room of 80.0 SF, all Existing', () => {
    const built = build();
    if (built === null || built === 'unresolved') throw new Error('not built');
    const objects: ModelObject[] = parsed(built.objects);
    const walls = objects.filter((o) => o.type === 'wall');
    const openings = objects.filter((o) => o.type === 'opening');
    const rooms = objects.filter((o) => o.type === 'room');
    expect(walls).toHaveLength(4);
    expect(openings).toHaveLength(1);
    expect(rooms).toHaveLength(1);
    expect(objects).toHaveLength(6);
    for (const w of walls) {
      const a = (w.data as WallData).attributes;
      expect(a.thickness).toBe(4.5);
      expect(a.height).toBe(96);
    }
    // Inside-face lengths: 120, 96, 120, 96.
    expect(
      walls.map((w) => {
        const g = (w.data as WallData).geometry;
        return Math.hypot(g.end.x - g.start.x, g.end.y - g.start.y);
      }),
    ).toEqual([120, 96, 120, 96]);
    const door = openings[0]!.data as OpeningData;
    expect(door.attributes.kind).toBe('door');
    expect(door.geometry.hostWallId).toBe(walls[0]!.id);
    // At its offset: the middle of the 120" wall.
    expect(door.geometry.offset).toBe(60);
    const room = rooms[0]!.data as RoomData;
    expect(roomAreaTenthsSqFt(room.geometry.boundary)).toBe(80);
    for (const o of objects) expect((o.data as { status: string }).status).toBe('existing');
    expect(built.imported).toEqual({ walls: 4, windows: 0, doors: 1, rooms: 1 });
  });

  it('once the original layout is set, everything takes the status new work takes', () => {
    const built = build({}, 'new');
    if (built === null || built === 'unresolved') throw new Error('not built');
    for (const o of parsed(built.objects))
      expect((o.data as { status: string }).status).toBe('new');
  });

  it('the room is 80.0 SF whichever way the sketch runs round it (thickness lies outside)', () => {
    const reversed = layoutItems({
      corners: [
        { id: 'a', x: 0, y: 0 },
        { id: 'b', x: 0, y: 80 },
        { id: 'c', x: 100, y: 80 },
        { id: 'd', x: 100, y: 0 },
      ],
      walls: [
        { id: 'w1', from: 'a', to: 'b' },
        { id: 'w2', from: 'b', to: 'c' },
        { id: 'w3', from: 'c', to: 'd' },
        { id: 'w4', from: 'd', to: 'a' },
      ],
      openings: [],
      dimensions: [
        { text: "8'", inches: 96, measures: { wall: 'w1' } },
        { text: "10'", inches: 120, measures: { wall: 'w2' } },
      ],
    });
    const built = layoutObjects(
      { items: reversed, corrections: {} },
      { level: LEVEL, status: 'existing', wallHeight: 108, existing: [], newId: ids() },
    );
    if (built === null || built === 'unresolved') throw new Error('not built');
    const objects = parsed(built.objects);
    const room = objects.find((o) => o.type === 'room')!.data as RoomData;
    expect(roomAreaTenthsSqFt(room.geometry.boundary)).toBe(80);
    for (const w of objects.filter((o) => o.type === 'wall'))
      expect((w.data as WallData).attributes.height).toBe(108);
  });

  it('a deleted opening is not written, and a layout with a conflict is not built', () => {
    const built = build({ o1: { deleted: true, fix: null } });
    if (built === null || built === 'unresolved') throw new Error('not built');
    expect(built.objects.filter((o) => o.type === 'opening')).toEqual([]);
    expect(built.counts).toEqual({ accepted: 4, deleted: 1 });
    // Typing 9' on the bottom wall makes the written lengths not close: Wall 1 (10'), Wall 3 (9').
    expect(build({ w3: { deleted: false, fix: { lengthIn: 108, text: "9'" } } })).toBe(
      'unresolved',
    );
  });

  it('a typed width is the opening width, its rough opening worked out from it', () => {
    const items = RECTANGLE.map((i) =>
      i.type === 'layout_opening' ? { ...i, widthIn: 32, widthText: '32"' } : i,
    );
    const built = layoutObjects(
      { items, corrections: { o1: { deleted: false, fix: { kind: 'window' } } } },
      { level: LEVEL, status: 'existing', wallHeight: 96, existing: [], newId: ids() },
    );
    if (built === null || built === 'unresolved') throw new Error('not built');
    const o = parsed(built.objects).find((x) => x.type === 'opening')!.data as OpeningData;
    expect(o.attributes.kind).toBe('window');
    expect(o.attributes.width).toBe(32);
    // A window's rough opening is 1/2" over its size (openings/opening.ts autoRoughOpening); a window is 48" high.
    expect(o.attributes.roughOpening).toEqual({ width: 32.5, height: 48.5 });
    expect(built.imported).toEqual({ walls: 4, windows: 1, doors: 0, rooms: 1 });
  });
});
