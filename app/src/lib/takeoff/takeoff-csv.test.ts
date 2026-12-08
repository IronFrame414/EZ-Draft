// EZD-1615 (AC-EZD-1615-1 "A user without the permission gets a CSV with no cost columns"; S19 Decision 4;
// vault/build/assumptions/EZD-1615.md Settled "Format", "Cost columns"): the Takeoff CSV built from takeoff lines.
// Expected rows are written by hand from the lines below and the Settled format (header row, one row per line by room
// then trade, CRLF ends, a leading ' on = + - @ cells). The other half of AC-EZD-1615-1, that the route answers the
// CSV is built from carry no cost for a member without See company costs, is the EZD-133 money scan's cases for
// api/projects/[id]/takeoff, api/projects/[id]/price-snapshots and api/catalog (app/test-harness/money/cases).
import { describe, expect, it } from 'vitest';
import { takeoffCsv, takeoffCsvName, type TakeoffCsvText } from './takeoff-csv';
import { viewLinesOf, type TakeoffViewLine } from './takeoff-lines';

const KITCHEN = '00000000-0000-4000-8000-0000000000a1';
const BATH = '00000000-0000-4000-8000-0000000000a2';

// Input order: no room first, then Kitchen drywall, Bath tile, Kitchen tile (rooms in model order: Kitchen, Bath).
const LINES = viewLinesOf([
  {
    roomId: null,
    roomName: null,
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
    roomId: KITCHEN,
    roomName: 'Kitchen',
    trade: 'drywall',
    item: 'drywall',
    unit: 'SF',
    qty: 312,
    waste: { material: 'drywall', pct: null },
    total: null,
    count: { unit: 'sheets', value: null },
    sourceIds: ['w1'],
  },
  {
    roomId: BATH,
    roomName: 'Bath',
    trade: 'tile',
    item: 'wall_tile',
    unit: 'SF',
    qty: 60,
    waste: { material: 'tile', pct: 15 },
    total: 69,
    count: { unit: 'boxes', value: 6 },
    sourceIds: ['t2'],
  },
  {
    roomId: KITCHEN,
    roomName: 'Kitchen',
    trade: 'tile',
    item: 'floor_tile',
    unit: 'SF',
    qty: 118.6,
    waste: { material: 'tile', pct: 20 },
    total: 142.3,
    count: { unit: 'boxes', value: 12 },
    sourceIds: ['r1', 'l1'],
  },
]);

const TEXT: TakeoffCsvText = {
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
  room: (name) => name ?? 'Not in a room',
  trade: (trade) => trade,
  item: (line) => (line.key === null ? line.item : `${line.item} · ${line.key}`),
  source: (line) => `${line.sourceIds.length} objects`,
  unit: (unit) => unit,
  order: (line) =>
    line.order === null || line.order.value === null
      ? null
      : `${line.order.value} ${line.order.unit}`,
};

const rows = (csv: string) => csv.split('\r\n');

describe('EZD-1615 takeoffCsv', () => {
  it('AC-EZD-1615-1: without See company costs the CSV has no cost columns', () => {
    const csv = takeoffCsv(LINES, TEXT, null);
    const [head, ...body] = rows(csv);
    expect(head).toBe('Room,Trade,Item,Source,Qty,Unit,Waste %,Total,Order');
    expect(head).not.toContain('cost');
    expect(head).not.toContain('Cost');
    for (const r of body.filter((x) => x !== '')) expect(r.split(',')).toHaveLength(9);
  });

  it('one row per line, by room (model order, "Not in a room" last) then trade, CRLF ends', () => {
    expect(takeoffCsv(LINES, TEXT, null)).toBe(
      [
        'Room,Trade,Item,Source,Qty,Unit,Waste %,Total,Order',
        'Kitchen,tile,floor_tile,2 objects,118.6,SF,20,142.3,12 boxes',
        'Kitchen,drywall,drywall,1 objects,312.0,SF,,,',
        'Bath,tile,wall_tile,1 objects,60.0,SF,15,69.0,6 boxes',
        'Not in a room,fixtures,fixture · sink,1 objects,1,EA,,,',
        '',
      ].join('\r\n'),
    );
  });

  it('with See company costs adds Unit cost and Cost (order × unit cost; blank when unknown)', () => {
    // Floor tile: 12 boxes × $54.50 = $654.00. Drywall has no waste factor, so no cost. The sink has no unit cost.
    const unitCostOf = (l: TakeoffViewLine) =>
      l.item === 'floor_tile' ? 54.5 : l.item === 'drywall' ? 15 : null;
    const r = rows(takeoffCsv(LINES, TEXT, { unitCostOf }));
    expect(r[0]).toBe('Room,Trade,Item,Source,Qty,Unit,Waste %,Total,Order,Unit cost,Cost');
    expect(r[1]).toBe('Kitchen,tile,floor_tile,2 objects,118.6,SF,20,142.3,12 boxes,54.50,654.00');
    expect(r[2]).toBe('Kitchen,drywall,drywall,1 objects,312.0,SF,,,,15.00,');
    expect(r[4]).toBe('Not in a room,fixtures,fixture · sink,1 objects,1,EA,,,,,');
  });

  it("keeps a cell starting with = + - @ as text with a leading ', and quotes commas and quotes", () => {
    const [line] = viewLinesOf([
      {
        roomId: KITCHEN,
        roomName: '=SUM(A1)',
        trade: 'tile',
        item: 'floor_tile',
        unit: 'SF',
        qty: 10,
        waste: null,
        total: null,
        count: null,
        sourceIds: ['r1'],
      },
    ]);
    const quoted = { ...TEXT, trade: () => 'Tile, "big"', item: () => '@x', source: () => '-1' };
    expect(rows(takeoffCsv([line!], quoted, null))[1]).toBe(
      `'=SUM(A1),"Tile, ""big""",'@x,'-1,10.0,SF,,,`,
    );
  });
});

describe('EZD-1615 takeoffCsvName', () => {
  it('adds .csv and replaces characters a file name cannot hold', () => {
    expect(takeoffCsvName('Smith Kitchen takeoff working copy')).toBe(
      'Smith Kitchen takeoff working copy.csv',
    );
    expect(takeoffCsvName('A/B: "Bath" takeoff Version 2')).toBe(
      'A-B- -Bath- takeoff Version 2.csv',
    );
  });
});
