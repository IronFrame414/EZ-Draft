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
  type CatalogItem,
  type DrawerCatalog,
  type DrawerItem,
} from '../../lib/catalog/catalog';
import { catalogSpecOf, type CatalogSpec } from '../../lib/catalog/catalog-specs';
import { effectiveDefaults } from '../../lib/defaults/values';
import type { Database } from '../db/database.types';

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

export async function listCatalogItems(
  client: SupabaseClient<Database>,
  options: { withCost?: boolean } = {},
): Promise<CatalogItem[]> {
  const from = client.from('catalog_item');
  const { data, error } = await (options.withCost === true
    ? from.select(CATALOG_COST_COLUMNS)
    : from.select(CATALOG_COLUMNS))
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
