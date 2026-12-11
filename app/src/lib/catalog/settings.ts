// EZD-1609 (S15e Settings: Catalog; board S15eCatalog; vault/build/assumptions/EZD-1609.md Settled rows): the shapes of
// the Catalog settings page and its save, shared by the page, PUT /api/settings/catalog and save_catalog_settings.
// Names are 1-60 characters and unique ignoring case within their list; a supplier's default lead time is whole days
// 0-365 and shows as "N wk" when it is a whole number of weeks, else "N days" (board "3 wk", "10 days"). Browser and
// server.
import { CATALOG_CATEGORIES, type CatalogCategory } from './catalog';

export const SETTINGS_NAME_MAX = 60;
export const LEAD_TIME_MAX_DAYS = 365;
export const SUPPLIER_CONTACT_MAX = 120;
export const SUPPLIER_PHONE_MAX = 40;
export const SUPPLIER_EMAIL_MAX = 320;
const LIST_MAX = 500;
/** EZD-1617: catalog_category.markup_pct is numeric(7, 2). */
export const MARKUP_MAX = 99999.99;

/** EZD-1617 (S15e Validation "Markup must be a number of 0 or more"): typed markup text ("22", "22.5", "22%") to a
 * number of 0 or more with at most two decimals; '' is none (null); 'invalid' otherwise. */
export function parseMarkup(v: string): number | null | 'invalid' {
  const t = v.trim().replace(/\s*%$/, '');
  if (t === '') return null;
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(t)) return 'invalid';
  const n = Number(t);
  return n <= MARKUP_MAX ? n : 'invalid';
}

const markupOk = (v: unknown): v is number | null =>
  v === null ||
  (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MARKUP_MAX && Math.abs(Math.round(v * 100) - v * 100) < 1e-6);

/** One row of the Categories card. A standard category has no name of its own (its label is a message). */
export type CategoryRow = {
  /** The catalog_item.category value; null for a custom category not saved yet. */
  key: string | null;
  custom: boolean;
  /** A custom category's name; null for a standard one. */
  name: string | null;
  /** The allowance category it falls under, by name; null for None. */
  allowance: string | null;
  /** Live catalog items with this category. */
  items: number;
  /** EZD-1617: the default markup %, null for none. Present only for a member with See sell prices (13b R2). */
  markupPct?: number | null;
};

export type AllowanceCategoryRow = { id: string | null; name: string; items: number };

export type SupplierRow = {
  id: string | null;
  name: string;
  contact: string | null;
  phone: string | null;
  email: string | null;
  leadTimeDays: number | null;
  archived: boolean;
};

export type CatalogSettings = {
  categories: CategoryRow[];
  allowanceCategories: AllowanceCategoryRow[];
  suppliers: SupplierRow[];
  /** Live catalog items of the company (the Open catalog and nav badge count). */
  itemCount: number;
};

/** The body of PUT /api/settings/catalog: any of the three lists, each whole. */
export type CatalogSettingsSave = {
  // EZD-1617: `markup` only from a member with See sell prices; a row without it keeps the saved markup.
  categories?: { key: string | null; name: string | null; allowance: string | null; markup?: number | null }[];
  allowanceCategories?: { id: string | null; name: string }[];
  suppliers?: SupplierRow[];
};

export function isStandardCategory(key: string): key is CatalogCategory {
  return (CATALOG_CATEGORIES as readonly string[]).includes(key);
}

/** A name as saved: trimmed, 1-60 characters; null when it is not. */
export function cleanName(v: string): string | null {
  const t = v.trim();
  return t.length >= 1 && t.length <= SETTINGS_NAME_MAX ? t : null;
}

/** True when `name` repeats one of `others`, ignoring case and outer spaces. */
export function nameTaken(name: string, others: readonly string[]): boolean {
  const n = name.trim().toLowerCase();
  return n !== '' && others.some((o) => o.trim().toLowerCase() === n);
}

/** Typed lead time text to whole days 0-365; '' is none; null when not valid. */
export function parseLeadTimeDays(v: string): number | null | 'invalid' {
  const t = v.trim();
  if (t === '') return null;
  if (!/^\d{1,3}$/.test(t)) return 'invalid';
  const n = Number(t);
  return n <= LEAD_TIME_MAX_DAYS ? n : 'invalid';
}

/** "3 wk" for a whole number of weeks, else "10 days" (board S15eCatalog). */
export function leadTimeParts(days: number): { n: number; unit: 'wk' | 'days' } {
  return days > 0 && days % 7 === 0 ? { n: days / 7, unit: 'wk' } : { n: days, unit: 'days' };
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const strOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string';
const optText = (v: unknown, max: number): string | null | undefined => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  if (t.length > max) return undefined;
  return t === '' ? null : t;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[a-z][a-z0-9_]{0,39}$/;
const unique = (names: readonly string[]) =>
  new Set(names.map((n) => n.toLowerCase())).size === names.length;

export type ParsedSave = { ok: true; body: CatalogSettingsSave } | { ok: false; code: 'invalid_input' | 'name_taken' };

/** The PUT body, checked; names trimmed. */
export function parseCatalogSettingsBody(raw: unknown): ParsedSave {
  const bad = { ok: false, code: 'invalid_input' } as const;
  const taken = { ok: false, code: 'name_taken' } as const;
  if (!isObj(raw)) return bad;
  const extra = Object.keys(raw).filter(
    (k) => k !== 'categories' && k !== 'allowanceCategories' && k !== 'suppliers',
  );
  if (extra.length > 0) return bad;
  const body: CatalogSettingsSave = {};

  if (raw.categories !== undefined) {
    if (!Array.isArray(raw.categories) || raw.categories.length > LIST_MAX) return bad;
    const out: NonNullable<CatalogSettingsSave['categories']> = [];
    for (const r of raw.categories as unknown[]) {
      if (!isObj(r) || !strOrNull(r.key) || !strOrNull(r.allowance ?? null)) return bad;
      const key = r.key;
      const allowance = r.allowance === null || r.allowance === undefined ? null : cleanName(r.allowance as string);
      if (r.allowance && allowance === null) return bad;
      if (key !== null && !KEY.test(key)) return bad;
      if ('markup' in r && !markupOk(r.markup)) return bad;
      const markup = 'markup' in r ? { markup: r.markup as number | null } : {};
      const custom = key === null || !isStandardCategory(key);
      if (custom) {
        if (typeof r.name !== 'string') return bad;
        const name = cleanName(r.name);
        if (name === null) return bad;
        out.push({ key, name, allowance, ...markup });
      } else {
        if (r.name !== null && r.name !== undefined) return bad;
        out.push({ key, name: null, allowance, ...markup });
      }
    }
    const keys = out.flatMap((c) => (c.key === null ? [] : [c.key]));
    if (new Set(keys).size !== keys.length) return bad;
    if (!unique(out.flatMap((c) => (c.name === null ? [] : [c.name])))) return taken;
    body.categories = out;
  }

  if (raw.allowanceCategories !== undefined) {
    if (!Array.isArray(raw.allowanceCategories) || raw.allowanceCategories.length > LIST_MAX) return bad;
    const out: NonNullable<CatalogSettingsSave['allowanceCategories']> = [];
    for (const r of raw.allowanceCategories as unknown[]) {
      if (!isObj(r) || !strOrNull(r.id) || typeof r.name !== 'string') return bad;
      if (r.id !== null && !UUID.test(r.id)) return bad;
      const name = cleanName(r.name);
      if (name === null) return bad;
      out.push({ id: r.id, name });
    }
    if (!unique(out.map((a) => a.name))) return taken;
    body.allowanceCategories = out;
  }

  if (raw.suppliers !== undefined) {
    if (!Array.isArray(raw.suppliers) || raw.suppliers.length > LIST_MAX) return bad;
    const out: SupplierRow[] = [];
    for (const r of raw.suppliers as unknown[]) {
      if (!isObj(r) || !strOrNull(r.id) || typeof r.name !== 'string') return bad;
      if (r.id !== null && !UUID.test(r.id)) return bad;
      const name = cleanName(r.name);
      const contact = optText(r.contact, SUPPLIER_CONTACT_MAX);
      const phone = optText(r.phone, SUPPLIER_PHONE_MAX);
      const email = optText(r.email, SUPPLIER_EMAIL_MAX);
      const lead = r.leadTimeDays;
      const leadOk =
        lead === null ||
        lead === undefined ||
        (typeof lead === 'number' && Number.isInteger(lead) && lead >= 0 && lead <= LEAD_TIME_MAX_DAYS);
      if (name === null || contact === undefined || phone === undefined || email === undefined || !leadOk) {
        return bad;
      }
      if (typeof r.archived !== 'boolean') return bad;
      out.push({
        id: r.id,
        name,
        contact,
        phone,
        email,
        leadTimeDays: (lead as number | null | undefined) ?? null,
        archived: r.archived,
      });
    }
    if (!unique(out.map((s) => s.name))) return taken;
    body.suppliers = out;
  }
  return { ok: true, body };
}

