// EZD-1608 (AC-EZD-1608-1 "The snapshot changes only after the user accepts the change"; S09 Controls "Refresh prices",
// "Price snapshot indicator"; States "Offline ... Refresh prices disabled with a 'Needs connection' note", "Price refresh
// results pending review"; Validation "Refresh: shows 'price changed' and 'discontinued' before update"; Decision 10;
// vault/build/assumptions/EZD-1608.md Settled rows): server markup of the item detail's snapshot line, Refresh prices and
// change list, of the card's snapshot line and Discontinued tag (the unit project has no DOM; clicks are proven in
// app/e2e/catalog-price-refresh.spec.ts), and the browser calls over a stubbed fetch and a stub channel (CLAUDE.md rule
// 5). Messages: only the drawer's screen prefixes. Expected values: cost $200.00 at markup 35 % is sell $270.00; a read of
// $289.00 is sell $390.15 (Decision 4); the snapshot was taken 2026-12-05.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DrawerCatalog, DrawerItem, ItemDetail } from '../../lib/catalog/catalog';
import type { PriceCheck, PriceSnapshot } from '../../lib/catalog/price-check';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import type { Channel } from './add-product-client';
import { CatalogDrawerView } from './CatalogDrawer';
import { ItemDetailCardView, type ItemDetailCardViewProps } from './ItemDetailCard';
import {
  decidePriceCheck,
  fetchPriceSnapshots,
  startItemRefresh,
  startRefreshAll,
  watchJobs,
} from './price-check-client';
import type { PriceChecksState } from './PriceChecks';
import { snapshotDate } from './ProductCard';

const PREFIXES: readonly string[] = SCREEN_MESSAGES['catalog-drawer'];
const messages = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);

const ID = '22222222-2222-4222-8222-222222222222';
const PROJECT = '33333333-3333-4333-8333-333333333333';
const CHECK = '44444444-4444-4444-8444-444444444444';

const FAUCET: DrawerItem = {
  id: ID,
  category: 'plumbing_fixtures',
  subcategory: 'faucet',
  line: null,
  name: 'Pull-down faucet',
  brand: 'Shop',
  model: null,
  width: null,
  depth: null,
  height: null,
  finish: 'Matte black',
  sku: null,
  leadTimeDays: null,
  createdAt: '2026-01-01T00:00:00Z',
  isStandardSpec: false,
  thumbPath: null,
  projectId: null,
};

const DETAIL: ItemDetail = {
  ...FAUCET,
  supplier: null,
  leadTimeText: null,
  allowanceCategory: null,
  sourceUrl: 'https://shop.example.com/p',
  installSpecs: {},
  aiConfidence: {},
  thumbUrl: null,
};

const SNAP: PriceSnapshot = { itemId: ID, capturedAt: '2026-12-05T15:00:00Z', unitCost: 200, sellPrice: 270 };
const CHANGE: PriceCheck = {
  id: CHECK,
  itemId: ID,
  name: 'Pull-down faucet',
  priceChanged: true,
  discontinued: false,
  createdAt: '2026-12-05T16:00:00Z',
  oldUnitCost: 200,
  newUnitCost: 289,
  oldSellPrice: 270,
  newSellPrice: 390.15,
};

function prices(over: Partial<PriceChecksState> = {}): PriceChecksState {
  return {
    snapshots: new Map([[ID, SNAP]]),
    checks: [CHANGE],
    running: new Set(),
    ended: new Map(),
    deciding: new Set(),
    discontinued: new Set(),
    failed: null,
    refresh: () => {},
    decide: () => {},
    ...over,
  };
}

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={messages}>
      {node}
    </MessagesProvider>,
  );

const card = (props: Partial<ItemDetailCardViewProps> = {}) =>
  wrap(
    <ItemDetailCardView
      item={DETAIL}
      canEdit
      onClose={() => {}}
      onSave={() => {}}
      onStar={() => {}}
      onDelete={() => {}}
      prices={prices()}
      {...props}
    />,
  );

function tag(html: string, id: string): string | null {
  const m = new RegExp(`<[a-z]+[^>]*data-testid="${id}"[^>]*>`).exec(html);
  return m === null ? null : m[0];
}
const isDisabled = (html: string, id: string) => /\sdisabled=""/.test(tag(html, id) ?? '');
const text = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');

describe('EZD-1608 item detail: snapshot line, Refresh prices and the change list', () => {
  it('the snapshot line shows the project sell price and the date; a pending change shows old and new before Accept', () => {
    const html = card();
    expect(snapshotDate(SNAP.capturedAt)).toBe('Dec 5, 2026');
    expect(text(html)).toContain('|Project price $270.00 · Dec 5, 2026|');
    expect(text(html)).toContain('|Price changes to review|');
    expect(text(html)).toContain('|Price changed|');
    expect(text(html)).toContain('|Cost $200.00 → $289.00|');
    expect(text(html)).toContain('|Sell $270.00 → $390.15|');
    expect(tag(html, 'price-check-accept')).not.toBeNull();
    expect(tag(html, 'price-check-reject')).not.toBeNull();
    expect(isDisabled(html, 'refresh-prices-item')).toBe(false);
    expect(text(html)).toContain('|Refresh prices|');
  });

  it('with See company costs only the line shows the project cost', () => {
    const html = card({ prices: prices({ snapshots: new Map([[ID, { itemId: ID, capturedAt: SNAP.capturedAt, unitCost: 200 }]]) }) });
    expect(text(html)).toContain('|Project cost $200.00 · Dec 5, 2026|');
  });

  it('with neither money switch: no snapshot line, and a discontinued row shows no prices', () => {
    const gone: PriceCheck = { id: CHECK, itemId: ID, name: 'Pull-down faucet', priceChanged: false, discontinued: true, createdAt: SNAP.capturedAt };
    const html = card({ prices: prices({ snapshots: new Map([[ID, { itemId: ID, capturedAt: SNAP.capturedAt }]]), checks: [gone] }) });
    expect(tag(html, 'price-snapshot-line')).toBeNull();
    expect(tag(html, 'price-check-discontinued')).not.toBeNull();
    expect(tag(html, 'price-check-changed')).toBeNull();
    expect(html).not.toContain('$');
  });

  it('offline, Refresh prices is disabled with the Needs connection note, and Accept and Reject are gone', () => {
    const html = card({ online: false });
    expect(isDisabled(html, 'refresh-prices-item')).toBe(true);
    expect(text(html)).toContain('|Needs connection|');
    expect(tag(html, 'price-check-accept')).toBeNull();
  });

  it('an item with no source link cannot be refreshed: "No source link to check."', () => {
    const html = card({ item: { ...DETAIL, sourceUrl: null } });
    expect(isDisabled(html, 'refresh-prices-item')).toBe(true);
    expect(text(html)).toContain('|No source link to check.|');
  });

  it('without Edit catalog: the change list reads, with no Refresh, Accept or Reject', () => {
    const html = card({ canEdit: false });
    expect(tag(html, 'refresh-prices-item')).toBeNull();
    expect(tag(html, 'price-check-accept')).toBeNull();
    expect(text(html)).toContain('|Cost $200.00 → $289.00|');
  });

  it("the status line: checking, no changes, couldn't check", () => {
    expect(text(card({ prices: prices({ running: new Set([ID]) }) }))).toContain('|Checking prices…|');
    expect(text(card({ prices: prices({ checks: [], ended: new Map([[ID, 'done']]) }) }))).toContain('|No price changes.|');
    expect(text(card({ prices: prices({ checks: [], ended: new Map([[ID, { failed: 'page_blocked' }]]) }) }))).toContain(
      '|Couldn&#x27;t check Pull-down faucet. The page didn&#x27;t load.|',
    );
  });

  it('outside a project (no prices) there is no Refresh and no snapshot line', () => {
    const html = card({ prices: null });
    expect(tag(html, 'refresh-prices')).toBeNull();
    expect(tag(html, 'price-snapshot-line')).toBeNull();
  });
});

describe('EZD-1608 drawer cards', () => {
  const catalog = (items: DrawerItem[]): DrawerCatalog => ({
    items,
    library: { name: 'Worth Properties', sharedWith: 4 },
    recentlyAddedWindow: 30,
    may: { editCatalog: true, seeSellPrices: true },
  });
  const drawer = (items: DrawerItem[], state: PriceChecksState | null) =>
    wrap(
      <CatalogDrawerView
        catalog={catalog(items)}
        projectId={PROJECT}
        onClose={() => {}}
        now={new Date('2026-12-05T00:00:00Z')}
        prices={state}
      />,
    );

  it('a snapshotted item counts in this project and its card shows the snapshot line', () => {
    const html = drawer([FAUCET], prices());
    expect(text(html)).toContain('|Project price $270.00 · Dec 5, 2026|');
    const row = /data-testid="catalog-drawer-collection-in_project"[\s\S]*?<\/button>/.exec(html)![0];
    expect(text(row)).toMatch(/\|1\|$/);
    const none = /data-testid="catalog-drawer-collection-in_project"[\s\S]*?<\/button>/.exec(drawer([FAUCET], null))![0];
    expect(text(none)).toMatch(/\|0\|$/);
    // A snapshot alone does not put the item in the plan (the In plan tag is placed objects only, EZD-1606).
    expect(tag(html, 'catalog-drawer-in-plan')).toBeNull();
  });

  it('a discontinued item shows the Discontinued tag; an item accepted as discontinued shows it at once', () => {
    expect(text(drawer([{ ...FAUCET, discontinued: true }], null))).toContain('|Discontinued|');
    expect(tag(drawer([FAUCET], null), 'catalog-drawer-discontinued')).toBeNull();
    expect(tag(drawer([FAUCET], prices({ discontinued: new Set([ID]) })), 'catalog-drawer-discontinued')).not.toBeNull();
  });
});

describe('EZD-1608 price check calls', () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const stub =
    (answers: Record<string, { status: number; body: unknown }>): typeof fetch =>
    async (input, init) => {
      const url = String(input);
      calls.push({ url, init });
      const key = `${init?.method ?? 'GET'} ${url}`;
      const a = answers[key];
      if (a === undefined) throw new Error(`unexpected ${key}`);
      return new Response(JSON.stringify(a.body), { status: a.status, headers: { 'content-type': 'application/json' } });
    };

  it('reads the list, starts one item or all, and decides a check', async () => {
    const base = `/api/projects/${PROJECT}/price-snapshots`;
    const f = stub({
      [`GET ${base}`]: { status: 200, body: { snapshots: [SNAP], checks: [CHANGE] } },
      [`POST /api/catalog/${ID}/refresh`]: { status: 202, body: { jobId: 'j1' } },
      [`POST ${base}/refresh`]: { status: 202, body: { jobs: [{ itemId: ID, jobId: 'j2' }] } },
      [`PATCH ${base}/checks/${CHECK}`]: { status: 200, body: { snapshot: { ...SNAP, unitCost: 289, sellPrice: 390.15 } } },
    });
    expect(await fetchPriceSnapshots(PROJECT, f)).toEqual({ snapshots: [SNAP], checks: [CHANGE] });
    expect(await startItemRefresh(PROJECT, ID, f)).toEqual({ jobs: [{ itemId: ID, jobId: 'j1' }] });
    expect(JSON.parse(String(calls.at(-1)!.init!.body))).toEqual({ projectId: PROJECT });
    expect(await startRefreshAll(PROJECT, f)).toEqual({ jobs: [{ itemId: ID, jobId: 'j2' }] });
    expect(await decidePriceCheck(PROJECT, CHECK, 'accept', f)).toEqual({
      snapshot: { ...SNAP, unitCost: 289, sellPrice: 390.15 },
    });
    expect(JSON.parse(String(calls.at(-1)!.init!.body))).toEqual({ decision: 'accept' });
  });

  it("a refused start answers the route's code", async () => {
    const f = stub({
      [`POST /api/catalog/${ID}/refresh`]: {
        status: 400,
        body: { error: { code: 'no_source_link', message_key: 'error.no_source_link' } },
      },
    });
    expect(await startItemRefresh(PROJECT, ID, f)).toEqual({ failed: 'no_source_link' });
  });

  it('follows each job to its end on the project channel, once', async () => {
    type Progress = { jobId: string; status: string };
    const handlers: ((p: Progress) => void)[] = [];
    let ready!: () => void;
    const channel = {
      on: (_name: string, h: (p: Progress) => void) => {
        handlers.push(h);
        return () => {};
      },
      onResync: () => () => {},
      ready: new Promise<void>((r) => (ready = r)),
    } as unknown as Channel;
    const status: Record<string, string> = { j1: 'running', j2: 'running' };
    const f: typeof fetch = async (input) => {
      const id = String(input).split('/').at(-1)!;
      const s = status[id]!;
      return new Response(JSON.stringify({ job: { status: s, error: s === 'failed' ? 'page_blocked' : null } }), { status: 200 });
    };
    const ends: [string, unknown][] = [];
    watchJobs(channel, ['j1', 'j2'], (id, end) => ends.push([id, end]), f);
    ready();
    await new Promise((r) => setTimeout(r, 0));
    expect(ends).toEqual([]);
    status.j1 = 'done';
    status.j2 = 'failed';
    for (const h of handlers) h({ jobId: 'j1', status: 'done' });
    for (const h of handlers) h({ jobId: 'j2', status: 'failed' });
    for (const h of handlers) h({ jobId: 'j1', status: 'done' });
    await new Promise((r) => setTimeout(r, 0));
    expect(ends).toEqual([
      ['j1', { status: 'done' }],
      ['j2', { status: 'failed', code: 'page_blocked' }],
    ]);
  });
});
