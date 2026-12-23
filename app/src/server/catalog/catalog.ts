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
  isCustomCategoryKey,
  type CatalogItem,
  type CustomCategory,
  type ItemCategory,
  type DrawerCatalog,
  type DrawerItem,
  type ItemConfidence,
  type ItemDetail,
  type ItemEdit,
} from '../../lib/catalog/catalog';
import { catalogSpecOf, type CatalogSpec } from '../../lib/catalog/catalog-specs';
import { sellFrom } from '../../lib/catalog/price-check';
import { effectiveDefaults } from '../../lib/defaults/values';
import { viewDataOf, VIEW_DATA_COLUMNS, type ViewDataRow } from '../../lib/catalog/view-data';
import type { Database, Json } from '../db/database.types';
import { VIEW_DATA_SELECT, viewDataColumns, type ViewDataEdit } from './view-data';
import { utilityDataOf, UTILITY_DATA_COLUMNS, type UtilityDataRow } from '../../lib/catalog/utility-data';
import { UTILITY_DATA_SELECT, utilityDataColumns, type UtilityDataEdit } from './utility-data';
import { createsDataOf, CREATES_DATA_COLUMNS, type CreatesDataRow } from '../../lib/catalog/creates-takeoff';
import { CREATES_DATA_SELECT, createsDataColumns, type CreatesDataEdit } from './creates-takeoff';

export const CATALOG_COLUMNS =
  'id, category, subcategory, line, name, brand, model, width, depth, height, finish';
// A company catalog is bounded (S09 status bar "426 products"); the cap keeps one response bounded, as the
// library list (EZD-131).
export const CATALOG_LIST_MAX = 2000;
const CATALOG_COST_COLUMNS =
  'id, category, subcategory, line, name, brand, model, width, depth, height, finish, unit_cost';
// EZD-1607: the plain list also reads deleted_at, to mark the hidden items (`deleted: true`).
const LIST_COLUMNS = `${CATALOG_COLUMNS}, deleted_at` as const;
const LIST_COST_COLUMNS = `${CATALOG_COST_COLUMNS}, deleted_at` as const;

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
  deleted_at?: string | null;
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
    ...(row.deleted_at == null ? {} : { deleted: true as const }),
  };
}

// EZD-1606 (S09 Decision 5; AC-EZD-1606-1 "An item saved with the box off appears only in this project"): the list
// holds the company library (project_id null) and, with `projectId`, that project's own items; never another project's
// (a member who sees every project would otherwise get them all).
// EZD-1607 (Settled "Deleting an item that is placed or snapshotted": "Deleted items are not listed, searched or placed;
// their placed objects and price snapshots keep working"): this list is also how the app names and prices the items
// already in use (on-screen sheets, Top schedule, the inspectors), so a deleted item stays in it, marked
// `deleted: true`; the pickers leave marked items out (lib/catalog `liveItems`). The drawer read never holds them.
export async function listCatalogItems(
  client: SupabaseClient<Database>,
  options: { withCost?: boolean; projectId?: string | null } = {},
): Promise<CatalogItem[]> {
  const from = client.from('catalog_item');
  const picked = options.withCost === true ? from.select(LIST_COST_COLUMNS) : from.select(LIST_COLUMNS);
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
// EZD-1608: discontinued_at, for the card's "Discontinued" tag.
const DRAWER_COLUMNS = `${CATALOG_COLUMNS}, sku, lead_time_days, created_at, is_standard_spec, thumb_path, project_id, discontinued_at`;

type DrawerRow = Row & {
  sku: string | null;
  lead_time_days: number | null;
  created_at: string;
  is_standard_spec: boolean;
  thumb_path: string | null;
  project_id: string | null;
  sell_price?: number | string | null;
  discontinued_at?: string | null;
  supplier?: string | null;
  // EZD-3034: read by the drawer only.
  creates?: unknown;
  electrical?: unknown;
};

// EZD-1609: the drawer and the item detail also hold the items of the company's custom categories (`custom_...`
// keys; the item write trigger allows only the company's own). The plain list above keeps to the standard groups.
export function toDrawerItem(row: DrawerRow): DrawerItem | null {
  const custom = isCustomCategoryKey(row.category) ? row.category : null;
  const base = toCatalogItem(custom === null ? row : { ...row, category: 'cabinets' });
  if (base === null) return null;
  return {
    ...base,
    category: custom ?? base.category,
    sku: row.sku,
    leadTimeDays: row.lead_time_days,
    createdAt: row.created_at,
    isStandardSpec: row.is_standard_spec,
    thumbPath: row.thumb_path,
    projectId: row.project_id,
    ...(row.sell_price === undefined ? {} : { sellPrice: num(row.sell_price) }),
    ...(row.discontinued_at == null ? {} : { discontinued: true as const }),
    ...drawerCreated(row),
  };
}

// EZD-3034 (AC-EZD-3034-1): the drawer sends an item's creates list and electrical data, when set, so a card dropped
// on the plan makes the items the appliance creates; the other data stays on the detail.
function drawerCreated(row: DrawerRow): Pick<DrawerItem, 'creates' | 'electrical'> {
  const creates = row.creates === undefined ? null : createsDataOf(row).creates;
  const electrical = row.electrical === undefined ? null : utilityDataOf(row).electrical;
  return {
    ...(creates === null || creates.length === 0 ? {} : { creates }),
    ...(electrical === null ? {} : { electrical }),
  };
}

const RECENT_KEY = 'recently_added_window';
// Signed image and file links live 900 s (architecture Storage, Lifetimes).
const THUMB_LINK_SECONDS = 900;

export async function loadDrawerCatalog(
  client: SupabaseClient<Database>,
  options: { withCost: boolean; withSell: boolean },
): Promise<DrawerCatalog> {
  // EZD-1609 (Settled "An item with no lead time uses its supplier's default lead time, which also feeds 'Lead time
  // under 2 wk'"): the item's supplier name, matched to the company's suppliers ignoring case.
  const columns = [
    DRAWER_COLUMNS,
    'supplier',
    // EZD-3034: what a dropped appliance creates.
    'creates',
    'electrical',
    ...(options.withCost ? ['unit_cost'] : []),
    ...(options.withSell ? ['sell_price'] : []),
  ].join(', ');
  const [items, tenant, members, suppliers, categories] = await Promise.all([
    client
      .from('catalog_item')
      .select(columns)
      // EZD-1607 (Settled "Deleted items are not listed, searched or placed").
      .is('deleted_at', null)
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
    client.from('supplier').select('name, default_lead_time_days').not('default_lead_time_days', 'is', null),
    // EZD-1609: the company's custom categories, for the drawer's category list.
    client.from('catalog_category').select('key, name').eq('is_custom', true),
  ]);
  if (items.error) throw items.error;
  if (suppliers.error) throw suppliers.error;
  if (categories.error) throw categories.error;
  const supplierLead = new Map(
    (suppliers.data ?? []).map((x) => [x.name.toLowerCase(), x.default_lead_time_days] as const),
  );
  if (tenant.error) throw tenant.error;
  if (members.error) throw members.error;
  const stored = effectiveDefaults(
    typeof tenant.data?.defaults === 'object' && tenant.data.defaults !== null && !Array.isArray(tenant.data.defaults)
      ? tenant.data.defaults
      : {},
  )[RECENT_KEY];
  const list = items.data
    .map((row) =>
      row.lead_time_days === null && row.supplier
        ? { ...row, lead_time_days: supplierLead.get(row.supplier.trim().toLowerCase()) ?? null }
        : row,
    )
    .map(toDrawerItem)
    .filter((i): i is DrawerItem => i !== null);
  return {
    items: await withThumbLinks(client, list),
    library: { name: tenant.data?.name ?? '', sharedWith: members.count ?? 0 },
    recentlyAddedWindow: typeof stored === 'number' ? stored : RECENTLY_ADDED_DEFAULT_DAYS,
    customCategories: customCategoriesOf(categories.data ?? []),
  };
}

// EZD-2117 (assumptions EZD-1601 Settled "Card content": the card shows thumb_path, with none the group's line drawing):
// one request signs every card's thumbnail, after the items are read (it needs their paths). A failed signing leaves
// the line drawings.
async function withThumbLinks(client: SupabaseClient<Database>, items: DrawerItem[]): Promise<DrawerItem[]> {
  const paths = [...new Set(items.flatMap((i) => (i.thumbPath === null ? [] : [i.thumbPath])))];
  if (paths.length === 0) return items;
  let links = new Map<string, string>();
  try {
    const { data, error } = await client.storage.from('media').createSignedUrls(paths, THUMB_LINK_SECONDS);
    if (error || !data) return items;
    links = new Map(
      data.flatMap((d) => (d.error === null && d.path !== null && d.signedUrl ? [[d.path, d.signedUrl] as const] : [])),
    );
  } catch {
    return items;
  }
  return items.map((i) => {
    const url = i.thumbPath === null ? undefined : links.get(i.thumbPath);
    return url === undefined ? i : { ...i, thumbUrl: url };
  });
}

/** The custom rows of catalog_category as the drawer and the pick lists show them: by name. */
export function customCategoriesOf(rows: readonly { key: string; name: string | null }[]): CustomCategory[] {
  return rows
    .flatMap((c) => (isCustomCategoryKey(c.key) && c.name !== null ? [{ key: c.key, name: c.name }] : []))
    .sort((a, b) => a.name.localeCompare(b.name));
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
// EZD-1609 (vault/build/assumptions/EZD-1609.md: Add product on the company catalog page, Settings > Catalog > Open
// catalog): an item typed by hand has no read (`readId` null) and no project (`projectId` null); it is a company
// library item with no found image and no page price, so its sell comes only from a cost the member typed.
export type NewItemInput = {
  projectId: string | null;
  library: boolean;
  readId: string | null;
  name: string;
  category: ItemCategory;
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
} & ViewDataEdit &
  UtilityDataEdit &
  CreatesDataEdit;

// S09 Decision 4 (EZD-1608 moved it to lib/catalog/price-check.ts, shared with the price check list).
export { sellFrom };

/** EZD-1617: the company's default markup for a category (S15e Pricing); null for none. RLS: the claim tenant. */
async function categoryMarkup(client: SupabaseClient<Database>, category: string): Promise<number | null> {
  const { data, error } = await client
    .from('catalog_category')
    .select('markup_pct')
    .eq('key', category)
    .maybeSingle();
  if (error) throw error;
  return data?.markup_pct === null || data?.markup_pct === undefined ? null : Number(data.markup_pct);
}

export async function createCatalogItem(
  client: SupabaseClient<Database>,
  input: NewItemInput,
  money: { seeCosts: boolean; seeSell: boolean },
): Promise<{ item: DrawerItem; tenantId: string } | null> {
  let source: { tenant_id: string; thumb_path: string | null; texture_path: string | null; page_cost: number | string | null };
  if (input.readId === null) {
    // Typed by hand: the company is the caller's own (RLS shows a member one tenant row).
    const tenant = await client.from('tenant').select('id').maybeSingle();
    if (tenant.error) throw tenant.error;
    if (tenant.data === null || input.projectId !== null) return null;
    source = { tenant_id: tenant.data.id, thumb_path: null, texture_path: null, page_cost: null };
  } else {
    const read = await client
      .from('catalog_read')
      .select('id, tenant_id, project_id, thumb_path, texture_path, page_cost')
      .eq('id', input.readId)
      .maybeSingle();
    if (read.error) throw read.error;
    if (read.data === null || input.projectId === null || read.data.project_id !== input.projectId) return null;
    source = read.data;
  }
  const pageCost = source.page_cost === null ? null : Number(source.page_cost);
  const cost = money.seeCosts ? (input.unitCost ?? null) : null;
  const markup = money.seeSell ? (input.markupPct ?? null) : null;
  const sellBase = money.seeCosts ? cost : pageCost;
  // EZD-1617 (S09 Decision 4; assumptions EZD-1617 Settled "New items with no markup take the category's"): with no
  // markup of its own the item's sell comes from its category's default markup; its markup_pct stays null.
  const sellMarkup =
    markup ?? (money.seeSell && sellBase !== null ? await categoryMarkup(client, input.category) : null);
  const sell = money.seeSell && sellBase !== null && sellMarkup !== null ? sellFrom(sellBase, sellMarkup) : null;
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
      tenant_id: source.tenant_id,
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
      thumb_path: source.thumb_path,
      texture_path: source.texture_path,
      // EZD-3027: the view data the card sent (none: the columns stay null).
      ...viewDataColumns(input),
      // EZD-3028: the electrical and plumbing data the card sent (none: the columns stay null).
      ...utilityDataColumns(input),
      // EZD-3029: the created items and takeoff items the card sent (none: the columns stay null).
      ...createsDataColumns(input),
    })
    .select(columns)
    .single()
    .overrideTypes<DrawerRow, { merge: false }>();
  if (inserted.error) throw inserted.error;
  if (input.readId !== null) {
    const gone = await client.from('catalog_read').delete().eq('id', input.readId);
    if (gone.error) throw gone.error;
  }
  const item = toDrawerItem(inserted.data);
  return item === null ? null : { item, tenantId: source.tenant_id };
}

// EZD-1607 (S09 Decisions 4, 8 and 11; Permissions "Cost: See company costs. Sell price, markup and allowance amounts: See
// sell prices", "Add product, edit fields ...: Edit catalog"; vault/build/assumptions/EZD-1607.md Settled "Item detail
// layout and edits", "Deleting an item that is placed or snapshotted", "Standard spec star"): the item detail's read, save
// and Delete. Session client throughout (RLS: the claim tenant; a project-only item needs the project in scope). A
// deleted item (deleted_at set) is not shown, saved or deleted again: each answers null, as a missing one.
export type MoneySwitches = { seeCosts: boolean; seeSell: boolean };

// EZD-2117: spec_sheet_path, for the item detail's Open link.
// EZD-3027: the view data (shape, plan symbols per sheet role, elevation symbol, mounting height, discipline, layer).
// EZD-3028: the electrical and plumbing data.
// EZD-3029: the created items and takeoff items.
const DETAIL_COLUMNS =
  `${DRAWER_COLUMNS}, supplier, lead_time_text, allowance_category, source_url, install_specs, ai_confidence, texture_path, spec_sheet_path, ${VIEW_DATA_SELECT}, ${UTILITY_DATA_SELECT}, ${CREATES_DATA_SELECT}`;
// The whole row the save compares against (money included; never answered as read here).
const SAVE_COLUMNS = `${DETAIL_COLUMNS}, unit_cost, markup_pct, sell_price`;

type DetailRow = DrawerRow & {
  supplier: string | null;
  lead_time_text: string | null;
  allowance_category: string | null;
  source_url: string | null;
  install_specs: Json;
  ai_confidence: Json;
  // EZD-1001c: the 3D texture's storage path.
  texture_path?: string | null;
  // EZD-2117: the stored spec sheet.
  spec_sheet_path?: string | null;
  markup_pct?: number | string | null;
} & ViewDataRow &
  UtilityDataRow &
  CreatesDataRow;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function confidenceOf(v: Json, seeCosts: boolean): Record<string, ItemConfidence> {
  const out: Record<string, ItemConfidence> = {};
  if (!isObject(v)) return out;
  for (const [row, c] of Object.entries(v)) {
    // The Price row's reason is page text that can state the price: only with See company costs.
    if (row === 'price' && !seeCosts) continue;
    if (!isObject(c)) continue;
    const level = c.level;
    if (level !== 'high' && level !== 'check' && level !== 'guess') continue;
    out[row] = { level, reason: typeof c.reason === 'string' ? c.reason : null };
  }
  return out;
}

async function toItemDetail(
  client: SupabaseClient<Database>,
  row: DetailRow,
  money: MoneySwitches,
): Promise<ItemDetail | null> {
  const { unit_cost, sell_price, markup_pct, ...rest } = row;
  const base = toDrawerItem({
    ...rest,
    ...(money.seeCosts ? { unit_cost: unit_cost ?? null } : {}),
    ...(money.seeSell ? { sell_price: sell_price ?? null } : {}),
  });
  if (base === null) return null;
  // EZD-1001c: the thumbnail and the 3D texture are signed together (independent reads; rule 11).
  const sign = async (path: string | null | undefined): Promise<string | null> => {
    if (path == null) return null;
    const signed = await client.storage.from('media').createSignedUrl(path, THUMB_LINK_SECONDS);
    return signed.error ? null : signed.data.signedUrl;
  };
  const [thumbUrl, textureUrl, specSheetUrl] = await Promise.all([
    sign(row.thumb_path),
    sign(row.texture_path),
    sign(row.spec_sheet_path),
  ]);
  return {
    ...base,
    supplier: row.supplier,
    leadTimeText: row.lead_time_text,
    allowanceCategory: row.allowance_category,
    sourceUrl: row.source_url,
    installSpecs: isObject(row.install_specs) ? row.install_specs : {},
    aiConfidence: confidenceOf(row.ai_confidence, money.seeCosts),
    ...(money.seeSell ? { markupPct: markup_pct === undefined ? null : num(markup_pct) } : {}),
    thumbUrl,
    textureUrl,
    specSheetUrl,
    ...viewDataOf(row),
    ...utilityDataOf(row),
    ...createsDataOf(row),
  };
}

function detailColumns(money: MoneySwitches): string {
  return [
    DETAIL_COLUMNS,
    ...(money.seeCosts ? ['unit_cost'] : []),
    ...(money.seeSell ? ['sell_price', 'markup_pct'] : []),
  ].join(', ');
}

/** The item detail of a listed (not deleted) item, or null. */
export async function loadItemDetail(
  client: SupabaseClient<Database>,
  id: string,
  money: MoneySwitches,
): Promise<ItemDetail | null> {
  const { data, error } = await client
    .from('catalog_item')
    .select(detailColumns(money))
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()
    .overrideTypes<DetailRow, { merge: false }>();
  if (error) throw error;
  return data === null ? null : toItemDetail(client, data, money);
}

// Edit field → column. Money keys are dropped before this for a member without the switch.
const EDIT_COLUMNS = {
  name: 'name',
  category: 'category',
  subcategory: 'subcategory',
  brand: 'brand',
  model: 'model',
  sku: 'sku',
  finish: 'finish',
  width: 'width',
  depth: 'depth',
  height: 'height',
  unitCost: 'unit_cost',
  markupPct: 'markup_pct',
  leadTimeText: 'lead_time_text',
  leadTimeDays: 'lead_time_days',
  supplier: 'supplier',
  allowanceCategory: 'allowance_category',
  sourceUrl: 'source_url',
  installSpecs: 'install_specs',
  isStandardSpec: 'is_standard_spec',
  // EZD-3027.
  ...VIEW_DATA_COLUMNS,
  // EZD-3028.
  ...UTILITY_DATA_COLUMNS,
  // EZD-3029.
  ...CREATES_DATA_COLUMNS,
} as const satisfies Record<keyof ItemEdit, string>;

// Values compared as saved: numerics arrive as strings or numbers, specs as objects with any key order, lists (EZD-3029)
// entry by entry in order.
function same(a: unknown, b: unknown): boolean {
  if (a === null || a === undefined || b === null || b === undefined) return (a ?? null) === (b ?? null);
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
  }
  if (isObject(a) && isObject(b)) {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && same(a[k], b[k]));
  }
  return a === b;
}

export type SavedItem = { item: ItemDetail; tenantId: string; projectId: string | null; fields: string[] };

/**
 * A save of the item detail or a tap on its star. Money: unit_cost only with See company costs, markup_pct only with
 * See sell prices; money the member cannot see is never changed. When the cost or the markup changes, sell is
 * cost × (1 + markup / 100) (Decision 4); with no markup of its own the category's default markup is used (EZD-1617), and
 * with neither sell is cleared; with no cost on record sell stays as it was. `fields` names the changed fields (the event's payload); nothing changed writes nothing.
 */
export async function updateCatalogItem(
  client: SupabaseClient<Database>,
  id: string,
  edit: ItemEdit,
  money: MoneySwitches,
): Promise<SavedItem | null> {
  const before = await client
    .from('catalog_item')
    .select(`${SAVE_COLUMNS}, tenant_id`)
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()
    .overrideTypes<DetailRow & { unit_cost: number | string | null; markup_pct: number | string | null; tenant_id: string }, { merge: false }>();
  if (before.error) throw before.error;
  if (before.data === null) return null;
  const old = before.data as unknown as Record<string, unknown>;
  const allowed: ItemEdit = { ...edit };
  if (!money.seeCosts) delete allowed.unitCost;
  if (!money.seeSell) delete allowed.markupPct;
  const update: Record<string, unknown> = {};
  const fields: string[] = [];
  for (const [key, value] of Object.entries(allowed) as [keyof ItemEdit, unknown][]) {
    if (value === undefined) continue;
    const column = EDIT_COLUMNS[key];
    if (same(old[column], value)) continue;
    update[column] = value;
    fields.push(key);
  }
  if ('unit_cost' in update || 'markup_pct' in update) {
    const costValue = 'unit_cost' in update ? update.unit_cost : old.unit_cost;
    const markupValue = 'markup_pct' in update ? update.markup_pct : old.markup_pct;
    const cost = costValue === null || costValue === undefined ? null : Number(costValue);
    const own = markupValue === null || markupValue === undefined ? null : Number(markupValue);
    const categoryKey = (update.category ?? old.category) as string;
    const markup = own ?? (cost === null ? null : await categoryMarkup(client, categoryKey));
    const sell = markup === null ? null : cost === null ? undefined : sellFrom(cost, markup);
    if (sell !== undefined && !same(old.sell_price, sell)) update.sell_price = sell;
  }
  const projectId = before.data.project_id;
  const tenantId = before.data.tenant_id;
  if (fields.length === 0) {
    const item = await loadItemDetail(client, id, money);
    return item === null ? null : { item, tenantId, projectId, fields };
  }
  const saved = await client
    .from('catalog_item')
    .update(update as Database['public']['Tables']['catalog_item']['Update'])
    .eq('id', id)
    .is('deleted_at', null)
    .select(detailColumns(money))
    .maybeSingle()
    .overrideTypes<DetailRow, { merge: false }>();
  if (saved.error) throw saved.error;
  if (saved.data === null) return null;
  const item = await toItemDetail(client, saved.data, money);
  return item === null ? null : { item, tenantId, projectId, fields };
}

/** Delete (Settled "Delete hides the item"): sets deleted_at; null when the item is missing or already deleted. */
export async function deleteCatalogItem(
  client: SupabaseClient<Database>,
  id: string,
): Promise<{ tenantId: string; projectId: string | null; category: string } | null> {
  const { data, error } = await client
    .from('catalog_item')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .is('deleted_at', null)
    .select('tenant_id, project_id, category')
    .maybeSingle();
  if (error) throw error;
  return data === null ? null : { tenantId: data.tenant_id, projectId: data.project_id, category: data.category };
}
