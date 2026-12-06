'use client';
// EZD-1001a (S07 States "Empty": "Draw walls in Plan to see 3D"): over a 3D scene with no geometry on the open
// floor. Read from the scene, so it leaves with the first wall or room and comes back when the last is removed.
// EZD-1002: the scene's navigation (pointer surface, view cube with Home and Fit, hint strip) is drawn with it.
// EZD-1004: and its toolbar (Section, Flip), display mode toggle and section handle.
// EZD-1006 (S07 Permissions "Save view ... Edit model. No edit lock needed."): with the project's saved views and Edit
// model, the toolbar ends with Save view; without Edit model it is hidden (Q-0214).
import { useSyncExternalStore, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import { Navigation3d } from './Navigation3d';
import type { SavedViews } from './saved-views';
import { SaveViewButton } from './SavedViews';
import type { Scene3d } from './scene';
import { Toolbar3d } from './Toolbar3d';
import styles from './Scene3dOverlay.module.css';

export function Scene3dOverlay({
  scene,
  views,
  canEdit = false,
}: {
  scene: Scene3d;
  views?: SavedViews | null;
  canEdit?: boolean;
}): ReactElement {
  const t = useT();
  const empty = useSyncExternalStore(scene.subscribe, scene.isEmpty, scene.isEmpty);
  return (
    <>
      <Navigation3d scene={scene} />
      <Toolbar3d scene={scene}>
        {views && canEdit ? <SaveViewButton views={views} /> : null}
      </Toolbar3d>
      {empty ? (
        <p data-testid="scene-3d-empty" className={styles.empty}>
          {t('office.scene3d.empty')}
        </p>
      ) : null}
    </>
  );
}
