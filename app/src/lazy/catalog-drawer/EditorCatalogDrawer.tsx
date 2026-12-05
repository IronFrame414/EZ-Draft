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
import { useEffect, useMemo, useRef, useSyncExternalStore, type DragEvent } from 'react';
import { dropCatalogItem } from '../../editor/catalog/catalog-drop';
import { CATALOG_DRAG_TYPE } from '../../editor/catalog/catalog-place';
import { catalogDropTarget } from '../../editor/catalog/drop-target-of';
import type { EditorFeatureContext } from '../../editor/features/types';
import type { ModelStore } from '../../editor/model/model-store';
import { CatalogDrawer } from './CatalogDrawer';
import { CatalogStatusItems, type CatalogCounts } from './CatalogStatusItems';
import { placedCatalogItemIds } from './drawer-filter';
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
}: Extract<EditorCatalogPartProps, { part: 'drawer' }>) {
  const card = useRef<HTMLDivElement>(null);
  const place = placeFrom === null ? null : catalogDropTarget(placeFrom);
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
      <div className={styles.dim} aria-hidden="true" />
      <div className={styles.card} ref={card}>
        <CatalogDrawer
          projectId={projectId}
          placedIds={placedIds}
          onClose={onClose}
          onCounts={setCounts}
          canPlace={place !== null}
        />
      </div>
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
