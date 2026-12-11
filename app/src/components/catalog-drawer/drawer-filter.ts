// EZD-1601 (S09 Controls: category nav, collections, search, filter chips, grid footer; AC-EZD-1601-1 "Search
// filters within the active category"; assumptions EZD-1601 rows "What search matches", "Lead time under 2 wk",
// "Recently added", "In this project collection", "Status bar counts"): the drawer's pure filtering. The grid is
// the active category or collection, then the chips, then the search; counts are worked from the same rules.
import {
  CATALOG_CATEGORIES,
  compareItems,
  isCatalogCategory,
  type CatalogCategory,
  type DrawerItem,
  type ItemCategory,
} from '../../lib/catalog/catalog';
import type { MessageKey } from '../../server/messages/catalog';

// S09 Controls "Filter chips"; Q-0774; assumptions EZD-1601 "Sub-category chips": the fixed
// sub-category keys of the groups whose items become plan objects, in Q-0774 order, with their chip labels.
// Cabinet keys are EZD-402's box types plus the library's filler, panel, corner and open shelf (the R23 seed
// writes base, drawer_base, sink_base, wall, filler); plumbing and appliance keys are EZD-234's fixture kinds
// (faucet has no fixture kind of its own). The other groups (Countertops, Tile, Lighting, Hardware, Paint, Trim
// and beams) take a sub-category typed on the item, and their chips list the typed values. Kept in this lazy
// module so the pages that read lib/catalog do not carry the chip labels.
export const FIXED_SUBCATEGORIES: Readonly<
  Partial<Record<CatalogCategory, readonly (readonly [string, MessageKey])[]>>
> = {
  cabinets: [
    ['base', 'office.catalog_drawer.sub.base'],
    ['drawer_base', 'office.catalog_drawer.sub.drawer_base'],
    ['sink_base', 'office.catalog_drawer.sub.sink_base'],
    ['wall', 'office.catalog_drawer.sub.wall'],
    ['tall', 'office.catalog_drawer.sub.tall'],
    ['vanity', 'office.catalog_drawer.sub.vanity'],
    ['corner_blind', 'office.catalog_drawer.sub.corner_blind'],
    ['appliance_panel', 'office.catalog_drawer.sub.appliance_panel'],
    ['filler', 'office.catalog_drawer.sub.filler'],
    ['panel', 'office.catalog_drawer.sub.panel'],
    ['corner', 'office.catalog_drawer.sub.corner'],
    ['open_shelf', 'office.catalog_drawer.sub.open_shelf'],
  ],
  plumbing_fixtures: [
    ['sink', 'office.catalog_drawer.sub.sink'],
    ['faucet', 'office.catalog_drawer.sub.faucet'],
    ['disposal', 'office.catalog_drawer.sub.disposal'],
    ['toilet', 'office.catalog_drawer.sub.toilet'],
    ['lavatory', 'office.catalog_drawer.sub.lavatory'],
    ['tub', 'office.catalog_drawer.sub.tub'],
    ['shower_prefab', 'office.catalog_drawer.sub.shower_prefab'],
    ['water_heater', 'office.catalog_drawer.sub.water_heater'],
  ],
  appliances: [
    ['range', 'office.catalog_drawer.sub.range'],
    ['cooktop', 'office.catalog_drawer.sub.cooktop'],
    ['hood', 'office.catalog_drawer.sub.hood'],
    ['refrigerator', 'office.catalog_drawer.sub.refrigerator'],
    ['dishwasher', 'office.catalog_drawer.sub.dishwasher'],
    ['washer', 'office.catalog_drawer.sub.washer'],
    ['dryer', 'office.catalog_drawer.sub.dryer'],
  ],
  windows_doors: [
    ['door', 'office.catalog_drawer.sub.door'],
    ['window', 'office.catalog_drawer.sub.window'],
  ],
};

type FixedSubs = readonly (readonly [string, MessageKey])[];
/** The fixed sub-categories of a group; none for the typed groups and for a company's custom category (EZD-1609). */
export function fixedSubcategories(category: ItemCategory | null): FixedSubs | undefined {
  return category !== null && isCatalogCategory(category) ? FIXED_SUBCATEGORIES[category] : undefined;
}

export const DRAWER_COLLECTIONS = ['in_project', 'recent', 'standard'] as const;
export type DrawerCollection = (typeof DRAWER_COLLECTIONS)[number];

export type DrawerSource =
  | { kind: 'category'; category: ItemCategory }
  | { kind: 'collection'; collection: DrawerCollection };

// S09 "Lead time under 2 wk": under 14 days; an item with no lead time is not shown under the chip.
export const LEAD_TIME_UNDER_DAYS = 14;
const DAY_MS = 86_400_000;

export type DrawerContext = {
  // The open project (null on the test page): its own items show, and it decides In this project.
  projectId: string | null;
  // Catalog items linked by a live object in this project's working copy (placedCatalogItemIds).
  placedIds: ReadonlySet<string>;
  now: Date;
  // Defaults "Recently added window", in days.
  recentWindowDays: number;
};

export type DrawerFilter = {
  source: DrawerSource;
  // One sub-category chip at a time; null is All.
  sub: string | null;
  leadTime: boolean;
  query: string;
};

// Items saved to another project only never show here (RLS returns them for every project in the member's
// scope); the drawer is this company's library plus this project's own items.
export function visibleItems(items: readonly DrawerItem[], ctx: DrawerContext): DrawerItem[] {
  return items.filter((i) => i.projectId === null || i.projectId === ctx.projectId);
}

export function inProject(item: DrawerItem, ctx: DrawerContext): boolean {
  return ctx.placedIds.has(item.id) || (ctx.projectId !== null && item.projectId === ctx.projectId);
}

export function isRecentlyAdded(item: DrawerItem, ctx: DrawerContext): boolean {
  const at = Date.parse(item.createdAt);
  return Number.isFinite(at) && ctx.now.getTime() - at <= ctx.recentWindowDays * DAY_MS;
}

export function isShortLead(item: DrawerItem): boolean {
  return item.leadTimeDays !== null && item.leadTimeDays < LEAD_TIME_UNDER_DAYS;
}

function inCollection(item: DrawerItem, c: DrawerCollection, ctx: DrawerContext): boolean {
  if (c === 'in_project') return inProject(item, ctx);
  if (c === 'recent') return isRecentlyAdded(item, ctx);
  return item.isStandardSpec;
}

// The active category's or collection's items (from the visible ones), before chips and search.
export function sourceItems(
  visible: readonly DrawerItem[],
  source: DrawerSource,
  ctx: DrawerContext,
): DrawerItem[] {
  return visible.filter((i) =>
    source.kind === 'category'
      ? i.category === source.category
      : inCollection(i, source.collection, ctx),
  );
}

export type NavCounts = {
  categories: Record<CatalogCategory, number>;
  // EZD-1609: the items of each custom category that has any, by key.
  custom: Record<string, number>;
  collections: Record<DrawerCollection, number>;
};

export function navCounts(visible: readonly DrawerItem[], ctx: DrawerContext): NavCounts {
  const categories = Object.fromEntries(CATALOG_CATEGORIES.map((c) => [c, 0])) as Record<
    CatalogCategory,
    number
  >;
  const custom: Record<string, number> = {};
  for (const i of visible) {
    if (isCatalogCategory(i.category)) categories[i.category] += 1;
    else custom[i.category] = (custom[i.category] ?? 0) + 1;
  }
  const collections = Object.fromEntries(
    DRAWER_COLLECTIONS.map((c) => [c, visible.filter((i) => inCollection(i, c, ctx)).length]),
  ) as Record<DrawerCollection, number>;
  return { categories, custom, collections };
}

// A sub-category chip: a fixed key shows its label; a typed one shows the typed text.
export type SubChip = { key: string; label: MessageKey | null; text: string };

// Chips show only sub-categories with at least one item in the active category, in the fixed order (Q-0774),
// or for a typed group the typed values by name. A collection spans groups, so it has no sub-category chips.
export function subChips(items: readonly DrawerItem[], source: DrawerSource): SubChip[] {
  if (source.kind !== 'category') return [];
  const present = new Set(
    items.map((i) => i.subcategory).filter((s): s is string => s !== null && s !== ''),
  );
  const fixed = fixedSubcategories(source.category);
  if (fixed !== undefined) {
    return fixed
      .filter(([key]) => present.has(key))
      .map(([key, label]) => ({ key, label, text: key }));
  }
  return [...present]
    .sort((a, b) => a.localeCompare(b))
    .map((key) => ({ key, label: null, text: key }));
}

// Case-insensitive text in name, brand, model, SKU and finish.
export function matchesSearch(item: DrawerItem, query: string): boolean {
  const q = query.trim().toLocaleLowerCase();
  if (q === '') return true;
  return [item.name, item.brand, item.model, item.sku, item.finish].some(
    (v) => v !== null && v.toLocaleLowerCase().includes(q),
  );
}

// Cards follow the chip order (Q-0774 for the fixed groups; unknown and typed sub-categories after), then the
// picker's order (sub-category, width, name).
function subOrder(item: DrawerItem): number {
  const fixed = fixedSubcategories(item.category);
  const i = fixed === undefined ? -1 : fixed.findIndex(([key]) => key === item.subcategory);
  return i === -1 ? Number.MAX_SAFE_INTEGER : i;
}

export type DrawerResult = {
  // The cards, in chip order, then sub-category, width, name.
  shown: DrawerItem[];
  // Items in the active category or collection (the footer's "of M").
  total: number;
  chips: SubChip[];
};

export function filterDrawer(
  items: readonly DrawerItem[],
  filter: DrawerFilter,
  ctx: DrawerContext,
): DrawerResult {
  const inSource = sourceItems(visibleItems(items, ctx), filter.source, ctx);
  const chips = subChips(inSource, filter.source);
  const sub = chips.some((c) => c.key === filter.sub) ? filter.sub : null;
  const shown = inSource
    .filter((i) => sub === null || i.subcategory === sub)
    .filter((i) => !filter.leadTime || isShortLead(i))
    .filter((i) => matchesSearch(i, filter.query))
    .sort((a, b) => subOrder(a) - subOrder(b) || compareItems(a, b));
  return { shown, total: inSource.length, chips };
}

// EZD-1608: the rule moved to lib/catalog/placed-items.ts, so the save route's price snapshot reads the same links.
export { placedCatalogItemIds } from '../../lib/catalog/placed-items';
