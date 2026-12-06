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
import { useSyncExternalStore, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { useT } from '../../lib/messages';
import touch from '../../styles/touch.module.css';
import { LAYER_SWATCH, type LayerId } from './layers';
import type { SavedViews } from './saved-views';
import { SavedViewsList } from './SavedViews';
import type { Scene3d } from './scene';
import styles from './Layers3d.module.css';

const NAME = {
  walls: 'office.scene3d_layers.row.walls',
  ceiling: 'office.scene3d_layers.row.ceiling',
  beams: 'office.scene3d_layers.row.beams',
  cabinets: 'office.scene3d_layers.row.cabinets',
  fixtures: 'office.scene3d_layers.row.fixtures',
  lighting: 'office.scene3d_layers.row.lighting',
  demo: 'office.scene3d_layers.row.demo',
  scan: 'office.scene3d_layers.row.scan',
} as const satisfies Record<LayerId, string>;

export function Layers3d({ scene }: { scene: Scene3d }): ReactElement {
  const t = useT();
  const rows = useSyncExternalStore(scene.layers.subscribe, scene.layers.list, scene.layers.list);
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
      </ul>
      {failed ? (
        <p className={styles.failed} data-testid="scene-3d-layer-scan-failed" role="alert">
          {t('office.ceiling.editor.scan_failed')}
        </p>
      ) : null}
    </section>
  );
}

export function Panel3d({
  scene,
  views,
  canEdit = false,
}: {
  scene: Scene3d;
  views?: SavedViews | null;
  canEdit?: boolean;
}): ReactElement {
  const t = useT();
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
