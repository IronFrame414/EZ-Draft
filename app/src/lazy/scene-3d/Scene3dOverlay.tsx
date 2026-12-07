'use client';
// EZD-1001a (S07 States "Empty": "Draw walls in Plan to see 3D"): over a 3D scene with no geometry on the open
// floor. Read from the scene, so it leaves with the first wall or room and comes back when the last is removed.
// EZD-1002: the scene's navigation (pointer surface, view cube with Home and Fit, hint strip) is drawn with it.
// EZD-1004: and its toolbar (Section, Flip), display mode toggle and section handle.
// EZD-1006 (S07 Permissions "Save view ... Edit model. No edit lock needed."): with the project's saved views and Edit
// model, the toolbar ends with Save view; without Edit model it is hidden (Q-0214).
// EZD-1003: the company key map (walk keys, U) for the navigation; the walk camera stands at the company's
// walk_eye_height, re-read on a defaults resync; the camera and its eye height field are drawn into the status bar's
// end (Status3d), from here so the editor entry carries none of it (11 rule 7; EZD-120c's 500,000-byte budget).
// EZD-1015: the lighter mode's warning (MemoryWarning) while it is on.
// EZD-1012: the Measure tool's drawing and keys (Measure3d), over the navigation surface.
import { useEffect, useSyncExternalStore, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { useDefault, type DefaultReader } from '../../editor/shared/use-default';
import type { ProjectDefaults } from '../../editor/project-defaults';
import type { ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import { useT } from '../../lib/messages';
import { Measure3d } from './Measure3d';
import { MemoryWarning } from './MemoryWarning';
import { Navigation3d } from './Navigation3d';
import type { SavedViews } from './saved-views';
import { SaveViewButton } from './SavedViews';
import type { Scene3d } from './scene';
import { Status3d } from './Status3d';
import { Toolbar3d } from './Toolbar3d';
import styles from './Scene3dOverlay.module.css';

const noSubscribe = () => () => {};
const findStatusEnd = () =>
  document.querySelector('[data-shell-region="status-bar"] [data-status="end"]');

// EZD-1003: the company's walk eye height (registry walk_eye_height); null while not read.
const readEyeHeight: DefaultReader<number | null> = (d) => {
  const v = d['walk_eye_height'];
  return typeof v === 'number' && v > 0 ? v : null;
};

export function Scene3dOverlay({
  scene,
  views,
  canEdit = false,
  bindings,
  defaults,
}: {
  scene: Scene3d;
  views?: SavedViews | null;
  canEdit?: boolean;
  bindings?: ShortcutBindings;
  defaults?: Pick<ProjectDefaults, 'get' | 'subscribe'> | null;
}): ReactElement {
  const t = useT();
  const eyeHeight = useDefault(defaults, readEyeHeight);
  useEffect(() => {
    if (eyeHeight !== null) scene.navigation.setEyeHeight(eyeHeight);
  }, [scene, eyeHeight]);
  // The status bar's end (components/shell/StatusBar.tsx), which the 3D screen leaves empty.
  const statusEnd = useSyncExternalStore(noSubscribe, findStatusEnd, () => null);
  const empty = useSyncExternalStore(scene.subscribe, scene.isEmpty, scene.isEmpty);
  return (
    <>
      <Navigation3d scene={scene} bindings={bindings} />
      <Measure3d scene={scene} bindings={bindings} />
      <Toolbar3d scene={scene}>
        {views && canEdit ? <SaveViewButton views={views} /> : null}
      </Toolbar3d>
      <MemoryWarning scene={scene} />
      {statusEnd ? createPortal(<Status3d scene={scene} />, statusEnd) : null}
      {empty ? (
        <p data-testid="scene-3d-empty" className={styles.empty}>
          {t('office.scene3d.empty')}
        </p>
      ) : null}
    </>
  );
}
