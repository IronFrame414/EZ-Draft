// EZD-3134 (2.5D build spec "Selections and materials > Rules": "Selections carry into the takeoff as material lines
// with area or count"; "Takeoff > Building materials", Tile: "Each tiled zone's area plus waste"; AC-EZD-3134-1 to -4;
// vault/build/assumptions/EZD-3134.md). Every expected number is worked by hand here, never from running the code.
//
// The models are the sample kitchen's (fixtures/sample-kitchen.ts): 145 1/2" x 169 1/2" inside, walls 96" high. The
// north wall runs west to east from x 0 along the room's north side, its room face on the right; its 36" x 42" window
// (44" sill, so 44" to 86") runs 90" to 126" along it. The east wall runs south to north, room face on the left, with no
// opening. The south wall's west 90" is Demo. A base box's counter top is 34 1/2" + 1 1/2" = 36".
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import {
  parseStoredObject,
  type ModelObject,
  type StoredObject,
  type WallFaceArea,
} from '../schema';
import kitchenBath from './fixtures/kitchen-bath.model.json';
import { takeoff, type TakeoffAllSettings } from './counts';
import {
  selectionTakeoff,
  type TakeoffSelectionLine,
  type TakeoffSelections,
} from './selection-lines';

type Of<T extends ModelObject['type']> = Extract<ModelObject, { type: T }>;
type Box = Of<'cabinet_box'>;

const sample = (): ModelObject[] =>
  sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });

const TILE = '00000000-0000-4000-8000-00000000a001';
const COLOR = '00000000-0000-4000-8000-00000000a002';
const PULL = '00000000-0000-4000-8000-00000000a003';
const SELECTIONS: TakeoffSelections = {
  [TILE]: { name: 'Subway white 3x6', kind: 'tile_plank' },
  [COLOR]: { name: 'Agreeable Gray', kind: 'color' },
  [PULL]: { name: 'Bar pull 5"', kind: 'product_image' },
};
const zoneId = (n: number) => `00000000-0000-4000-8000-0000000fa${String(n).padStart(3, '0')}`;
const B48_ID = '00000000-0000-4000-8000-0000000b4801';
const W3630_ID = '00000000-0000-4000-8000-0000000c3630';

const boxes = (objects: readonly ModelObject[]) =>
  objects.filter((o): o is Box => o.type === 'cabinet_box');
const code = (objects: readonly ModelObject[], c: string) =>
  boxes(objects).find((b) => b.data.attributes.code === c)!;
const walls = (objects: readonly ModelObject[]) =>
  objects.filter((o): o is Of<'wall'> => o.type === 'wall');
// The north wall is the one from (0, D) to (W, D); the east one from (W, 0) to (W, D); the demo one the Demo wall.
const northWall = (objects: readonly ModelObject[]) =>
  walls(objects).find((w) => w.data.geometry.start.x === 0 && w.data.geometry.start.y > 0)!;
const eastWall = (objects: readonly ModelObject[]) =>
  walls(objects).find((w) => w.data.geometry.start.x > 0 && w.data.geometry.end.y > 0)!;
const demoWall = (objects: readonly ModelObject[]) =>
  walls(objects).find((w) => w.data.status === 'demo')!;
const roomOf = (objects: readonly ModelObject[]) => objects.find((o) => o.type === 'room')!;

// A box like `from` with its own code, width and height, hosted on the north wall's room face at `offset`.
const boxLike = (
  from: Box,
  id: string,
  c: string,
  width: number,
  height: number,
  offset: number,
): Box => ({
  ...from,
  id,
  data: {
    ...from.data,
    attributes: { ...from.data.attributes, code: c, width, height },
    geometry: { ...from.data.geometry!, offset },
  },
});

// No cabinets or runs of the sample's, then the given boxes.
const withBoxes = (objects: readonly ModelObject[], add: readonly ModelObject[]): ModelObject[] => [
  ...objects.filter((o) => o.type !== 'cabinet_box' && o.type !== 'cabinet_run'),
  ...add,
];

// The wall `id` with these area zones on its `side` face.
const withAreas = (
  objects: readonly ModelObject[],
  id: string,
  side: 'left' | 'right',
  areas: WallFaceArea[],
): ModelObject[] =>
  objects.map((o) => {
    if (o.type !== 'wall' || o.id !== id) return o;
    const faceAreas = { left: [], right: [], ...o.data.attributes.faceAreas, [side]: areas };
    return { ...o, data: { ...o.data, attributes: { ...o.data.attributes, faceAreas } } };
  });

const settings = (tile: number | null): TakeoffAllSettings => ({
  waste: { tile, drywall: 12, paint: 10, trim: 10 },
  pattern: { straight: 0, diagonal: 5, herringbone: 10 },
  tileBoxSqFt: 10,
  drywallSheetSqFt: 32,
  paintCoats: 2,
  paintSqFtPerGallon: 350,
  countertopWaste: 10,
  wireSlack: 15,
});

const selLines = (
  objects: readonly ModelObject[],
  tile: number | null = 10,
  selections: TakeoffSelections = SELECTIONS,
): TakeoffSelectionLine[] =>
  takeoff(objects, settings(tile), { selections }).filter(
    (l): l is TakeoffSelectionLine => l.trade === 'selections',
  );

// AC-EZD-3134-1's wall: a B48 at offset 0 on the north wall (clear of the window at 90" to 126"), with no wall cabinet
// above, and a backsplash zone with a set top of 72" wearing the tile: 48" x (72 - 36) = 1728 sq in = 12.0 SF.
const backsplashModel = (selectionId: string | null = TILE, b48Offset = 0): ModelObject[] => {
  const s = sample();
  const objects = withBoxes(s, [boxLike(code(s, 'B18'), B48_ID, 'B48', 48, 34.5, b48Offset)]);
  return withAreas(objects, northWall(objects).id, 'right', [
    { id: zoneId(1), kind: 'backsplash', setTop: 72, selectionId },
  ]);
};

describe('EZD-3134 zone and tile lines', () => {
  it('AC-EZD-3134-1: a 12.0 SF tile backsplash at 10% waste gives a 12.0 SF zone line and a 13.2 SF tile line', () => {
    const objects = backsplashModel();
    const room = roomOf(objects);
    const north = northWall(objects);
    const k = `${north.id.toLowerCase()}:right:${zoneId(1)}`;
    const lines = selLines(objects, 10).filter((l) => l.item !== 'selection_material');
    expect(lines).toEqual([
      {
        roomId: room.id,
        roomName: 'Kitchen',
        trade: 'selections',
        item: 'selection_zone',
        key: k,
        name: 'Subway white 3x6',
        unit: 'SF',
        qty: 12,
        waste: null,
        total: 12,
        count: null,
        sourceIds: [north.id],
      },
      {
        roomId: room.id,
        roomName: 'Kitchen',
        trade: 'selections',
        item: 'selection_tile',
        key: k,
        name: 'Subway white 3x6',
        unit: 'SF',
        qty: 12,
        waste: { material: 'tile', pct: 10 },
        // 12.0 x 1.10 = 13.2.
        total: 13.2,
        count: null,
        sourceIds: [north.id],
      },
    ]);
  });

  it('AC-EZD-3134-1: changing the waste setting changes only the tile line', () => {
    const objects = backsplashModel();
    const at10 = selLines(objects, 10);
    const at25 = selLines(objects, 25);
    const others = (ls: TakeoffSelectionLine[]) => ls.filter((l) => l.item !== 'selection_tile');
    expect(others(at25)).toEqual(others(at10));
    // 12.0 x 1.25 = 15.0.
    expect(at25.find((l) => l.item === 'selection_tile')).toMatchObject({
      qty: 12,
      waste: { material: 'tile', pct: 25 },
      total: 15,
    });
    // Not entered: the quantity stays, with no total.
    expect(selLines(objects, null).find((l) => l.item === 'selection_tile')).toMatchObject({
      qty: 12,
      waste: { material: 'tile', pct: null },
      total: null,
    });
  });

  it('a zone whose selection is not a tile or plank gives a zone line and no tile line', () => {
    const lines = selLines(backsplashModel(COLOR));
    expect(lines.map((l) => l.item)).toEqual(['selection_zone', 'selection_material']);
  });

  it('AC-EZD-3134-3: a zone with no selection adds no line', () => {
    expect(selLines(backsplashModel(null))).toEqual([]);
  });

  it('a zone naming a selection the map does not hold reads as no selection', () => {
    expect(selLines(backsplashModel(), 10, {})).toEqual([]);
  });

  it('AC-EZD-3134-3: a zone on a demo wall adds no line', () => {
    // The Demo wall's room face is its right (north) face; a 30" x 96" area wearing the color.
    const s = sample();
    const objects = withAreas(s, demoWall(s).id, 'right', [
      { id: zoneId(2), kind: 'area', start: 0, end: 30, top: 96, selectionId: COLOR },
    ]);
    expect(selLines(objects)).toEqual([]);
  });

  it('AC-EZD-3134-3: moving a cabinet so the backsplash changes area changes its lines, nothing typed', () => {
    // Moved to offset 60, the B48 runs 60" to 108"; the window's part in the band (36" to 72") is 90" to 108" by
    // 44" to 72": 18 x 28 = 504 sq in. 1728 - 504 = 1224 sq in = 8.5 SF; with 10% waste 9.35, to the nearest 0.1 9.4.
    const before = selLines(backsplashModel(TILE, 0));
    const after = selLines(backsplashModel(TILE, 60));
    expect(before.map((l) => [l.item, l.qty, l.total])).toEqual([
      ['selection_zone', 12, 12],
      ['selection_tile', 12, 13.2],
      ['selection_material', 12, 12],
    ]);
    expect(after.map((l) => [l.item, l.qty, l.total])).toEqual([
      ['selection_zone', 8.5, 8.5],
      ['selection_tile', 8.5, 9.4],
      ['selection_material', 8.5, 8.5],
    ]);
  });

  it('a wall cabinet above the counter tops the zone: its lines follow it', () => {
    // A W3630 (bottom 84 - 30 = 54") over the first 36" of the B48: 36 x (54 - 36) + 12 x (72 - 36) = 648 + 432 =
    // 1080 sq in = 7.5 SF.
    const s = sample();
    const objects = withAreas(
      withBoxes(s, [
        boxLike(code(s, 'B18'), B48_ID, 'B48', 48, 34.5, 0),
        boxLike(code(s, 'W1830'), W3630_ID, 'W3630', 36, 30, 0),
      ]),
      northWall(s).id,
      'right',
      [{ id: zoneId(1), kind: 'backsplash', setTop: 72, selectionId: TILE }],
    );
    expect(selLines(objects).find((l) => l.item === 'selection_zone')?.qty).toBe(7.5);
  });
});

describe('EZD-3134 material lines', () => {
  it('AC-EZD-3134-2: one color on zones of 30.0, 10.0 and 40.0 SF gives one material line of 80.0 SF', () => {
    // Areas 96" high (the wall's height): north 0" to 45" (45 x 96 = 4320 sq in = 30.0 SF) and 45" to 60" (15 x 96 =
    // 1440 = 10.0 SF), both clear of the window; east 0" to 60" (60 x 96 = 5760 = 40.0 SF). 30 + 10 + 40 = 80.0 SF.
    const s = sample();
    const north = northWall(s);
    const east = eastWall(s);
    const objects = withAreas(
      withAreas(s, north.id, 'right', [
        { id: zoneId(3), kind: 'area', start: 0, end: 45, top: 96, selectionId: COLOR },
        { id: zoneId(4), kind: 'area', start: 45, end: 60, top: 96, selectionId: COLOR },
      ]),
      east.id,
      'left',
      [{ id: zoneId(5), kind: 'area', start: 0, end: 60, top: 96, selectionId: COLOR }],
    );
    const lines = selLines(objects);
    const zones = lines.filter((l) => l.item === 'selection_zone');
    expect(zones.map((l) => l.qty).sort((a, b) => a - b)).toEqual([10, 30, 40]);
    const materials = lines.filter((l) => l.item === 'selection_material');
    expect(materials).toEqual([
      {
        roomId: null,
        roomName: null,
        trade: 'selections',
        item: 'selection_material',
        key: `${COLOR}:sf`,
        name: 'Agreeable Gray',
        unit: 'SF',
        qty: 80,
        waste: null,
        total: 80,
        count: null,
        sourceIds: expect.arrayContaining([north.id, east.id]) as unknown as string[],
      },
    ]);
  });

  it('AC-EZD-3134-2: a hardware selection on four cabinets gives a line with count 4', () => {
    const s = sample();
    const four = boxes(s)
      .slice(0, 4)
      .map((b) => b.id);
    const objects = s.map((o) =>
      o.type === 'cabinet_box' && four.includes(o.id)
        ? {
            ...o,
            data: {
              ...o.data,
              attributes: { ...o.data.attributes, materials: { hardware: { selectionId: PULL } } },
            },
          }
        : o,
    );
    expect(selLines(objects)).toEqual([
      {
        roomId: null,
        roomName: null,
        trade: 'selections',
        item: 'selection_material',
        key: `${PULL}:ea`,
        name: 'Bar pull 5"',
        unit: 'EA',
        qty: 4,
        waste: null,
        total: 4,
        count: null,
        sourceIds: four,
      },
    ]);
  });

  it('a demo cabinet wearing the hardware is not counted', () => {
    const s = sample();
    const two = boxes(s)
      .slice(0, 2)
      .map((b) => b.id);
    const objects = s.map((o) =>
      o.type === 'cabinet_box' && two.includes(o.id)
        ? {
            ...o,
            data: {
              ...o.data,
              status: o.id === two[0] ? ('demo' as const) : o.data.status,
              attributes: { ...o.data.attributes, materials: { hardware: { selectionId: PULL } } },
            },
          }
        : o,
    );
    expect(selLines(objects).map((l) => [l.qty, l.sourceIds])).toEqual([[1, [two[1]]]]);
  });

  it("a room's floor selection totals its flooring and its ceiling selection its ceiling area", () => {
    const s = sample();
    const room = roomOf(s) as Of<'room'>;
    const objects = s.map((o) =>
      o.id === room.id && o.type === 'room'
        ? {
            ...o,
            data: {
              ...o.data,
              attributes: {
                ...o.data.attributes,
                materials: { floor: { selectionId: TILE }, ceiling: { selectionId: COLOR } },
              },
            },
          }
        : o,
    );
    const all = takeoff(objects, settings(10), { selections: SELECTIONS });
    const flooring = all.find((l) => l.item === 'flooring' && l.roomId === room.id)!;
    const ceiling = all.find((l) => l.item === 'ceiling_area' && l.roomId === room.id)!;
    const materials = selLines(objects).filter((l) => l.item === 'selection_material');
    expect(materials.map((l) => [l.key, l.unit, l.qty])).toEqual([
      [`${TILE}:sf`, 'SF', flooring.qty],
      [`${COLOR}:sf`, 'SF', ceiling.qty],
    ]);
    // The sample's expected numbers (EZD-3001): 123.4 SF of flooring; a flat ceiling is the floor area, 171.3 SF.
    expect(flooring.qty).toBe(123.4);
    expect(ceiling.qty).toBe(171.3);
  });

  it("a cabinet run's counter selection totals the countertop area of the run's members", () => {
    // The EZD-1611a kitchen and bath (fixtures/kitchen-bath.md; EZD-3101, no piece drawn): the kitchen run's B36 and
    // SB36, 72" x 24" deep = 1,728 sq in = 12.0 SF; the bath vanity run's V30, 30" x 21" = 630 sq in = 4.375 -> 4.4 SF.
    const kb = (kitchen: string, vanity: string): ModelObject[] =>
      (kitchenBath.objects as StoredObject[]).map((stored) => {
        const r = parseStoredObject(stored);
        if (!r.ok) throw new Error(stored.id);
        const o = r.object;
        if (o.type !== 'cabinet_run') return o;
        const selectionId = o.data.attributes.name === 'Vanity' ? vanity : kitchen;
        return {
          ...o,
          data: {
            ...o.data,
            attributes: { ...o.data.attributes, materials: { counter: { selectionId } } },
          },
        };
      });
    const material = (objects: ModelObject[]) =>
      selLines(objects)
        .filter((l) => l.item === 'selection_material')
        .map((l) => [l.name, l.qty]);
    expect(material(kb(COLOR, TILE))).toEqual([
      ['Agreeable Gray', 12],
      ['Subway white 3x6', 4.4],
    ]);
    // Both runs wearing the one counter: 12.0 + 4.4 = 16.4 SF.
    expect(material(kb(COLOR, COLOR))).toEqual([['Agreeable Gray', 16.4]]);
  });

  it('the engine reads only the map it is given: no selections, no lines, and every other line is unchanged', () => {
    const objects = backsplashModel();
    const without = takeoff(objects, settings(10));
    const withSel = takeoff(objects, settings(10), { selections: SELECTIONS });
    expect(without.some((l) => l.trade === 'selections')).toBe(false);
    expect(withSel.filter((l) => l.trade !== 'selections')).toEqual(without);
    expect(selectionTakeoff(objects, {}, settings(10))).toEqual([]);
  });
});

describe('EZD-3134 no price', () => {
  it('AC-EZD-3134-4: no Selections line has a cost, price or supplier field', () => {
    const objects = backsplashModel();
    const lines = selLines(objects);
    expect(lines.length).toBe(3);
    for (const l of lines) {
      expect(Object.keys(l).sort()).toEqual(
        [
          'count',
          'item',
          'key',
          'name',
          'qty',
          'roomId',
          'roomName',
          'sourceIds',
          'total',
          'trade',
          'unit',
          'waste',
        ].sort(),
      );
      expect(JSON.stringify(l)).not.toMatch(/cost|price|supplier|link|http/i);
    }
  });
});
