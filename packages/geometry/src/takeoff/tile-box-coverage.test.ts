// EZD-2179 (AC-EZD-2179-1, AC-EZD-2179-2; 09i Floor tile "Boxes = SF / the catalog item's coverage per box ... 10 SF
// per box when the item has none"; vault/build/assumptions/EZD-2179.md): a tile line's box count divides by the
// coverage per box of the layout host's finish item (floor layout: the room's floor finish; wall layout: the finish
// of the tiled face), and by the Defaults "Tile box coverage" when there is no item or the item has none. Worked
// examples on the EZD-1611a fixture (fixtures/kitchen-bath.md, tile waste 10%, herringbone +5%, default 10 SF):
// - Kitchen floor: 108 SF x 1.10 = 118.8 SF. Item at 15 SF per box: 118.8 / 15 = 7.92 -> 8 boxes (default: 12).
// - Bath floor: 35.625 SF x 1.15 = 40.97 SF. Item at 4 SF per box: 40.97 / 4 = 10.24 -> 11 boxes (default: 5).
// - Bath wainscot: 8 SF x 1.10 = 8.8 SF. Face finish at 2 SF per box: 8.8 / 2 = 4.4 -> 5 boxes (default: 1).
// - Tile shower: 104.3 SF, no finish item: 104.3 / 10 -> 11 boxes, whatever the items hold.
// AC-EZD-2179-3 ("The gate passes"): this file, takeoff-snapshot-coverage.db.test.ts, the EZD-2179 cases in
// takeoff-job.test.ts, add-product-fields.test.ts, catalog-specs.test.ts and api/catalog/create.test.ts, and the
// existing takeoff and catalog tests are the gate's proof for this ticket; they run in node scripts/check.mjs.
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
const base = expected.settings as TakeoffSettings;
const KITCHEN = 0x31;
const BATH = 0x32;
const WAINSCOT = 0x63;
const SHOWER = 0x71;
const KITCHEN_TILE = uid(0x901);
const BATH_TILE = uid(0x902);
const WAINSCOT_TILE = uid(0x903);
const OTHER_FACE = uid(0x904);
const PAINT = uid(0x905);

const boxes = (lines: TakeoffLine[], room: number, item: string, source?: number) =>
  lines
    .filter(
      (l) =>
        l.roomId === uid(room) &&
        l.item === item &&
        (source === undefined || l.sourceIds.includes(uid(source))),
    )
    .map((l) => l.count?.value);

// The fixture with finish items on the kitchen and bath floors and on both faces of the wainscot's wall.
function withFinishes(): ModelObject[] {
  const objects = parsed();
  const layout = objects.find((o) => o.id === uid(WAINSCOT)) as Of<'tile_layout'>;
  const host = layout.data.geometry.host;
  if (host.kind !== 'wall') throw new Error('the wainscot is a wall layout');
  return objects.map((o) => {
    if (o.type === 'room' && o.id === uid(KITCHEN))
      return {
        ...o,
        data: { ...o.data, attributes: { ...o.data.attributes, floorFinishItemId: KITCHEN_TILE } },
      };
    if (o.type === 'room' && o.id === uid(BATH))
      return {
        ...o,
        data: { ...o.data, attributes: { ...o.data.attributes, floorFinishItemId: BATH_TILE } },
      };
    if (o.type === 'wall' && o.id === host.wallId) {
      const other = host.side === 'left' ? 'right' : 'left';
      const finishItemId = { [host.side]: WAINSCOT_TILE, [other]: OTHER_FACE } as {
        left: string;
        right: string;
      };
      return { ...o, data: { ...o.data, attributes: { ...o.data.attributes, finishItemId } } };
    }
    return o;
  }) as ModelObject[];
}

const coverage: Record<string, number> = {
  [KITCHEN_TILE]: 15,
  [BATH_TILE]: 4,
  [WAINSCOT_TILE]: 2,
  // The other face of the wainscot's wall: never read for the wainscot.
  [OTHER_FACE]: 100,
};

describe('EZD-2179 tile box counts use the catalog item coverage per box', () => {
  it('AC-EZD-2179-1: a floor layout divides by its room floor finish item coverage', () => {
    const lines = roomFinishTakeoff(withFinishes(), { ...base, tileBoxSqFtByItem: coverage });
    // 118.8 / 15 = 7.92 -> 8.
    expect(boxes(lines, KITCHEN, 'floor_tile')).toEqual([8]);
    // 40.97 / 4 = 10.24 -> 11.
    expect(boxes(lines, BATH, 'floor_tile')).toEqual([11]);
  });

  it('AC-EZD-2179-1: a wall layout divides by the coverage of the finish on the face it tiles', () => {
    const lines = roomFinishTakeoff(withFinishes(), { ...base, tileBoxSqFtByItem: coverage });
    // 8.8 / 2 = 4.4 -> 5 (the other face's 100 SF would give 1).
    expect(boxes(lines, BATH, 'wall_tile', WAINSCOT)).toEqual([5]);
  });

  it('a tile shower has no finish item and uses the Defaults coverage', () => {
    const lines = roomFinishTakeoff(withFinishes(), { ...base, tileBoxSqFtByItem: coverage });
    // 104.3 / 10 = 10.43 -> 11.
    expect(boxes(lines, BATH, 'wall_tile', SHOWER)).toEqual([11]);
  });

  it('an item with no coverage per box, or no item, uses the Defaults "Tile box coverage" (10 SF)', () => {
    // Finish items set, but none of them has a coverage: the fixture's own counts.
    const none = roomFinishTakeoff(withFinishes(), {
      ...base,
      tileBoxSqFtByItem: { [PAINT]: 350 },
    });
    expect(boxes(none, KITCHEN, 'floor_tile')).toEqual([12]);
    expect(boxes(none, BATH, 'floor_tile')).toEqual([5]);
    expect(boxes(none, BATH, 'wall_tile', WAINSCOT)).toEqual([1]);
    // No map at all (older callers): the same.
    const old = roomFinishTakeoff(withFinishes(), base);
    expect(boxes(old, KITCHEN, 'floor_tile')).toEqual([12]);
    // Coverage held but no finish item on the room: the default.
    const bare = roomFinishTakeoff(parsed(), { ...base, tileBoxSqFtByItem: coverage });
    expect(boxes(bare, KITCHEN, 'floor_tile')).toEqual([12]);
  });

  it('the Defaults value stands for a missing item; the item value wins over a changed default', () => {
    // Default 20 SF: kitchen 118.8 / 20 = 5.94 -> 6 with no item; with the 15 SF item still 8.
    const twenty = { ...base, tileBoxSqFt: 20 };
    expect(boxes(roomFinishTakeoff(parsed(), twenty), KITCHEN, 'floor_tile')).toEqual([6]);
    expect(
      boxes(
        roomFinishTakeoff(withFinishes(), { ...twenty, tileBoxSqFtByItem: coverage }),
        KITCHEN,
        'floor_tile',
      ),
    ).toEqual([8]);
  });

  it('an unusable coverage (0, negative) falls back to the default', () => {
    const lines = roomFinishTakeoff(withFinishes(), {
      ...base,
      tileBoxSqFtByItem: { [KITCHEN_TILE]: 0, [BATH_TILE]: -4 },
    });
    expect(boxes(lines, KITCHEN, 'floor_tile')).toEqual([12]);
    expect(boxes(lines, BATH, 'floor_tile')).toEqual([5]);
  });

  it('item ids match without regard to case', () => {
    const objects = withFinishes();
    // The map is keyed lower-case by its callers; an upper-case id on the model still finds it.
    const lines = roomFinishTakeoff(
      objects.map((o) =>
        o.type === 'room' && o.id === uid(KITCHEN)
          ? ({
              ...o,
              data: {
                ...o.data,
                attributes: { ...o.data.attributes, floorFinishItemId: KITCHEN_TILE.toUpperCase() },
              },
            } as ModelObject)
          : o,
      ),
      { ...base, tileBoxSqFtByItem: { [KITCHEN_TILE]: 15 } },
    );
    expect(boxes(lines, KITCHEN, 'floor_tile')).toEqual([8]);
  });
});
