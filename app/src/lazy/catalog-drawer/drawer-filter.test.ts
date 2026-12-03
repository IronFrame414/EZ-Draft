// EZD-1601 (AC-EZD-1601-1 "Search filters within the active category"; S09 Controls; assumptions EZD-1601 rows
// "What search matches", "Lead time under 2 wk", "Recently added", "In this project collection", "Sub-category
// chips"). Expected values are worked by hand from the items below: "sink" matches three Plumbing fixtures items
// (Undermount sink, Prep sink, this project's Bar sink; another project's Farmhouse sink never shows), one Cabinets
// item (Sink base) and no Tile item; lead time under 14 days is 7 and 10 (14 is not under); Recently added is 30
// days back from 2026-12-02.
import { describe, expect, it } from 'vitest';
import type { DrawerItem } from '../../lib/catalog/catalog';
import {
  filterDrawer,
  navCounts,
  placedCatalogItemIds,
  visibleItems,
  type DrawerContext,
  type DrawerFilter,
} from './drawer-filter';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

function item(p: Partial<DrawerItem> & Pick<DrawerItem, 'id' | 'category' | 'name'>): DrawerItem {
  return {
    subcategory: null,
    line: null,
    brand: null,
    model: null,
    width: null,
    depth: null,
    height: null,
    finish: null,
    sku: null,
    leadTimeDays: null,
    createdAt: '2026-01-01T00:00:00Z',
    isStandardSpec: false,
    thumbPath: null,
    projectId: null,
    ...p,
  };
}

const ITEMS: DrawerItem[] = [
  item({
    id: 'c1',
    category: 'cabinets',
    subcategory: 'sink_base',
    name: 'Sink base',
    model: 'SB36',
    width: 36,
  }),
  item({
    id: 'c2',
    category: 'cabinets',
    subcategory: 'base',
    name: 'Base cabinet',
    model: 'B18',
    width: 18,
  }),
  item({
    id: 'p1',
    category: 'plumbing_fixtures',
    subcategory: 'sink',
    name: 'Undermount sink, single bowl',
    brand: 'Kraus',
    finish: 'stainless',
    leadTimeDays: 7,
  }),
  item({
    id: 'p2',
    category: 'plumbing_fixtures',
    subcategory: 'faucet',
    name: 'Pull-down faucet',
    brand: 'Delta',
    finish: 'Matte black',
    sku: 'DL-9178',
    leadTimeDays: 21,
    createdAt: '2026-11-05T12:00:00Z',
  }),
  item({
    id: 'p3',
    category: 'plumbing_fixtures',
    subcategory: 'disposal',
    name: 'Disposal, 3/4 hp',
  }),
  item({
    id: 'p4',
    category: 'plumbing_fixtures',
    subcategory: 'sink',
    name: 'Prep sink, bar',
    leadTimeDays: 10,
    isStandardSpec: true,
    createdAt: '2026-11-02T00:00:00Z',
  }),
  item({
    id: 'x1',
    category: 'plumbing_fixtures',
    subcategory: 'sink',
    name: 'Farmhouse sink',
    projectId: OTHER,
  }),
  item({
    id: 'y1',
    category: 'plumbing_fixtures',
    subcategory: 'sink',
    name: 'Bar sink',
    leadTimeDays: 14,
    projectId: PROJECT,
  }),
  item({ id: 't1', category: 'tile', subcategory: 'Wall tile', name: 'Subway 3x6' }),
  item({ id: 't2', category: 'tile', subcategory: 'Floor tile', name: 'Hex 2in' }),
];

const CTX: DrawerContext = {
  projectId: PROJECT,
  placedIds: new Set(['c2']),
  now: new Date('2026-12-02T00:00:00Z'),
  recentWindowDays: 30,
};

const plumbing: DrawerFilter = {
  source: { kind: 'category', category: 'plumbing_fixtures' },
  sub: null,
  leadTime: false,
  query: '',
};
const ids = (f: DrawerFilter) =>
  filterDrawer(ITEMS, f, CTX)
    .shown.map((i) => i.id)
    .sort();

describe('EZD-1601 search within the active category (AC-EZD-1601-1)', () => {
  it('the same search gives each category only its own matches', () => {
    expect(ids({ ...plumbing, query: 'sink' })).toEqual(['p1', 'p4', 'y1']);
    expect(
      ids({ ...plumbing, source: { kind: 'category', category: 'cabinets' }, query: 'sink' }),
    ).toEqual(['c1']);
    expect(
      ids({ ...plumbing, source: { kind: 'category', category: 'tile' }, query: 'sink' }),
    ).toEqual([]);
  });

  it('the footer total is the whole category; the shown count is the matches', () => {
    const r = filterDrawer(ITEMS, { ...plumbing, query: 'SINK' }, CTX);
    expect(r.shown).toHaveLength(3);
    expect(r.total).toBe(5);
  });

  it('matches name, brand, model, SKU and finish, any case', () => {
    expect(ids({ ...plumbing, query: 'kraus' })).toEqual(['p1']);
    expect(ids({ ...plumbing, query: 'matte' })).toEqual(['p2']);
    expect(ids({ ...plumbing, query: 'dl-91' })).toEqual(['p2']);
    expect(
      ids({ ...plumbing, source: { kind: 'category', category: 'cabinets' }, query: 'sb3' }),
    ).toEqual(['c1']);
  });

  it('search combines with the active chips', () => {
    expect(ids({ ...plumbing, sub: 'sink', query: 'bar' })).toEqual(['p4', 'y1']);
    expect(ids({ ...plumbing, sub: 'faucet', query: 'sink' })).toEqual([]);
    expect(ids({ ...plumbing, leadTime: true, query: 'sink' })).toEqual(['p1', 'p4']);
  });

  it('searches within a collection', () => {
    const inProject: DrawerFilter = {
      ...plumbing,
      source: { kind: 'collection', collection: 'in_project' },
    };
    expect(ids(inProject)).toEqual(['c2', 'y1']);
    expect(ids({ ...inProject, query: 'sink' })).toEqual(['y1']);
  });
});

describe('EZD-1601 chips and collections', () => {
  it('sub-category chips list only groups with items, in the fixed order or by typed name', () => {
    const chips = (category: DrawerFilter['source']) =>
      filterDrawer(ITEMS, { ...plumbing, source: category }, CTX).chips.map((c) => c.key);
    expect(chips({ kind: 'category', category: 'plumbing_fixtures' })).toEqual([
      'sink',
      'faucet',
      'disposal',
    ]);
    expect(chips({ kind: 'category', category: 'cabinets' })).toEqual(['base', 'sink_base']);
    expect(chips({ kind: 'category', category: 'tile' })).toEqual(['Floor tile', 'Wall tile']);
    expect(chips({ kind: 'category', category: 'paint' })).toEqual([]);
    expect(chips({ kind: 'collection', collection: 'recent' })).toEqual([]);
  });

  it('typed chips carry no label key; fixed chips do', () => {
    const tile = filterDrawer(
      ITEMS,
      { ...plumbing, source: { kind: 'category', category: 'tile' } },
      CTX,
    );
    expect(tile.chips[0]).toEqual({ key: 'Floor tile', label: null, text: 'Floor tile' });
    const p = filterDrawer(ITEMS, plumbing, CTX);
    expect(p.chips[1]?.label).toBe('office.catalog_drawer.sub.faucet');
  });

  it('a chip from another category is ignored', () => {
    expect(ids({ ...plumbing, sub: 'sink_base' })).toEqual(['p1', 'p2', 'p3', 'p4', 'y1']);
  });

  it('Lead time under 2 wk keeps under 14 days only, never an item with none', () => {
    expect(ids({ ...plumbing, leadTime: true })).toEqual(['p1', 'p4']);
  });

  it('counts: categories, In this project, Recently added (30 days), Standard spec', () => {
    const c = navCounts(visibleItems(ITEMS, CTX), CTX);
    expect(c.categories.cabinets).toBe(2);
    expect(c.categories.plumbing_fixtures).toBe(5);
    expect(c.categories.tile).toBe(2);
    expect(c.categories.trim_beams).toBe(0);
    expect(c.collections).toEqual({ in_project: 2, recent: 2, standard: 1 });
  });

  it('another project only item is hidden; with no project, every project item is', () => {
    expect(visibleItems(ITEMS, CTX).map((i) => i.id)).not.toContain('x1');
    const none = visibleItems(ITEMS, { ...CTX, projectId: null }).map((i) => i.id);
    expect(none).not.toContain('x1');
    expect(none).not.toContain('y1');
    expect(none).toHaveLength(8);
  });
});

describe('EZD-1601 placedCatalogItemIds', () => {
  it('collects linked catalog items of live objects; Demo and unlinked objects do not count', () => {
    const ids = placedCatalogItemIds([
      { status: 'new', attributes: { catalogItemId: 'a' } },
      { status: 'existing', attributes: { catalogItemId: 'b' } },
      { status: 'demo', attributes: { catalogItemId: 'c' } },
      { status: 'new', attributes: { catalogItemId: null } },
      { status: 'new', attributes: {} },
      null,
      { status: 'new', attributes: { catalogItemId: 'a' } },
    ]);
    expect([...ids].sort()).toEqual(['a', 'b']);
  });
});

describe('EZD-1601 card order', () => {
  it('follows the chip order, then width', () => {
    const r = filterDrawer(ITEMS, plumbing, CTX).shown.map((i) => i.id);
    expect(r.slice(0, 3).sort()).toEqual(['p1', 'p4', 'y1']);
    expect(r.slice(3)).toEqual(['p2', 'p3']);
  });
});
