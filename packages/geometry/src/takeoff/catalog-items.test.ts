// EZD-2242 (2.5D build spec "Model data > Catalog item": "Takeoff items it adds"; spec readiness audit 2027-01-02 R3
// "one line per takeoff item (name, unit, quantity times the number placed, Demo left out)"; AC-EZD-2242-1;
// vault/build/assumptions/EZD-2242.md). Expected quantities are the AC's: { "Trim kit", EA, 1 } placed twice is 2 EA.
import { describe, expect, it } from 'vitest';
import type { ModelObject } from '../schema';
import { catalogItemTakeoff, type TakeoffItemsByItem } from './catalog-items';

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const LEVEL = uid(1);
const CAN = 'AAAAAAAA-0000-4000-8000-000000002242';
const VANITY = uid(0x2242_02);
const FAN = uid(0x2242_03);

const light = (n: number, item: string | null, status: 'new' | 'existing' | 'demo' = 'new') =>
  ({
    id: uid(n),
    type: 'device',
    data: {
      geometry: { point: { x: 10 * n, y: 60 }, host: { kind: 'ceiling' } },
      status,
      level: LEVEL,
      attributes: { kind: 'recessed_light', ...(item === null ? {} : { catalogItemId: item }) },
    },
  }) as unknown as ModelObject;

const fixture = (n: number, item: string, status: 'new' | 'existing' | 'demo' = 'new') =>
  ({
    id: uid(n),
    type: 'fixture',
    data: {
      geometry: { point: { x: 10 * n, y: 30 }, rotation: 0 },
      status,
      level: LEVEL,
      attributes: { kind: 'sink', catalogItemId: item },
    },
  }) as unknown as ModelObject;

const ITEMS: TakeoffItemsByItem = {
  [CAN.toLowerCase()]: [{ name: 'Trim kit', unit: 'EA', quantity: 1 }],
  [VANITY]: [
    { name: 'Supply lines', unit: 'EA', quantity: 2 },
    { name: 'Caulk bead', unit: 'LF', quantity: 2.5 },
  ],
  [FAN]: [
    { name: 'Fan-rated box', unit: 'EA', quantity: 1 },
    { name: 'Downrod', unit: 'EA', quantity: 1 },
  ],
};

describe('EZD-2242 AC-EZD-2242-1: a catalog item adds its takeoff items', () => {
  it('an item with { "Trim kit", EA, 1 } placed twice gives one line of 2 EA; the Demo copy is left out', () => {
    const objects = [light(0x10, CAN), light(0x11, CAN.toLowerCase()), light(0x12, CAN, 'demo')];
    const lines = catalogItemTakeoff(objects, ITEMS);
    expect(lines).toEqual([
      {
        roomId: null,
        roomName: null,
        trade: 'electrical',
        item: 'catalog_takeoff_item',
        key: `${CAN.toLowerCase()}:0`,
        name: 'Trim kit',
        unit: 'EA',
        qty: 2,
        waste: null,
        total: 2,
        count: null,
        sourceIds: [uid(0x10), uid(0x11)],
      },
    ]);
  });

  it('quantity times the number placed, one line per takeoff item, in saved order', () => {
    const lines = catalogItemTakeoff(
      [fixture(0x20, VANITY), fixture(0x21, VANITY), fixture(0x22, VANITY, 'existing')],
      ITEMS,
    );
    expect(lines.map((l) => [l.trade, l.name, l.unit, l.qty])).toEqual([
      ['fixtures', 'Supply lines', 'EA', 6],
      ['fixtures', 'Caulk bead', 'LF', 7.5],
    ]);
  });

  it('the New scope counts New objects only', () => {
    const lines = catalogItemTakeoff(
      [fixture(0x20, VANITY), fixture(0x21, VANITY, 'existing')],
      ITEMS,
      { scope: 'new' },
    );
    expect(lines.map((l) => l.qty)).toEqual([2, 2.5]);
  });

  it('a takeoff item that names a box type adds no line of its own (the box line counts it)', () => {
    const lines = catalogItemTakeoff([light(0x30, FAN)], ITEMS);
    expect(lines.map((l) => l.name)).toEqual(['Downrod']);
  });

  it('an item not placed, an object with no item, or no takeoff items given adds nothing', () => {
    expect(catalogItemTakeoff([light(0x40, null), light(0x41, uid(0x99))], ITEMS)).toEqual([]);
    expect(catalogItemTakeoff([light(0x10, CAN)])).toEqual([]);
  });
});
