'use client';
// EZD-3147 (2.5D build spec "Flow of one render" step 1; "Screen layout": "Main canvas"; AC-EZD-3147-2;
// vault/build/assumptions/EZD-3147.md "Canvas shows the pick"): a bundle render's canvas. The 3D scene (the scene-3d
// feature's, drawn by the editor's one renderer under this part, editor/features/render.tsx) is shown from the picked
// camera: a saved view's stored camera, a preset's or the 3D tab's. When the canvas first has the scene it keeps the
// 3D tab's camera (cameras.ts tabCameraFor) and puts it back when it goes, so the 3D tab keeps its own camera. No step
// bar: the Style step belongs to the AI path.
import { useEffect, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import type { ValueStore } from '../../editor/shared/value-store';
import { useT } from '../../lib/messages';
import type { Scene3d } from '../scene-3d/scene';
import type { RenderSetupState } from './angle';
import { cameraOfAngle, savedCameraFrom, tabCameraFor } from './cameras';
import { useWantScene } from './RenderSetup';
import type { Scene3dParts } from './scene-3d-link';
import type { SetupData } from './setup-data';
import { useSetup } from './StepBar';
import styles from './RenderSetup.module.css';

export function BundleCanvas({
  setup,
  data,
  scene,
  parts,
  renders = null,
}: {
  setup: ValueStore<RenderSetupState>;
  data: SetupData;
  scene: Scene3d | null;
  parts: Scene3dParts | undefined;
  renders?: ReactNode;
}): ReactElement {
  const t = useT();
  const state = useSetup(setup);
  const d = useSyncExternalStore(data.subscribe, data.get, data.get);
  useWantScene(true);
  const camera = cameraOfAngle(state.angle, d.views.list);
  const key = camera === null ? null : JSON.stringify(camera);
  const tab = tabCameraFor(setup);
  // The 3D tab's camera, kept while the canvas has the scene, and put back after.
  useEffect(() => {
    if (scene === null || parts === undefined) return;
    const nav = scene.navigation;
    const before = parts.viewCameraOf(nav.state());
    tab.set(before);
    return () => {
      nav.restore(savedCameraFrom(before));
      tab.set(null);
    };
  }, [scene, parts, tab]);
  // The scene from the pick, once the 3D tab's camera is kept (the effect above runs first).
  useEffect(() => {
    if (scene === null || parts === undefined || key === null) return;
    scene.navigation.restore(savedCameraFrom(JSON.parse(key)));
  }, [scene, parts, key]);
  return (
    <div className={styles.canvas} data-orbit data-testid="render-canvas" data-path="bundle">
      <div
        className={styles.preview}
        data-testid="render-preview"
        data-mode="camera"
        data-camera={key === null ? 'none' : 'picked'}
      >
        {scene === null ? (
          <p className={styles.prompt}>{t('office.render_setup.cameras.updating')}</p>
        ) : state.angle === null ? (
          <p className={styles.prompt} data-testid="render-cameras-prompt">
            {t('office.render_setup.cameras.hint')}
          </p>
        ) : null}
      </div>
      {renders}
    </div>
  );
}
