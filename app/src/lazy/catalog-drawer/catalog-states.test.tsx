// EZD-1610 (AC-EZD-1610-1 "Offline, Add product is disabled with the note."; S09 States "Offline: browsing cached
// catalog; Add product and Refresh prices disabled with a 'Needs connection' note", "Empty"; S09 Decision 10;
// vault/build/assumptions/EZD-1610.md Settled rows). Server markup of the drawer view with only the drawer's messages
// (screen-prefixes.ts 'catalog-drawer'), so a key outside them shows as missing. The browser's own offline switch is
// proven in app/e2e/catalog-states.spec.ts. Expected values: the items below put 2 in Plumbing fixtures and none in
// Tile; "zzz" matches none.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DrawerCatalog, DrawerItem } from '../../lib/catalog/catalog';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { CatalogDrawerView, type CatalogDrawerProps } from './CatalogDrawer';

const PREFIXES: readonly string[] = SCREEN_MESSAGES['catalog-drawer'];
const messages = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);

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
  { ...base, id: 'p1', category: 'plumbing_fixtures', subcategory: 'sink', name: 'Undermount sink' },
  { ...base, id: 'p2', category: 'plumbing_fixtures', subcategory: 'faucet', name: 'Pull-down faucet' },
];

const CATALOG: DrawerCatalog = {
  items: ITEMS,
  library: { name: 'Worth Properties', sharedWith: 2 },
  recentlyAddedWindow: 30,
};

const render = (props: Partial<CatalogDrawerProps> = {}) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={messages}>
      <CatalogDrawerView
        catalog={CATALOG}
        projectId={null}
        onClose={() => {}}
        now={new Date('2026-12-02T00:00:00Z')}
        initialCategory="plumbing_fixtures"
        {...props}
      />
    </MessagesProvider>,
  );

// The opening tag of the element with this test id.
const tag = (html: string, id: string) => new RegExp(`<[a-z]+[^>]*data-testid="${id}"[^>]*>`).exec(html)?.[0] ?? null;

describe('EZD-1610 catalog states', () => {
  it('AC-EZD-1610-1 offline: Add product is disabled with the "Needs connection" note', () => {
    const html = render({ onAddProduct: () => {}, canEditCatalog: true, online: false });
    const button = tag(html, 'catalog-drawer-add-product');
    expect(button).not.toBeNull();
    expect(button).toMatch(/ disabled=""/);
    const note = /<span id="([^"]+)"[^>]*data-testid="catalog-drawer-needs-connection"[^>]*>([^<]*)<\/span>/.exec(html);
    expect(note?.[2]).toBe('Needs connection');
    // The note describes the button.
    expect(button).toContain(`aria-describedby="${note?.[1]}"`);
    // The cached grid still shows (browsing works offline).
    expect(html.match(/data-testid="catalog-drawer-card"/g)).toHaveLength(2);
  });

  it('online: Add product is enabled and there is no note', () => {
    const html = render({ onAddProduct: () => {}, canEditCatalog: true, online: true });
    const button = tag(html, 'catalog-drawer-add-product');
    expect(button).not.toBeNull();
    expect(button).not.toMatch(/ disabled=""/);
    expect(button).not.toContain('aria-describedby');
    expect(html).not.toContain('Needs connection');
  });

  it('without Edit catalog Add product is hidden, online or offline, and no note shows', () => {
    for (const online of [true, false]) {
      const html = render({ onAddProduct: () => {}, canEditCatalog: false, online });
      expect(html).not.toContain('catalog-drawer-add-product');
      expect(html).not.toContain('Needs connection');
    }
  });

  it('an empty category shows "No items in this category yet." with Add product (Edit catalog)', () => {
    const html = render({ initialCategory: 'tile', onAddProduct: () => {}, canEditCatalog: true, online: true });
    expect(html).toMatch(/data-testid="catalog-drawer-empty"[\s\S]*No items in this category yet\./);
    const add = tag(html, 'catalog-drawer-empty-add-product');
    expect(add).not.toBeNull();
    expect(add).not.toMatch(/ disabled=""/);
    expect(html).toContain('0 results');
    // Without Edit catalog: the line only.
    const viewer = render({ initialCategory: 'tile', onAddProduct: () => {}, canEditCatalog: false });
    expect(viewer).toContain('No items in this category yet.');
    expect(viewer).not.toContain('catalog-drawer-empty-add-product');
  });

  it("an empty category's Add product is disabled offline too", () => {
    const html = render({ initialCategory: 'tile', onAddProduct: () => {}, canEditCatalog: true, online: false });
    expect(tag(html, 'catalog-drawer-empty-add-product')).toMatch(/ disabled=""/);
  });

  it('a group with items shows no empty line', () => {
    const html = render({ onAddProduct: () => {}, canEditCatalog: true });
    expect(html).not.toContain('catalog-drawer-empty');
    expect(html).toContain('2 results');
  });
});
