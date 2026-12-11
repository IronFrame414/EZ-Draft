// EZD-1602 (S09 Controls "Product card drag | Grid to canvas | Drag onto plan places the item. | Requires Edit model and
// edit lock."; vault/build/assumptions/EZD-1602.md Settled row 1 "Which groups drag onto the plan"). Server markup of
// the drawer (the unit project has no DOM): which cards drag. The drag and drop itself is app/e2e/catalog-place.spec.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DrawerCatalog, DrawerItem } from '../../lib/catalog/catalog';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { CATALOG_CARD_DRAG } from '../../editor/catalog/catalog-place';
import { CatalogDrawerView } from './CatalogDrawer';

const base = {
  line: null,
  brand: null,
  model: null,
  width: 33,
  depth: 22,
  height: 9,
  finish: null,
  sku: null,
  leadTimeDays: null,
  createdAt: '2026-01-01T00:00:00Z',
  isStandardSpec: false,
  thumbPath: null,
  projectId: null,
} satisfies Omit<DrawerItem, 'id' | 'category' | 'name' | 'subcategory'>;

const ITEMS: DrawerItem[] = [
  { ...base, id: 'p1', category: 'plumbing_fixtures', subcategory: 'sink', name: 'Sink' },
  { ...base, id: 'p2', category: 'plumbing_fixtures', subcategory: 'faucet', name: 'Faucet' },
  { ...base, id: 'p3', category: 'plumbing_fixtures', subcategory: null, name: 'Untyped' },
];
const catalog: DrawerCatalog = {
  items: ITEMS,
  library: { name: 'Worth Properties', sharedWith: 1 },
  recentlyAddedWindow: 30,
};

const render = (canPlace?: boolean) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <CatalogDrawerView
        catalog={catalog}
        projectId={null}
        onClose={() => {}}
        now={new Date('2026-12-02T00:00:00Z')}
        initialCategory="plumbing_fixtures"
        {...(canPlace ? { cardDrag: CATALOG_CARD_DRAG } : {})}
      />
    </MessagesProvider>,
  );

const draggable = (html: string, id: string) =>
  new RegExp(`<article[^>]*data-item="${id}"[^>]*>`).exec(html)?.[0].includes('draggable="true"') ??
  null;

describe('EZD-1602 product cards that drag', () => {
  it('while the member may place, a sink drags; a faucet (no fixture kind) and an untyped item do not', () => {
    const html = render(true);
    expect(draggable(html, 'p1')).toBe(true);
    // A card that does not drag carries no draggable attribute (it is not draggable).
    expect(draggable(html, 'p2')).toBe(false);
    expect(draggable(html, 'p3')).toBe(false);
  });

  it('without Edit model and the lock (no place target) no card drags', () => {
    for (const html of [render(false), render()]) {
      expect(draggable(html, 'p1')).toBe(false);
    }
  });
});
