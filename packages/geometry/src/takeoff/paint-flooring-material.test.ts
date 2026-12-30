// EZD-3110 (2.5D build spec "Takeoff > Building materials": "Paint: net wall area x coats (default 2) / coverage
// (default 350 SF per gallon)", "Flooring material: flooring area plus waste by type (default 10% plank, 15% tile on a
// diagonal)"; AC-EZD-3110-1 to -4). Every expected number is worked by hand here (from the ACs), never from running
// the code.
//
// Sample kitchen: net wall area 47,768 sq in / 144 = 331.72 SF (EZD-3099). 2 coats, 350 SF per gallon, no waste:
// 331.72 x 2 / 350 = 1.90, 2 gallons. 10% waste: 331.72 x 2 x 1.10 / 350 = 2.09, 3 gallons. 3 coats: 331.72 x 3 / 350
// = 2.84, 3 gallons. Its flooring is 123.4 SF (EZD-3098), no tile layout, so plank: 123.4 x 1.10 = 135.74, 135.7 SF.
//
// A 120" x 96" room with no cabinets: 11,520 sq in = 80.0 SF. Plank 10%: 88.0 SF. Diagonal floor tile 15%: 92.0 SF.
// A straight floor tile layout with tile waste 10% and straight adjustment 0: 88.0 SF; herringbone (+5): 80.0 x 1.15 =
// 92.0 SF.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject, type Point } from '../schema';
import type { TilePattern } from '../schema/tile-layout';
import { roomFinishTakeoff, type TakeoffSettings } from './takeoff';

const settings = (over: Partial<TakeoffSettings> = {}): TakeoffSettings => ({
  waste: { tile: 10, drywall: 12, paint: null, trim: 10 },
  pattern: { straight: 0, diagonal: 2, herringbone: 5 },
  tileBoxSqFt: 10,
  drywallSheetSqFt: 32,
  paintCoats: 2,
  paintSqFtPerGallon: 350,
  plankWaste: 10,
  tileDiagonalWaste: 15,
  ...over,
});

const sample = (): ModelObject[] =>
  sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });

const only = (objects: readonly ModelObject[], s: TakeoffSettings, item: string) => {
  const found = roomFinishTakeoff(objects, s).filter((l) => l.item === item);
  expect(found).toHaveLength(1);
  return found[0]!;
};

describe('EZD-3110 paint gallons from the net wall area', () => {
  it('AC-EZD-3110-1: sample kitchen, 2 coats, 350 SF per gallon, no paint waste entered: 2 gallons', () => {
    const objects = sample();
    const room = objects.find((o) => o.type === 'room')!;
    const l = only(objects, settings(), 'paint_walls');
    expect(l).toMatchObject({
      roomId: room.id,
      trade: 'paint',
      unit: 'SF',
      qty: 331.7,
      waste: null,
      total: 331.7,
      count: { unit: 'gallons', value: 2 },
    });
    // The same area, from the same room, walls and openings, as the net drywall and paint line.
    const net = only(objects, settings(), 'wall_net');
    expect(l.qty).toBe(net.qty);
    expect(l.sourceIds).toEqual(net.sourceIds);
  });

  it('AC-EZD-3110-3: with paint waste 10 the walls need 3 gallons', () => {
    const l = only(
      sample(),
      settings({ waste: { tile: 10, drywall: 12, paint: 10, trim: 10 } }),
      'paint_walls',
    );
    expect(l.waste).toEqual({ material: 'paint', pct: 10 });
    expect(l.count).toEqual({ unit: 'gallons', value: 3 });
    // 47,768 x 1.10 / 144 = 364.89, 364.9 SF.
    expect(l.total).toBe(364.9);
  });

  it('AC-EZD-3110-4: 3 coats give 3 gallons', () => {
    expect(only(sample(), settings({ paintCoats: 3 }), 'paint_walls').count).toEqual({
      unit: 'gallons',
      value: 3,
    });
  });
});

describe('EZD-3110 flooring material by type', () => {
  it('the sample kitchen, no tile layout, is plank: 123.4 x 1.10 = 135.7 SF', () => {
    const objects = sample();
    const room = objects.find((o) => o.type === 'room')!;
    const l = only(objects, settings(), 'flooring_material');
    expect(l).toMatchObject({
      roomId: room.id,
      trade: 'flooring',
      unit: 'SF',
      qty: 123.4,
      waste: { material: 'plank', pct: 10 },
      total: 135.7,
      count: null,
    });
    expect(l.sourceIds[0]).toBe(room.id);
  });

  describe('a 120" x 96" room with no cabinets', () => {
    const base = sample();
    const LEVEL = base.find((o) => o.type === 'floor')!.id;
    const roomOf = base.find((o) => o.type === 'room')!;
    const id = (n: number) => `d3110000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const wall = (n: number, start: Point, end: Point): ModelObject => ({
      id: id(n),
      type: 'wall',
      data: {
        geometry: { start, end },
        status: 'existing',
        level: LEVEL,
        attributes: {
          thickness: 4.5,
          thicknessSide: 'right',
          height: 96,
          topCutToCeiling: false,
          bearing: false,
          layers: [
            { material: 'drywall', thickness: 0.5 },
            { material: 'stud', thickness: 3.5 },
            { material: 'drywall', thickness: 0.5 },
          ],
        },
      },
    });
    const ROOM = id(5);
    const room = {
      ...roomOf,
      id: ROOM,
      data: {
        ...roomOf.data,
        level: LEVEL,
        geometry: {
          boundary: [
            { x: 0, y: 0 },
            { x: 120, y: 0 },
            { x: 120, y: 96 },
            { x: 0, y: 96 },
          ],
        },
        attributes: { ...(roomOf.data as { attributes: object }).attributes, name: 'Kitchen' },
      },
    } as ModelObject;
    const floor = { id: LEVEL, type: 'floor', data: { name: 'Floor 1', order: 1 } } as ModelObject;
    const shell: ModelObject[] = [
      floor,
      wall(1, { x: 0, y: 0 }, { x: 120, y: 0 }),
      wall(2, { x: 120, y: 0 }, { x: 120, y: 96 }),
      wall(3, { x: 120, y: 96 }, { x: 0, y: 96 }),
      wall(4, { x: 0, y: 96 }, { x: 0, y: 0 }),
      room,
    ];
    const TILE = id(6);
    const floorTile = (pattern: TilePattern): ModelObject => ({
      id: TILE,
      type: 'tile_layout',
      data: {
        geometry: { host: { kind: 'floor', roomId: ROOM }, start: { x: 0, y: 0 } },
        status: 'new',
        level: LEVEL,
        attributes: { pattern, tileWidth: 12, tileHeight: 12, joint: 0 },
      },
    });

    it('AC-EZD-3110-2: plank gives 88.0 SF (80.0 x 1.10); a diagonal floor tile layout gives 92.0 SF (80.0 x 1.15)', () => {
      const plank = only(shell, settings(), 'flooring_material');
      expect(plank).toMatchObject({
        roomId: ROOM,
        qty: 80,
        waste: { material: 'plank', pct: 10 },
        total: 88,
        count: null,
        sourceIds: [ROOM],
      });
      const diagonal = only([...shell, floorTile('diagonal')], settings(), 'flooring_material');
      expect(diagonal).toMatchObject({
        roomId: ROOM,
        qty: 80,
        waste: { material: 'tile', pct: 15 },
        total: 92,
        count: null,
        sourceIds: [ROOM, TILE],
      });
    });

    it('a straight or herringbone layout keeps the tile waste and its pattern adjustment', () => {
      expect(
        only([...shell, floorTile('straight')], settings(), 'flooring_material'),
      ).toMatchObject({ waste: { material: 'tile', pct: 10 }, total: 88 });
      expect(
        only([...shell, floorTile('herringbone')], settings(), 'flooring_material'),
      ).toMatchObject({ waste: { material: 'tile', pct: 15 }, total: 92 });
    });

    it('the floor tile line keeps its boxes: 80.0 SF x 1.12 / 10 = 8.96, 9 boxes', () => {
      const t = only([...shell, floorTile('diagonal')], settings(), 'floor_tile');
      // Diagonal floor tile: tile waste 10 + diagonal adjustment 2 = 12%; 80.0 x 1.12 = 89.6 SF / 10 = 8.96, 9 boxes.
      expect(t.waste).toEqual({ material: 'tile', pct: 12 });
      expect(t.count).toEqual({ unit: 'boxes', value: 9 });
    });

    it('a waste not entered leaves the line with its SF and no total', () => {
      const plank = only(shell, settings({ plankWaste: null }), 'flooring_material');
      expect(plank).toMatchObject({
        qty: 80,
        waste: { material: 'plank', pct: null },
        total: null,
      });
      const diagonal = only(
        [...shell, floorTile('diagonal')],
        settings({ tileDiagonalWaste: undefined }),
        'flooring_material',
      );
      expect(diagonal).toMatchObject({ waste: { material: 'tile', pct: null }, total: null });
    });
  });
});
