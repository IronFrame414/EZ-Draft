'use client';
// EZD-1007 (S07 Controls "Apply finish (not in mockup) | Viewport, click a surface with Select | Inspector shows a
// Finish picker; choosing a catalog item applies it as a texture. | Edit model, plus the edit lock."; S07 Decision 4;
// States "Locked / view-only: ... Apply finish disabled"; Q-0214 "controls are hidden, not greyed"; Q-0771 "finish
// picker"; vault/build/assumptions/EZD-1007.md Settled "What Apply finish works on"): the 3D inspector's Finish
// section for the picked wall face, floor, ceiling or top, drawn as the beam inspector's Client selections tile (a
// beam set's finish is its own inspector's Beam finish tile, so it gets no second one here; the menu's Apply finish on
// a beam set opens the picker alone, on Trim and beams). With Edit model and the
// edit lock (`canApply`) the tile opens the catalog picker on the surface's groups and a pick applies the item at
// once through the model store (one undo step, saved as any edit); Remove finish takes it off. Without them the tile
// shows the finish read only.
import { useEffect, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import type { EditorFeatureContext } from '../../editor/features/types';
import type { InspectorPanelProps } from '../inspector-panel';
import { CatalogPicker } from '../../components/catalog/CatalogPicker';
import type { CatalogItem } from '../../lib/catalog/catalog';
import { useT } from '../../lib/messages';
import type { Change, Objects } from '../../editor/model/patches';
import {
  finishChange,
  finishGroups,
  finishOf,
  finishTarget,
  type FinishTarget,
  type Pick3d,
} from './pick-3d';
import styles from './Finish3d.module.css';

export type FinishStore = {
  getState(): { objects: Objects };
  subscribe(listener: () => void): () => void;
  applyEdit(changes: Change[]): unknown;
};

const SURFACE = {
  left: 'office.scene3d_layers.finish.surface.left',
  right: 'office.scene3d_layers.finish.surface.right',
  floor: 'office.scene3d_layers.finish.surface.floor',
  ceiling: 'office.scene3d_layers.finish.surface.ceiling',
  top: 'office.scene3d_layers.finish.surface.top',
} as const;

const surfaceKey = (t: FinishTarget) =>
  t.kind === 'wall' ? SURFACE[t.face] : t.kind === 'beam' ? null : SURFACE[t.kind];

// The names of the catalog items read so far this session (a pick tells its own).
const names = new Map<string, string>();

async function readName(id: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/catalog/${encodeURIComponent(id)}`, {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (res.status !== 200) return null;
    const item = ((await res.json()) as { item?: { name?: unknown } | null }).item;
    return typeof item?.name === 'string' ? item.name : null;
  } catch {
    return null;
  }
}

export function FinishPanel3d({
  pick,
  store,
  canApply,
}: {
  pick: Pick3d;
  store: FinishStore;
  canApply: boolean;
}): ReactElement | null {
  const t = useT();
  const state = useSyncExternalStore(pick.subscribe, pick.get, pick.get);
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const target = finishTarget(state.picked);
  const itemId = target === null ? null : finishOf(objects, target);
  const [, setRead] = useState(0);
  const known = itemId === null || names.has(itemId);
  useEffect(() => {
    if (known || itemId === null) return;
    let live = true;
    void readName(itemId).then((name) => {
      if (name !== null) names.set(itemId, name);
      if (live) setRead((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [known, itemId]);
  if (target === null) return null;
  const open = canApply && state.finishOpen;
  const apply = (id: string | null) => {
    const change = finishChange(store.getState().objects, target, id);
    if (change !== null) store.applyEdit([change]);
  };
  const pickItem = (item: CatalogItem) => {
    names.set(item.id, item.name);
    apply(item.id);
    pick.setFinishOpen(false);
  };
  const label = surfaceKey(target);
  // A beam set's finish shows on its own inspector's Beam finish tile; the menu's Apply finish opens the picker here.
  if (label === null)
    return open ? (
      <section className={styles.section} data-testid="scene-3d-finish" data-surface="beam">
        <CatalogPicker categories={finishGroups(target)} onPick={pickItem} />
      </section>
    ) : null;
  const value =
    itemId === null
      ? t(canApply ? 'office.scene3d_layers.finish.pick' : 'office.scene3d_layers.finish.none')
      : (names.get(itemId) ?? '');
  const tile = (
    <>
      <span className={styles.swatch} aria-hidden="true" data-picked={itemId !== null} />
      <span className={styles.text}>
        <span className={styles.name}>{t(label)}</span>
        <span className={styles.value} data-testid="scene-3d-finish-name">
          {value}
        </span>
      </span>
    </>
  );
  return (
    <section
      className={styles.section}
      data-testid="scene-3d-finish"
      data-surface={target.kind === 'wall' ? target.face : target.kind}
      aria-label={t('office.scene3d_layers.finish.title')}
    >
      <span className={styles.head}>{t('office.scene3d_layers.finish.title')}</span>
      {canApply ? (
        <button
          type="button"
          className={styles.selection}
          data-testid="scene-3d-finish-tile"
          aria-expanded={open}
          onClick={() => pick.setFinishOpen(!open)}
        >
          {tile}
        </button>
      ) : (
        <div className={styles.selection} data-testid="scene-3d-finish-tile">
          {tile}
        </div>
      )}
      {canApply && itemId !== null ? (
        <button
          type="button"
          className={styles.remove}
          data-testid="scene-3d-finish-remove"
          onClick={() => apply(null)}
        >
          {t('office.scene3d_layers.finish.remove')}
        </button>
      ) : null}
      {open ? (
        <CatalogPicker
          categories={finishGroups(target)}
          onPick={pickItem}
        />
      ) : null}
    </section>
  );
}

// EZD-1007: Apply finish needs Edit model and the edit lock.
export const canApplyIn = (ctx: EditorFeatureContext): boolean =>
  ctx.ready?.canEditModel === true && ctx.mayEdit;

// EZD-1007: the 3D inspector part: the same panel as Plan for the picked object (`Panel`, the editor's lazy inspector
// panel, given by the feature: importing it here moved 649 bytes into the editor's first download), then the Finish
// section. Composed here so the editor's
// first download carries none of it (11 Budgets).
// EZD-3055: and the inspector's Open elevation button, which shows the Elevation screen on the item's face.
// EZD-1010: `store` is the model the 3D scene shows (the current design option's, option-view.ts); without it the
// working copy.
export function Inspector3d({
  ctx,
  Panel,
  store,
}: {
  ctx: EditorFeatureContext;
  Panel: (props: InspectorPanelProps) => ReactNode;
  store?: InspectorPanelProps['store'];
}): ReactElement | null {
  const pick = (ctx.own?.get('scene-3d') as { pick?: Pick3d | null } | undefined)?.pick;
  const r = ctx.ready;
  if (!pick || !r) return null;
  const model = store ?? r.session.store;
  // EZD-3055: the Open elevation button, as on the Plan.
  const page = ctx.page;
  return (
    <>
      <Panel
        store={model}
        selection={r.controllers.selection}
        canEdit={ctx.mayEdit}
        drawing={null}
        floors={ctx.floors}
        projectId={ctx.projectId}
        {...(page === undefined ? {} : { elevationPage: page })}
      />
      <FinishPanel3d pick={pick} store={model} canApply={canApplyIn(ctx)} />
    </>
  );
}
