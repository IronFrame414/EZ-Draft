// EZD-1607 (AC-EZD-1607-1 "Starring an item lists it under Standard spec"; S09 Controls "Product card | Click: opens item
// detail/edit", "Collection row: Standard spec | Flagged with a star toggle on the item detail (Edit catalog; Decision
// 11)"; Decisions 4, 8 and 11; vault/build/assumptions/EZD-1607.md Settled rows): server markup of the item detail card
// and of the drawer after a star (the unit project has no DOM; clicks are proven in app/e2e/catalog-item-detail.spec.ts),
// the card's fields from a saved item, and its calls to /api/catalog/[id] over a stubbed fetch (CLAUDE.md rule 5).
// Messages: only the drawer's screen prefixes (screen-prefixes.ts 'catalog-drawer'), so a key outside them shows missing.
// Expected values from the items below: 2 1/4 × 9 3/4 × 17 1/2 is the board's W × D × H; $200.00 the item's cost.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DrawerCatalog, DrawerItem, ItemDetail } from '../../lib/catalog/catalog';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { deleteItem, fetchItemDetail, saveItemDetail } from './add-product-client';
import { changedEdit, detailDraft, detailMoney, editField, itemEdit } from './add-product-fields';
import { CatalogDrawerView, type CatalogDrawerProps } from './CatalogDrawer';
import { FieldRows } from './FieldRows';
import { ItemDetailCardView, type ItemDetailCardViewProps } from './ItemDetailCard';

const PREFIXES: readonly string[] = SCREEN_MESSAGES['catalog-drawer'];
const messages = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);

const ID = '22222222-2222-4222-8222-222222222222';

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

const FAUCET: DrawerItem = {
  ...base,
  id: ID,
  category: 'plumbing_fixtures',
  subcategory: 'faucet',
  name: 'Pull-down kitchen faucet, 1 handle',
  brand: 'Shop',
  model: '7594-MB',
  width: 2.25,
  depth: 9.75,
  height: 17.5,
  finish: 'Matte black',
};
const SINK: DrawerItem = { ...base, id: 's1', category: 'plumbing_fixtures', subcategory: 'sink', name: 'Undermount sink' };

const DETAIL: ItemDetail = {
  ...FAUCET,
  leadTimeDays: 4,
  supplier: null,
  leadTimeText: 'Ships in 2–4 days',
  allowanceCategory: null,
  sourceUrl: 'https://www.shop.example/kitchen/faucets/pull-down',
  installSpecs: { cutout: { width: 1.5, depth: null } },
  aiConfidence: { name: { level: 'high', reason: null }, size: { level: 'check', reason: 'Depth read as spout reach' } },
  thumbUrl: null,
};

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={messages}>
      {node}
    </MessagesProvider>,
  );

function card(props: Partial<ItemDetailCardViewProps> = {}): string {
  return wrap(
    <ItemDetailCardView
      item={DETAIL}
      canEdit
      onClose={() => {}}
      onSave={() => {}}
      onStar={() => {}}
      onDelete={() => {}}
      {...props}
    />,
  );
}

function drawer(props: Partial<CatalogDrawerProps> = {}): string {
  const catalog: DrawerCatalog = {
    items: [FAUCET, SINK],
    library: { name: 'Worth Properties', sharedWith: 4 },
    recentlyAddedWindow: 30,
    may: { editCatalog: true, seeSellPrices: false },
  };
  return wrap(
    <CatalogDrawerView catalog={catalog} projectId={null} onClose={() => {}} now={new Date('2026-12-05T00:00:00Z')} {...props} />,
  );
}

// The opening tag of the element with this test id.
function tag(html: string, id: string): string | null {
  const m = new RegExp(`<[a-z]+[^>]*data-testid="${id}"[^>]*>`).exec(html);
  return m === null ? null : m[0];
}
const isDisabled = (html: string, id: string) => /\sdisabled=""/.test(tag(html, id) ?? '');
const text = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
const navCount = (html: string, id: string) => {
  const m = new RegExp(`data-testid="catalog-drawer-collection-${id}"[^>]*>([\\s\\S]*?)</button>`).exec(html);
  return text(m![1]!).replace(/^\||\|$/g, '');
};

describe('EZD-1607 item detail', () => {
  it('AC-EZD-1607-1: the drawer lists a starred item under Standard spec at once (the item replaced by id)', () => {
    expect(navCount(drawer(), 'standard')).toBe('Standard spec|0');
    const starred = drawer({ added: [{ ...FAUCET, isStandardSpec: true }] });
    expect(navCount(starred, 'standard')).toBe('Standard spec|1');
    // Replaced, not added: the faucet shows once and the group still counts two.
    expect(starred.split('>Pull-down kitchen faucet, 1 handle<').length - 1).toBe(1);
    expect(text(/data-testid="catalog-drawer-category-plumbing_fixtures"[^>]*>([\s\S]*?)<\/button>/.exec(starred)![1]!)).toContain(
      'Plumbing fixtures|2',
    );
  });

  it('a deleted item leaves the grid and its counts', () => {
    const html = drawer({ removed: new Set(['s1']) });
    expect(html).not.toContain('Undermount sink');
    expect(text(/data-testid="catalog-drawer-category-plumbing_fixtures"[^>]*>([\s\S]*?)<\/button>/.exec(html)![1]!)).toContain(
      'Plumbing fixtures|1',
    );
  });

  it('with a host that opens items, each card is a button named by the item', () => {
    expect(tag(drawer(), 'catalog-drawer-card')).not.toContain('role="button"');
    const opens = tag(drawer({ onOpenItem: () => {} }), 'catalog-drawer-card')!;
    expect(opens).toContain('role="button"');
    expect(opens).toContain('tabindex="0"');
  });

  it('the card is the Add product layout filled in: name, rows with their saved dots, star, Save changes and Delete', () => {
    const html = card();
    expect(html).toContain('data-testid="item-detail-name">Pull-down kitchen faucet, 1 handle<');
    expect(tag(html, 'add-product-value-name')).toContain('value="Pull-down kitchen faucet, 1 handle"');
    expect(tag(html, 'add-product-value-size')).toContain('value="2 1/4 × 9 3/4 × 17 1/2"');
    expect(tag(html, 'add-product-value-leadTime')).toContain('value="Ships in 2–4 days"');
    expect(tag(html, 'add-product-input-cutout')).toContain('value="1 1/2 × —"');
    // The saved dots: a saved item's amber row is already confirmed.
    expect(tag(html, 'add-product-row-size')).toContain('data-level="check"');
    expect(tag(html, 'add-product-row-size')).toContain('data-confirmed="true"');
    expect(tag(html, 'item-detail-star')).toContain('aria-pressed="false"');
    expect(tag(html, 'item-detail-star')).toContain('aria-label="Standard spec"');
    expect(isDisabled(html, 'item-detail-star')).toBe(false);
    expect(isDisabled(html, 'item-detail-fields')).toBe(false);
    expect(html).toContain('>Save changes<');
    // Nothing edited yet: Save changes waits.
    expect(isDisabled(html, 'item-detail-save')).toBe(true);
    expect(isDisabled(html, 'item-detail-delete')).toBe(false);
    expect(html).toContain('Delete<');
    expect(tag(card({ item: { ...DETAIL, isStandardSpec: true } }), 'item-detail-star')).toContain('aria-pressed="true"');
  });

  it('without Edit catalog the rows and the star are read-only and there is no footer', () => {
    const html = card({ canEdit: false });
    expect(isDisabled(html, 'item-detail-fields')).toBe(true);
    expect(isDisabled(html, 'item-detail-star')).toBe(true);
    expect(html).not.toContain('item-detail-footer');
    expect(html).not.toContain('Save changes');
  });

  it('money rows follow what the route sent (EZD-1605): no Price without unitCost; Sell and Markup with sellPrice', () => {
    expect(card()).not.toContain('add-product-row-price');
    expect(card()).not.toContain('add-product-sell');
    const money = card({ item: { ...DETAIL, unitCost: 200, sellPrice: 270, markupPct: 35 } });
    expect(tag(money, 'add-product-value-price')).toContain('value="$200.00"');
    expect(money).not.toContain('add-product-price-list');
    expect(money).toContain('data-testid="add-product-sell">$270.00<');
    expect(tag(money, 'add-product-input-markup')).toContain('value="35"');
  });

  it('Save changes sends the edited fields; money only as the member sees it', () => {
    const draft = editField(detailDraft(DETAIL), 'finish', 'Brushed nickel');
    const edit = itemEdit(draft, detailMoney(DETAIL))!;
    expect(edit).toMatchObject({
      name: 'Pull-down kitchen faucet, 1 handle',
      category: 'plumbing_fixtures',
      subcategory: 'faucet',
      finish: 'Brushed nickel',
      width: 2.25,
      depth: 9.75,
      height: 17.5,
      leadTimeText: 'Ships in 2–4 days',
      leadTimeDays: 4,
      installSpecs: { cutout: { width: 1.5, depth: null } },
    });
    expect(Object.keys(edit)).not.toContain('unitCost');
    expect(Object.keys(edit)).not.toContain('markupPct');
    expect(Object.keys(edit)).not.toContain('readId');
    const withMoney = { ...DETAIL, unitCost: 200, sellPrice: 270, markupPct: 35 };
    const priced = itemEdit(editField(detailDraft(withMoney), 'markup', '10'), detailMoney(withMoney))!;
    expect(priced.unitCost).toBe(200);
    expect(priced.markupPct).toBe(10);
    expect(Object.keys(priced)).not.toContain('sellPrice');
    // A name cleared cannot be saved.
    expect(itemEdit(editField(draft, 'name', ' '), detailMoney(DETAIL))).toBeNull();
  });

  it('Save changes sends only the fields the user changed: untouched columns the card shows rounded stay as saved', () => {
    // 30.1" is off the 1/16" grid (the card shows 30 1/16), 7 days has no text, `note` is a spec key the card does not show.
    const odd: ItemDetail = {
      ...DETAIL,
      width: 30.1,
      leadTimeDays: 7,
      leadTimeText: null,
      installSpecs: { cutout: { width: 1.5, depth: null }, note: 'kept' },
    };
    expect(changedEdit(odd, editField(detailDraft(odd), 'finish', 'Brushed nickel'))).toEqual({ finish: 'Brushed nickel' });
    expect(changedEdit(odd, detailDraft(odd))).toEqual({});
    // A lead time edit sends the text with the days read from it ("Ships in 2–4 days" → 4).
    expect(changedEdit(odd, editField(detailDraft(odd), 'leadTime', 'Ships in 2–4 days'))).toEqual({
      leadTimeText: 'Ships in 2–4 days',
      leadTimeDays: 4,
    });
    expect(changedEdit(odd, editField(detailDraft(odd), 'name', ''))).toBeNull();
  });

  it('the calls: GET, PATCH with the edit, DELETE answered 204', async () => {
    const calls: { url: string; method: string; body: unknown }[] = [];
    const stub = (status: number, body: unknown) =>
      (async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push({
          url: String(url),
          method: init?.method ?? 'GET',
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
        });
        return new Response(body === null ? null : JSON.stringify(body), { status });
      }) as typeof fetch;
    expect(await fetchItemDetail(ID, stub(200, { item: DETAIL }))).toEqual({ item: DETAIL });
    expect(await saveItemDetail(ID, { isStandardSpec: true }, stub(200, { item: { ...DETAIL, isStandardSpec: true } }))).toEqual({
      item: { ...DETAIL, isStandardSpec: true },
    });
    expect(await deleteItem(ID, stub(204, null))).toBe(true);
    expect(await deleteItem(ID, stub(404, { error: { code: 'catalog_item_not_found' } }))).toEqual({
      failed: 'catalog_item_not_found',
    });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET /api/catalog/${ID}`,
      `PATCH /api/catalog/${ID}`,
      `DELETE /api/catalog/${ID}`,
      `DELETE /api/catalog/${ID}`,
    ]);
    expect(calls[1]!.body).toEqual({ isStandardSpec: true });
  });
});

// EZD-2117 (AC-EZD-2117-1 "the item detail shows an Open link"; -2 "shows on the item card"; assumptions EZD-1601 Settled
// "Card content": "Thumbnail (thumb_path; with none, a line drawing for the group"): the stored spec sheet's Open link,
// a refused file's line, the card's own thumbnail and a save whose files were not kept. Wording: vault/build/assumptions/
// EZD-2117.md (for Josh).
describe('EZD-2117 item detail files', () => {
  const SHEET = 'http://127.0.0.1:54321/storage/v1/object/sign/media/t/tenant/catalog/items/i/u.pdf?token=x';

  it('the Spec sheet row opens the stored file in a new tab; with none there is no link', () => {
    const html = card({ item: { ...DETAIL, specSheetUrl: SHEET } });
    const link = tag(html, 'add-product-open-specSheet');
    expect(link).toContain(`href="${SHEET.replace(/&/g, '&amp;')}"`);
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener noreferrer"');
    expect(text(html)).toContain('|Open|');
    expect(tag(card(), 'add-product-open-specSheet')).toBeNull();
    expect(tag(card({ item: { ...DETAIL, specSheetUrl: SHEET } }), 'add-product-open-texture')).toBeNull();
  });

  it('a save whose files were not kept says so', () => {
    expect(text(card({ failed: 'files' }))).toContain('|Changes saved, but the chosen files weren&#x27;t. Choose them again.|');
  });

  it('a card with a thumbnail link shows that picture; without one, the line drawing', () => {
    const html = wrap(
      <CatalogDrawerView
        catalog={{
          items: [{ ...FAUCET, thumbUrl: 'http://s/thumb.webp' }, SINK],
          library: { name: 'Worth Properties', sharedWith: 4 },
          recentlyAddedWindow: 30,
        }}
        projectId={null}
        onClose={() => {}}
        now={new Date('2026-12-05T00:00:00Z')}
      />,
    );
    const thumbs = html.match(/data-testid="catalog-drawer-card-thumb"/g) ?? [];
    expect(thumbs).toHaveLength(1);
    expect(tag(html, 'catalog-drawer-card-thumb')).toContain('src="http://s/thumb.webp"');
  });
});

describe('EZD-2117 refused files', () => {
  it('a refused file says why in its row (AC-EZD-2117-1: a file over the limit or of another type)', () => {
    const rows = (problems: NonNullable<Parameters<typeof FieldRows>[0]['files']>['problems']) =>
      text(
        wrap(
          <FieldRows
            confidence={{}}
            draft={detailDraft(DETAIL)}
            money={detailMoney(DETAIL)}
            onDraft={() => {}}
            pickSpecSheet={() => {}}
            pickTexture={() => {}}
            files={{ problems }}
          />,
        ),
      );
    expect(rows({ specSheet: 'type' })).toContain('|Choose a PDF file.|');
    expect(rows({ specSheet: 'size' })).toContain('|Choose a PDF of 50 MB or less.|');
    expect(rows({ texture: 'type' })).toContain('|Choose a JPEG, PNG or WebP picture.|');
    expect(rows({ texture: 'size' })).toContain('|Choose a picture of 4 MB or less.|');
    expect(rows({})).not.toContain('Choose a');
  });
});
