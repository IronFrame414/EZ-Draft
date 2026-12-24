// EZD-3102 (2.5D build spec "Takeoff > Finish and fixture quantities": "Backsplash: counter length x the height from
// counter to wall cabinet bottom, or to a set height where there is no wall cabinet, less window area"; "Cabinet
// heights" rules 1, 3 and 6; AC-EZD-3102-1 to -4; vault/build/assumptions/EZD-3102.md). Every expected number is worked
// by hand here, never from running the code.
//
// The models are the sample kitchen's (fixtures/sample-kitchen.ts): the north wall runs west to east from x 0 and
// hosts its cabinets on its right (room) face; its walls keep the default heights, base 34 1/2" and wall-cabinet top
// 84", so a counter top is 34.5 + 1.5 = 36". Its window is 36" x 42" with a 44" sill, centred 108" along the north wall,
// over SB36 (offsets 90 to 126).
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject } from '../schema';
import { BACKSPLASH_SET_HEIGHT_IN } from './backsplash';
import { countTakeoff, type TakeoffCountLine } from './counts';

type Of<T extends ModelObject['type']> = Extract<ModelObject, { type: T }>;
type Box = Of<'cabinet_box'>;

const sample = (): ModelObject[] =>
  sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });

const boxes = (objects: readonly ModelObject[]) =>
  objects.filter((o): o is Box => o.type === 'cabinet_box');
const code = (objects: readonly ModelObject[], c: string) =>
  boxes(objects).find((b) => b.data.attributes.code === c)!;
// The north wall: the wall the boxes on a right face are hosted on (the east wall's are on its left face).
const northWall = (objects: readonly ModelObject[]): Of<'wall'> => {
  const host = boxes(objects)
    .map((b) => b.data.geometry?.host)
    .find((h) => h?.kind === 'wall' && h.side === 'right');
  if (host?.kind !== 'wall') throw new Error('no box on the north wall');
  return objects.find((o): o is Of<'wall'> => o.type === 'wall' && o.id === host.wallId)!;
};

const backsplash = (
  objects: readonly ModelObject[],
  opts: { scope?: 'all' | 'new'; height?: number } = {},
): TakeoffCountLine[] =>
  countTakeoff(
    objects,
    {
      countertopWaste: 10,
      wireSlack: 15,
      ...(opts.height === undefined ? {} : { backsplashHeightIn: opts.height }),
    },
    { scope: opts.scope ?? 'all' },
  ).filter((l) => l.item === 'backsplash');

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

// No cabinets or runs of the sample's, then the given boxes. The walls, room, floor and openings stay.
const withBoxes = (objects: readonly ModelObject[], add: readonly ModelObject[]): ModelObject[] => [
  ...objects.filter((o) => o.type !== 'cabinet_box' && o.type !== 'cabinet_run'),
  ...add,
];

const B36_ID = '00000000-0000-4000-8000-0000000b3601';
const W3630_ID = '00000000-0000-4000-8000-0000000c3630';

// AC-EZD-3102-1's wall: a B36 at offset 0 on the north wall (clear of the window, 90 to 126) under a W3630 at the same
// offset. The B36 is a copy of the sample's B18 (base group, counter flag, 24" deep, no height override); the W3630 of
// its W1830 (wall group, 12" deep) at 36" wide and 30" high.
const b36UnderW3630 = (objects: readonly ModelObject[]): ModelObject[] =>
  withBoxes(objects, [
    boxLike(code(objects, 'B18'), B36_ID, 'B36', 36, 34.5, 0),
    boxLike(code(objects, 'W1830'), W3630_ID, 'W3630', 36, 30, 0),
  ]);

const withWallTop = (objects: readonly ModelObject[], wallTop: number): ModelObject[] => {
  const north = northWall(objects);
  return objects.map((o) =>
    o.id === north.id && o.type === 'wall'
      ? {
          ...o,
          data: {
            ...o.data,
            attributes: { ...o.data.attributes, cabinetHeights: { base: 34.5, wallTop } },
          },
        }
      : o,
  );
};

describe('EZD-3102 backsplash area', () => {
  it('the set height where no wall cabinet is above is 18" (84 - 30 - 36)', () => {
    expect(BACKSPLASH_SET_HEIGHT_IN).toBe(84 - 30 - 36);
  });

  it('AC-EZD-3102-1: a B36 (base 34 1/2") under a W3630 topped at 84": 18" x 36" = 648 sq in = 4.5 SF', () => {
    // Counter top 34.5 + 1.5 = 36"; the W3630's bottom 84 - 30 = 54"; band 36 to 54 = 18" high.
    const objects = b36UnderW3630(sample());
    const room = objects.find((o) => o.type === 'room')!;
    const north = northWall(objects);
    const lines = backsplash(objects);
    expect(lines).toEqual([
      {
        roomId: room.id,
        roomName: 'Kitchen',
        trade: 'countertops',
        item: 'backsplash',
        key: `${north.id.toLowerCase()}:right`,
        unit: 'SF',
        qty: 4.5,
        waste: null,
        total: 4.5,
        count: null,
        sourceIds: [B36_ID],
      },
    ]);
  });

  it('AC-EZD-3102-2: an SB36 with no wall cabinet above, under the 36" x 42" window at a 44" sill: 288 sq in = 2.0 SF', () => {
    // Band 36 to 36 + 18 = 54"; 36 x 18 = 648 sq in, less the window's part in the band 36 x (54 - 44) = 360 sq in:
    // 288 sq in / 144 = 2.0 SF.
    const objects = sample();
    const lines = backsplash(withBoxes(objects, [code(objects, 'SB36')]));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ qty: 2, total: 2, sourceIds: [code(objects, 'SB36').id] });
  });

  it('AC-EZD-3102-3: the north wall wall-cabinet top at 90" makes the first case 24" x 36" = 864 sq in = 6.0 SF', () => {
    // The W3630 now hangs 90 - 30 = 60" at its bottom: band 36 to 60 = 24" high.
    const lines = backsplash(withWallTop(b36UnderW3630(sample()), 90));
    expect(lines).toHaveLength(1);
    expect(lines[0]!.qty).toBe(6);
  });

  it('AC-EZD-3102-4: an island counter gives no backsplash', () => {
    // Only the island run and its three boxes (B24, DB24, B24), all with the counter flag, hosted on the run.
    const objects = sample();
    const island = objects.find(
      (o): o is Of<'cabinet_run'> =>
        o.type === 'cabinet_run' && o.data.attributes.kind === 'island',
    )!;
    const keep = new Set([island.id, ...island.data.attributes.base]);
    const islandOnly = objects.filter(
      (o) => (o.type !== 'cabinet_box' && o.type !== 'cabinet_run') || keep.has(o.id),
    );
    expect(boxes(islandOnly)).toHaveLength(3);
    expect(backsplash(islandOnly)).toEqual([]);
    // A peninsula is hosted on its run too: none.
    const peninsula = islandOnly.map((o) =>
      o.id === island.id && o.type === 'cabinet_run'
        ? {
            ...o,
            data: { ...o.data, attributes: { ...o.data.attributes, kind: 'peninsula' as const } },
          }
        : o,
    );
    expect(backsplash(peninsula)).toEqual([]);
  });

  it('AC-EZD-3102-4: a Demo cabinet gives no backsplash', () => {
    const objects = b36UnderW3630(sample()).map((o) =>
      o.id === B36_ID ? ({ ...o, data: { ...o.data, status: 'demo' } } as ModelObject) : o,
    );
    expect(backsplash(objects)).toEqual([]);
  });

  it('the sample kitchen north wall: 1,692 sq in = 11.75 -> 11.8 SF; RNG30 and the east wall add nothing', () => {
    // Base: B18 0-18, RNG30 18-48 (no counter), B18 48-66, DW24 66-90, SB36 90-126, B18 126-144. Wall cabinets
    // (30" high, bottoms at 54"): W1830 0-18, W1830 48-66, W2430 66-90, W1830 126-144; none over SB36. Band 18" high
    // throughout: 18 x 18 + 18 x 18 + 24 x 18 + (36 x 18 - 36 x 10) + 18 x 18 = 324 + 324 + 432 + 288 + 324 = 1,692 sq
    // in / 144 = 11.75 -> 11.8 SF (nearest 0.1). The east wall's REF36 and T2484 bear no counter.
    const objects = sample();
    const lines = backsplash(objects);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ roomName: 'Kitchen', qty: 11.8, total: 11.8 });
    const bearing = ['B18', 'DW24', 'SB36'];
    const ids = boxes(objects)
      .filter(
        (b) => b.data.geometry?.host.kind === 'wall' && bearing.includes(b.data.attributes.code),
      )
      .map((b) => b.id);
    expect([...lines[0]!.sourceIds].sort()).toEqual([...ids].sort());
    expect(ids).toHaveLength(5);
  });

  it('the set height is a takeoff setting (24", 12" and 6" over the lone SB36)', () => {
    // 24": band 36 to 60; 864 - 576 = 288 sq in = 2.0 SF. 12": band 36 to 48; 432 - 144 = 288 sq in = 2.0 SF. 6":
    // band 36 to 42, under the 44" sill: 36 x 6 = 216 sq in = 1.5 SF.
    const objects = sample();
    const sb = withBoxes(objects, [code(objects, 'SB36')]);
    expect(backsplash(sb, { height: 24 })[0]!.qty).toBe(2);
    expect(backsplash(sb, { height: 12 })[0]!.qty).toBe(2);
    expect(backsplash(sb, { height: 6 })[0]!.qty).toBe(1.5);
  });

  it('a Demo window is not taken off: the lone SB36 is 648 sq in = 4.5 SF', () => {
    const objects = sample();
    const sb = withBoxes(objects, [code(objects, 'SB36')]).map((o) =>
      o.type === 'opening' && o.data.attributes.kind === 'window'
        ? ({ ...o, data: { ...o.data, status: 'demo' } } as ModelObject)
        : o,
    );
    expect(backsplash(sb)[0]!.qty).toBe(4.5);
  });

  it('a counter stretch half under a wall cabinet: B36 under a W1830 at offset 0 is 18 x 18 + 18 x 18 = 648 sq in = 4.5 SF', () => {
    // 0-18 under the W1830 (bottom 54): 18" high; 18-36 open: the set height, 18" again. With the wall top at 90 the
    // W1830's bottom is 60: 18 x 24 + 18 x 18 = 432 + 324 = 756 sq in = 5.25 -> 5.3 SF.
    const objects = sample();
    const model = withBoxes(objects, [
      boxLike(code(objects, 'B18'), B36_ID, 'B36', 36, 34.5, 0),
      boxLike(code(objects, 'W1830'), W3630_ID, 'W1830', 18, 30, 0),
    ]);
    expect(backsplash(model)[0]!.qty).toBe(4.5);
    expect(backsplash(withWallTop(model, 90))[0]!.qty).toBe(5.3);
  });

  it('the new-work scope counts New counter members only (the sample boxes are New)', () => {
    const objects = b36UnderW3630(sample());
    expect(backsplash(objects, { scope: 'new' })[0]!.qty).toBe(4.5);
    const existing = objects.map((o) =>
      o.id === B36_ID ? ({ ...o, data: { ...o.data, status: 'existing' } } as ModelObject) : o,
    );
    expect(backsplash(existing, { scope: 'new' })).toEqual([]);
    expect(backsplash(existing, { scope: 'all' })[0]!.qty).toBe(4.5);
  });
});
