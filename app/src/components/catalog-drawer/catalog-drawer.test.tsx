// EZD-1601 (S09 Controls; board S09Catalog; assumptions EZD-1601 rows "Category order", "Card content", "Card
// price", "Header line", "Status bar counts"). Server markup of the drawer view (the unit project has no DOM), with
// only the messages under the drawer's key prefixes (DRAWER_PREFIXES, the list EZD-1616 adds to screen-prefixes.ts
// when it opens the drawer from the editor), so a key outside them shows as missing.
// Typing in the search, the chips and Esc are proven in app/e2e/catalog-drawer.spec.ts. Expected values from the
// items below: Plumbing fixtures holds 3 (another project's item is not counted), Cabinets 1, the other eight 0;
// In this project 2 (a placed cabinet and this project's own sink).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DrawerCatalog, DrawerItem } from '../../lib/catalog/catalog';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { CatalogDrawerView, type CatalogDrawerProps } from './CatalogDrawer';
import { CatalogStatusItems } from './CatalogStatusItems';

// EZD-1616: the list the editor loads the drawer with (screen-prefixes.ts), the same four prefixes as before.
const DRAWER_PREFIXES: readonly string[] = SCREEN_MESSAGES['catalog-drawer'];
const drawerMessages = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) =>
    DRAWER_PREFIXES.some((p) => k.startsWith(p)),
  ),
);

const PROJECT = '11111111-1111-4111-8111-111111111111';

const base = {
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
} satisfies Omit<DrawerItem, 'id' | 'category' | 'name'>;

const ITEMS: DrawerItem[] = [
  {
    ...base,
    id: 'p1',
    category: 'plumbing_fixtures',
    subcategory: 'sink',
    name: 'Undermount sink',
    brand: 'Kraus',
    finish: 'stainless',
    width: 32,
    depth: 19,
    height: 10,
    sellPrice: 1250,
  },
  {
    ...base,
    id: 'p2',
    category: 'plumbing_fixtures',
    subcategory: 'faucet',
    name: 'Pull-down faucet',
    sellPrice: null,
  },
  {
    ...base,
    id: 'p3',
    category: 'plumbing_fixtures',
    subcategory: 'sink',
    name: 'Bar sink',
    projectId: PROJECT,
    sellPrice: 90,
  },
  { ...base, id: 'x1', category: 'plumbing_fixtures', name: 'Other job sink', projectId: 'other' },
  {
    ...base,
    id: 'c1',
    category: 'cabinets',
    subcategory: 'base',
    name: 'Base cabinet',
    width: 15.5,
    depth: 24,
    height: 34.5,
  },
];

const catalog = (sharedWith = 4, items = ITEMS): DrawerCatalog => ({
  items,
  library: { name: 'Worth Properties', sharedWith },
  recentlyAddedWindow: 30,
});

const render = (props: Partial<CatalogDrawerProps> = {}, c = catalog()) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={drawerMessages}>
      <CatalogDrawerView
        catalog={c}
        projectId={PROJECT}
        placedIds={new Set(['c1'])}
        onClose={() => {}}
        now={new Date('2026-12-02T00:00:00Z')}
        initialCategory="plumbing_fixtures"
        {...props}
      />
    </MessagesProvider>,
  );

const text = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
const testId = (html: string, id: string) => {
  const m = new RegExp(`data-testid="${id}"[^>]*>([\\s\\S]*?)</(?:span|p|button)>`).exec(html);
  return m === null ? null : text(m[1]!).replace(/^\||\|$/g, '');
};

describe('EZD-1601 catalog drawer view', () => {
  it('header: title, library line, close; no Add product without the host and Edit catalog', () => {
    const html = render();
    expect(html).toContain('>Catalog</h2>');
    expect(testId(html, 'catalog-drawer-library')).toBe(
      'Worth Properties library · shared with 4 users',
    );
    expect(html).toContain('aria-label="Close catalog"');
    expect(html).not.toContain('catalog-drawer-add-product');
    expect(render({ onAddProduct: () => {} })).not.toContain('catalog-drawer-add-product');
    expect(render({ onAddProduct: () => {}, canEditCatalog: true })).toContain('Add product');
    expect(testId(render({}, catalog(1)), 'catalog-drawer-library')).toBe(
      'Worth Properties library · shared with 1 user',
    );
  });

  it('category column in S09 order with counts, then the three collections', () => {
    const html = render();
    const rows = Array.from(
      html.matchAll(
        /data-testid="catalog-drawer-(?:category|collection)-([a-z_]+)"[^>]*>([\s\S]*?)<\/button>/g,
      ),
      (m) => `${m[1]} ${text(m[2]!).replace(/^\||\|$/g, '')}`,
    );
    expect(rows).toEqual([
      'cabinets Cabinets|1',
      'countertops Countertops|0',
      'tile Tile|0',
      'plumbing_fixtures Plumbing fixtures|3',
      'lighting Lighting|0',
      'appliances Appliances|0',
      'hardware Hardware|0',
      'paint Paint|0',
      'windows_doors Windows and doors|0',
      'trim_beams Trim and beams|0',
      'electrical Electrical|0',
      'in_project In this project|2',
      'recent Recently added|0',
      'standard Standard spec|0',
    ]);
    expect(html).toMatch(
      /aria-pressed="true"[^>]*data-testid="catalog-drawer-category-plumbing_fixtures"/,
    );
    expect(html).toContain('Collections');
  });

  it('chips: All, the category sub-categories with items, Lead time under 2 wk', () => {
    const html = render();
    const chips = Array.from(
      html.matchAll(/data-testid="catalog-drawer-chip-[^"]+"[^>]*>([^<]*)</g),
      (m) => m[1],
    );
    expect(chips).toEqual(['All', 'Sinks', 'Faucets', 'Lead time under 2 wk']);
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="catalog-drawer-chip-all"/);
  });

  it('cards in chip order (Sinks before Faucets, then width): name, brand · finish, size, price, "—" or In plan', () => {
    const html = render();
    const cards = Array.from(
      html.matchAll(/data-testid="catalog-drawer-card" data-item="([^"]+)">([\s\S]*?)<\/article>/g),
      (m) => `${m[1]} ${text(m[2]!).replace(/^\||\|$/g, '')}`,
    );
    expect(cards).toEqual([
      'p1 Undermount sink|Kraus · stainless|32 × 19 × 10|$1,250.00',
      'p3 Bar sink|In plan',
      'p2 Pull-down faucet|—',
    ]);
    expect(testId(html, 'catalog-drawer-results')).toBe('3 results');
    expect(testId(html, 'catalog-drawer-shown')).toBe('Plumbing fixtures · 3 of 3 shown');
    expect(html).toContain('Prices internal · contractor only');
    expect(html).toContain(
      'Drag a product onto the plan to place it. Sizes snap to the nearest cabinet or wall.',
    );
  });

  it('without See sell prices a card has no price line; In plan still shows', () => {
    const noPrices = ITEMS.map(({ sellPrice: _drop, ...i }) => i);
    const html = render({}, catalog(4, noPrices));
    expect(html).not.toContain('catalog-drawer-price');
    expect(html).not.toContain('$');
    expect(html).toContain('In plan');
  });

  it('one result reads "1 result"; the cabinet size shows fractions', () => {
    const html = render({ initialCategory: 'cabinets' });
    expect(testId(html, 'catalog-drawer-results')).toBe('1 result');
    expect(html).toContain('15 1/2 × 24 × 34 1/2');
    expect(testId(html, 'catalog-drawer-shown')).toBe('Cabinets · 1 of 1 shown');
  });

  it('opens on the first group with items when no category is given', () => {
    const html = render({ initialCategory: undefined });
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="catalog-drawer-category-cabinets"/);
  });
});

describe('EZD-1601 status bar items', () => {
  it('Catalog N products and In project N placed', () => {
    const html = renderToStaticMarkup(
      <MessagesProvider language="en" messages={drawerMessages}>
        <CatalogStatusItems products={426} placed={23} />
      </MessagesProvider>,
    );
    expect(testId(html, 'catalog-status-products')).toBe('Catalog 426 products');
    expect(testId(html, 'catalog-status-placed')).toBe('In project 23 placed');
  });
});

// EZD-1603 (S09 Controls "Pending product card: Shows spinner, 'Reading [supplier] page', and the product being read";
// assumptions EZD-1603 Settled "Who sees the pending card"): the host passes the running read; the card follows the
// grid's items.
describe('EZD-1603 pending product card', () => {
  it('shows "Reading [supplier] page" and the product while a read is open; none without one', () => {
    expect(render()).not.toContain('catalog-drawer-pending');
    const html = render({ pending: { supplier: 'larkspur.example', product: 'pull down kitchen faucet 7594 mb' } });
    expect(testId(html, 'catalog-drawer-pending-title')).toBe('Reading larkspur.example page');
    expect(testId(html, 'catalog-drawer-pending-product')).toBe('pull down kitchen faucet 7594 mb');
    expect(html.indexOf('catalog-drawer-pending')).toBeGreaterThan(html.lastIndexOf('data-testid="catalog-drawer-card"'));
  });
});

// EZD-1606 (S09 Controls "Add to catalog | Saves the item; card closes; item appears in grid"; Decision 5): items the
// Add product card saved join the grid, a project-only one only in its own project; Add product follows the read's
// `may` when the host passes no Edit catalog of its own (the editor's drawer).
describe('EZD-1606 saved items and may', () => {
  const saved = (id: string, name: string, projectId: string | null): DrawerItem => ({
    ...base,
    id,
    category: 'plumbing_fixtures',
    subcategory: 'sink',
    name,
    projectId,
  });

  it('a saved item shows in its group, counted; one saved to another project does not', () => {
    const html = render({ added: [saved('n1', 'New library sink', null), saved('n2', 'Other one-off', 'other')] });
    expect(html).toContain('New library sink');
    expect(html).not.toContain('Other one-off');
    const row = /data-testid="catalog-drawer-category-plumbing_fixtures"[^>]*>([\s\S]*?)<\/button>/.exec(html);
    // Three from the read in this project's view (EZD-1601) plus the saved library sink.
    expect(text(row![1]!).replace(/^\||\|$/g, '')).toBe('Plumbing fixtures|4');
  });

  it('a saved item already in the read is shown once', () => {
    const html = render({ added: [ITEMS[0]!] });
    expect(html.split('>Undermount sink<').length - 1).toBe(1);
  });

  it("Add product follows the read's may.editCatalog when the host passes none", () => {
    const withMay = (editCatalog: boolean) =>
      ({ ...catalog(), may: { editCatalog, seeSellPrices: false } });
    expect(render({ onAddProduct: () => {} }, withMay(true))).toContain('catalog-drawer-add-product');
    expect(render({ onAddProduct: () => {} }, withMay(false))).not.toContain('catalog-drawer-add-product');
    // The host's own answer wins (the test page reads the permission itself).
    expect(render({ onAddProduct: () => {}, canEditCatalog: false }, withMay(true))).not.toContain(
      'catalog-drawer-add-product',
    );
  });
});
