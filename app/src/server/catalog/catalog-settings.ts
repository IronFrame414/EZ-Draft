// EZD-1609 (S15e Settings: Catalog; AC-EZD-1609-1; vault/build/assumptions/EZD-1609.md Settled rows): the server side
// of the Catalog settings page. Read under the member's session (RLS: their own company; the item counts through the
// definer catalog_settings_counts so project-only items count whatever the member's scope); written through
// save_catalog_settings, which checks settings_catalog again and refuses to remove a custom category in use.
import type { SupabaseClient } from '@supabase/supabase-js';
import { CATALOG_CATEGORIES, type CustomCategory } from '../../lib/catalog/catalog';
import { customCategoriesOf } from './catalog';
import type {
  AllowanceCategoryRow,
  CatalogSettings,
  CatalogSettingsSave,
  CategoryRow,
  SupplierRow,
} from '../../lib/catalog/settings';
import type { Database, Json } from '../db/database.types';

type Client = SupabaseClient<Database>;

/** The company's live item count (Open catalog and the nav badge). */
export async function loadCatalogItemCount(client: Client): Promise<number> {
  const { data, error } = await client.rpc('catalog_settings_counts');
  if (error) throw error;
  return (data ?? []).find((r) => r.kind === 'total')?.items ?? 0;
}

// EZD-1617 (S15e "Default markup % ... Hidden without See sell prices"; 13b R2): the markup is read only `withSell`.
export async function loadCatalogSettings(
  client: Client,
  options: { withSell: boolean } = { withSell: false },
): Promise<CatalogSettings> {
  const columns = options.withSell
    ? 'key, name, is_custom, allowance_category_id, markup_pct'
    : 'key, name, is_custom, allowance_category_id';
  const [cats, allowances, suppliers, counts] = await Promise.all([
    client
      .from('catalog_category')
      .select(columns)
      .overrideTypes<
        { key: string; name: string | null; is_custom: boolean; allowance_category_id: string | null; markup_pct?: number | string | null }[],
        { merge: false }
      >(),
    client.from('allowance_category').select('id, name'),
    client
      .from('supplier')
      .select('id, name, contact_name, phone, email, default_lead_time_days, archived_at'),
    client.rpc('catalog_settings_counts'),
  ]);
  if (cats.error) throw cats.error;
  if (allowances.error) throw allowances.error;
  if (suppliers.error) throw suppliers.error;
  if (counts.error) throw counts.error;

  const count = (kind: string, key: string) =>
    (counts.data ?? []).find((r) => r.kind === kind && r.key === key)?.items ?? 0;
  const allowanceName = new Map((allowances.data ?? []).map((a) => [a.id, a.name]));
  const byKey = new Map((cats.data ?? []).map((c) => [c.key, c]));
  const nameOf = (id: string | null) => (id === null ? null : (allowanceName.get(id) ?? null));
  const markupOf = (row: { markup_pct?: number | string | null } | undefined) =>
    options.withSell
      ? { markupPct: row?.markup_pct === null || row?.markup_pct === undefined ? null : Number(row.markup_pct) }
      : {};

  const standard: CategoryRow[] = CATALOG_CATEGORIES.map((key) => ({
    key,
    custom: false,
    name: null,
    allowance: nameOf(byKey.get(key)?.allowance_category_id ?? null),
    items: count('category', key),
    ...markupOf(byKey.get(key)),
  }));
  const custom: CategoryRow[] = (cats.data ?? [])
    .filter((c) => c.is_custom)
    .map((c) => ({
      key: c.key,
      custom: true,
      name: c.name,
      allowance: nameOf(c.allowance_category_id),
      items: count('category', c.key),
      ...markupOf(c),
    }))
    .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));

  const allowanceCategories: AllowanceCategoryRow[] = (allowances.data ?? [])
    .map((a) => ({ id: a.id, name: a.name, items: count('allowance', a.name.toLowerCase()) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const supplierRows: SupplierRow[] = (suppliers.data ?? [])
    .map((s) => ({
      id: s.id,
      name: s.name,
      contact: s.contact_name,
      phone: s.phone,
      email: s.email,
      leadTimeDays: s.default_lead_time_days,
      archived: s.archived_at !== null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    categories: [...standard, ...custom],
    allowanceCategories,
    suppliers: supplierRows,
    itemCount: count('total', ''),
  };
}

export type CatalogSettingsPart = 'categories' | 'allowance_categories' | 'suppliers';

export type SaveCatalogSettingsResult =
  | { ok: true; tenantId: string; changed: CatalogSettingsPart[] }
  | { ok: false; code: 'permission_denied' | 'invalid_input' | 'name_taken' }
  | { ok: false; code: 'category_in_use' | 'allowance_in_use'; items: number; which: string };

export async function saveCatalogSettings(
  client: Client,
  body: CatalogSettingsSave,
): Promise<SaveCatalogSettingsResult> {
  const p: Record<string, unknown> = {};
  if (body.categories) p.categories = body.categories;
  if (body.allowanceCategories) p.allowance_categories = body.allowanceCategories;
  if (body.suppliers) {
    p.suppliers = body.suppliers.map((s) => ({
      id: s.id,
      name: s.name,
      contact: s.contact,
      phone: s.phone,
      email: s.email,
      lead_time_days: s.leadTimeDays,
      archived: s.archived,
    }));
  }
  const { data, error } = await client.rpc('save_catalog_settings', { p_settings: p as Json });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === '22023') return { ok: false, code: 'invalid_input' };
    if (error.code === '23505') return { ok: false, code: 'name_taken' };
    if (error.code === '23503' && (error.message === 'category_in_use' || error.message === 'allowance_in_use')) {
      return { ok: false, code: error.message, items: Number(error.details) || 0, which: error.hint ?? '' };
    }
    throw error;
  }
  const row = data?.[0];
  if (!row) throw new Error('save_catalog_settings_no_row');
  return { ok: true, tenantId: row.tenant_id, changed: row.changed as CatalogSettingsPart[] };
}

/** EZD-1609 (Settled "The S09 free-text Supplier and Allowance category fields ... become pick lists from these
 * tables: Supplier from active suppliers, Allowance category from its list"): the Add product and item detail lists. */
export type CatalogLists = {
  suppliers: { name: string; leadTimeDays: number | null }[];
  allowanceCategories: string[];
  // The company's custom categories, for the Category pick list beside the standard ones.
  categories: CustomCategory[];
};

export async function loadCatalogLists(client: Client): Promise<CatalogLists> {
  const [suppliers, allowances, categories] = await Promise.all([
    client.from('supplier').select('name, default_lead_time_days').is('archived_at', null).order('name'),
    client.from('allowance_category').select('name').order('name'),
    client.from('catalog_category').select('key, name').eq('is_custom', true),
  ]);
  if (suppliers.error) throw suppliers.error;
  if (allowances.error) throw allowances.error;
  if (categories.error) throw categories.error;
  return {
    suppliers: (suppliers.data ?? []).map((s) => ({ name: s.name, leadTimeDays: s.default_lead_time_days })),
    allowanceCategories: (allowances.data ?? []).map((a) => a.name),
    categories: customCategoriesOf(categories.data ?? []),
  };
}
