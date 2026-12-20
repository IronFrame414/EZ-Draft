'use client';
// EZD-1005 (S07 Layout "Left panel: ... Layers (visibility, opacity)"; Controls "Layer row visibility", "Layer opacity
// (e.g. Ceiling 50%)", "Scan mesh layer (not in mockup)"; board S07ThreeD; Q-0500, Q-0775; vault/build/assumptions/
// EZD-1005.md): the 3D left panel's Layers list, as the board draws it: a swatch, the row's name, its opacity value
// and an eye. A click on the value steps the row's opacity 100 → 75 → 50 → 25%; the eye shows or hides the row. A
// hidden row is greyed with the crossed eye, as the board's Demo. Display only, never saved. `Panel3d` is the whole 3D
// left panel once the scene is in: the rows, and "Model synced with plan" at its foot (editor/features/scene-3d.tsx
// shows "Updating from plan" before).
// EZD-1006 (S07 Layout "Left panel: Saved views (count, thumbnail list), Layers"): the panel's Saved views list sits
// above the Layers rows when the editor gives it the project's saved views.
// EZD-1007 (S07 Controls "Right-click object ... Hide"; vault/build/assumptions/EZD-1007.md Settled "Right-click menu
// and lock": "Hide: session only, 'Show hidden ({n})' in Layers"): while objects are hidden, a button under the rows
// shows them all again.
// EZD-1022 (Q-0776; vault/build/assumptions/EZD-1022.md Settled "Wording for Josh"; Open rows): a row per floor
// (one with one floor) after the type rows, named by the floor's name, with the same value and eye: the eye hides
// that floor's objects only, the value steps its opacity. Its swatch is an empty outline. `Panel3d` gives the scene
// the company's Defaults wall height (registry wall_height), for a floor with no height typed and no walls.
// EZD-3042 (AC-EZD-3042-1; spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers"): the type
// rows are the ten model layers with the Plan's names and order, then Ceiling, Faux beams and Scan mesh (layers.ts).
import { useEffect, useSyncExternalStore, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import type { EditorFeatureContext } from '../../editor/features/types';
import { useT } from '../../lib/messages';
import { useDefault, type DefaultReader } from '../../editor/shared/use-default';
import touch from '../../styles/touch.module.css';
import { MODEL_LAYER_NAME_KEYS } from '../../editor/layers/model-layer-names';
import { LAYER_SWATCH, type LayerId } from './layers';
import type { SavedViews } from './saved-views';
import { SavedViewsList } from './SavedViews';
import type { Scene3d } from './scene';
import styles from './Layers3d.module.css';

// EZD-3042: the ten model layers by the Plan's names (editor/layers/model-layer-names.ts), then Ceiling, Faux beams
// and Scan mesh by their own.
const NAME = {
  ...MODEL_LAYER_NAME_KEYS,
  ceiling: 'office.scene3d_layers.row.ceiling',
  beams: 'office.scene3d_layers.row.beams',
  scan: 'office.scene3d_layers.row.scan',
} as const satisfies Record<LayerId, string>;

// EZD-1022: the company's wall height (registry wall_height); null while not read.
const readWallHeight: DefaultReader<number | null> = (d) => {
  const v = d['wall_height'];
  return typeof v === 'number' && v > 0 ? v : null;
};

export function Layers3d({ scene }: { scene: Scene3d }): ReactElement {
  const t = useT();
  const rows = useSyncExternalStore(scene.layers.subscribe, scene.layers.list, scene.layers.list);
  const floorRows = useSyncExternalStore(
    scene.layers.subscribe,
    scene.layers.floors,
    scene.layers.floors,
  );
  const loading = useSyncExternalStore(
    scene.layers.subscribe,
    scene.layers.scanLoading,
    scene.layers.scanLoading,
  );
  const failed = useSyncExternalStore(
    scene.layers.subscribe,
    scene.layers.scanFailed,
    scene.layers.scanFailed,
  );
  const hidden = useSyncExternalStore(scene.hidden.subscribe, scene.hidden.count, scene.hidden.count);
  return (
    <section className={styles.layers} data-testid="scene-3d-layers" aria-labelledby="scene-3d-layers-title">
      <h2 id="scene-3d-layers-title" className={styles.title}>
        {t('office.scene3d_layers.title')}
      </h2>
      <ul className={styles.list}>
        {rows.map((row) => {
          const name = t(NAME[row.id]);
          const percent = Math.round(row.opacity * 100);
          return (
            <li
              key={row.id}
              className={`${styles.row} ${row.visible ? '' : styles.off}`}
              data-testid={`scene-3d-layer-${row.id}`}
              data-visible={row.visible ? 'true' : 'false'}
              aria-busy={row.id === 'scan' && loading ? true : undefined}
            >
              <span
                className={styles.swatch}
                style={{ background: `var(${LAYER_SWATCH[row.id]})` }}
                aria-hidden="true"
              />
              <span className={styles.name}>{name}</span>
              <button
                type="button"
                className={`${styles.value} ${percent === 100 ? styles.full : ''} ${touch.target}`}
                data-testid={`scene-3d-layer-opacity-${row.id}`}
                aria-label={t('office.scene3d_layers.opacity', { layer: name, percent })}
                onClick={() => scene.layers.cycleOpacity(row.id)}
              >
                {t('office.scene3d_layers.percent', { percent })}
              </button>
              <button
                type="button"
                className={`${styles.eye} ${touch.target}`}
                data-testid={`scene-3d-layer-eye-${row.id}`}
                aria-pressed={row.visible}
                aria-label={t(
                  row.visible ? 'office.scene3d_layers.hide' : 'office.scene3d_layers.show',
                  { layer: name },
                )}
                onClick={() => scene.layers.set(row.id, { visible: !row.visible })}
              >
                <Icon name={row.visible ? 'visibility' : 'visibility_off'} size={18} />
              </button>
            </li>
          );
        })}
        {floorRows.map((row) => {
          const percent = Math.round(row.opacity * 100);
          return (
            <li
              key={row.id}
              className={`${styles.row} ${row.visible ? '' : styles.off}`}
              data-testid={`scene-3d-floor-${row.id}`}
              data-visible={row.visible ? 'true' : 'false'}
            >
              <span className={`${styles.swatch} ${styles.floorSwatch}`} aria-hidden="true" />
              <span className={styles.name}>{row.name}</span>
              <button
                type="button"
                className={`${styles.value} ${percent === 100 ? styles.full : ''} ${touch.target}`}
                data-testid={`scene-3d-floor-opacity-${row.id}`}
                aria-label={t('office.scene3d_layers.opacity', { layer: row.name, percent })}
                onClick={() => scene.layers.cycleFloorOpacity(row.id)}
              >
                {t('office.scene3d_layers.percent', { percent })}
              </button>
              <button
                type="button"
                className={`${styles.eye} ${touch.target}`}
                data-testid={`scene-3d-floor-eye-${row.id}`}
                aria-pressed={row.visible}
                aria-label={t(
                  row.visible ? 'office.scene3d_layers.hide' : 'office.scene3d_layers.show',
                  { layer: row.name },
                )}
                onClick={() => scene.layers.setFloor(row.id, { visible: !row.visible })}
              >
                <Icon name={row.visible ? 'visibility' : 'visibility_off'} size={18} />
              </button>
            </li>
          );
        })}
      </ul>
      {/* EZD-3042: Show hidden and the scan message in their own foot, under the (now longer) rows. */}
      <div className={styles.foot} data-testid="scene-3d-layers-foot">
        {hidden > 0 ? (
          <button
            type="button"
            className={`${styles.showHidden} ${touch.target}`}
            data-testid="scene-3d-show-hidden"
            onClick={() => scene.hidden.showAll()}
          >
            {t('office.scene3d_layers.show_hidden', { n: hidden })}
          </button>
        ) : null}
        {failed ? (
          <p className={styles.failed} data-testid="scene-3d-layer-scan-failed" role="alert">
            {t('office.ceiling.editor.scan_failed')}
          </p>
        ) : null}
      </div>
    </section>
  );
}

export function Panel3d({
  scene,
  views,
  canEdit = false,
  ctx,
}: {
  scene: Scene3d;
  views?: SavedViews | null;
  canEdit?: boolean;
  // EZD-1007: the editor's feature context; with it the saved views and Edit model are read from it (the editor
  // entry's size, 11 Budgets).
  ctx?: EditorFeatureContext;
}): ReactElement {
  const t = useT();
  const wallHeight = useDefault(ctx?.defaults, readWallHeight);
  useEffect(() => {
    if (wallHeight !== null) scene.setWallHeight(wallHeight);
  }, [scene, wallHeight]);
  if (ctx !== undefined) {
    views = (ctx.own?.get('scene-3d') as { views?: SavedViews | null } | undefined)?.views ?? null;
    canEdit = ctx.ready?.canEditModel === true;
  }
  return (
    <>
      <div className={styles.body} data-testid="scene-3d-panel">
        {views ? <SavedViewsList views={views} canEdit={canEdit} /> : null}
        <Layers3d scene={scene} />
      </div>
      <p className={styles.sync} data-testid="scene-3d-sync" role="status">
        {t('office.scene3d.synced')}
      </p>
    </>
  );
}
