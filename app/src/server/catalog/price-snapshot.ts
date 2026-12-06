// EZD-1608 (S09 Controls "Refresh prices", "Price snapshot indicator"; States "Price refresh results pending review";
// Decisions 6 and 7; 03c project_price_snapshot "Refresh shows changes before applying"; AC-EZD-1608-1 "The snapshot
// changes only after the user accepts the change"; vault/build/assumptions/EZD-1608.md Settled rows; 13b R2): the
// server side of project price snapshots and the price check, under the member's session client throughout (RLS: the
// claim tenant and the project scope; 20261205191608_price_snapshot.sql).
//   - snapshotLinkedItems: the snapshot write of a save (Decision 6), once per project and item.
//   - loadPriceSnapshots: the project's snapshots and pending checks, money per the member's switches; with neither
//     switch, only discontinued checks (Settled "Who sees what in the change list").
//   - startPriceCheck / startProjectPriceChecks: one catalog.check_price job per item with a source link, on the project.
//   - decidePriceCheck: Accept or Reject one pending check (decide_price_check).
import type { SupabaseClient } from '@supabase/supabase-js';
import { placedCatalogItemIds } from '../../lib/catalog/placed-items';
import {
  CATALOG_CHECK_PRICE_PURPOSE,
  sellFrom,
  type PriceCheck,
  type PriceSnapshot,
  type PriceSnapshots,
} from '../../lib/catalog/price-check';
import type { Database } from '../db/database.types';
import { enqueueJob } from '../jobs/enqueue';
import type { MoneySwitches } from './catalog';

type Client = SupabaseClient<Database>;

// A bounded answer, as the catalog list (server/catalog/catalog.ts LIST_MAX).
const LIST_MAX = 2000;

const num = (v: number | string | null): number | null => (v === null ? null : Number(v));

/**
 * The catalog items a save links to the project: each saved (not deleted) object's attributes.catalogItemId, any status
 * but Demo (the drawer's "In this project" rule, placedCatalogItemIds).
 */
export function linkedCatalogItemIds(changes: readonly { deleted?: boolean; data?: unknown }[]): string[] {
  return [...placedCatalogItemIds(changes.filter((c) => c.deleted !== true).map((c) => c.data))];
}

/** Snapshots the items not yet snapshotted in the project; answers how many were new. */
export async function snapshotLinkedItems(client: Client, projectId: string, itemIds: readonly string[]): Promise<number> {
  if (itemIds.length === 0) return 0;
  const { data, error } = await client.rpc('snapshot_project_prices', { p_project: projectId, p_items: [...itemIds] });
  if (error) throw error;
  return data ?? 0;
}

type CheckRow = {
  id: string;
  catalog_item_id: string;
  read_unit_cost: number | string | null;
  discontinued: boolean;
  created_at: string;
  catalog_item: {
    name: string;
    unit_cost: number | string | null;
    sell_price: number | string | null;
    markup_pct: number | string | null;
  } | null;
};

export async function loadPriceSnapshots(
  client: Client,
  projectId: string,
  money: MoneySwitches,
): Promise<PriceSnapshots> {
  const [snaps, checks] = await Promise.all([
    client
      .from('project_price_snapshot')
      .select('catalog_item_id, unit_cost, sell_price, captured_at')
      .eq('project_id', projectId)
      .order('captured_at', { ascending: true })
      .limit(LIST_MAX),
    client
      .from('catalog_price_check')
      .select(
        'id, catalog_item_id, read_unit_cost, discontinued, created_at, catalog_item!inner(name, unit_cost, sell_price, markup_pct)',
      )
      .eq('project_id', projectId)
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .limit(LIST_MAX)
      .overrideTypes<CheckRow[], { merge: false }>(),
  ]);
  if (snaps.error) throw snaps.error;
  if (checks.error) throw checks.error;
  const snapshots: PriceSnapshot[] = snaps.data.map((s) => ({
    itemId: s.catalog_item_id,
    capturedAt: s.captured_at,
    ...(money.seeCosts ? { unitCost: num(s.unit_cost) } : {}),
    ...(money.seeSell ? { sellPrice: num(s.sell_price) } : {}),
  }));
  const seesPrice = money.seeCosts || money.seeSell;
  const out: PriceCheck[] = [];
  for (const c of checks.data) {
    const item = c.catalog_item;
    if (item === null) continue;
    const read = num(c.read_unit_cost);
    const priceChanged = read !== null;
    // Settled "Who sees what in the change list": a price change needs a money switch; else only discontinued rows.
    if (!c.discontinued && !seesPrice) continue;
    const showPrice = priceChanged && seesPrice;
    const markup = num(item.markup_pct);
    const oldSell = num(item.sell_price);
    out.push({
      id: c.id,
      itemId: c.catalog_item_id,
      name: item.name,
      priceChanged: showPrice,
      discontinued: c.discontinued,
      createdAt: c.created_at,
      ...(showPrice && money.seeCosts ? { oldUnitCost: num(item.unit_cost), newUnitCost: read } : {}),
      ...(showPrice && money.seeSell
        ? { oldSellPrice: oldSell, newSellPrice: markup === null ? oldSell : sellFrom(read, markup) }
        : {}),
    });
  }
  return { snapshots, checks: out };
}

export type StartedCheck = { jobId: string } | { refused: 'catalog_item_not_found' | 'no_source_link' };

type ItemSource = { id: string; source_url: string | null; project_id: string | null };

async function enqueueCheck(client: Client, projectId: string, itemId: string, kick?: () => void): Promise<string> {
  const { id } = await enqueueJob(
    client,
    { kind: 'ai_read', projectId, payload: { purpose: CATALOG_CHECK_PRICE_PURPOSE, input: { itemId } } },
    kick === undefined ? {} : { kick },
  );
  return id;
}

/** Refresh prices on the item detail: one check of a listed item with a source link. */
export async function startPriceCheck(
  client: Client,
  projectId: string,
  itemId: string,
  options: { kick?: () => void } = {},
): Promise<StartedCheck> {
  const { data, error } = await client
    .from('catalog_item')
    .select('id, source_url, project_id')
    .eq('id', itemId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw error;
  const item = data as ItemSource | null;
  // A project-only item of another project is not in this project's catalog.
  if (item === null || (item.project_id !== null && item.project_id !== projectId)) {
    return { refused: 'catalog_item_not_found' };
  }
  if (item.source_url === null) return { refused: 'no_source_link' };
  return { jobId: await enqueueCheck(client, projectId, item.id, options.kick) };
}

/**
 * Refresh all on the In this project collection (Settled "Refresh all"): one check per item in the project (snapshotted
 * or saved to this project only) that is listed and has a source link. Answers the started jobs by item.
 */
export async function startProjectPriceChecks(
  client: Client,
  projectId: string,
  options: { kick?: () => void } = {},
): Promise<{ itemId: string; jobId: string }[]> {
  const [snaps, own] = await Promise.all([
    client.from('project_price_snapshot').select('catalog_item_id').eq('project_id', projectId).limit(LIST_MAX),
    client
      .from('catalog_item')
      .select('id')
      .eq('project_id', projectId)
      .is('deleted_at', null)
      .not('source_url', 'is', null)
      .limit(LIST_MAX),
  ]);
  if (snaps.error) throw snaps.error;
  if (own.error) throw own.error;
  const snapped = snaps.data.map((s) => s.catalog_item_id);
  const linked =
    snapped.length === 0
      ? { data: [] as { id: string }[], error: null }
      : await client
          .from('catalog_item')
          .select('id')
          .in('id', snapped)
          .is('deleted_at', null)
          .not('source_url', 'is', null)
          .limit(LIST_MAX);
  if (linked.error) throw linked.error;
  const ids = [...new Set([...linked.data.map((r) => r.id), ...own.data.map((r) => r.id)])].sort();
  const started: { itemId: string; jobId: string }[] = [];
  for (const itemId of ids) started.push({ itemId, jobId: await enqueueCheck(client, projectId, itemId, options.kick) });
  return started;
}

export type DecidedCheck = {
  tenantId: string;
  projectId: string;
  itemId: string;
  priceChanged: boolean;
  discontinued: boolean;
  snapshot: PriceSnapshot | null;
};

export type DecideRefusal = { refused: 'price_check_not_found' | 'permission_denied' };

/**
 * Accept or Reject one pending check of the project. A price change the member may not see (neither money switch) is
 * refused, as it is not in their list. Answers the decided check with this project's snapshot after it.
 */
export async function decidePriceCheck(
  client: Client,
  projectId: string,
  checkId: string,
  accept: boolean,
  money: MoneySwitches,
): Promise<DecidedCheck | DecideRefusal> {
  const pending = await client
    .from('catalog_price_check')
    .select('id, read_unit_cost, discontinued')
    .eq('id', checkId)
    .eq('project_id', projectId)
    .eq('status', 'pending')
    .maybeSingle();
  if (pending.error) throw pending.error;
  if (pending.data === null) return { refused: 'price_check_not_found' };
  const hasPrice = pending.data.read_unit_cost !== null;
  if (hasPrice && !money.seeCosts && !money.seeSell) {
    return pending.data.discontinued ? { refused: 'permission_denied' } : { refused: 'price_check_not_found' };
  }
  const { data, error } = await client.rpc('decide_price_check', { p_check: checkId, p_accept: accept });
  if (error) throw error;
  const row = (data ?? [])[0];
  if (row === undefined) return { refused: 'price_check_not_found' };
  const snap = await client
    .from('project_price_snapshot')
    .select('catalog_item_id, unit_cost, sell_price, captured_at')
    .eq('project_id', projectId)
    .eq('catalog_item_id', row.catalog_item_id)
    .maybeSingle();
  if (snap.error) throw snap.error;
  return {
    tenantId: row.tenant_id,
    projectId: row.project_id,
    itemId: row.catalog_item_id,
    priceChanged: row.price_changed,
    discontinued: row.discontinued,
    snapshot:
      snap.data === null
        ? null
        : {
            itemId: snap.data.catalog_item_id,
            capturedAt: snap.data.captured_at,
            ...(money.seeCosts ? { unitCost: num(snap.data.unit_cost) } : {}),
            ...(money.seeSell ? { sellPrice: num(snap.data.sell_price) } : {}),
          },
  };
}
