// EZD-401 (03c catalog_item; S09 Decisions 1, Layout "category nav column"; S04 line picker; R23): the catalog
// categories in S09 order, the item shape the picker reads (no money: prices on the picker are phase 16), and
// the grouping by category and line. Browser and server.
import type { MessageKey } from '../../server/messages/catalog';
import type { CatalogUtilityData } from './utility-data';
import type { CatalogCreatesData } from './creates-takeoff';
import type { CatalogViewData } from './view-data';

// S09 Decision 1: Cabinets, Countertops, Tile, Plumbing fixtures, Lighting, Appliances, Hardware, Paint, Windows
// and doors. The slugs are the catalog_item.category check values.
export const CATALOG_CATEGORIES = [
  'cabinets',
  'countertops',
  'tile',
  'plumbing_fixtures',
  'lighting',
  'appliances',
  'hardware',
  'paint',
  'windows_doors',
  // EZD-516 (Q-0768 "a tenth group, Trim and beams, at the end of the list"): faux beam finishes, crown and trim.
  'trim_beams',
  // EZD-3032: the receptacles and switches the device seed adds (assumptions EZD-3032), at the end as Trim and beams.
  'electrical',
] as const;
export type CatalogCategory = (typeof CATALOG_CATEGORIES)[number];

export const CATEGORY_LABELS: Readonly<Record<CatalogCategory, MessageKey>> = {
  cabinets: 'office.catalog.category.cabinets',
  countertops: 'office.catalog.category.countertops',
  tile: 'office.catalog.category.tile',
  plumbing_fixtures: 'office.catalog.category.plumbing_fixtures',
  lighting: 'office.catalog.category.lighting',
  appliances: 'office.catalog.category.appliances',
  hardware: 'office.catalog.category.hardware',
  paint: 'office.catalog.category.paint',
  windows_doors: 'office.catalog.category.windows_doors',
  trim_beams: 'office.catalog.category.trim_beams',
  electrical: 'office.catalog.category.electrical',
};

export function isCatalogCategory(v: string): v is CatalogCategory {
  return (CATALOG_CATEGORIES as readonly string[]).includes(v);
}

// EZD-1609 (S15e Categories; vault/build/assumptions/EZD-1609.md Settled "Where custom categories are stored": "a
// standard key, or a custom key of the same company"): a company's own category is a catalog_category row whose key
// starts `custom_`. An item of the drawer, the item detail and Add product has a standard or a custom category; the
// pickers, sheets and placement read the standard groups only (CatalogItem).
export type CustomCategoryKey = `custom_${string}`;
export type ItemCategory = CatalogCategory | CustomCategoryKey;
const CUSTOM_KEY = /^custom_[a-z0-9_]{0,33}$/;
export function isCustomCategoryKey(v: string): v is CustomCategoryKey {
  return CUSTOM_KEY.test(v);
}
export function isItemCategory(v: string): v is ItemCategory {
  return isCatalogCategory(v) || isCustomCategoryKey(v);
}
/** A company's custom category: its key and the name the company gave it. */
export type CustomCategory = { key: CustomCategoryKey; name: string };

// The R23 seed line rows in their order (S04 library rows B, DB, SB, W, F); other sub-categories follow by name.
export const CABINET_SUBCATEGORY_ORDER = ['base', 'drawer_base', 'sink_base', 'wall', 'filler'] as const;

export type CatalogItem = {
  id: string;
  category: CatalogCategory;
  subcategory: string | null;
  line: string | null;
  name: string;
  brand: string | null;
  model: string | null;
  width: number | null;
  depth: number | null;
  height: number | null;
  finish: string | null;
  // EZD-406: the company cost, sent only to a member with See company costs (absent otherwise; null when the item
  // has none on record).
  unitCost?: number | null;
  // EZD-1607 (Settled "Deleted items are not listed, searched or placed; their placed objects ... keep working"):
  // present (true) only on an item deleted from the catalog. The plain list keeps such items so objects that already
  // use them still read their name and cost; nothing offers them to pick or place (`liveItems`).
  deleted?: true;
};

// The items a picker, the cabinet library or a swap list may offer: the ones not deleted.
export function liveItems<T extends { deleted?: true }>(items: readonly T[]): T[] {
  return items.filter((i) => i.deleted !== true);
}

export type CatalogLineGroup = { line: string | null; items: CatalogItem[] };
export type CatalogCategoryGroup = {
  category: CatalogCategory;
  count: number;
  lines: CatalogLineGroup[];
};

function subRank(sub: string | null): number {
  const i = sub === null ? -1 : (CABINET_SUBCATEGORY_ORDER as readonly string[]).indexOf(sub);
  return i === -1 ? CABINET_SUBCATEGORY_ORDER.length : i;
}

const text = (a: string | null, b: string | null) => (a ?? '').localeCompare(b ?? '');

type Ordered = Pick<CatalogItem, 'id' | 'subcategory' | 'width' | 'name' | 'model'>;
export function compareItems(a: Ordered, b: Ordered): number {
  return (
    subRank(a.subcategory) - subRank(b.subcategory) ||
    text(a.subcategory, b.subcategory) ||
    (a.width ?? Infinity) - (b.width ?? Infinity) ||
    text(a.name, b.name) ||
    text(a.model, b.model) ||
    text(a.id, b.id)
  );
}

// Every category in S09 order (zero counts included: S09 States "Empty catalog: category list with zero
// counts"); within one, lines by name with items that have no line last; within a line, the R23 sub-category
// order, then width.
// EZD-1607: deleted items are left out (every catalog picker lists through this).
export function groupCatalog(all: readonly CatalogItem[]): CatalogCategoryGroup[] {
  const items = liveItems(all);
  return CATALOG_CATEGORIES.map((category) => {
    const inCategory = items.filter((i) => i.category === category);
    const names = [...new Set(inCategory.map((i) => i.line))].sort((a, b) =>
      a === null ? 1 : b === null ? -1 : a.localeCompare(b),
    );
    return {
      category,
      count: inCategory.length,
      lines: names.map((line) => ({
        line,
        items: inCategory.filter((i) => i.line === line).sort(compareItems),
      })),
    };
  });
}

// One length in inches as whole inches and a reduced fraction to 1/16" (03g), without the inch mark, as the
// S09 card size line ("32 × 19 × 10").
export function formatInches(inches: number): string {
  const sixteenths = Math.round(inches * 16);
  const whole = Math.floor(sixteenths / 16);
  let num = sixteenths - whole * 16;
  let den = 16;
  while (num > 0 && num % 2 === 0) {
    num /= 2;
    den /= 2;
  }
  if (num === 0) return `${whole}`;
  return whole === 0 ? `${num}/${den}` : `${whole} ${num}/${den}`;
}

// W × D × H; null when any of the three is missing.
export function sizeText(item: Pick<CatalogItem, 'width' | 'depth' | 'height'>): string | null {
  const { width, depth, height } = item;
  if (width === null || depth === null || height === null) return null;
  return [width, depth, height].map(formatInches).join(' × ');
}

// EZD-1601 (S09 Data shown; Controls "Product card", "Lead time under 2 wk", "Recently added", "Standard spec",
// "In this project"): what the catalog drawer reads of each item beyond the picker's fields. `sellPrice` is sent
// only to a member with See sell prices (absent otherwise; null when the item has none on record).
export type DrawerItem = Omit<CatalogItem, 'category'> & {
  // EZD-1609: a standard category or one of the company's custom ones.
  category: ItemCategory;
  sku: string | null;
  leadTimeDays: number | null;
  createdAt: string;
  isStandardSpec: boolean;
  thumbPath: string | null;
  // EZD-2117 (assumptions EZD-1601 Settled "Card content": "Thumbnail (thumb_path; with none, a line drawing ...)"): a
  // short-lived signed link to thumb_path, present when the item has one the read could sign.
  thumbUrl?: string | null;
  projectId: string | null;
  sellPrice?: number | null;
  // EZD-1608 (vault/build/assumptions/EZD-1608.md Settled "Pending results and Accept / Reject": "Accepting discontinued
  // sets catalog_item.discontinued_at; the card shows 'Discontinued' and can still be placed"): present (true) only on an
  // item marked discontinued.
  discontinued?: true;
  // EZD-3034: the items the item creates when placed and its electrical data, sent by the drawer read only when set,
  // so a card dropped on the plan makes them (editor/catalog/catalog-place.ts).
  creates?: CatalogCreatesData['creates'];
  electrical?: CatalogUtilityData['electrical'];
};

// EZD-1601: the drawer's GET /api/catalog?view=drawer answer: the items, the header line's library name and
// member count, and the Recently added window in days (Defaults).
export type DrawerCatalog = {
  items: DrawerItem[];
  library: { name: string; sharedWith: number };
  recentlyAddedWindow: number;
  // EZD-1606: what the caller may do in the drawer (Add product needs Edit catalog; the card's Sell price and Markup rows
  // need See sell prices), so the editor's drawer hosts the Add product card without the page reading permissions.
  may?: DrawerMay;
  // EZD-1609: the company's custom categories, by name; absent in a read kept from before they were sent.
  customCategories?: CustomCategory[];
};

export type DrawerMay = { editCatalog: boolean; seeSellPrices: boolean };

// EZD-1607 (S09 Decision 8 "Item detail uses the Add product card layout, filled in"; Decision 11 "Standard spec is a
// star toggle on the item detail"; vault/build/assumptions/EZD-1607.md Settled rows): GET /api/catalog/[id]'s item, the
// drawer item plus the rest of the Add product card's fields. Money follows the drawer: `unitCost` only with See company
// costs, `sellPrice` and `markupPct` only with See sell prices (absent otherwise). `aiConfidence` drops the Price row's
// reason without See company costs (the page text can state the price). `thumbUrl` is a short-lived signed link.
export type ItemConfidence = { level: 'high' | 'check' | 'guess'; reason: string | null };
export type ItemDetail = DrawerItem & {
  supplier: string | null;
  leadTimeText: string | null;
  allowanceCategory: string | null;
  sourceUrl: string | null;
  installSpecs: Record<string, unknown>;
  aiConfidence: Record<string, ItemConfidence>;
  markupPct?: number | null;
  thumbUrl: string | null;
  // EZD-1001c (S07 Data shown "finishes as textures"; vault/build/assumptions/EZD-1001c.md Settled "Texture source"):
  // a short-lived signed link to the item's texture_path, which the 3D scene draws on the objects that use the item
  // (the thumbnail when there is none). Always sent by the server; null when the item has no texture.
  textureUrl?: string | null;
  // EZD-2117 (S09 Controls "Spec sheet PDF is a file upload"; AC-EZD-2117-1): a short-lived signed link to the stored
  // spec sheet (the item detail's Open link); null when the item has none.
  specSheetUrl?: string | null;
} & Partial<CatalogViewData> &
  Partial<CatalogUtilityData> &
  Partial<CatalogCreatesData>;

// The fields an item detail save may change (PATCH /api/catalog/[id]); money keys only as the member's switches allow.
export type ItemEdit = {
  name?: string;
  category?: ItemCategory;
  subcategory?: string | null;
  brand?: string | null;
  model?: string | null;
  sku?: string | null;
  finish?: string | null;
  width?: number | null;
  depth?: number | null;
  height?: number | null;
  unitCost?: number | null;
  markupPct?: number | null;
  leadTimeText?: string | null;
  leadTimeDays?: number | null;
  supplier?: string | null;
  allowanceCategory?: string | null;
  sourceUrl?: string | null;
  installSpecs?: Record<string, unknown>;
  isStandardSpec?: boolean;
} & Partial<CatalogViewData> &
  Partial<CatalogUtilityData> &
  Partial<CatalogCreatesData>;

// The DrawerItem part of an item detail (the drawer's grid keeps only these).
export function drawerItemOf(detail: ItemDetail): DrawerItem {
  const {
    supplier: _s,
    leadTimeText: _l,
    allowanceCategory: _a,
    sourceUrl: _u,
    installSpecs: _i,
    aiConfidence: _c,
    markupPct: _m,
    textureUrl: _x,
    specSheetUrl: _p,
    // EZD-3027: the view data stays on the detail.
    shape: _sh,
    planSymbols: _ps,
    elevationSymbol: _es,
    mountingHeight: _mh,
    discipline: _d,
    layer: _ly,
    // EZD-3028: the electrical and plumbing data stay on the detail.
    electrical: _el,
    plumbing: _pl,
    // EZD-3029: the created items and takeoff items stay on the detail.
    creates: _cr,
    takeoffItems: _ti,
    ...item
  } = detail;
  void [_s, _l, _a, _u, _i, _c, _m, _x, _p, _sh, _ps, _es, _mh, _d, _ly, _el, _pl, _cr, _ti];
  // EZD-3034: the grid keeps the creates list and electrical data when set, as the drawer read sends them.
  return {
    ...item,
    ...(_cr == null || _cr.length === 0 ? {} : { creates: _cr }),
    ...(_el == null ? {} : { electrical: _el }),
  };
}

// EZD-2117 (S09 Controls "Spec sheet PDF is a file upload", "Texture/photo for rendering"; S09 Decision 9;
// vault/build/assumptions/EZD-1605.md Settled "Spec sheet PDF storage": "application/pdf with the SOURCE_MAX_BYTES limit
// for PDFs (images keep 4,000,000 bytes)"): the files an item keeps, checked in the browser when chosen and again on
// the server. The kind is read from the file's first bytes.
export const SPEC_SHEET_MAX_BYTES = 52_428_800;
export const TEXTURE_MAX_BYTES = 4_000_000;
export const SPEC_SHEET_ACCEPT = 'application/pdf,.pdf';
export const TEXTURE_ACCEPT = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';
export type ItemFileKind = 'specSheet' | 'texture';
export type ItemFileProblem = 'type' | 'size';
export type TextureType = 'image/png' | 'image/jpeg' | 'image/webp';

const startsWith = (head: Uint8Array, bytes: readonly number[], at = 0): boolean =>
  head.length >= at + bytes.length && bytes.every((b, i) => head[at + i] === b);

/** A PDF starts "%PDF-". */
export function isPdfHead(head: Uint8Array): boolean {
  return startsWith(head, [0x25, 0x50, 0x44, 0x46, 0x2d]);
}

/** The picture type of a PNG, JPEG or WebP by its first bytes, else null. */
export function textureTypeOf(head: Uint8Array): TextureType | null {
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}

/** Why a chosen file cannot be kept (wrong kind first, then too big), or null when it can. */
export function itemFileProblem(kind: ItemFileKind, size: number, head: Uint8Array): ItemFileProblem | null {
  if (kind === 'specSheet' ? !isPdfHead(head) : textureTypeOf(head) === null) return 'type';
  if (!(size >= 1) || size > (kind === 'specSheet' ? SPEC_SHEET_MAX_BYTES : TEXTURE_MAX_BYTES)) return 'size';
  return null;
}
