// EZD-3136 (2.5D build spec "Selections and materials > Rules": "Sheets never print who supplies a material, only the
// material and spec"; "Generated views > Flattened plan sheets": "Sheets list only the material or spec."; ticket: "for
// a color its name, brand, code and sheen; for a product image its product name and real size; for tile or plank its
// name, size, pattern and grout width and color; for a slab its name and real size. It never prints the selection's
// link"; AC-EZD-3136-1, -3; vault/build/assumptions/EZD-3136.md). Replaces EZD-1119's catalog-item rows: the finish
// schedule reads the filled material slots (EZD-3121 to EZD-3123) and the project's selections (EZD-3124).
// The model is board S04's back wall run (test-utils/board-run.ts: 1 F3, 2 B15, 3 DW24, 4 SB36, 5 B18, 6 B21 and two
// uppers on a 117 1/2" wall along +x, thickness to the right), its cabinets standing on the wall's left (+y) side, a
// Kitchen in front of it (left side) and a Hall behind it (right side).
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../outbox/model-api';
import { modelObjects } from '../../editor/cabinets/cabinet-view';
import { boardModel, CAB_FLOOR, CAB_RUN, CAB_WALL, cabId } from '../../editor/cabinets/test-utils/board-run';
import { roomValue } from '../../editor/tools/test-utils/fixtures';
import {
  NO_ROOM,
  finishMaterialText,
  finishScheduleRefs,
  finishScheduleRows,
  finishSelectionIds,
  finishSelectionOf,
  inchesText,
  type FinishSelection,
} from './finish-schedule';

const KITCHEN = 'e0000000-0000-4000-8000-000000000001';
const HALL = 'e0000000-0000-4000-8000-000000000002';
const COLOR = 'b0000000-0000-4000-8000-000000000001';
const PRODUCT = 'b0000000-0000-4000-8000-000000000002';
const TILE = 'b0000000-0000-4000-8000-000000000003';
const SLAB = 'b0000000-0000-4000-8000-000000000004';
const GONE = 'b0000000-0000-4000-8000-0000000000ff';
const BAND = 'd0000000-0000-4000-8000-000000000001';
const BAND_EMPTY = 'd0000000-0000-4000-8000-000000000002';
const SPLASH = 'd0000000-0000-4000-8000-000000000003';

// The four kinds, as stored rows (lib/selections/kinds.ts), links set to a supplier's address.
const STORED = [
  {
    id: COLOR,
    kind: 'color',
    name: 'Alabaster',
    data: { brand: 'Sherwin-Williams', code: 'SW 7008', hex: '#EDEAE0', sheen: 'eggshell' },
  },
  {
    id: PRODUCT,
    kind: 'product_image',
    name: 'Pull',
    data: {
      imagePath: 't/p/pull.jpg',
      width: 5,
      height: 0.75,
      productName: 'Edge pull',
      link: 'https://shop.acme-supply.example/p/1',
    },
  },
  {
    id: TILE,
    kind: 'tile_plank',
    name: 'Subway White',
    data: {
      imagePath: 't/p/tile.jpg',
      width: 3,
      length: 12,
      pattern: 'offset',
      groutWidth: 0.125,
      groutColor: '#FFFFFF',
      link: 'https://tiles.acme-supply.example/s',
    },
  },
  {
    id: SLAB,
    kind: 'stone_slab',
    name: 'Calacatta',
    data: { imagePath: 't/p/slab.jpg', width: 126, height: 63, vein: 'horizontal', link: null },
  },
];
const SELECTIONS: FinishSelection[] = STORED.map((r) => finishSelectionOf(r)!);

// What each kind prints (the ticket's list): name, brand, code and sheen; product name and real size; name, size,
// pattern, grout width and color; name and real size. 0.75" is 3/4", 0.125" is 1/8".
const COLOR_TEXT = 'Alabaster, Sherwin-Williams SW 7008, Eggshell';
const PRODUCT_TEXT = 'Edge pull, 5" x 3/4"';
const TILE_TEXT = 'Subway White, 3" x 12", Offset, 1/8" grout #FFFFFF';
const SLAB_TEXT = 'Calacatta, 126" x 63"';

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

const slot = (id: string, key: string, selectionId: string): Edit => (m) => {
  const a = attrs(m, id);
  a.materials = { ...((a.materials as object) ?? {}), [key]: { selectionId } };
};
// The wall's right (Hall) face: one band painted, its left (Kitchen) face: a backsplash tiled.
const wallZones: Edit = (m) => {
  const a = attrs(m, CAB_WALL);
  a.faces = { left: [], right: [{ id: BAND, top: null, selectionId: COLOR }] };
  a.faceAreas = { left: [{ id: SPLASH, kind: 'backsplash', setTop: 54, selectionId: TILE }], right: [] };
};
const allFour = [
  slot(KITCHEN, 'floor', TILE),
  wallZones,
  slot(cabId(4), 'hardware', PRODUCT),
  slot(CAB_RUN, 'counter', SLAB),
];

describe('EZD-3136 finish schedule rows read the slots and selections', () => {
  it('AC-EZD-3136-1: a color, a product image, a tile and a slab each print their material and spec, sorted by room', () => {
    const rows = finishScheduleRows(finishScheduleRefs(model(...allFour)), SELECTIONS);
    // Hall before Kitchen; in a room, floor, then the walls, then the cabinets and the counter.
    expect(rows).toEqual([
      { room: 'Hall', surface: 'Wall band 1', material: COLOR_TEXT },
      { room: 'Kitchen', surface: 'Floor', material: TILE_TEXT },
      { room: 'Kitchen', surface: 'Backsplash', material: TILE_TEXT },
      { room: 'Kitchen', surface: 'Cabinet hardware', material: PRODUCT_TEXT },
      { room: 'Kitchen', surface: 'Counter', material: SLAB_TEXT },
    ]);
    for (const r of rows) expect(Object.keys(r).sort()).toEqual(['material', 'room', 'surface']);
  });

  it('AC-EZD-3136-2: no row carries the link, the image or the supplier host', () => {
    const rows = finishScheduleRows(finishScheduleRefs(model(...allFour)), SELECTIONS);
    const text = JSON.stringify(rows);
    expect(text).not.toContain('acme-supply');
    expect(text).not.toContain('https://');
    expect(text).not.toContain('.jpg');
    // The printable part of a selection holds no link and no image path.
    expect(JSON.stringify(SELECTIONS)).not.toMatch(/link|imagePath|acme-supply/);
  });

  it('AC-EZD-3136-3: an empty slot prints no row, nor does one naming a selection that cannot be read', () => {
    const rows = finishScheduleRows(
      finishScheduleRefs(
        model(
          slot(cabId(4), 'hardware', PRODUCT),
          slot(cabId(5), 'fronts', GONE),
          (m) => {
            attrs(m, CAB_WALL).faces = { left: [{ id: BAND_EMPTY, top: null, selectionId: null }], right: [] };
          },
        ),
      ),
      SELECTIONS,
    );
    expect(rows).toEqual([{ room: 'Kitchen', surface: 'Cabinet hardware', material: PRODUCT_TEXT }]);
    // Nothing filled: no rows at all.
    expect(finishScheduleRows(finishScheduleRefs(model()), SELECTIONS)).toEqual([]);
  });

  it('the same surface and selection in one room lists once; the ids read are the distinct selections', () => {
    const refs = finishScheduleRefs(
      model(slot(cabId(4), 'hardware', PRODUCT), slot(cabId(5), 'hardware', PRODUCT), slot(KITCHEN, 'floor', TILE)),
    );
    expect(refs).toHaveLength(2);
    expect(finishSelectionIds(refs)).toEqual([PRODUCT, TILE]);
  });

  it('an object in Demo is left out; a slot outside every room is "No room", last', () => {
    const rows = finishScheduleRows(
      finishScheduleRefs(
        model(
          slot(cabId(4), 'hardware', PRODUCT),
          slot(cabId(5), 'box', SLAB),
          (m) => {
            (m.get(cabId(5))!.data as { status: string }).status = 'demo';
            m.delete(HALL);
          },
          wallZones,
        ),
      ),
      SELECTIONS,
    );
    expect(rows.map((r) => [r.room, r.surface])).toEqual([
      ['Kitchen', 'Backsplash'],
      ['Kitchen', 'Cabinet hardware'],
      [NO_ROOM, 'Wall band 1'],
    ]);
  });

  it('a color prints only what it has; sizes print in inches to 1/16"', () => {
    expect(
      finishMaterialText({ id: COLOR, kind: 'color', name: 'White', data: { brand: null, code: null, sheen: null } }),
    ).toBe('White');
    expect(
      finishMaterialText({ id: COLOR, kind: 'color', name: 'Navy', data: { brand: 'Behr', code: null, sheen: 'semi_gloss' } }),
    ).toBe('Navy, Behr, Semi-gloss');
    // A product image with no product name prints the selection's name.
    expect(
      finishMaterialText({ id: PRODUCT, kind: 'product_image', name: 'Faucet', data: { productName: null, width: 2.5, height: 14 } }),
    ).toBe('Faucet, 2 1/2" x 14"');
    expect(inchesText(0.0625)).toBe('1/16"');
    expect(inchesText(48)).toBe('48"');
  });

  it('a stored row that is not a printable selection is refused', () => {
    expect(finishSelectionOf({ id: GONE, kind: 'catalog', name: 'X', data: {} })).toBeNull();
    expect(finishSelectionOf({ id: GONE, kind: 'stone_slab', name: 'X', data: { width: 'wide' } })).toBeNull();
  });
});
