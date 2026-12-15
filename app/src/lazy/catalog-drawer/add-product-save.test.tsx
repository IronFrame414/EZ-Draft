// EZD-1606 (S09 Controls "Checkbox: Save to company library | Add product card footer | When on, item saves to the tenant
// catalog. Default on. | When off, item is saved to this project only", "Add to catalog | Saves the item; card closes;
// item appears in grid", "Add and place | Requires Edit model and edit lock in addition to Edit catalog"; board
// S09Catalog footer; vault/build/assumptions/EZD-1606.md Settled "Add and place" ("disabled for a group that does not
// drag")): the card footer (server markup) and the browser side of the save (a stubbed fetch, CLAUDE.md rule 5).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DrawerItem } from '../../lib/catalog/catalog';
import type { CatalogRead } from '../../lib/catalog/catalog-read';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { AddProductCardView, type AddProductCardViewProps } from './AddProductCard';
import { saveCatalogItem } from '../../components/catalog-drawer/add-product-client';
import { initialDraft, newItem, type NewCatalogItem } from '../../components/catalog-drawer/add-product-fields';

const PREFIXES = ['office.add_product.', 'office.catalog.category.', 'office.catalog_drawer.sub.'];
const messages = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);

const URL_OK = 'https://www.shop.example/kitchen/sinks/undermount-sink';
const high = { level: 'high', reason: null } as const;

// Every row read from the spec table (green), so the card is ready to add at once (Decision 3).
function readOf(category: string, subcategory: string): CatalogRead {
  return {
    id: 'r1',
    mode: 'link',
    sourceUrl: URL_OK,
    fields: {
      name: 'Undermount sink',
      brand: 'Shop',
      model: 'U-3219',
      width: 32,
      depth: 19,
      height: 10,
      finish: 'Stainless',
      leadTime: 'In stock',
      category,
      subcategory,
    },
    confidence: {
      name: high,
      brand: high,
      model: high,
      size: high,
      finish: high,
      price: high,
      leadTime: high,
      category: high,
    },
    thumbUrl: null,
    pageCost: 289,
  } as CatalogRead;
}

function footer(read: CatalogRead, props: Partial<AddProductCardViewProps> = {}): string {
  const html = renderToStaticMarkup(
    <MessagesProvider language="en" messages={messages}>
      <AddProductCardView
        url={URL_OK}
        state={{ phase: 'done', url: URL_OK, output: { readId: 'r1', filled: 8, elapsedMs: 2400 }, read }}
        onUrl={() => {}}
        onRead={() => {}}
        onClose={() => {}}
        {...props}
      />
    </MessagesProvider>,
  );
  const at = html.indexOf('data-testid="add-product-footer"');
  expect(at).toBeGreaterThan(0);
  return html.slice(html.lastIndexOf('<', at));
}

// The opening tag of the element with this test id.
function tag(html: string, id: string): string | null {
  const m = new RegExp(`<[a-z]+[^>]*data-testid="${id}"[^>]*>`).exec(html);
  return m === null ? null : m[0];
}
const isDisabled = (html: string, id: string) => /\sdisabled=""/.test(tag(html, id) ?? '');
const isChecked = (html: string, id: string) => /\schecked=""/.test(tag(html, id) ?? '');

describe('EZD-1606 Add product footer', () => {
  const sink = readOf('plumbing_fixtures', 'sink');

  it('shows Save to company library, ticked at the start, before the two buttons', () => {
    const html = footer(sink);
    expect(tag(html, 'add-product-library')).toMatch(/type="checkbox"/);
    expect(isChecked(html, 'add-product-library')).toBe(true);
    expect(html).toContain('Save to company library');
    expect(html.indexOf('add-product-library')).toBeLessThan(html.indexOf('add-product-add"'));
  });

  it('shows the box off when the member unticked it', () => {
    expect(isChecked(footer(sink, { library: false }), 'add-product-library')).toBe(false);
  });

  it('a sink with Edit model and the lock may be added and placed', () => {
    const html = footer(sink, { canPlace: true });
    expect(isDisabled(html, 'add-product-add')).toBe(false);
    expect(isDisabled(html, 'add-product-add-place')).toBe(false);
  });

  it('Add and place stays off without the edit gate, and for a group that does not drag (tile)', () => {
    expect(isDisabled(footer(sink), 'add-product-add-place')).toBe(true);
    const tile = footer(readOf('tile', 'Porcelain'), { canPlace: true });
    expect(isDisabled(tile, 'add-product-add')).toBe(false);
    expect(isDisabled(tile, 'add-product-add-place')).toBe(true);
  });

  it('while saving, both buttons and the box are off; a failed save says so', () => {
    const saving = footer(sink, { canPlace: true, saving: true });
    expect(isDisabled(saving, 'add-product-add')).toBe(true);
    expect(isDisabled(saving, 'add-product-add-place')).toBe(true);
    expect(isDisabled(saving, 'add-product-library')).toBe(true);
    expect(tag(saving, 'add-product-save-failed')).toBeNull();
    const failed = footer(sink, { saveFailed: true });
    expect(failed).toContain("Couldn&#x27;t save the item. Try again.");
  });
});

describe('EZD-1606 saveCatalogItem', () => {
  const draft = initialDraft(readOf('plumbing_fixtures', 'sink'));
  const item = newItem(draft, { cost: true, sell: false }, readOf('plumbing_fixtures', 'sink').confidence)!;
  const saved: DrawerItem = {
    id: '6f1d1c2e-1b7a-4c55-9a1e-6c8a3d2f4b10',
    category: 'plumbing_fixtures',
    subcategory: 'sink',
    line: null,
    name: 'Undermount sink',
    brand: 'Shop',
    model: 'U-3219',
    width: 32,
    depth: 19,
    height: 10,
    finish: 'Stainless',
    sku: null,
    leadTimeDays: 0,
    createdAt: '2026-12-05T12:00:00Z',
    isStandardSpec: false,
    thumbPath: null,
    projectId: 'p1',
  };

  it('posts the project, the box and the item without the chosen files, and returns the saved item', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const withFiles: NewCatalogItem = { ...item, specSheet: new File(['%PDF'], 'spec.pdf'), texture: null };
    // EZD-2117: the chosen files follow the item save (add-product-client.test.ts); this stub refuses them, so the item
    // is saved and the spec sheet is named as not kept.
    const answer = await saveCatalogItem('p1', false, withFiles, (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url !== '/api/catalog') return new Response(null, { status: 404 });
      return new Response(JSON.stringify({ item: saved }), { status: 201 });
    }) as typeof fetch);
    expect(answer).toEqual({ item: saved, filesFailed: ['specSheet'] });
    expect(calls.map((c) => c.url)).toEqual(['/api/catalog', `/api/catalog/${saved.id}/spec-sheet`]);
    expect(calls[0]!.url).toBe('/api/catalog');
    expect(calls[0]!.init.method).toBe('POST');
    const body = JSON.parse(calls[0]!.init.body as string) as {
      projectId: string;
      library: boolean;
      item: Record<string, unknown>;
    };
    expect(body.projectId).toBe('p1');
    expect(body.library).toBe(false);
    expect(body.item.readId).toBe('r1');
    expect(body.item.name).toBe('Undermount sink');
    expect(body.item.unitCost).toBe(289);
    expect(Object.keys(body.item)).not.toContain('specSheet');
    expect(Object.keys(body.item)).not.toContain('texture');
  });

  it("answers the route's error code, or network when the request fails", async () => {
    const refused = await saveCatalogItem('p1', true, item, (async () =>
      new Response(JSON.stringify({ error: { code: 'read_not_found' } }), { status: 404 })) as unknown as typeof fetch);
    expect(refused).toEqual({ failed: 'read_not_found' });
    const offline = await saveCatalogItem('p1', true, item, (async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch);
    expect(offline).toEqual({ failed: 'network' });
  });
});
