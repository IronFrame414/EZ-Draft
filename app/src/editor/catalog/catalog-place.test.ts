// EZD-1602 (AC-EZD-1602-1 "A dragged sink snaps to the sink base"; S09 Controls "Product card drag"; S09 Validation
// "Placement"; vault/build/assumptions/EZD-1602.md Settled rows). Expected values from the board run's own geometry
// (test-utils/board-run.ts): the back wall runs (0,0) to (117 1/2,0), 4 1/2" thick on its right (y below 0), so the
// run's front faces +y. Base row F3, B15, DW24, SB36, B18, B21 from x = 0, 24" deep: SB36 stands from x 42 to 78, so
// its centre is (60, 12); B18 from 78 to 96, centre (87, 12).
import { DEFAULT_WINDOW_SIZE, NO_NUMBERS, type ModelObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { modelObjects } from '../cabinets/cabinet-view';
import { boardModel, CAB_FLOOR, CAB_RUN, CAB_WALL, cabId } from '../cabinets/test-utils/board-run';
import {
  catalogDragText,
  catalogPlaceKind,
  placeCatalogItem,
  readCatalogDrag,
  type CatalogDrag,
  type CatalogPlaceContext,
} from './catalog-place';

const ITEM = 'a0000000-0000-4000-8000-000000000001';
const NEW = 'b0000000-0000-4000-8000-000000000001';

const ctx = (over: Partial<CatalogPlaceContext> = {}): CatalogPlaceContext => ({
  objects: modelObjects(boardModel()),
  level: CAB_FLOOR,
  status: 'new',
  newId: () => NEW,
  pixelsPerInch: 2,
  highs: NO_NUMBERS,
  ...over,
});

const item = (over: Partial<CatalogDrag>): CatalogDrag => ({
  id: ITEM,
  category: 'plumbing_fixtures',
  subcategory: 'sink',
  width: 33,
  depth: 22,
  height: 9,
  ...over,
});

type Placed = {
  geometry: {
    center: { x: number; y: number };
    axis: { x: number; y: number };
    hostWallId?: string | null;
  };
  status: string;
  level: string;
  attributes: Record<string, unknown>;
};
const placedData = (r: ReturnType<typeof placeCatalogItem>) => {
  const c = r?.changes.find((ch) => ch.id === NEW);
  return c?.value?.data as Placed | undefined;
};

describe('EZD-1602 what a card places', () => {
  it('groups that drag and groups that do not (Settled row 1)', () => {
    expect(catalogPlaceKind(item({}))).toEqual({ type: 'fixture', kind: 'sink' });
    expect(catalogPlaceKind(item({ category: 'appliances', subcategory: 'cooktop' }))).toEqual({
      type: 'fixture',
      kind: 'cooktop',
    });
    expect(catalogPlaceKind(item({ category: 'windows_doors', subcategory: 'door' }))).toEqual({
      type: 'opening',
      kind: 'door',
    });
    expect(
      catalogPlaceKind(item({ category: 'cabinets', subcategory: 'sink_base', width: 36 })),
    ).toMatchObject({
      type: 'cabinet',
      row: { key: 'sb' },
    });
    // Base is two library rows: one door to 24", two doors above.
    expect(
      catalogPlaceKind(item({ category: 'cabinets', subcategory: 'base', width: 30 })),
    ).toMatchObject({
      row: { key: 'b2' },
    });
    // A faucet has no fixture kind; finishes and lighting do not drag.
    expect(catalogPlaceKind(item({ subcategory: 'faucet' }))).toBeNull();
    expect(catalogPlaceKind(item({ category: 'lighting', subcategory: 'pendant' }))).toBeNull();
    expect(catalogPlaceKind(item({ category: 'countertops', subcategory: 'quartz' }))).toBeNull();
    expect(catalogPlaceKind(item({ category: 'tile', subcategory: 'floor' }))).toBeNull();
    expect(catalogPlaceKind(item({ subcategory: null }))).toBeNull();
  });

  it('the drag text reads back; a card that does not drag has none', () => {
    const text = catalogDragText(item({}));
    expect(text).not.toBeNull();
    expect(readCatalogDrag(text!)).toEqual(item({}));
    expect(catalogDragText(item({ subcategory: 'faucet' }))).toBeNull();
    expect(readCatalogDrag('not json')).toBeNull();
    // The link fields are uuids: a drag naming anything else places nothing.
    expect(readCatalogDrag(JSON.stringify({ ...item({}), id: 'p1' }))).toBeNull();
    expect(
      readCatalogDrag(JSON.stringify({ id: ITEM, category: 'paint', subcategory: 'flat' })),
    ).toBeNull();
  });
});

describe('AC-EZD-1602-1 a dragged sink snaps to the sink base', () => {
  it('dropped inside SB36 it is centred on the box, its front at the box front, the item W × D, linked', () => {
    const r = placeCatalogItem(item({}), { x: 50, y: 5 }, ctx());
    expect(r?.id).toBe(NEW);
    expect(r?.changes).toHaveLength(1);
    expect(r?.changes[0]?.value?.type).toBe('fixture');
    const d = placedData(r)!;
    expect(d.geometry.center).toEqual({ x: 60, y: 12 });
    // Width along the box; the back (left of the axis) toward the wall at y 0, so the front faces +y.
    expect(d.geometry.axis).toEqual({ x: -1, y: 0 });
    expect(d.attributes).toEqual({ kind: 'sink', width: 33, depth: 22, catalogItemId: ITEM });
    expect(d.level).toBe(CAB_FLOOR);
  });

  it('the status-bar toggle decides the status', () => {
    expect(
      placedData(placeCatalogItem(item({}), { x: 70, y: 20 }, ctx({ status: 'existing' })))!.status,
    ).toBe('existing');
  });

  it('a sink over a plain base box does not snap to it; off every box it takes the snapped point, facing down', () => {
    const onBase = placedData(placeCatalogItem(item({}), { x: 10.25, y: 10.25 }, ctx()))!;
    expect(onBase.geometry.center).toEqual({ x: 10.5, y: 10.5 });
    const open = placedData(placeCatalogItem(item({}), { x: 200.2, y: 150.1 }, ctx()))!;
    expect(open.geometry.center).toEqual({ x: 200, y: 150 });
    expect(open.geometry.axis).toEqual({ x: 1, y: 0 });
  });

  it('a cooktop snaps to a base box (B18), a sink with no size on record takes the starting size', () => {
    const cook = placedData(
      placeCatalogItem(
        item({ category: 'appliances', subcategory: 'cooktop', width: 30, depth: 21 }),
        { x: 85, y: 20 },
        ctx(),
      ),
    )!;
    expect(cook.geometry.center).toEqual({ x: 87, y: 12 });
    const bare = placedData(
      placeCatalogItem(item({ width: null, depth: null }), { x: 60, y: 12 }, ctx()),
    )!;
    expect(bare.attributes).toMatchObject({ width: 33, depth: 22 });
  });
});

describe('EZD-1602 windows, doors and cabinets', () => {
  it('a window dropped by the wall goes on it at the item width and height, numbered, linked', () => {
    const r = placeCatalogItem(
      item({ category: 'windows_doors', subcategory: 'window', width: 30, height: 40 }),
      { x: 30, y: -1 },
      ctx({ highs: { wall: 0, door: 0, window: 2 } }),
    );
    expect(r?.changes).toHaveLength(1);
    const d = placedData(r)!;
    expect(r?.changes[0]?.value?.type).toBe('opening');
    expect(d.geometry.hostWallId).toBe(CAB_WALL);
    expect(d.attributes).toMatchObject({
      kind: 'window',
      width: 30,
      height: 40,
      number: 3,
      catalogItemId: ITEM,
    });
    expect(d.status).toBe('new');
  });

  it('a door with no height on record takes the door starting height; off every wall nothing is placed', () => {
    const d = placedData(
      placeCatalogItem(
        item({ category: 'windows_doors', subcategory: 'window', width: 24, height: null }),
        { x: 100, y: 0 },
        ctx(),
      ),
    )!;
    expect(d.attributes.height).toBe(DEFAULT_WINDOW_SIZE.height);
    expect(
      placeCatalogItem(
        item({ category: 'windows_doors', subcategory: 'door', width: 36 }),
        { x: 60, y: 300 },
        ctx(),
      ),
    ).toBeNull();
  });

  it('a cabinet dropped on the run is inserted at the drop place, at the item size, linked', () => {
    const r = placeCatalogItem(
      item({ category: 'cabinets', subcategory: 'base', width: 12, depth: 21, height: 34.5 }),
      { x: 45, y: 10 },
      ctx(),
    );
    expect(r?.id).toBe(NEW);
    const run = r?.changes.find((c) => c.id === CAB_RUN)?.value?.data as {
      attributes: { base: string[] };
    };
    // After F3 (middle 1.5), B15 (10.5) and DW24 (30); before SB36 (60).
    expect(run.attributes.base).toEqual([
      cabId(1),
      cabId(2),
      cabId(3),
      NEW,
      cabId(4),
      cabId(5),
      cabId(6),
    ]);
    const box = placedData(r)!;
    expect(box.attributes).toMatchObject({
      boxType: 'base',
      code: 'B12',
      width: 12,
      depth: 21,
      height: 34.5,
      catalogItemId: ITEM,
    });
  });

  it('a cabinet off every run places nothing', () => {
    expect(
      placeCatalogItem(
        item({ category: 'cabinets', subcategory: 'base', width: 12 }),
        { x: 60, y: 300 },
        ctx(),
      ),
    ).toBeNull();
  });

  it('nothing is placed for a non-finite point', () => {
    const objects: ModelObject[] = [];
    expect(placeCatalogItem(item({}), { x: Number.NaN, y: 0 }, ctx({ objects }))).toBeNull();
  });
});
