// EZD-3101 (2.5D build spec "Takeoff > Finish and fixture quantities": "Countertop: length of counter-bearing
// cabinets; area includes the overhang"; "Cabinet heights" rule 6; "Acceptance tests > Expected results": 15.5 LF;
// AC-EZD-3101-1 to -3; vault/build/assumptions/EZD-3101.md). Every expected number is worked by hand here, never from
// running the code.
//
// Sample kitchen (AC-EZD-3101-1): the north run B18, RNG30, B18, DW24, SB36, B18 bears a counter on all but RNG30:
// 18 + 18 + 24 + 36 + 18 = 114"; the island B24, DB24, B24: 72"; REF36 and T2484 bear none. 186" / 12 = 15.5 LF.
// Area, no piece drawn: the north run is two runs (RNG30 breaks it), 18 x 24 = 432 and 96 x 24 = 2,304; the island
// 72 x 24 = 1,728 (no overhang set). 4,464 sq in / 144 = 31.0 SF; with 10% countertop waste 4,910.4 / 144 = 34.1 SF.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import piecesModel from './fixtures/counts.model.json';
import { parseStoredObject, type ModelObject, type StoredObject } from '../schema';
import { countTakeoff, type TakeoffCountLine, type TakeoffCountSettings } from './counts';

const SETTINGS: TakeoffCountSettings = { countertopWaste: 10, wireSlack: 15 };

const parse = (stored: readonly StoredObject[]): ModelObject[] =>
  stored.map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });
const sample = (): ModelObject[] => parse(sampleKitchenModel());

type Of<T extends ModelObject['type']> = Extract<ModelObject, { type: T }>;
const runs = (objects: readonly ModelObject[]) =>
  objects.filter((o): o is Of<'cabinet_run'> => o.type === 'cabinet_run');
const island = (objects: readonly ModelObject[]) =>
  runs(objects).find((r) => r.data.attributes.kind === 'island')!;
const boxes = (objects: readonly ModelObject[]) =>
  objects.filter((o): o is Of<'cabinet_box'> => o.type === 'cabinet_box');
const codes = (objects: readonly ModelObject[], code: string) =>
  boxes(objects).filter((b) => b.data.attributes.code === code);

const lineOf = (
  objects: readonly ModelObject[],
  item: 'countertop_length' | 'countertop_area' | 'countertop',
  opts: { scope?: 'all' | 'new' } = {},
): TakeoffCountLine[] => countTakeoff(objects, SETTINGS, opts).filter((l) => l.item === item);
const one = (objects: readonly ModelObject[], item: 'countertop_length' | 'countertop_area') => {
  const found = lineOf(objects, item);
  expect(found).toHaveLength(1);
  return found[0]!;
};

// The model with the island run's attributes changed.
const withIsland = (
  objects: readonly ModelObject[],
  attrs: Partial<Of<'cabinet_run'>['data']['attributes']>,
): ModelObject[] => {
  const id = island(objects).id;
  return objects.map((o) =>
    o.id === id && o.type === 'cabinet_run'
      ? { ...o, data: { ...o.data, attributes: { ...o.data.attributes, ...attrs } } }
      : o,
  );
};

// Only the island: every other run and the members it lists are taken out.
const islandOnly = (objects: readonly ModelObject[]): ModelObject[] => {
  const keep = island(objects).id;
  const drop = new Set<string>();
  for (const r of runs(objects)) {
    if (r.id === keep) continue;
    drop.add(r.id);
    for (const id of [...r.data.attributes.base, ...r.data.attributes.upper]) drop.add(id);
  }
  return objects.filter((o) => !drop.has(o.id));
};

describe('EZD-3101 countertop length', () => {
  it('AC-EZD-3101-1: sample kitchen 114 + 72 = 186" = 15.5 LF; REF36, T2484 and RNG30 add nothing', () => {
    const objects = sample();
    const room = objects.find((o) => o.type === 'room')!;
    const l = one(objects, 'countertop_length');
    expect(l).toMatchObject({
      roomId: room.id,
      roomName: 'Kitchen',
      trade: 'countertops',
      item: 'countertop_length',
      key: '',
      unit: 'LF',
      qty: 15.5,
      waste: null,
      total: 15.5,
      count: null,
    });
    expect(l.sourceIds).toHaveLength(8);
    for (const code of ['REF36', 'T2484', 'RNG30'])
      for (const b of codes(objects, code)) expect(l.sourceIds).not.toContain(b.id);
    for (const b of boxes(objects).filter((b) => b.data.attributes.group === 'wall'))
      expect(l.sourceIds).not.toContain(b.id);
    for (const id of island(objects).data.attributes.base) expect(l.sourceIds).toContain(id);
  });

  it('AC-EZD-3101-3: a Demo counter-bearing cabinet adds no length: 186 - 18 = 168" = 14.0 LF', () => {
    const b18 = codes(sample(), 'B18')[0]!.id;
    const objects = sample().map((o) =>
      o.id === b18 ? ({ ...o, data: { ...o.data, status: 'demo' } } as ModelObject) : o,
    );
    const l = one(objects, 'countertop_length');
    expect(l.qty).toBe(14);
    expect(l.sourceIds).not.toContain(b18);
  });
});

describe('EZD-3101 countertop area', () => {
  it('sample kitchen with no piece drawn: 432 + 2,304 + 1,728 = 4,464 sq in = 31.0 SF, 34.1 SF with waste', () => {
    const l = one(sample(), 'countertop_area');
    expect(l).toMatchObject({
      trade: 'countertops',
      item: 'countertop_area',
      key: '',
      unit: 'SF',
      qty: 31,
      waste: { material: 'countertop', pct: 10 },
      total: 34.1,
      count: null,
    });
    expect(l.sourceIds).toHaveLength(8);
  });

  it('AC-EZD-3101-2: an island of three 24 x 24 with no overhang is 72 x 24 = 1,728 sq in = 12.0 SF', () => {
    const l = one(islandOnly(sample()), 'countertop_area');
    expect(l.qty).toBe(12);
    expect(one(islandOnly(sample()), 'countertop_length').qty).toBe(6);
  });

  it('AC-EZD-3101-2: a 12" overhang on one long side gives 72 x 36 = 2,592 sq in = 18.0 SF', () => {
    const overhang = { front: 12, back: 0, left: 0, right: 0 };
    const objects = withIsland(islandOnly(sample()), { overhang });
    expect(one(objects, 'countertop_area').qty).toBe(18);
    // The overhang widens the area, never the length: still 72" = 6.0 LF.
    expect(one(objects, 'countertop_length').qty).toBe(6);
    // On the whole sample kitchen: 4,464 + 72 x 12 = 5,328 sq in = 37.0 SF.
    expect(one(withIsland(sample(), { overhang }), 'countertop_area').qty).toBe(37);
  });

  it('a peninsula takes its overhang on each side: (1.5 + 72 + 1.5) x (24 + 12) = 2,700 sq in = 18.75 -> 18.8 SF', () => {
    const objects = withIsland(islandOnly(sample()), {
      kind: 'peninsula',
      overhang: { front: 12, back: 0, left: 1.5, right: 1.5 },
    });
    expect(one(objects, 'countertop_area').qty).toBe(18.8);
  });

  it('a wall run takes no overhang: the north run with one set is still 2,736 sq in', () => {
    const objects = sample();
    const north = runs(objects).find((r) =>
      r.data.attributes.base.includes(codes(objects, 'RNG30')[0]!.id),
    )!;
    const set = objects.map((o) =>
      o.id === north.id && o.type === 'cabinet_run'
        ? {
            ...o,
            data: {
              ...o.data,
              attributes: {
                ...o.data.attributes,
                overhang: { front: 12, back: 12, left: 12, right: 12 },
              },
            },
          }
        : o,
    );
    expect(one(set, 'countertop_area').qty).toBe(31);
  });

  it('AC-EZD-3101-3: a run covered by a drawn piece keeps the piece SF line and gets no second area line', () => {
    // A New piece "A" over the island with its 12" seating overhang: the island boxes stand at x 37.75-109.75,
    // y 81.75-105.75, so the piece is x 37.75-109.75, y 81.75-117.75: 72 x 36 = 2,592 sq in = 18.0 SF; 19.8 SF with
    // 10% waste. The island is covered, so the area line is the north run's alone: (18 + 96) x 24 = 2,736 sq in =
    // 19.0 SF; x 1.10 = 3,009.6 = 20.9 SF. The length is unchanged, 15.5 LF.
    const objects = sample();
    const level = objects.find((o) => o.type === 'room')!.data.level;
    const src = (piecesModel.objects as unknown as StoredObject[]).find(
      (o) =>
        o.type === 'countertop_piece' &&
        (o.data as { attributes: { label: string } }).attributes.label === 'B',
    )!;
    const data = src.data as { attributes: object };
    const [piece] = parse([
      {
        ...src,
        id: '00000000-0000-4000-8000-00000000f061',
        data: {
          ...data,
          level,
          status: 'new',
          attributes: { ...data.attributes, label: 'A' },
          geometry: {
            outline: [
              { x: 37.75, y: 81.75 },
              { x: 109.75, y: 81.75 },
              { x: 109.75, y: 117.75 },
              { x: 37.75, y: 117.75 },
            ],
          },
        },
      } as StoredObject,
    ]);
    const withPiece = [
      ...withIsland(objects, { overhang: { front: 12, back: 0, left: 0, right: 0 } }),
      piece!,
    ];
    const sf = lineOf(withPiece, 'countertop');
    expect(sf).toHaveLength(1);
    expect(sf[0]).toMatchObject({ key: 'A', qty: 18, total: 19.8, sourceIds: [piece!.id] });
    const area = one(withPiece, 'countertop_area');
    expect(area.qty).toBe(19);
    expect(area.total).toBe(20.9);
    for (const id of island(objects).data.attributes.base) expect(area.sourceIds).not.toContain(id);
    expect(one(withPiece, 'countertop_length').qty).toBe(15.5);
  });

  it('a piece over an end box takes that end overhang with it: (48 + 1.5) x 24 = 1,188 sq in = 8.25 -> 8.3 SF', () => {
    // The island alone with 1.5" left and right overhang and none front or back; a New piece over the first B24
    // (x 37.75-61.75). Its middle is covered, so the part left is DB24 + B24, 48", which holds the run's last counter
    // member and takes the right overhang only.
    const objects = withIsland(islandOnly(sample()), {
      overhang: { front: 0, back: 0, left: 1.5, right: 1.5 },
    });
    const level = objects.find((o) => o.type === 'room')!.data.level;
    const src = (piecesModel.objects as unknown as StoredObject[]).find(
      (o) =>
        o.type === 'countertop_piece' &&
        (o.data as { attributes: { label: string } }).attributes.label === 'B',
    )!;
    const data = src.data as { attributes: object };
    const [piece] = parse([
      {
        ...src,
        data: {
          ...data,
          level,
          status: 'new',
          geometry: {
            outline: [
              { x: 36.25, y: 81.75 },
              { x: 61.75, y: 81.75 },
              { x: 61.75, y: 105.75 },
              { x: 36.25, y: 105.75 },
            ],
          },
        },
      } as StoredObject,
    ]);
    const area = one([...objects, piece!], 'countertop_area');
    expect(area.qty).toBe(8.3);
    expect(area.sourceIds).toHaveLength(2);
  });

  it('a run every member of which a piece covers gives no area line', () => {
    const objects = islandOnly(sample());
    const level = objects.find((o) => o.type === 'room')!.data.level;
    const src = (piecesModel.objects as unknown as StoredObject[]).find(
      (o) =>
        o.type === 'countertop_piece' &&
        (o.data as { attributes: { label: string } }).attributes.label === 'B',
    )!;
    const data = src.data as { attributes: object };
    const [piece] = parse([
      {
        ...src,
        data: {
          ...data,
          level,
          status: 'new',
          geometry: {
            outline: [
              { x: 37.75, y: 81.75 },
              { x: 109.75, y: 81.75 },
              { x: 109.75, y: 105.75 },
              { x: 37.75, y: 105.75 },
            ],
          },
        },
      } as StoredObject,
    ]);
    expect(lineOf([...objects, piece!], 'countertop_area')).toEqual([]);
    expect(one([...objects, piece!], 'countertop_length').qty).toBe(6);
  });
});
