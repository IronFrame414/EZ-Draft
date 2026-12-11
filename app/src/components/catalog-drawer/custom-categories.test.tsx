// EZD-1609 (S15e Categories; AC-EZD-1609-1; vault/build/assumptions/EZD-1609.md Settled "Where custom categories are
// stored", "'Open catalog' at company scope", and the Open rows "Custom categories in the catalog" and "Add product at
// company scope"): the drawer lists the company's custom categories after the standard ones with their item counts
// and shows their items; the hand-typed Add product card saves once it has a name and a category.
// Expected values: the Settled row's example ("Shelving + brackets" with one item); S09 Controls "Add to catalog ...
// Disabled until all fields are confirmed" with the note "Name and Category are needed." (EZD-1605 wording).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DrawerCatalog, DrawerItem } from '../../lib/catalog/catalog';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { blankDraft, editCategory, editField, newItem } from './add-product-fields';
import { CatalogDrawerView } from './CatalogDrawer';
import { CompanyAddProductCardView } from './CompanyAddProductCard';
import { filterDrawer, navCounts, type DrawerContext } from './drawer-filter';

const KEY = 'custom_shelving';
const base: DrawerItem = {
  id: 'c1',
  category: 'cabinets',
  subcategory: 'base',
  line: null,
  name: 'Base 24',
  brand: null,
  model: null,
  width: 24,
  depth: 24,
  height: 34.5,
  finish: null,
  sku: null,
  leadTimeDays: null,
  createdAt: '2026-11-01T00:00:00Z',
  isStandardSpec: false,
  thumbPath: null,
  projectId: null,
};
const bracket: DrawerItem = { ...base, id: 's1', category: KEY, subcategory: null, name: 'Wall bracket 12in' };
const ITEMS = [base, bracket];
const ctx: DrawerContext = {
  projectId: null,
  placedIds: new Set(),
  now: new Date('2026-12-02T00:00:00Z'),
  recentWindowDays: 30,
};
const catalog: DrawerCatalog = {
  items: ITEMS,
  library: { name: 'Worth Properties', sharedWith: 1 },
  recentlyAddedWindow: 30,
  customCategories: [{ key: KEY, name: 'Shelving + brackets' }],
};

const wrap = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

describe('EZD-1609 custom categories in the catalog drawer', () => {
  it('counts a custom category apart from the standard ones and filters to its items', () => {
    const counts = navCounts(ITEMS, ctx);
    expect(counts.categories.cabinets).toBe(1);
    expect(counts.custom).toEqual({ [KEY]: 1 });
    const result = filterDrawer(
      ITEMS,
      { source: { kind: 'category', category: KEY }, sub: null, leadTime: false, query: '' },
      ctx,
    );
    expect(result.shown.map((i) => i.name)).toEqual(['Wall bracket 12in']);
    expect(result.total).toBe(1);
  });

  it('lists the custom category by name with its count, and shows its item when it is chosen', () => {
    const html = wrap(
      <CatalogDrawerView catalog={catalog} projectId={null} onClose={() => {}} now={ctx.now} initialCategory={KEY} />,
    );
    const row = html.match(/<button[^>]*data-testid="catalog-drawer-category-custom"[^>]*>.*?<\/button>/s)?.[0] ?? '';
    expect(row).toContain(`data-key="${KEY}"`);
    expect(row).toContain('aria-pressed="true"');
    expect(row).toContain('Shelving + brackets');
    expect(row).toMatch(/>1<\/span>/);
    expect(html).toContain('Wall bracket 12in');
    expect(html).not.toContain('Base 24');
  });

  it('shows no custom rows for a company with none', () => {
    const html = wrap(
      <CatalogDrawerView
        catalog={{ ...catalog, items: [base], customCategories: [] }}
        projectId={null}
        onClose={() => {}}
        now={ctx.now}
      />,
    );
    expect(html).not.toContain('catalog-drawer-category-custom');
  });
});

describe('EZD-1609 Add product typed by hand (company catalog)', () => {
  const money = { cost: false, sell: false };
  const add = (html: string) => html.match(/<button[^>]*data-testid="add-product-add"[^>]*>/)?.[0] ?? '';

  it('starts empty with Add to catalog disabled and the name and category note', () => {
    const html = wrap(<CompanyAddProductCardView money={money} onClose={() => {}} onAdd={() => {}} />);
    expect(add(html)).toContain('disabled');
    expect(html).toContain('Name and Category are needed.');
    // No reads, no library box and no Add and place on this page.
    expect(html).not.toContain('add-product-url');
    expect(html).not.toContain('add-product-library');
    expect(html).not.toContain('add-product-add-place');
  });

  it('can be added once it has a name and a category; the item has no read and keeps a custom category', () => {
    const draft = editCategory(editField(blankDraft(), 'name', 'Wall bracket 12in'), KEY);
    const html = wrap(<CompanyAddProductCardView money={money} onClose={() => {}} onAdd={() => {}} draft={draft} />);
    expect(add(html)).not.toContain('disabled');
    expect(html).not.toContain('Name and Category are needed.');
    const item = newItem(draft, money, {});
    expect(item?.readId).toBeNull();
    expect(item?.name).toBe('Wall bracket 12in');
    expect(item?.category).toBe(KEY);
    expect(item && 'unitCost' in item).toBe(false);
  });

  it('is not added while a typed size cannot be read', () => {
    const draft = editField(editCategory(editField(blankDraft(), 'name', 'Shelf'), 'hardware'), 'size', 'wide');
    expect(newItem(draft, money, {})).toBeNull();
  });
});
