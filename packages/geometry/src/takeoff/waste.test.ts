// EZD-1612 (AC-EZD-1612-1; S15d Waste factors "Extra % per pattern"; 09i Floor tile and Wall tile "Waste by pattern";
// vault/build/assumptions/EZD-1612.md "How a pattern changes waste", "Test numbers"): a tile layout's pattern adds its
// extra percent to the tile waste. Every expected number is worked by hand here, never from running the code.
import { describe, expect, it } from 'vitest';
import { parseStoredObject, type ModelObject, type StoredObject } from '../schema';
import expected from './fixtures/kitchen-bath.expected.json';
import model from './fixtures/kitchen-bath.model.json';
import { roomFinishTakeoff, type TakeoffLine, type TakeoffSettings } from './index';

type Of<T extends ModelObject['type']> = Extract<ModelObject, { type: T }>;

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const parsed = (): ModelObject[] =>
  (model.objects as StoredObject[]).map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
    return r.object;
  });
const find = <T extends ModelObject['type']>(id: number) =>
  parsed().find((o) => o.id === uid(id)) as Of<T>;
const KITCHEN = 0x31;
const FLOOR_LAYOUT = 0x61;

// The AC's Defaults: tile waste 10%, straight 0%, herringbone 5% (diagonal 15% for the third case). Box coverage
// stays the fixture's 10 SF.
const settings: TakeoffSettings = {
  ...(expected.settings as TakeoffSettings),
  waste: { ...(expected.settings as TakeoffSettings).waste, tile: 10 },
  pattern: { straight: 0, diagonal: 15, herringbone: 5 },
};

// The fixture kitchen redrawn as a 10' x 10' square (120" x 120" = 14,400 sq in = 100.0 SF) away from the cabinets,
// so its net floor is 100.0 SF, and the fixture floor layout set to `pattern`.
function floorTile(pattern: 'straight' | 'diagonal' | 'herringbone', s = settings): TakeoffLine {
  const room = find<'room'>(KITCHEN);
  const square: ModelObject = {
    ...room,
    data: {
      ...room.data,
      geometry: {
        boundary: [
          { x: 1000, y: 1000 },
          { x: 1120, y: 1000 },
          { x: 1120, y: 1120 },
          { x: 1000, y: 1120 },
        ],
      },
    },
  };
  const layout = find<'tile_layout'>(FLOOR_LAYOUT);
  const t = { ...layout, data: { ...layout.data, attributes: { ...layout.data.attributes, pattern } } };
  const lines = roomFinishTakeoff([square, t], s).filter(
    (l) => l.roomId === uid(KITCHEN) && l.item === 'floor_tile',
  );
  expect(lines).toHaveLength(1);
  return lines[0]!;
}

describe('EZD-1612 waste factors', () => {
  it('AC-EZD-1612-1: with tile 10%, straight 0%, herringbone 5%, a 100.0 SF floor goes from 110.0 SF to 115.0 SF', () => {
    // Straight: 100.0 x (1 + (10 + 0)/100) = 110.0 SF.
    const straight = floorTile('straight');
    expect(straight.qty).toBe(100);
    expect(straight.waste).toEqual({ material: 'tile', pct: 10 });
    expect(straight.total).toBe(110);
    // Herringbone: 100.0 x (1 + (10 + 5)/100) = 115.0 SF, 5 points of the net more.
    const herringbone = floorTile('herringbone');
    expect(herringbone.qty).toBe(100);
    expect(herringbone.waste).toEqual({ material: 'tile', pct: 15 });
    expect(herringbone.total).toBe(115);
    expect(herringbone.total! - straight.total!).toBe(5);
  });

  it('diagonal adds its own extra: 100.0 x (1 + (10 + 15)/100) = 125.0 SF, 13 boxes at 10 SF', () => {
    expect(floorTile('diagonal')).toMatchObject({ waste: { pct: 25 }, total: 125, count: { value: 13 } });
  });

  it('a different tile waste moves every pattern: tile 12% herringbone 5% gives 117.0 SF', () => {
    const twelve = { ...settings, waste: { ...settings.waste, tile: 12 } };
    expect(floorTile('herringbone', twelve)).toMatchObject({ waste: { pct: 17 }, total: 117 });
    expect(floorTile('straight', twelve)).toMatchObject({ waste: { pct: 12 }, total: 112 });
  });

  it('an unset pattern adjustment leaves the line with no total (Set in Defaults), never 0%', () => {
    const unset = { ...settings, pattern: { ...settings.pattern, herringbone: null } };
    expect(floorTile('herringbone', unset)).toMatchObject({
      qty: 100,
      waste: { material: 'tile', pct: null },
      total: null,
    });
    // The straight line still has its total.
    expect(floorTile('straight', unset).total).toBe(110);
  });
});
