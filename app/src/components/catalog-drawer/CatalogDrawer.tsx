'use client';

// EZD-1601 (S09 Layout "Catalog drawer (card over the left side of the canvas): header, category nav column,
// search + filter bar, product grid, footer line"; S09 Controls; board S09Catalog; AC-EZD-1601-1 "Search filters
// within the active category"; assumptions EZD-1601): the catalog drawer. EZD-1616 mounts it in the editor over
// the dimmed canvas, opened by the rail button and P; until then /dev/catalog?view=drawer shows it. Close and Esc
// call `onClose`. Add product shows only when the host passes `onAddProduct` (EZD-1603) and the member holds
// Edit catalog. EZD-1602: with `cardDrag` the cards whose items become plan objects drag onto the plan.
// EZD-1603 (S09 Controls "Pending product card: Shows spinner, 'Reading [supplier] page', and the product being
// read"): `pending` adds that card at the end of the grid while an Add product read is open.
// EZD-1606 (S09 Controls "Add to catalog | Saves the item; card closes; item appears in grid"): `added` holds the items
// saved from the Add product card since the drawer read the catalog, shown with the rest. Without a `canEditCatalog`
// from the host, Add product follows the read's `may.editCatalog`; `onAddProduct` gets the read's `may`.
// EZD-1610 (S09 States "Offline: browsing cached catalog; Add product and Refresh prices disabled with a 'Needs
// connection' note", "Empty"; S09 Decision 10; AC-EZD-1610-1; vault/build/assumptions/EZD-1610.md Settled rows): offline,
// Add product stays in place but is disabled, described by the "Needs connection" note; the grid shows the kept catalog
// (lib/catalog/drawer-cache.ts) and cards still place. A category or collection with no items shows "No items in this
// category yet." with Add product (Edit catalog); a search or chip that leaves none shows the "0 results" count only.
// EZD-1607 (S09 Controls "Product card | Click: opens item detail/edit"; AC-EZD-1607-1 "Starring an item lists it under
// Standard spec"): a card click calls `onOpenItem` with the read's `may`. An item in `added` with the id of a read item
// replaces it (a save or a star in the item detail), so the grid, the counts and Standard spec show the change at once;
// `removed` holds the items deleted since the read.
// EZD-1608 (S09 Controls "Refresh prices | ... 'In this project' collection", "Price snapshot indicator"; Decision 7;
// vault/build/assumptions/EZD-1608.md Settled "Refresh all"): with `prices` (the open project's) the cards show their
// snapshot line, the snapshotted items count as in this project, and the In this project collection shows Refresh all
// (Edit catalog; disabled offline with the "Needs connection" note) and the change list of every pending result.
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Icon } from '../../components/icon/Icon';
import { AsyncView } from '../../components/states/AsyncView';
import { Skeleton, SkeletonGroup } from '../../components/states/Skeleton';
import {
  CATALOG_CATEGORIES,
  CATEGORY_LABELS,
  isCatalogCategory,
  type CustomCategory,
  type ItemCategory,
  type DrawerCatalog,
  type DrawerItem,
  type DrawerMay,
} from '../../lib/catalog/catalog';
import { loadDrawerCatalog, type DrawerCacheKey } from '../../lib/catalog/drawer-cache';
import { useT } from '../../lib/messages';
import { useOnline } from '../../lib/network';
import type { MessageKey } from '../../server/messages/catalog';
import { refreshCatalogLists } from './catalog-lists';
import { type CatalogCounts } from './CatalogStatusItems';
import {
  DRAWER_COLLECTIONS,
  filterDrawer,
  inProject,
  navCounts,
  visibleItems,
  type DrawerCollection,
  type DrawerContext,
  type DrawerSource,
} from './drawer-filter';
import { CATEGORY_ICONS, CUSTOM_CATEGORY_ICON, ProductCard, type CardDrag } from './ProductCard';
import { RefreshPrices, type PriceChecksState } from './PriceChecks';
import styles from './CatalogDrawer.module.css';
import type { IconName } from '../../components/icon/icon-names.generated';

const COLLECTION_LABELS: Readonly<Record<DrawerCollection, MessageKey>> = {
  in_project: 'office.catalog_drawer.collection.in_project',
  recent: 'office.catalog_drawer.collection.recent',
  standard: 'office.catalog_drawer.collection.standard',
};
const COLLECTION_ICONS: Readonly<Record<DrawerCollection, IconName>> = {
  in_project: 'home_work',
  recent: 'schedule',
  standard: 'star',
};

// The drawer's pending card (S09 "Pending product card"): the supplier and the product being read.
export type PendingRead = { supplier: string; product: string };

export type CatalogDrawerProps = {
  // The open project (null on the test page).
  projectId: string | null;
  // Catalog items linked by a live object in the working copy (placedCatalogItemIds).
  placedIds?: ReadonlySet<string>;
  onClose: () => void;
  onAddProduct?: (may: DrawerMay) => void;
  canEditCatalog?: boolean;
  // EZD-1606: items saved since the read. EZD-1607: also items changed since the read (replacing the read's).
  added?: readonly DrawerItem[];
  // EZD-1607: a card click opens the item detail; items deleted since the read.
  onOpenItem?: (item: DrawerItem, may: DrawerMay) => void;
  removed?: ReadonlySet<string>;
  // The status bar counts, each time they change.
  onCounts?: (counts: CatalogCounts) => void;
  // Today, for Recently added (tests pass a fixed day).
  now?: Date;
  initialCategory?: ItemCategory;
  // EZD-1603: the member's own running Add product read.
  pending?: PendingRead | null;
  // EZD-1602: set when the member may place now (Edit model, the edit lock, the plan shown): what a card drag carries.
  cardDrag?: CardDrag;
  // EZD-1610: the member and company the read is kept under for offline browsing; none keeps nothing.
  cacheKey?: DrawerCacheKey | null;
  // EZD-1610: the browser's connection (tests pass it; the drawer reads the browser's).
  online?: boolean;
  // EZD-1608: the open project's price snapshots and checks (usePriceChecks); none on the test page without a project.
  prices?: PriceChecksState | null;
};

export type CatalogDrawerViewProps = CatalogDrawerProps & { catalog: DrawerCatalog };

const NO_IDS: ReadonlySet<string> = new Set();
const NO_ITEMS: readonly DrawerItem[] = [];
const NO_CUSTOM: readonly CustomCategory[] = [];

export function CatalogDrawerView({
  catalog,
  projectId,
  placedIds = NO_IDS,
  onClose,
  onAddProduct,
  canEditCatalog: canEditProp,
  added = NO_ITEMS,
  onOpenItem,
  removed = NO_IDS,
  onCounts,
  now,
  initialCategory,
  pending = null,
  cardDrag,
  online: onlineProp,
  prices = null,
}: CatalogDrawerViewProps) {
  const t = useT();
  const browserOnline = useOnline();
  const online = onlineProp ?? browserOnline;
  const offlineNoteId = useId();
  // EZD-1608 (S09 "Collection row: In this project | Shows items placed in or snapshotted to this project"): the items
  // snapshotted to the project count as in it.
  const snapshots = prices?.snapshots;
  const inIds = useMemo(
    () => (snapshots === undefined || snapshots.size === 0 ? placedIds : new Set([...placedIds, ...snapshots.keys()])),
    [placedIds, snapshots],
  );
  const ctx: DrawerContext = useMemo(
    () => ({
      projectId,
      placedIds: inIds,
      now: now ?? new Date(),
      recentWindowDays: catalog.recentlyAddedWindow,
    }),
    [projectId, inIds, now, catalog.recentlyAddedWindow],
  );
  // The "In plan" tag stays the placed items only (EZD-1606): a snapshot alone does not put an item in the plan.
  const planCtx: DrawerContext = useMemo(() => ({ ...ctx, placedIds }), [ctx, placedIds]);
  const may: DrawerMay = catalog.may ?? { editCatalog: false, seeSellPrices: false };
  const canEditCatalog = canEditProp ?? may.editCatalog;
  const marked = prices?.discontinued;
  const all = useMemo(() => {
    const items =
      marked === undefined || marked.size === 0
        ? catalog.items
        : catalog.items.map((i) => (marked.has(i.id) ? { ...i, discontinued: true as const } : i));
    if (added.length === 0 && removed.size === 0) return items;
    const latest = new Map(added.map((a) => [a.id, a]));
    const read = new Set(catalog.items.map((i) => i.id));
    return [
      ...items.map((i) => latest.get(i.id) ?? i),
      ...[...latest.values()].filter((a) => !read.has(a.id)),
    ].filter((i) => !removed.has(i.id));
  }, [catalog.items, added, removed, marked]);
  const visible = useMemo(() => visibleItems(all, ctx), [all, ctx]);
  const counts = useMemo(() => navCounts(visible, ctx), [visible, ctx]);

  const [source, setSource] = useState<DrawerSource>(() => ({
    kind: 'category',
    category:
      initialCategory ??
      CATALOG_CATEGORIES.find((c) => counts.categories[c] > 0) ??
      CATALOG_CATEGORIES[0],
  }));
  const [sub, setSub] = useState<string | null>(null);
  const [leadTime, setLeadTime] = useState(false);
  const [query, setQuery] = useState('');

  const result = useMemo(
    () => filterDrawer(all, { source, sub, leadTime, query }, ctx),
    [all, source, sub, leadTime, query, ctx],
  );

  useEffect(() => {
    onCounts?.({ products: visible.length, placed: counts.collections.in_project });
  }, [onCounts, visible.length, counts.collections.in_project]);

  // S09 "Esc also closes".
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // A new category or collection starts with All (its chips are its own).
  const choose = (next: DrawerSource) => {
    setSource(next);
    setSub(null);
    setLeadTime(false);
  };
  const isActive = (s: DrawerSource) =>
    s.kind === source.kind &&
    (s.kind === 'category'
      ? source.kind === 'category' && s.category === source.category
      : source.kind === 'collection' && s.collection === source.collection);

  // EZD-1609: the company's custom categories follow the standard ones, by name.
  const customCategories = catalog.customCategories ?? NO_CUSTOM;
  const sourceLabel =
    source.kind === 'collection'
      ? t(COLLECTION_LABELS[source.collection])
      : isCatalogCategory(source.category)
        ? t(CATEGORY_LABELS[source.category])
        : (customCategories.find((c) => c.key === source.category)?.name ?? '');
  const shown = result.shown.length;
  const allOn = sub === null && !leadTime;
  const { name, sharedWith } = catalog.library;
  const showAdd = onAddProduct !== undefined && canEditCatalog;
  const empty = result.total === 0 && pending === null;

  return (
    <section
      className={styles.drawer}
      data-testid="catalog-drawer"
      aria-label={t('office.catalog_drawer.region')}
    >
      <header className={styles.header}>
        <div className={styles.heading}>
          <h2 className={styles.title}>{t('office.catalog_drawer.title')}</h2>
          <p className={styles.library} data-testid="catalog-drawer-library">
            {sharedWith === 1
              ? t('office.catalog_drawer.library_one', { name })
              : t('office.catalog_drawer.library', { name, count: sharedWith })}
          </p>
        </div>
        {showAdd ? (
          <span className={styles.addWrap}>
            <button
              type="button"
              className={styles.addProduct}
              data-testid="catalog-drawer-add-product"
              disabled={!online}
              aria-describedby={online ? undefined : offlineNoteId}
              onClick={() => onAddProduct?.(may)}
            >
              <Icon name="add_link" size={18} />
              {t('office.catalog_drawer.add_product')}
            </button>
            {online ? null : (
              <span
                id={offlineNoteId}
                className={styles.offlineNote}
                data-testid="catalog-drawer-needs-connection"
              >
                {t('office.catalog_drawer.needs_connection')}
              </span>
            )}
          </span>
        ) : null}
        <button
          type="button"
          className={styles.close}
          data-testid="catalog-drawer-close"
          aria-label={t('office.catalog_drawer.close')}
          title={t('office.catalog_drawer.close')}
          onClick={onClose}
        >
          <Icon name="close" size={20} />
        </button>
      </header>
      <div className={styles.body}>
        <nav className={styles.nav} aria-label={t('office.catalog.categories')}>
          {CATALOG_CATEGORIES.map((c) => {
            const s: DrawerSource = { kind: 'category', category: c };
            return (
              <NavRow
                key={c}
                testId={`catalog-drawer-category-${c}`}
                icon={CATEGORY_ICONS[c]}
                label={t(CATEGORY_LABELS[c])}
                count={counts.categories[c]}
                on={isActive(s)}
                onClick={() => choose(s)}
              />
            );
          })}
          {customCategories.map((c) => {
            const s: DrawerSource = { kind: 'category', category: c.key };
            return (
              <NavRow
                key={c.key}
                testId="catalog-drawer-category-custom"
                dataKey={c.key}
                icon={CUSTOM_CATEGORY_ICON}
                label={c.name}
                count={counts.custom[c.key] ?? 0}
                on={isActive(s)}
                onClick={() => choose(s)}
              />
            );
          })}
          <h3 className={styles.navHead}>{t('office.catalog_drawer.collections')}</h3>
          {DRAWER_COLLECTIONS.map((c) => {
            const s: DrawerSource = { kind: 'collection', collection: c };
            return (
              <NavRow
                key={c}
                testId={`catalog-drawer-collection-${c}`}
                icon={COLLECTION_ICONS[c]}
                label={t(COLLECTION_LABELS[c])}
                count={counts.collections[c]}
                on={isActive(s)}
                onClick={() => choose(s)}
              />
            );
          })}
          <p className={styles.hint}>{t('office.catalog_drawer.drag_hint')}</p>
        </nav>
        <div className={styles.main}>
          <div className={styles.searchRow}>
            <Icon name="search" size={18} />
            <input
              type="search"
              className={styles.search}
              data-testid="catalog-drawer-search"
              aria-label={t('office.catalog_drawer.search')}
              placeholder={t('office.catalog_drawer.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <span
              className={styles.results}
              data-testid="catalog-drawer-results"
              aria-live="polite"
            >
              {shown === 1
                ? t('office.catalog_drawer.results_one')
                : t('office.catalog_drawer.results', { count: shown })}
            </span>
          </div>
          <div
            className={styles.chips}
            role="group"
            aria-label={t('office.catalog_drawer.filters')}
          >
            <Chip
              testId="catalog-drawer-chip-all"
              on={allOn}
              label={t('office.catalog_drawer.chip_all')}
              onClick={() => {
                setSub(null);
                setLeadTime(false);
              }}
            />
            {result.chips.map((c) => (
              <Chip
                key={c.key}
                testId={`catalog-drawer-chip-${c.key}`}
                on={sub === c.key}
                label={c.label === null ? c.text : t(c.label)}
                onClick={() => setSub(sub === c.key ? null : c.key)}
              />
            ))}
            <Chip
              testId="catalog-drawer-chip-lead-time"
              on={leadTime}
              label={t('office.catalog_drawer.chip_lead_time')}
              onClick={() => setLeadTime(!leadTime)}
            />
          </div>
          {empty ? (
            <div className={styles.empty} data-testid="catalog-drawer-empty">
              <p className={styles.emptyText}>{t('office.catalog_drawer.empty')}</p>
              {showAdd ? (
                <button
                  type="button"
                  className={styles.addProduct}
                  data-testid="catalog-drawer-empty-add-product"
                  disabled={!online}
                  aria-describedby={online ? undefined : offlineNoteId}
                  onClick={() => onAddProduct?.(may)}
                >
                  <Icon name="add_link" size={18} />
                  {t('office.catalog_drawer.add_product')}
                </button>
              ) : null}
            </div>
          ) : null}
          {prices !== null && source.kind === 'collection' && source.collection === 'in_project' ? (
            <div className={styles.refreshAll}>
              <RefreshPrices
                state={prices}
                target={{ all: true, names: new Map(all.map((i) => [i.id, i.name])) }}
                canEdit={canEditCatalog}
                online={online}
              />
            </div>
          ) : null}
          <ul className={styles.grid} data-testid="catalog-drawer-grid">
            {result.shown.map((item) => (
              <li key={item.id}>
                <ProductCard
                  item={item}
                  inPlan={inProject(item, planCtx)}
                  drag={cardDrag}
                  onOpen={onOpenItem === undefined ? undefined : () => onOpenItem(item, may)}
                  snapshot={snapshots?.get(item.id)}
                />
              </li>
            ))}
            {pending !== null ? (
              <li>
                <article
                  className={`${styles.card} ${styles.pending}`}
                  data-testid="catalog-drawer-pending"
                >
                  <div className={styles.pendingSpin} aria-hidden="true">
                    <Icon name="autorenew" size={28} />
                  </div>
                  <span className={styles.pendingTitle} data-testid="catalog-drawer-pending-title">
                    {t('office.catalog_drawer.pending', { supplier: pending.supplier })}
                  </span>
                  <span
                    className={styles.pendingProduct}
                    data-testid="catalog-drawer-pending-product"
                  >
                    {pending.product}
                  </span>
                </article>
              </li>
            ) : null}
          </ul>
          <footer className={styles.footer}>
            <span data-testid="catalog-drawer-shown">
              {t('office.catalog_drawer.shown', { label: sourceLabel, shown, total: result.total })}
            </span>
            <span className={styles.internal}>{t('office.catalog_drawer.prices_internal')}</span>
          </footer>
        </div>
      </div>
    </section>
  );
}

function NavRow(p: {
  testId: string;
  // EZD-1609: a custom category's key.
  dataKey?: string;
  icon: IconName;
  label: string;
  count: number;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={p.on ? `${styles.navRow} ${styles.on}` : styles.navRow}
      aria-pressed={p.on}
      data-testid={p.testId}
      data-key={p.dataKey}
      onClick={p.onClick}
    >
      <Icon name={p.icon} size={18} />
      <span className={styles.navLabel}>{p.label}</span>
      <span className={styles.count}>{p.count}</span>
    </button>
  );
}

function Chip(p: { testId: string; on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className={p.on ? `${styles.chip} ${styles.chipOn}` : styles.chip}
      aria-pressed={p.on}
      data-testid={p.testId}
      onClick={p.onClick}
    >
      {p.label}
    </button>
  );
}

// Loads GET /api/catalog?view=drawer, then shows the drawer. EZD-1610: offline, or when the request throws, the
// answer kept under `cacheKey` is shown (lib/catalog/drawer-cache.ts).
export function CatalogDrawer(props: CatalogDrawerProps) {
  const tenantId = props.cacheKey?.tenantId;
  const appUserId = props.cacheKey?.appUserId;
  // EZD-1609: the cards' pick lists (custom categories, suppliers, allowance categories) are read again for this opening.
  useEffect(() => refreshCatalogLists(), []);
  const load = useCallback(
    (signal: AbortSignal) =>
      loadDrawerCatalog(
        tenantId !== undefined && appUserId !== undefined ? { tenantId, appUserId } : null,
        { signal, online: typeof navigator === 'undefined' ? true : navigator.onLine },
      ),
    [tenantId, appUserId],
  );
  return (
    <AsyncView
      load={load}
      skeleton={
        <SkeletonGroup count={4}>
          <Skeleton height="32px" />
        </SkeletonGroup>
      }
      errorMessage="office.catalog.load_failed"
    >
      {(catalog) => <CatalogDrawerView catalog={catalog} {...props} />}
    </AsyncView>
  );
}
