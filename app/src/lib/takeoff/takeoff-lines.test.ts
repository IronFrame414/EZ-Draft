// EZD-1613 (S19 Controls "Group by Room / Trade"; vault/build/assumptions/EZD-1613.md Settled "Source picker", "Unit
// cost and Cost columns", "States"): the Takeoff screen's pure answers. Expected values are worked by hand from the
// lines written here (board S19: Floor tile 118.6 SF at 20% → 142.3 SF, 12 boxes; a $[ ] unit cost per box).
import { describe, expect, it } from 'vitest';
import { takeoffCsv, type TakeoffCsvText } from './takeoff-csv';
import {
  costQuantity,
  differingLines,
  filterLines,
  groupLines,
  keyLabel,
  lineCost,
  lineItemId,
  missingWaste,
  moneyText,
  qtyText,
  roomRows,
  tradeRows,
  unitKey,
  viewLineOf,
  viewLinesOf,
  type TakeoffViewLine,
} from './takeoff-lines';

// As the worker gives them (`count`).
describe('EZD-1613 takeoff lines', () => {
  const LIVE = [
    {
      roomId: 'k',
      roomName: 'Kitchen',
      trade: 'tile',
      item: 'floor_tile',
      unit: 'SF',
      qty: 118.6,
      waste: { material: 'tile', pct: 20 },
      total: 142.3,
      count: { unit: 'boxes', value: 12 },
      sourceIds: ['k'],
    },
    {
      roomId: 'k',
      roomName: 'Kitchen',
      trade: 'drywall',
      item: 'drywall',
      unit: 'SF',
      qty: 312,
      waste: { material: 'drywall', pct: null },
      total: null,
      count: { unit: 'sheets', value: null },
      sourceIds: ['w1', 'w2'],
    },
    {
      roomId: 'k',
      roomName: 'Kitchen',
      trade: 'fixtures',
      item: 'fixture',
      key: 'sink',
      unit: 'EA',
      qty: 1,
      waste: null,
      total: null,
      count: null,
      sourceIds: ['f1'],
    },
    {
      roomId: null,
      roomName: null,
      trade: 'electrical',
      item: 'wire',
      key: 'c1',
      unit: 'LF',
      qty: 40,
      waste: { material: 'wire', pct: 15 },
      total: 46,
      count: null,
      sourceIds: ['c1'],
    },
    {
      roomId: 'l',
      roomName: 'Laundry',
      trade: 'tile',
      item: 'floor_tile',
      unit: 'SF',
      qty: 38,
      waste: { material: 'tile', pct: null },
      total: null,
      count: { unit: 'boxes', value: null },
      sourceIds: ['l'],
    },
  ];

  const lines = viewLinesOf(LIVE);
  const byItem = (item: string, room: string | null = 'k') =>
    lines.find((l) => l.item === item && l.roomId === room)!;

  describe('viewLineOf', () => {
    it('reads a worker line (count) and a stored line (order) the same way', () => {
      const live = viewLineOf(LIVE[0]);
      const { count, ...rest } = LIVE[0]!;
      const stored = viewLineOf({
        ...rest,
        key: null,
        label: null,
        order: count,
        catalogItemId: null,
      });
      expect(live).toEqual(stored);
      expect(live).toMatchObject({
        id: 'k|tile|floor_tile|',
        order: { unit: 'boxes', value: 12 },
        total: 142.3,
      });
    });

    it('leaves out what is not a line', () => {
      expect(viewLinesOf([null, 3, { trade: 'tile' }, LIVE[0]])).toHaveLength(1);
    });
  });

  describe('grouping and filters', () => {
    it('by room: rooms in order, "Not in a room" last, each room by trade in table order', () => {
      const g = groupLines(lines, 'room');
      expect(g.map((x) => x.id)).toEqual(['room:k', 'room:l', 'room:-']);
      expect(g[0]!.parts.map((p) => p.label)).toEqual(['tile', 'drywall', 'fixtures']);
      expect(g[2]!.roomName).toBeNull();
    });

    it('by trade: trades in table order, each by room', () => {
      const g = groupLines(lines, 'trade');
      expect(g.map((x) => x.id)).toEqual([
        'trade:tile',
        'trade:drywall',
        'trade:fixtures',
        'trade:electrical',
      ]);
      expect(g[0]!.parts.map((p) => p.label)).toEqual(['Kitchen', 'Laundry']);
    });

    it('filters by room and by unticked trades', () => {
      expect(
        filterLines(lines, { room: 'k', hiddenTrades: new Set(['drywall']) }).map((l) => l.item),
      ).toEqual(['floor_tile', 'fixture']);
      expect(
        filterLines(lines, { room: null, hiddenTrades: new Set() }).map((l) => l.item),
      ).toEqual(['wire']);
      expect(filterLines(lines, { hiddenTrades: new Set() })).toHaveLength(5);
    });

    it('room rows carry the floor SF and line count; trade rows the count', () => {
      expect(roomRows(lines)).toEqual([
        { id: 'k', name: 'Kitchen', sf: 118.6, count: 3 },
        { id: 'l', name: 'Laundry', sf: 38, count: 1 },
        { id: null, name: null, sf: null, count: 1 },
      ]);
      expect(tradeRows(lines)).toEqual([
        { trade: 'tile', count: 2 },
        { trade: 'drywall', count: 1 },
        { trade: 'fixtures', count: 1 },
        { trade: 'electrical', count: 1 },
      ]);
    });
  });

  describe('warnings and the snapshot count', () => {
    it('lists each material with no waste factor once', () => {
      expect(missingWaste(lines)).toEqual(['drywall', 'tile']);
    });

    it('counts lines whose totals differ, and lines in only one takeoff', () => {
      const changed: TakeoffViewLine[] = lines
        .filter((l) => l.item !== 'wire')
        .map((l) => (l.item === 'fixture' ? { ...l, qty: 2 } : l));
      // Fixture 1 → 2 differs; the wire is only in `lines`.
      expect(differingLines(lines, changed)).toBe(2);
      expect(differingLines(lines, lines)).toBe(0);
    });
  });

  describe('labels', () => {
    it('names kinds with the fixture and device words, other keys as they are', () => {
      expect(keyLabel(byItem('fixture'))).toEqual({ key: 'office.fixtures.kind.sink' });
      expect(keyLabel({ item: 'device', key: 'smoke_detector' })).toEqual({
        key: 'office.fixtures.detail.smoke_detector',
      });
      expect(keyLabel({ item: 'cabinet', key: 'B36' })).toEqual({ text: 'B36' });
      expect(keyLabel(byItem('floor_tile'))).toBeNull();
    });

    it('EZD-2033: a phase 57 object line is named by its type or kind in the takeoff words', () => {
      expect(keyLabel({ item: 'code_object', key: 'stair' })).toEqual({ key: 'office.takeoff.object.stair' });
      expect(keyLabel({ item: 'code_object', key: 'tubular_skylight' })).toEqual({
        key: 'office.takeoff.object.tubular_skylight',
      });
      expect(keyLabel({ item: 'fixture', key: 'floor_drain' })).toEqual({ key: 'office.fixtures.kind.floor_drain' });
    });

    it('units', () => {
      expect(unitKey('SF')).toBe('office.takeoff.unit.sf');
      expect(unitKey('gallons')).toBe('office.takeoff.unit.gal');
      expect(unitKey('pieces')).toBe('office.takeoff.unit.pcs');
      expect(unitKey('EA')).toBe('office.takeoff.unit.ea');
      expect(qtyText(118.6, 'SF')).toBe('118.6');
      expect(qtyText(312, 'SF')).toBe('312.0');
      expect(qtyText(12, 'EA')).toBe('12');
    });
  });

  describe('costs (Settled "Unit cost and Cost columns")', () => {
    const objects: Record<string, { data: Record<string, unknown> }> = {
      k: { data: { attributes: { floorFinishItemId: 'ITEM-TILE' } } },
      f1: { data: { attributes: { catalogItemId: 'item-sink' } } },
      w1: { data: { attributes: {} } },
      a: { data: { attributes: { catalogItemId: 'x' } } },
      b: { data: { attributes: { catalogItemId: 'y' } } },
    };
    const of = (id: string) => objects[id];

    it('a floor tile line is for its room floor finish; a fixture for its own item', () => {
      expect(lineItemId(byItem('floor_tile'), of)).toBe('item-tile');
      expect(lineItemId(byItem('fixture'), of)).toBe('item-sink');
    });

    it('no item, or two different ones, gives none', () => {
      expect(lineItemId(byItem('drywall'), of)).toBeNull();
      expect(lineItemId({ item: 'cabinet', sourceIds: ['a', 'b'] }, of)).toBeNull();
      expect(lineItemId({ item: 'cabinet', sourceIds: ['gone'] }, of)).toBeNull();
    });

    it('EZD-3101: a countertop length or area line takes no item from the cabinets under the counter', () => {
      // Both sources carry item "x": a cabinet line would read it, a counter line must not.
      for (const item of ['countertop_length', 'countertop_area'])
        expect(lineItemId({ item, sourceIds: ['a', 'a'] }, of)).toBeNull();
      expect(lineItemId({ item: 'cabinet', sourceIds: ['a', 'a'] }, of)).toBe('x');
    });

    it('EZD-3102: a backsplash line takes no item from the cabinets under the counter, and its key names nothing', () => {
      expect(lineItemId({ item: 'backsplash', sourceIds: ['a', 'a'] }, of)).toBeNull();
      // The key is the wall's id and face, never shown: the line reads "Backsplash" alone.
      expect(keyLabel({ item: 'backsplash', key: 'wall-id:left' })).toBeNull();
    });

    it('EZD-3111: a box line takes no item (and so no cost) from the devices it holds', () => {
      // Both sources carry item "x": a device line would read it, a box line must not.
      expect(lineItemId({ item: 'box', sourceIds: ['a', 'a'] }, of)).toBeNull();
      expect(lineItemId({ item: 'device', sourceIds: ['a', 'a'] }, of)).toBe('x');
    });

    it('cost is the order count, else the total, else the quantity, times the unit cost', () => {
      // 12 boxes × $54.99 = $659.88.
      expect(lineCost(byItem('floor_tile'), 54.99)).toBe(659.88);
      // No order: 46 LF (with slack) × $0.50 = $23.00.
      expect(lineCost(byItem('wire', null), 0.5)).toBe(23);
      // A count line: 1 × $289.00.
      expect(lineCost(byItem('fixture'), 289)).toBe(289);
      expect(lineCost(byItem('fixture'), null)).toBeNull();
      // Waste not entered: no quantity to buy, so no cost.
      expect(costQuantity(byItem('drywall'))).toBeNull();
      expect(lineCost(byItem('drywall'), 12)).toBeNull();
    });

    it('money text', () => {
      expect(moneyText(1234.5)).toBe('$1,234.50');
      expect(moneyText(0)).toBe('$0.00');
    });
  });
});

// EZD-3134 (AC-EZD-3134-4 "No selections line, in the tab or the CSV, has a cost, price or supplier field";
// vault/build/assumptions/EZD-3134.md): a Selections line is named by its selection, sits in the Selections trade
// before Demo, and reads no catalog item, so neither the table nor the CSV gives it a unit cost or a cost.
describe('EZD-3134 Selections lines', () => {
  const zone = viewLineOf({
    roomId: 'r1',
    roomName: 'Kitchen',
    trade: 'selections',
    item: 'selection_zone',
    key: 'w1:right:z1',
    name: 'Subway white 3x6',
    unit: 'SF',
    qty: 12,
    waste: null,
    total: 12,
    count: null,
    // A source that names a catalog item of its own must not give the line a cost.
    sourceIds: ['c1'],
  })!;
  const stored = viewLineOf({
    roomId: null,
    roomName: null,
    trade: 'selections',
    item: 'selection_material',
    key: 's1:ea',
    label: 'Bar pull',
    unit: 'EA',
    qty: 4,
    waste: null,
    total: 4,
    order: null,
    catalogItemId: null,
    sourceIds: ['c1'],
  })!;
  const objectOf = () => ({ data: { attributes: { catalogItemId: 'item-1' } } });

  it("reads the worker's name and a stored line's label, and is named by it", () => {
    expect(zone.name).toBe('Subway white 3x6');
    expect(stored.name).toBe('Bar pull');
    expect(keyLabel(zone)).toEqual({ text: 'Subway white 3x6' });
    expect(keyLabel(stored)).toEqual({ text: 'Bar pull' });
    // Other lines carry no name.
    expect('name' in viewLineOf({ trade: 'tile', item: 'wall_tile', qty: 1 })!).toBe(false);
  });

  it('AC-EZD-3134-4: reads no catalog item, so it has no unit cost and no cost', () => {
    expect(lineItemId(zone, objectOf)).toBeNull();
    expect(lineItemId(stored, objectOf)).toBeNull();
    // The same source on a cabinet line does read the item, so the exclusion is what keeps the cost off.
    expect(lineItemId({ item: 'cabinet', sourceIds: ['c1'] }, objectOf)).toBe('item-1');
  });

  it('AC-EZD-3134-4: the CSV with cost columns leaves both cells of a Selections row empty', () => {
    const unitCostOf = (l: TakeoffViewLine) => (lineItemId(l, objectOf) === null ? null : 9.5);
    const csv = takeoffCsv([zone, stored], CSV_TEXT, { unitCostOf });
    const rows = csv.split('\r\n').filter((r) => r !== '');
    expect(rows).toHaveLength(3);
    for (const r of rows.slice(1)) expect(r.endsWith(',,')).toBe(true);
    expect(csv).not.toMatch(/9\.5|\$|http/);
  });

  it('groups in the Selections trade, after Framing and before Demo', () => {
    const demo = viewLineOf({ trade: 'demo', item: 'demo_item', qty: 1 })!;
    const framing = viewLineOf({ trade: 'framing', item: 'studs', qty: 1 })!;
    expect(tradeRows([demo, zone, framing]).map((r) => r.trade)).toEqual([
      'framing',
      'selections',
      'demo',
    ]);
  });
});

const CSV_TEXT: TakeoffCsvText = {
  headers: {
    room: 'Room',
    trade: 'Trade',
    item: 'Item',
    source: 'Source',
    qty: 'Qty',
    unit: 'Unit',
    waste: 'Waste %',
    total: 'Total',
    order: 'Order',
    unitCost: 'Unit cost',
    cost: 'Cost',
  },
  room: (n) => n ?? 'Not in a room',
  trade: (t) => t,
  item: (l) => l.name ?? l.item,
  source: (l) => String(l.sourceIds.length),
  unit: (u) => u,
  order: () => null,
};
