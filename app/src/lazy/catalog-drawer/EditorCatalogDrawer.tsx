'use client';

// EZD-1616 (S09 Layout "Catalog drawer (card over the left side of the canvas)", "Canvas: plan, dimmed behind the
// drawer", "status bar adds Catalog count and In project count"; S09 Controls "Close catalog (x) ... canvas returns to
// normal brightness"; assumptions EZD-1601 "How the drawer opens before the rail button exists"): the drawer as the
// editor mounts it. `part="drawer"` is the drawer over the dimmed canvas, with the open project's placed items (the
// live objects in the working copy that link a catalog item); `part="status"` is the status bar's two counts, once the
// open drawer has read the catalog. The counts are kept here, in the lazy module, so the editor's first download holds
// none of it (11 Budgets). Add product is not hosted here yet (vault/build/assumptions/EZD-1616.md).
// EZD-1602 (S09 Controls "Product card drag | Grid to canvas | Drag onto plan places the item."): with a `place` target
// (the member may edit and the plan shows) the cards drag, and a card dropped on the canvas around the drawer places
// its item at that point. The host covers the plan region exactly, so a point in it is a plan region point.
// EZD-1606 (S09 Controls "Add product | Drawer header | Opens the Add product card", "Add and place | Saves the item and
// starts placement on the plan at the cursor | Requires Edit model and edit lock in addition to Edit catalog"; Layout
// "Add product card: floats over the right side of the canvas"; vault/build/assumptions/EZD-1606.md Settled "Add and
// place"): the drawer hosts Add product (shown with Edit catalog, read from the drawer's own read). A saved item joins
// the grid; Add and place then hides the drawer and its dim and the item follows the cursor over the plan: a click
// places it as a card drop there does (one edit, selected) and brings the drawer back; Esc cancels. A click that
// places nothing shows the drop's message and keeps the item at the cursor.
// EZD-1610 (S09 States "Offline: browsing cached catalog"; vault/build/assumptions/EZD-1610.md): `cacheKey` (the open
// session's member and company) keeps the drawer's read on the device for offline browsing.
// EZD-1607 (S09 Controls "Product card | Click: opens item detail/edit"; Decision 8; AC-EZD-1607-1): a card click opens
// the item detail card where the Add product card floats (one of the two at a time). A save or a star there replaces the
// item in the grid; Delete takes it out.
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type MouseEvent,
} from 'react';
import { dropCatalogItem } from '../../editor/catalog/catalog-drop';
import { CATALOG_CARD_DRAG, CATALOG_DRAG_TYPE, catalogDragText } from '../../editor/catalog/catalog-place';
import type { DrawerItem, DrawerMay } from '../../lib/catalog/catalog';
import type { DrawerCacheKey } from '../../lib/catalog/drawer-cache';
import { useT } from '../../lib/messages';
import { AddProductCard, type PendingRead } from './AddProductCard';
import { ItemDetailCard } from '../../components/catalog-drawer/ItemDetailCard';
import { usePriceChecks } from '../../components/catalog-drawer/PriceChecks';
import { catalogDropTarget } from '../../editor/catalog/drop-target-of';
import type { EditorFeatureContext } from '../../editor/features/types';
import type { ModelStore } from '../../editor/model/model-store';
import { CatalogDrawer } from '../../components/catalog-drawer/CatalogDrawer';
import { CatalogStatusItems, type CatalogCounts } from '../../components/catalog-drawer/CatalogStatusItems';
import { placedCatalogItemIds } from '../../components/catalog-drawer/drawer-filter';
import styles from './EditorCatalogDrawer.module.css';

export type EditorCatalogPartProps =
  | {
      part: 'drawer';
      projectId: string;
      // The open session's model store; null while the editor reopens.
      store: ModelStore | null;
      onClose: () => void;
      // EZD-1602: the editor context a dropped card places its item from; no target while the member may not place
      // (cards do not drag then).
      placeFrom?: EditorFeatureContext | null;
      // EZD-1610: the member and company the drawer's read is kept under; null while the editor is not ready.
      cacheKey?: DrawerCacheKey | null;
    }
  | { part: 'status' };

// The open drawer's counts (one drawer is open at a time); null while none has read the catalog.
let counts: CatalogCounts | null = null;
const listeners = new Set<() => void>();
const setCounts = (next: CatalogCounts | null) => {
  counts = next;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const getCounts = () => counts;

const NO_STORE = () => () => {};
const NONE = () => null;

function Drawer({
  projectId,
  store,
  onClose,
  placeFrom = null,
  cacheKey = null,
}: Extract<EditorCatalogPartProps, { part: 'drawer' }>) {
  const t = useT();
  const card = useRef<HTMLDivElement>(null);
  const place = placeFrom === null ? null : catalogDropTarget(placeFrom);
  // EZD-1606: the open Add product card (with what the member may do), its running read, the items saved, and the
  // item being placed at the cursor (its drag text and name).
  const [adding, setAdding] = useState<DrawerMay | null>(null);
  const [pending, setPending] = useState<PendingRead | null>(null);
  const [added, setAdded] = useState<readonly DrawerItem[]>([]);
  // EZD-1607: the open item detail (with whether the member may edit it) and the items deleted since the read.
  const [detail, setDetail] = useState<{ itemId: string; canEdit: boolean } | null>(null);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(() => new Set());
  const upsert = (item: DrawerItem) => setAdded((a) => [...a.filter((i) => i.id !== item.id), item]);
  const [placing, setPlacing] = useState<{ text: string; name: string } | null>(null);
  // EZD-1608: the project's price snapshots and checks, shared by the grid (Refresh all, snapshot lines) and the detail.
  const prices = usePriceChecks({ projectId });
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const placingNow = placing !== null && place !== null;
  // The member may no longer place (the lock went, the view changed): the placement ends (set while rendering, as React
  // adjusts state on a changed input).
  if (place === null && placing !== null) setPlacing(null);
  useEffect(() => {
    if (!placingNow) return;
    // Esc ends the placement only (the drawer's own Esc closes the drawer).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setPlacing(null);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [placingNow]);
  const onSaved = (item: DrawerItem, andPlace: boolean) => {
    upsert(item);
    const text = andPlace ? catalogDragText(item) : null;
    if (text !== null) {
      setCursor(null);
      setPlacing({ text, name: item.name });
    }
  };
  const regionPoint = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onPlaceClick = (e: MouseEvent<HTMLDivElement>) => {
    if (placing === null || place === null) return;
    if (dropCatalogItem(place, placing.text, regionPoint(e)) !== null) setPlacing(null);
  };
  const objects = useSyncExternalStore(
    store?.subscribe ?? NO_STORE,
    store ? () => store.getState().objects : NONE,
    store ? () => store.getState().objects : NONE,
  );
  // EZD-1602: each object's data (status, attributes) is what the rule reads, not the stored value around it.
  const placedIds = useMemo(
    () => placedCatalogItemIds(objects === null ? [] : Array.from(objects.values(), (v) => v.data)),
    [objects],
  );
  // A closed drawer's counts leave the status bar with it.
  useEffect(() => () => setCounts(null), []);
  // A card over the canvas (not over the drawer card itself) may drop.
  const onCanvas = (e: DragEvent<HTMLDivElement>) =>
    place !== null &&
    e.dataTransfer.types.includes(CATALOG_DRAG_TYPE) &&
    !(e.target instanceof Node && card.current?.contains(e.target));
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!onCanvas(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!onCanvas(e) || place === null) return;
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    dropCatalogItem(place, e.dataTransfer.getData(CATALOG_DRAG_TYPE), {
      x: e.clientX - r.left,
      y: e.clientY - r.top,
    });
  };
  return (
    <div
      className={styles.host}
      data-testid="catalog-drawer-host"
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {placingNow ? null : <div className={styles.dim} aria-hidden="true" />}
      <div className={styles.card} ref={card} hidden={placingNow}>
        <CatalogDrawer
          projectId={projectId}
          placedIds={placedIds}
          onClose={onClose}
          onCounts={setCounts}
          cacheKey={cacheKey}
          cardDrag={place !== null ? CATALOG_CARD_DRAG : undefined}
          prices={prices}
          onAddProduct={(may) => {
            setDetail(null);
            setAdding(may);
          }}
          pending={pending}
          added={added}
          removed={removed}
          onOpenItem={(item, may) => {
            setAdding(null);
            setDetail({ itemId: item.id, canEdit: may.editCatalog });
          }}
        />
      </div>
      {adding !== null ? (
        <div className={styles.addCard}>
          <AddProductCard
            projectId={projectId}
            onClose={() => setAdding(null)}
            onPending={setPending}
            seeSellPrices={adding.seeSellPrices}
            canPlace={place !== null}
            onSaved={onSaved}
          />
        </div>
      ) : null}
      {detail !== null ? (
        <div className={styles.addCard}>
          <ItemDetailCard
            key={detail.itemId}
            itemId={detail.itemId}
            canEdit={detail.canEdit}
            onClose={() => setDetail(null)}
            onChanged={upsert}
            onDeleted={(id) => setRemoved((r) => new Set([...r, id]))}
            prices={prices}
          />
        </div>
      ) : null}
      {placingNow ? (
        <div
          className={styles.placing}
          data-testid="catalog-placing"
          onMouseMove={(e) => setCursor(regionPoint(e))}
          onClick={onPlaceClick}
        >
          <div
            className={styles.placingLabel}
            role="status"
            style={cursor === null ? undefined : { left: cursor.x + 14, top: cursor.y + 14 }}
          >
            {t('office.catalog_drawer.placing', { name: placing.name })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Status() {
  const shown = useSyncExternalStore(subscribe, getCounts, getCounts);
  return shown === null ? null : <CatalogStatusItems {...shown} />;
}

export function EditorCatalogPart(props: EditorCatalogPartProps) {
  return props.part === 'drawer' ? <Drawer {...props} /> : <Status />;
}
