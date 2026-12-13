// EZD-1608 (AC-EZD-1608-1 "The snapshot changes only after the user accepts the change"; S09 Controls "Refresh prices",
// Validation "Refresh: shows 'price changed' and 'discontinued' before update"; Decisions 4 and 6; 03c
// project_price_snapshot; vault/build/assumptions/EZD-1608.md Settled rows; CLAUDE.md rules 4 and 5;
// 20261205191608_price_snapshot.sql). The recorded product page (server/ai/test-harness/recordings/product-page.ts) is
// served from a loopback fixture server and Claude answers with the stub reply: page price $289.00, no "discontinued".
// Expected values: the item is cost $200.00 at markup 35 % (sell $270.00); the read price is $289.00, so Accept makes
// the cost $289.00 and the sell 289 × 1.35 = $390.15 (Decision 4, rounded half up to the cent). A 404 or 410 page reads
// as discontinued; a 403 page is "couldn't check". Two companies: neither table's rows reach the other company.
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeAiTestContext } from '../../../test-harness/ai/context';
import { expectSafeToRunTwice } from '../../../test-harness/jobs/run-twice';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { PRODUCT_PAGE_HTML, PRODUCT_PAGE_PATH } from '../ai/test-harness/recordings/product-page';
import type { Database } from '../db/database.types';
import { catalogCheckPricePurpose } from '../jobs/ai-purposes/catalog-read';
import { JobError } from '../jobs/errors';
import { loadDrawerCatalog } from './catalog';
import {
  decidePriceCheck,
  linkedCatalogItemIds,
  loadPriceSnapshots,
  snapshotLinkedItems,
  startPriceCheck,
} from './price-snapshot';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const BOTH = { seeCosts: true, seeSell: true };
const NO_MONEY = { seeCosts: false, seeSell: false };
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

async function insertJob(tenantId: string, projectId: string, createdBy: string): Promise<{ id: string; created_at: string }> {
  const [row] = await harnessSql()<{ id: string; created_at: string }[]>`
    insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
    values (${tenantId}::uuid, ${projectId}::uuid, 'ai_read', '{}'::jsonb, 'done', 3, ${createdBy}::uuid)
    returning id, created_at::text`;
  return { id: row!.id, created_at: new Date(row!.created_at).toISOString() };
}

async function insertItem(tenantId: string, sourceUrl: string | null, name = 'Pull-down faucet'): Promise<string> {
  const [row] = await harnessSql()<{ id: string }[]>`
    insert into public.catalog_item (tenant_id, category, subcategory, name, unit_cost, markup_pct, sell_price, source_url)
    values (${tenantId}::uuid, 'plumbing_fixtures', 'faucet', ${name}, 200, 35, 270, ${sourceUrl})
    returning id`;
  return row!.id;
}

type Money = { unit_cost: string | null; sell_price: string | null };

async function snapshotOf(projectId: string, itemId: string): Promise<Money | undefined> {
  const [row] = await harnessSql()<Money[]>`
    select unit_cost::text, sell_price::text from public.project_price_snapshot
    where project_id = ${projectId}::uuid and catalog_item_id = ${itemId}::uuid`;
  return row;
}

async function itemOf(itemId: string): Promise<Money & { discontinued: boolean }> {
  const [row] = await harnessSql()<(Money & { discontinued: boolean })[]>`
    select unit_cost::text, sell_price::text, discontinued_at is not null as discontinued
    from public.catalog_item where id = ${itemId}::uuid`;
  return row!;
}

async function checksOf(itemId: string): Promise<{ status: string; read_unit_cost: string | null; discontinued: boolean }[]> {
  return harnessSql()<{ status: string; read_unit_cost: string | null; discontinued: boolean }[]>`
    select status, read_unit_cost::text, discontinued from public.catalog_price_check
    where catalog_item_id = ${itemId}::uuid order by created_at, id`;
}

describe('EZD-1608 price snapshots and refresh', () => {
  describeTenantIsolation('project_price_snapshot', {
    makeRow: async (t, ctx) => ({
      tenant_id: t,
      project_id: ctx.projectIds[0],
      catalog_item_id: await insertItem(t, null),
      unit_cost: 200,
      sell_price: 270,
    }),
  });

  describeTenantIsolation('catalog_price_check', {
    makeRow: async (t, ctx) => ({
      tenant_id: t,
      project_id: ctx.projectIds[0],
      catalog_item_id: await insertItem(t, null),
      job_id: (await insertJob(t, ctx.projectIds[0], ctx.member.appUserId)).id,
      read_unit_cost: 289,
      discontinued: false,
      status: 'pending',
    }),
  });

  let server: http.Server;
  let base = '';
  let tenant = '';
  let tenantB = '';
  let p1 = '';
  let p2 = '';
  let editor: Session;
  let editorId = '';
  let stranger: Session;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === PRODUCT_PAGE_PATH) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(PRODUCT_PAGE_HTML);
      } else if (req.url === '/gone') {
        res.writeHead(410, { 'content-type': 'text/html' });
        res.end('<h1>Gone</h1>');
      } else if (req.url === '/blocked') {
        res.writeHead(403, { 'content-type': 'text/html' });
        res.end('<h1>Access Denied</h1>');
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    tenant = await createTenant();
    tenantB = await createTenant();
    [p1, p2] = await createProjects(tenant, 2);
    const a = await createMember({ tenantId: tenant, scope: 'all' });
    const b = await createMember({ tenantId: tenantB, scope: 'all' });
    editorId = a.appUserId;
    editor = await signIn(a.email);
    stranger = await signIn(b.email);
  }, 60000);

  afterAll(async () => {
    await new Promise<void>((done) => server.close(() => done()));
    await cleanup();
    await closeHarness();
  });

  const runCheck = async (projectId: string, itemId: string) => {
    const job = await insertJob(tenant, projectId, editorId);
    const ctx = makeAiTestContext({
      job: { id: job.id, tenant_id: tenant, project_id: projectId, created_by: editorId, created_at: job.created_at },
    });
    return catalogCheckPricePurpose.run(ctx, { itemId });
  };

  it('a save links items from its live objects only (not deleted, not Demo)', () => {
    const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    expect(
      linkedCatalogItemIds([
        { data: { status: 'new', attributes: { catalogItemId: id(1) } } },
        { data: { status: 'existing', attributes: { catalogItemId: id(2) } } },
        { data: { status: 'demo', attributes: { catalogItemId: id(3) } } },
        { deleted: true, data: { status: 'new', attributes: { catalogItemId: id(4) } } },
        { data: { status: 'new', attributes: { catalogItemId: null } } },
        { data: { status: 'new', attributes: { catalogItemId: id(1) } } },
      ]).sort(),
    ).toEqual([id(1), id(2)]);
  });

  it('AC-EZD-1608-1: the snapshot changes only after the user accepts the change', async () => {
    const item = await insertItem(tenant, `${base}${PRODUCT_PAGE_PATH}`);
    // Decision 6: taken when a save first links the item, once per project and item.
    expect(await snapshotLinkedItems(db(editor), p1, [item])).toBe(1);
    expect(await snapshotLinkedItems(db(editor), p2, [item])).toBe(1);
    expect(await snapshotLinkedItems(db(editor), p1, [item])).toBe(0);
    expect(await snapshotOf(p1, item)).toEqual({ unit_cost: '200.00', sell_price: '270.00' });

    // Refresh: the read waits as pending; the item and both snapshots are unchanged.
    expect(await runCheck(p1, item)).toEqual({ itemId: item, outcome: 'changed' });
    expect(await checksOf(item)).toEqual([{ status: 'pending', read_unit_cost: '289.00', discontinued: false }]);
    expect(await itemOf(item)).toEqual({ unit_cost: '200.00', sell_price: '270.00', discontinued: false });
    expect(await snapshotOf(p1, item)).toEqual({ unit_cost: '200.00', sell_price: '270.00' });
    const listed = await loadPriceSnapshots(db(editor), p1, BOTH);
    expect(listed.snapshots).toEqual([
      { itemId: item, capturedAt: expect.any(String), unitCost: 200, sellPrice: 270 },
    ]);
    expect(listed.checks).toEqual([
      {
        id: expect.any(String),
        itemId: item,
        name: 'Pull-down faucet',
        priceChanged: true,
        discontinued: false,
        createdAt: expect.any(String),
        oldUnitCost: 200,
        newUnitCost: 289,
        oldSellPrice: 270,
        newSellPrice: 390.15,
      },
    ]);

    // Reject: nothing changes but the check's status.
    const rejected = await decidePriceCheck(db(editor), p1, listed.checks[0]!.id, false, BOTH);
    expect(rejected).toMatchObject({ itemId: item, priceChanged: false, discontinued: false });
    expect(await itemOf(item)).toEqual({ unit_cost: '200.00', sell_price: '270.00', discontinued: false });
    expect(await snapshotOf(p1, item)).toEqual({ unit_cost: '200.00', sell_price: '270.00' });
    // A decided check cannot be decided again.
    expect(await decidePriceCheck(db(editor), p1, listed.checks[0]!.id, true, BOTH)).toEqual({
      refused: 'price_check_not_found',
    });

    // Accept: the item's cost and sell, and this project's snapshot only.
    await runCheck(p1, item);
    const [pending] = (await loadPriceSnapshots(db(editor), p1, BOTH)).checks;
    const accepted = await decidePriceCheck(db(editor), p1, pending!.id, true, BOTH);
    expect(accepted).toMatchObject({
      tenantId: tenant,
      projectId: p1,
      itemId: item,
      priceChanged: true,
      discontinued: false,
      snapshot: { itemId: item, unitCost: 289, sellPrice: 390.15 },
    });
    expect(await itemOf(item)).toEqual({ unit_cost: '289.00', sell_price: '390.15', discontinued: false });
    expect(await snapshotOf(p1, item)).toEqual({ unit_cost: '289.00', sell_price: '390.15' });
    expect(await snapshotOf(p2, item)).toEqual({ unit_cost: '200.00', sell_price: '270.00' });
    expect((await loadPriceSnapshots(db(editor), p1, BOTH)).checks).toEqual([]);

    // The same price read again is no change: nothing waits.
    expect(await runCheck(p1, item)).toEqual({ itemId: item, outcome: 'unchanged' });
    expect((await checksOf(item)).filter((c) => c.status === 'pending')).toEqual([]);
  });

  it('Accept on an item with no snapshot in the project changes the item and adds no snapshot (Decision 6)', async () => {
    const item = await insertItem(tenant, `${base}${PRODUCT_PAGE_PATH}`);
    await runCheck(p1, item);
    const [pending] = (await loadPriceSnapshots(db(editor), p1, BOTH)).checks.filter((c) => c.itemId === item);
    const accepted = await decidePriceCheck(db(editor), p1, pending!.id, true, BOTH);
    expect(accepted).toMatchObject({ itemId: item, priceChanged: true });
    expect(await itemOf(item)).toEqual({ unit_cost: '289.00', sell_price: '390.15', discontinued: false });
    expect(await snapshotOf(p1, item)).toBeUndefined();
  });

  it('the migration backfill snapshots items linked by live objects in their own company only', async () => {
    const live = await insertItem(tenant, null, 'Live sink');
    const demo = await insertItem(tenant, null, 'Demo sink');
    const gone = await insertItem(tenant, null, 'Deleted sink');
    const foreign = await insertItem(tenantB, null, 'Other company sink');
    const kept = await insertItem(tenant, null, 'Already snapshotted');
    await harnessSql()`
      insert into public.project_price_snapshot (tenant_id, project_id, catalog_item_id, unit_cost, sell_price)
      values (${tenant}::uuid, ${p2}::uuid, ${kept}::uuid, 150, 202.5)`;
    const [floor] = await harnessSql()<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${p2}::uuid and type = 'floor' limit 1`;
    let seq = 900000;
    const addObject = async (itemId: string, status: string, deleted = false) => {
      seq += 1;
      await harnessSql()`insert into public.model_object
        (project_id, object_id, tenant_id, type, data, schema_version, updated_seq, deleted)
        values (${p2}::uuid, ${randomUUID()}::uuid, ${tenant}::uuid, 'fixture',
          ${harnessSql().json({
            geometry: { center: { x: 10, y: 50 }, axis: { x: 1, y: 0 } },
            status,
            level: floor!.object_id,
            attributes: { kind: 'sink', width: 33, depth: 22, catalogItemId: itemId.toUpperCase() },
          })},
          1, ${seq}, ${deleted})`;
    };
    await addObject(live, 'new');
    await addObject(live, 'existing');
    await addObject(demo, 'demo');
    await addObject(gone, 'new', true);
    await addObject(foreign, 'new');
    await addObject(kept, 'new');

    await harnessSql()`select private.snapshot_linked_prices()`;
    expect(await snapshotOf(p2, live)).toEqual({ unit_cost: '200.00', sell_price: '270.00' });
    expect(await snapshotOf(p2, demo)).toBeUndefined();
    expect(await snapshotOf(p2, gone)).toBeUndefined();
    expect(await snapshotOf(p2, foreign)).toBeUndefined();
    expect(await snapshotOf(p2, kept)).toEqual({ unit_cost: '150.00', sell_price: '202.50' });
    // A member cannot run it.
    const { error } = await db(editor).schema('private' as never).rpc('snapshot_linked_prices' as never);
    expect(error).not.toBeNull();
  });

  it('a newer check replaces an older pending one for the same project and item', async () => {
    const item = await insertItem(tenant, `${base}${PRODUCT_PAGE_PATH}`);
    await runCheck(p1, item);
    await runCheck(p1, item);
    expect(await checksOf(item)).toEqual([{ status: 'pending', read_unit_cost: '289.00', discontinued: false }]);
  });

  it('a page gone (410, 404) reads as discontinued; Accept marks the item, which stays listed', async () => {
    const gone = await insertItem(tenant, `${base}/gone`, 'Gone faucet');
    const missing = await insertItem(tenant, `${base}/missing`, 'Missing faucet');
    expect(await runCheck(p1, gone)).toEqual({ itemId: gone, outcome: 'changed' });
    expect(await runCheck(p1, missing)).toEqual({ itemId: missing, outcome: 'changed' });
    expect(await checksOf(gone)).toEqual([{ status: 'pending', read_unit_cost: null, discontinued: true }]);
    // Without either money switch only discontinued rows are listed, with no money keys.
    const plain = await loadPriceSnapshots(db(editor), p1, NO_MONEY);
    const row = plain.checks.find((c) => c.itemId === gone);
    expect(row).toEqual({
      id: expect.any(String),
      itemId: gone,
      name: 'Gone faucet',
      priceChanged: false,
      discontinued: true,
      createdAt: expect.any(String),
    });
    expect(plain.checks.every((c) => c.discontinued)).toBe(true);
    await decidePriceCheck(db(editor), p1, row!.id, true, NO_MONEY);
    expect(await itemOf(gone)).toEqual({ unit_cost: '200.00', sell_price: '270.00', discontinued: true });
    const drawer = await loadDrawerCatalog(db(editor), { withCost: false, withSell: false });
    expect(drawer.items.find((i) => i.id === gone)).toMatchObject({ discontinued: true });
    // Read again, a marked item is no change.
    expect(await runCheck(p1, gone)).toEqual({ itemId: gone, outcome: 'unchanged' });
  });

  it("a blocked page is couldn't check: a job error with no retry and no row", async () => {
    const item = await insertItem(tenant, `${base}/blocked`);
    const err = await runCheck(p1, item).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(JobError);
    expect((err as JobError).code).toBe('page_blocked');
    expect((err as JobError).retry).toBe(false);
    expect(await checksOf(item)).toEqual([]);
  });

  it('Refresh needs a source link; a price change the member may not see cannot be decided', async () => {
    const noLink = await insertItem(tenant, null);
    expect(await startPriceCheck(db(editor), p1, noLink, { kick: () => undefined })).toEqual({ refused: 'no_source_link' });
    const item = await insertItem(tenant, `${base}${PRODUCT_PAGE_PATH}`);
    const started = await startPriceCheck(db(editor), p1, item, { kick: () => undefined });
    expect(started).toEqual({ jobId: expect.any(String) });
    await runCheck(p1, item);
    const [check] = (await loadPriceSnapshots(db(editor), p1, BOTH)).checks.filter((c) => c.itemId === item);
    expect((await loadPriceSnapshots(db(editor), p1, NO_MONEY)).checks.map((c) => c.itemId)).not.toContain(item);
    expect(await decidePriceCheck(db(editor), p1, check!.id, true, NO_MONEY)).toEqual({ refused: 'price_check_not_found' });
    expect(await itemOf(item)).toMatchObject({ unit_cost: '200.00' });
    // With See company costs only: the cost change, no sell keys.
    const costs = (await loadPriceSnapshots(db(editor), p1, { seeCosts: true, seeSell: false })).checks.find(
      (c) => c.itemId === item,
    );
    expect(costs).toMatchObject({ oldUnitCost: 200, newUnitCost: 289 });
    expect(costs).not.toHaveProperty('newSellPrice');
  });

  it('is safe to run twice: one pending row, the same output', async () => {
    const item = await insertItem(tenant, `${base}${PRODUCT_PAGE_PATH}`);
    const job = await insertJob(tenant, p1, editorId);
    await expectSafeToRunTwice('ai_read', {
      payload: { purpose: 'catalog.check_price', input: { itemId: item } },
      job: { id: job.id, tenant_id: tenant, project_id: p1, created_by: editorId, created_at: job.created_at },
    });
    expect(await checksOf(item)).toEqual([{ status: 'pending', read_unit_cost: '289.00', discontinued: false }]);
  });

  it("another company cannot snapshot, list, check or decide this company's items", async () => {
    const item = await insertItem(tenant, `${base}${PRODUCT_PAGE_PATH}`);
    await snapshotLinkedItems(db(editor), p1, [item]);
    await runCheck(p1, item);
    const [check] = (await loadPriceSnapshots(db(editor), p1, BOTH)).checks.filter((c) => c.itemId === item);
    // The stranger sees none of the item (RLS), so nothing is written.
    await expect(snapshotLinkedItems(db(stranger), p2, [item])).resolves.toBe(0);
    expect(await snapshotOf(p2, item)).toBeUndefined();
    expect(await loadPriceSnapshots(db(stranger), p1, BOTH)).toEqual({ snapshots: [], checks: [] });
    expect(await startPriceCheck(db(stranger), p1, item, { kick: () => undefined })).toEqual({
      refused: 'catalog_item_not_found',
    });
    expect(await decidePriceCheck(db(stranger), p1, check!.id, true, BOTH)).toEqual({ refused: 'price_check_not_found' });
    const direct = await stranger.serverDb.rpc('decide_price_check', { p_check: check!.id, p_accept: true });
    expect(direct.error).toBeNull();
    expect(direct.data).toEqual([]);
    expect(await itemOf(item)).toMatchObject({ unit_cost: '200.00' });
    expect(await snapshotOf(p1, item)).toEqual({ unit_cost: '200.00', sell_price: '270.00' });
    // A job of another company naming the item finds nothing.
    const [other] = await createProjects(tenantB, 1);
    const job = await insertJob(tenantB, other!, editorId);
    const ctx = makeAiTestContext({
      job: { id: job.id, tenant_id: tenantB, project_id: other!, created_by: editorId, created_at: job.created_at },
    });
    const err = await catalogCheckPricePurpose.run(ctx, { itemId: item }).catch((e: unknown) => e);
    expect((err as JobError).code).toBe('catalog_item_not_found');
  });
});
