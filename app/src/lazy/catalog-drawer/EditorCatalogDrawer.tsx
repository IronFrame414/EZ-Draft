'use client';

// EZD-1616 (S09 Layout "Catalog drawer (card over the left side of the canvas)", "Canvas: plan, dimmed behind the
// drawer", "status bar adds Catalog count and In project count"; S09 Controls "Close catalog (x) ... canvas returns to
// normal brightness"; assumptions EZD-1601 "How the drawer opens before the rail button exists"): the drawer as the
// editor mounts it. `part="drawer"` is the drawer over the dimmed canvas, with the open project's placed items (the
// live objects in the working copy that link a catalog item); `part="status"` is the status bar's two counts, once the
// open drawer has read the catalog. The counts are kept here, in the lazy module, so the editor's first download holds
// none of it (11 Budgets). Add product is not hosted here yet (vault/build/assumptions/EZD-1616.md).
import { useEffect, useMemo, useSyncExternalStore } from 'react';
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

function Drawer({ projectId, store, onClose }: Extract<EditorCatalogPartProps, { part: 'drawer' }>) {
  const objects = useSyncExternalStore(
    store?.subscribe ?? NO_STORE,
    store ? () => store.getState().objects : NONE,
    store ? () => store.getState().objects : NONE,
  );
  const placedIds = useMemo(
    () => placedCatalogItemIds(objects === null ? [] : objects.values()),
    [objects],
  );
  // A closed drawer's counts leave the status bar with it.
  useEffect(() => () => setCounts(null), []);
  return (
    <div className={styles.host} data-testid="catalog-drawer-host">
      <div className={styles.dim} aria-hidden="true" />
      <div className={styles.card}>
        <CatalogDrawer projectId={projectId} placedIds={placedIds} onClose={onClose} onCounts={setCounts} />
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
