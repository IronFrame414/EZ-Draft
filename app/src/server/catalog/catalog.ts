// EZD-401 (03c catalog_item; S09 Data shown): server-only read of the company catalog for the picker. Reads go
// through the caller's session client (RLS: the claim tenant; an item saved to one project only when the project
// is in the member's scope). Money columns (unit_cost, sell_price, markup_pct) are never selected here: the picker shows no
// prices (S09 prices are phase 16, behind See company costs and See sell prices).
// EZD-406 (S04 Controls "Catalog > Cost | Display "$… · internal" | Hidden without See company costs"): with
// `withCost` (the route sets it only for a member with See company costs) unit_cost is also read and returned as
// `unitCost`; otherwise the key is absent.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isCatalogCategory,
  type CatalogCategory,
  type CatalogItem,
  type DrawerCatalog,
  type DrawerItem,
} from '../../lib/catalog/catalog';
import { catalogSpecOf, type CatalogSpec } from '../../lib/catalog/catalog-specs';
import { effectiveDefaults } from '../../lib/defaults/values';
import type { Database, Json } from '../db/database.types';

export const CATALOG_COLUMNS =
  'id, category, subcategory, line, name, brand, model, width, depth, height, finish';
// A company catalog is bounded (S09 status bar "426 products"); the cap keeps one response bounded, as the
// library list (EZD-131).
export const CATALOG_LIST_MAX = 2000;
const CATALOG_COST_COLUMNS =
  'id, category, subcategory, line, name, brand, model, width, depth, height, finish, unit_cost';

type Row = {
  id: string;
  category: string;
  subcategory: string | null;
  line: string | null;
  name: string;
  brand: string | null;
  model: string | null;
  width: number | null;
  depth: number | null;
  height: number | null;
  finish: string | null;
  unit_cost?: number | string | null;
};

const num = (v: number | string | null): number | null => (v === null ? null : Number(v));

export function toCatalogItem(row: Row): CatalogItem | null {
  if (!isCatalogCategory(row.category)) return null;
  return {
    id: row.id,
    category: row.category,
    subcategory: row.subcategory,
    line: row.line,
    name: row.name,
    brand: row.brand,
    model: row.model,
    width: num(row.width),
    depth: num(row.depth),
    height: num(row.height),
    finish: row.finish,
    ...(row.unit_cost === undefined ? {} : { unitCost: num(row.unit_cost) }),
  };
}

// EZD-1606 (S09 Decision 5; AC-EZD-1606-1 "An item saved with the box off appears only in this project"): the list
// holds the company library (project_id null) and, with `projectId`, that project's own items; never another project's
// (a member who sees every project would otherwise get them all).
export async function listCatalogItems(
  client: SupabaseClient<Database>,
  options: { withCost?: boolean; projectId?: string | null } = {},
): Promise<CatalogItem[]> {
  const from = client.from('catalog_item');
  const picked = options.withCost === true ? from.select(CATALOG_COST_COLUMNS) : from.select(CATALOG_COLUMNS);
  const own = options.projectId ?? null;
  const { data, error } = await (own === null
    ? picked.is('project_id', null)
    : picked.or(`project_id.is.null,project_id.eq.${own}`))
    .order('category', { ascending: true })
    .order('line', { ascending: true })
    .order('model', { ascending: true })
    .order('id', { ascending: true })
    .limit(CATALOG_LIST_MAX);
  if (error) throw error;
  return data.map(toCatalogItem).filter((i): i is CatalogItem => i !== null);
}

// EZD-1601 (S09 Data shown, Permissions; assumptions EZD-1601 rows "Where money reaches the drawer", "Header
// line", "Recently added"): the catalog drawer's read. Three independent reads start together (CLAUDE.md rule
// 11): the items, the company row (name and Defaults), and the count of active members holding View projects.
// unit_cost is read only `withCost` (See company costs) and sell_price only `withSell` (See sell prices); the
// keys are absent otherwise.
const DRAWER_COLUMNS = `${CATALOG_COLUMNS}, sku, lead_time_days, created_at, is_standard_spec, thumb_path, project_id`;

type DrawerRow = Row & {
  sku: string | null;
  lead_time_days: number | null;
  created_at: string;
  is_standard_spec: boolean;
  thumb_path: string | null;
  project_id: string | null;
  sell_price?: number | string | null;
};

export function toDrawerItem(row: DrawerRow): DrawerItem | null {
  const base = toCatalogItem(row);
  if (base === null) return null;
  return {
    ...base,
    sku: row.sku,
    leadTimeDays: row.lead_time_days,
    createdAt: row.created_at,
    isStandardSpec: row.is_standard_spec,
    thumbPath: row.thumb_path,
    projectId: row.project_id,
    ...(row.sell_price === undefined ? {} : { sellPrice: num(row.sell_price) }),
  };
}

const RECENT_KEY = 'recently_added_window';

export async function loadDrawerCatalog(
  client: SupabaseClient<Database>,
  options: { withCost: boolean; withSell: boolean },
): Promise<DrawerCatalog> {
  const columns = [
    DRAWER_COLUMNS,
    ...(options.withCost ? ['unit_cost'] : []),
    ...(options.withSell ? ['sell_price'] : []),
  ].join(', ');
  const [items, tenant, members] = await Promise.all([
    client
      .from('catalog_item')
      .select(columns)
      .order('category', { ascending: true })
      .order('line', { ascending: true })
      .order('model', { ascending: true })
      .order('id', { ascending: true })
      .limit(CATALOG_LIST_MAX)
      .overrideTypes<DrawerRow[], { merge: false }>(),
    client.from('tenant').select('name, defaults').maybeSingle(),
    client
      .from('user_permission')
      .select('membership_id, membership!inner(status)', { count: 'exact', head: true })
      .eq('permission_key', 'view_projects')
      .eq('granted', true)
      .eq('membership.status', 'active'),
  ]);
  if (items.error) throw items.error;
  if (tenant.error) throw tenant.error;
  if (members.error) throw members.error;
  const stored = effectiveDefaults(
    typeof tenant.data?.defaults === 'object' && tenant.data.defaults !== null && !Array.isArray(tenant.data.defaults)
      ? tenant.data.defaults
      : {},
  )[RECENT_KEY];
  return {
    items: items.data.map(toDrawerItem).filter((i): i is DrawerItem => i !== null),
    library: { name: tenant.data?.name ?? '', sharedWith: members.count ?? 0 },
    recentlyAddedWindow: typeof stored === 'number' ? stored : RECENTLY_ADDED_DEFAULT_DAYS,
  };
}

// The registry default (S09 Decision 11 "Last 30 days").
export const RECENTLY_ADDED_DEFAULT_DAYS = 30;

// EZD-1602 (vault/build/assumptions/EZD-1602.md Settled "Pointers owed to EZD-1602"): the install specs the plan reads
// (cutout W × D, volts, amps), by item id, for the items that hold any of them. Session client (RLS); no money.
export async function loadCatalogSpecs(
  client: SupabaseClient<Database>,
): Promise<Record<string, CatalogSpec>> {
  const { data, error } = await client
    .from('catalog_item')
    .select('id, install_specs')
    .limit(CATALOG_LIST_MAX);
  if (error) throw error;
  const out: Record<string, CatalogSpec> = {};
  for (const row of data ?? []) {
    const s = catalogSpecOf(row.install_specs);
    if (s !== null) out[row.id] = s;
  }
  return out;
}

// EZD-1606 (S09 Controls "Checkbox: Save to company library | When on, item saves to the tenant catalog. Default on. |
// When off, item is saved to this project only", "Add to catalog | Saves the item; card closes; item appears in grid";
// S09 Decisions 4 and 5; Q-0192; vault/build/assumptions/EZD-1606.md Settled "Writes and the AC"; assumptions EZD-1605
// "Money rows for a member without the money switches", "Sell for a member with See sell prices but not See company
// costs"): the save of an Add product card. Session client (RLS: the claim tenant; a project-only item needs the
// project in scope; the read row is the caller's own). The read gives the found image and the page price; the caller's
// money switches decide which money is written:
//   - unit_cost: the card's Price with See company costs; otherwise nothing (a read price the member cannot see is not
//     saved);
//   - markup_pct: the card's Markup with See sell prices; otherwise nothing;
//   - sell_price (only with See sell prices): cost × (1 + markup / 100), rounded half up to the cent, from the card's
//     Price with See company costs, else from the read's page price.
// The read row goes once the item is in (the card saved). Returns the item as the drawer reads it, or null when the read
// is not the caller's (gone, or another member's). The company is the read's (RLS: the claim tenant).
export type NewItemInput = {
  projectId: string;
  library: boolean;
  readId: string;
  name: string;
  category: CatalogCategory;
  subcategory: string | null;
  brand: string | null;
  model: string | null;
  sku: string | null;
  finish: string | null;
  width: number | null;
  depth: number | null;
  height: number | null;
  unitCost?: number | null;
  markupPct?: number | null;
  leadTimeText: string | null;
  leadTimeDays: number | null;
  supplier: string | null;
  allowanceCategory: string | null;
  sourceUrl: string | null;
  installSpecs: Record<string, unknown>;
  aiConfidence: Record<string, unknown>;
};

/** S09 Decision 4: sell = cost × (1 + markup / 100), in dollars, rounded half up to the cent. */
export function sellFrom(cost: number, markupPct: number): number {
  const cents = Math.round(cost * 100);
  return Math.floor((cents * (100 + markupPct)) / 100 + 0.5 + 1e-9) / 100;
}

export async function createCatalogItem(
  client: SupabaseClient<Database>,
  input: NewItemInput,
  money: { seeCosts: boolean; seeSell: boolean },
): Promise<{ item: DrawerItem; tenantId: string } | null> {
  const read = await client
    .from('catalog_read')
    .select('id, tenant_id, project_id, thumb_path, texture_path, page_cost')
    .eq('id', input.readId)
    .maybeSingle();
  if (read.error) throw read.error;
  if (read.data === null || read.data.project_id !== input.projectId) return null;
  const pageCost = read.data.page_cost === null ? null : Number(read.data.page_cost);
  const cost = money.seeCosts ? (input.unitCost ?? null) : null;
  const markup = money.seeSell ? (input.markupPct ?? null) : null;
  const sellBase = money.seeCosts ? cost : pageCost;
  const sell = money.seeSell && sellBase !== null && markup !== null ? sellFrom(sellBase, markup) : null;
  const confidence = { ...input.aiConfidence };
  // The price row's reason is free text from the page and can state the price (EZD-1603): kept only with costs.
  if (!money.seeCosts) delete confidence.price;
  const columns = [
    DRAWER_COLUMNS,
    ...(money.seeCosts ? ['unit_cost'] : []),
    ...(money.seeSell ? ['sell_price'] : []),
  ].join(', ');
  const inserted = await client
    .from('catalog_item')
    .insert({
      tenant_id: read.data.tenant_id,
      project_id: input.library ? null : input.projectId,
      category: input.category,
      subcategory: input.subcategory,
      name: input.name,
      brand: input.brand,
      model: input.model,
      sku: input.sku,
      finish: input.finish,
      width: input.width,
      depth: input.depth,
      height: input.height,
      unit_cost: cost,
      markup_pct: markup,
      sell_price: sell,
      supplier: input.supplier,
      lead_time_text: input.leadTimeText,
      lead_time_days: input.leadTimeDays,
      install_specs: input.installSpecs as { [key: string]: Json },
      source_url: input.sourceUrl,
      ai_confidence: confidence as { [key: string]: Json },
      allowance_category: input.allowanceCategory,
      thumb_path: read.data.thumb_path,
      texture_path: read.data.texture_path,
    })
    .select(columns)
    .single()
    .overrideTypes<DrawerRow, { merge: false }>();
  if (inserted.error) throw inserted.error;
  const gone = await client.from('catalog_read').delete().eq('id', input.readId);
  if (gone.error) throw gone.error;
  const item = toDrawerItem(inserted.data);
  return item === null ? null : { item, tenantId: read.data.tenant_id };
}
