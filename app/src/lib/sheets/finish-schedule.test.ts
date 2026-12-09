// EZD-1119 (vault/build/assumptions/EZD-1119.md Settled "Finish schedule rows (room, item, finish)", "Numbers for
// tests": "A box linked to the R23 seed item lists its room, item and finish, with no price"; AC added "A linked
// cabinet lists on R1.0 with room, item and finish and no price"). The model is board S04's back wall run
// (test-utils/board-run.ts: 1 F3, 2 B15, 3 DW24, 4 SB36, 5 B18, 6 B21 and two uppers on a 117 1/2" wall along +x,
// thickness to the right), its cabinets standing on the wall's left (+y) side. The R23 seed item is supabase
// migration 20261118120000's Generic line "Sink base", model SB36, no brand, no finish.
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../outbox/model-api';
import { modelObjects } from '../../editor/cabinets/cabinet-view';
import { boardModel, CAB_FLOOR, CAB_WALL, cabId } from '../../editor/cabinets/test-utils/board-run';
import { roomValue } from '../../editor/tools/test-utils/fixtures';
import {
  NO_FINISH,
  NO_ROOM,
  finishItemIds,
  finishItemText,
  finishScheduleRefs,
  finishScheduleRows,
  type FinishCatalogItem,
} from './finish-schedule';

const KITCHEN = 'e0000000-0000-4000-8000-000000000001';
const HALL = 'e0000000-0000-4000-8000-000000000002';
const SEED_SB36 = 'a0000000-0000-4000-8000-000000000036';
const TILE = 'a0000000-0000-4000-8000-0000000000a1';
const PAINT = 'a0000000-0000-4000-8000-0000000000a2';
const FLOORING = 'a0000000-0000-4000-8000-0000000000a3';
const UNKNOWN = 'a0000000-0000-4000-8000-0000000000ff';

const ITEMS: FinishCatalogItem[] = [
  { id: SEED_SB36, name: 'Sink base', brand: null, model: 'SB36', finish: null, category: 'cabinets' },
  { id: TILE, name: 'Subway 3x6', brand: 'Daltile', model: 'RE15', finish: 'Gloss white', category: 'tile' },
  { id: PAINT, name: 'Wall paint', brand: 'Sherwin-Williams', model: 'SW 7008', finish: 'Eggshell', category: 'paint' },
  { id: FLOORING, name: 'Oak plank', brand: null, model: null, finish: 'Natural', category: 'tile' },
];

type Edit = (m: Map<string, ObjectValue>) => void;

function attrs(m: Map<string, ObjectValue>, id: string): Record<string, unknown> {
  return (m.get(id)!.data as { attributes: Record<string, unknown> }).attributes;
}

function model(...edits: Edit[]) {
  const m = boardModel() as Map<string, ObjectValue>;
  m.set(
    KITCHEN,
    roomValue(
      [
        { x: 0, y: 0 },
        { x: 117.5, y: 0 },
        { x: 117.5, y: 144 },
        { x: 0, y: 144 },
      ],
      'Kitchen',
      null,
      CAB_FLOOR,
    ),
  );
  m.set(
    HALL,
    roomValue(
      [
        { x: 0, y: -4.5 },
        { x: 0, y: -100 },
        { x: 117.5, y: -100 },
        { x: 117.5, y: -4.5 },
      ],
      'Hall',
      null,
      CAB_FLOOR,
    ),
  );
  for (const e of edits) e(m);
  return modelObjects(m);
}

const link = (n: number, item: string): Edit => (m) => {
  attrs(m, cabId(n)).catalogItemId = item;
};

describe('EZD-1119 finish schedule rows', () => {
  it('a box linked to the R23 seed item lists its room, item and finish, and nothing else (no price)', () => {
    const rows = finishScheduleRows(finishScheduleRefs(model(link(4, SEED_SB36))), ITEMS);
    expect(rows).toEqual([{ room: 'Kitchen', item: 'Sink base - SB36', finish: NO_FINISH }]);
    expect(Object.keys(rows[0]!).sort()).toEqual(['finish', 'item', 'room']);
  });

  it('one row per distinct item per room: two boxes with the same item list once', () => {
    const refs = finishScheduleRefs(model(link(4, SEED_SB36), link(5, SEED_SB36)));
    expect(refs).toHaveLength(1);
    expect(finishItemIds(refs)).toEqual([SEED_SB36]);
  });

  it('an object in Demo is left out', () => {
    const rows = finishScheduleRows(
      finishScheduleRefs(
        model(link(4, SEED_SB36), (m) => {
          (m.get(cabId(4))!.data as { status: string }).status = 'demo';
        }),
      ),
      ITEMS,
    );
    expect(rows).toEqual([]);
  });

  it('wall faces list in the room on that face side; a room lists its floor finish', () => {
    const rows = finishScheduleRows(
      finishScheduleRefs(
        model((m) => {
          attrs(m, CAB_WALL).finishItemId = { left: TILE, right: PAINT };
          attrs(m, KITCHEN).floorFinishItemId = FLOORING;
        }),
      ),
      ITEMS,
    );
    // Sorted by room (Hall before Kitchen), then by catalog group order, then item.
    expect(rows).toEqual([
      { room: 'Hall', item: 'Wall paint - Sherwin-Williams SW 7008', finish: 'Eggshell' },
      { room: 'Kitchen', item: 'Oak plank', finish: 'Natural' },
      { room: 'Kitchen', item: 'Subway 3x6 - Daltile RE15', finish: 'Gloss white' },
    ]);
  });

  it('cabinets sort before tile and paint in a room; an object outside every room is "No room", last', () => {
    const rows = finishScheduleRows(
      finishScheduleRefs(
        model(link(4, SEED_SB36), (m) => {
          attrs(m, CAB_WALL).finishItemId = { left: PAINT, right: null };
          attrs(m, KITCHEN).ceilingFinishItemId = TILE;
          m.delete(HALL);
          // The kitchen no longer reaches the right of the run: B21 (box 6) stands outside every room.
          (m.get(KITCHEN)!.data as { geometry: { boundary: { x: number; y: number }[] } }).geometry.boundary = [
            { x: 0, y: 0 },
            { x: 90, y: 0 },
            { x: 90, y: 144 },
            { x: 0, y: 144 },
          ];
          attrs(m, cabId(6)).catalogItemId = SEED_SB36;
        }),
      ),
      ITEMS,
    );
    expect(rows.map((r) => [r.room, r.item])).toEqual([
      ['Kitchen', 'Sink base - SB36'],
      ['Kitchen', 'Subway 3x6 - Daltile RE15'],
      ['Kitchen', 'Wall paint - Sherwin-Williams SW 7008'],
      [NO_ROOM, 'Sink base - SB36'],
    ]);
  });

  it('a ref whose catalog item cannot be read is left out', () => {
    expect(finishScheduleRows(finishScheduleRefs(model(link(4, UNKNOWN))), ITEMS)).toEqual([]);
  });

  it('the item cell joins name and maker with " - " (the PDF font has no middle dot)', () => {
    expect(finishItemText({ name: 'Faucet', brand: 'Delta', model: '9178' })).toBe('Faucet - Delta 9178');
    expect(finishItemText({ name: 'Faucet', brand: null, model: null })).toBe('Faucet');
  });

  it('the group order is the catalog category order (S09 Decision 1; Q-0768)', async () => {
    const { CATALOG_CATEGORIES } = await import('../catalog/catalog');
    const { FINISH_GROUP_ORDER } = await import('./finish-schedule');
    expect([...FINISH_GROUP_ORDER]).toEqual([...CATALOG_CATEGORIES]);
  });
});
