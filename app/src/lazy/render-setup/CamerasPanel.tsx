'use client';
// EZD-3147 (2.5D build spec "Flow of one render" step 1: "the user picks a camera (saved views, presets, or the current
// 3D view) and a quality level, then presses Render"; "Screen layout": "Left panel: ... cameras in Render";
// AC-EZD-3147-1, -2; vault/build/assumptions/EZD-3147.md): a bundle render's left panel. Three groups of buttons:
// Saved views (the project's camera views by name), Presets (presets.ts, one per room corner) and Current 3D view (the
// 3D tab's camera as the Render canvas found it, cameras.ts tabCameraFor). Each is a plain button, so Tab reaches it and
// Enter or Space picks it; the pick is pressed (aria-pressed). The canvas shows the scene from the pick (BundleCanvas).
import { useSyncExternalStore, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import type { ValueStore } from '../../editor/shared/value-store';
import { useT } from '../../lib/messages';
import type { ModeLine, ViewCamera } from '../scene-3d/saved-views';
import { chooseAngle, type RenderSetupState } from './angle';
import { useModeText } from './AnglePanel';
import { isPicked } from './cameras';
import type { CameraPreset } from './presets';
import { AllowanceFoot } from './RenderSetup';
import type { SetupData } from './setup-data';
import { useSetup } from './StepBar';
import styles from './RenderSetup.module.css';

const noSubscribe = () => () => {};
const nothing = () => null;

export function CamerasPanel({
  setup,
  data,
  presets,
  tabCamera,
  modeLineOf,
}: {
  setup: ValueStore<RenderSetupState>;
  data: SetupData;
  presets: readonly CameraPreset[];
  /** The 3D tab's camera (cameras.ts tabCameraFor); null until the scene is in. */
  tabCamera: ValueStore<ViewCamera | null> | null;
  /** The 3D module's mode line helper, for the Current 3D view's second line; there while the scene is. */
  modeLineOf?: ((v: ViewCamera) => ModeLine) | undefined;
}): ReactElement {
  const t = useT();
  const state = useSetup(setup);
  const d = useSyncExternalStore(data.subscribe, data.get, data.get);
  const current = useSyncExternalStore(
    tabCamera?.subscribe ?? noSubscribe,
    tabCamera?.get ?? nothing,
    tabCamera?.get ?? nothing,
  );
  const mode = useModeText(current !== null && modeLineOf ? modeLineOf(current) : null);
  const angle = state.angle;
  const views = d.views;
  const pick = (next: Parameters<typeof chooseAngle>[1]) => setup.set(chooseAngle(setup.get(), next));
  return (
    <div className={styles.panel} data-testid="render-cameras-panel">
      <div className={styles.head}>
        <h2 className={styles.title}>{t('office.render_setup.cameras.title')}</h2>
        <p className={styles.hint} data-testid="render-cameras-hint">
          {t('office.render_setup.cameras.hint')}
        </p>
      </div>
      <section className={styles.section} aria-labelledby="render-cameras-views">
        <h3 id="render-cameras-views" className={styles.label}>
          {t('office.render_setup.cameras.saved_views')}
        </h3>
        {views.status === 'failed' ? (
          <p className={styles.error} role="alert">
            {t('office.scene3d_layers.views.load_failed')}{' '}
            <button type="button" className={styles.link} onClick={() => void data.loadViews()}>
              {t('common.retry')}
            </button>
          </p>
        ) : views.status === 'ready' && views.list.length === 0 ? (
          <p className={styles.hint} data-testid="render-cameras-no-views">
            {t('office.render_setup.cameras.no_views')}
          </p>
        ) : (
          <ul className={styles.cameraList} data-testid="render-camera-views">
            {views.list.map((v) => {
              const on = isPicked(angle, { view: v.id });
              return (
                <li key={v.id}>
                  <button
                    type="button"
                    className={styles.row}
                    aria-pressed={on}
                    data-testid="render-camera-view"
                    onClick={() => pick({ kind: 'view', cameraViewId: v.id, name: v.name })}
                  >
                    {v.thumbUrl ? (
                      <img className={styles.rowThumb} src={v.thumbUrl} alt="" />
                    ) : (
                      <span className={styles.rowThumb} />
                    )}
                    <span className={styles.rowText}>{v.name}</span>
                    {on ? <Icon name="check_circle" size={16} /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className={styles.section} aria-labelledby="render-cameras-presets">
        <h3 id="render-cameras-presets" className={styles.label}>
          {t('office.render_setup.cameras.presets')}
        </h3>
        {presets.length === 0 ? (
          <p className={styles.hint} data-testid="render-cameras-no-presets">
            {t('office.render_setup.cameras.no_presets')}
          </p>
        ) : (
          <ul className={styles.cameraList} data-testid="render-camera-presets">
            {presets.map((p) => {
              const on = isPicked(angle, { preset: p.id });
              const name = t('office.render_setup.cameras.preset_name', {
                room: p.roomName,
                n: p.corner,
              });
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className={styles.row}
                    aria-pressed={on}
                    data-testid="render-camera-preset"
                    data-preset={p.id}
                    onClick={() =>
                      pick({
                        kind: 'camera',
                        source: 'preset',
                        camera: p.camera,
                        presetId: p.id,
                        name,
                      })
                    }
                  >
                    <Icon name="photo_camera" size={20} />
                    <span className={styles.rowText}>{name}</span>
                    {on ? <Icon name="check_circle" size={16} /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className={styles.section} aria-labelledby="render-cameras-current">
        <h3 id="render-cameras-current" className={styles.label}>
          {t('office.render_setup.cameras.current')}
        </h3>
        <button
          type="button"
          className={styles.row}
          aria-pressed={isPicked(angle, 'current3d')}
          disabled={current === null}
          data-testid="render-camera-current"
          onClick={() => {
            const camera = tabCamera?.get() ?? null;
            if (camera !== null) pick({ kind: 'camera', source: 'current3d', camera });
          }}
        >
          <Icon name="my_location" size={20} />
          <span className={styles.rowText}>
            {t('office.render_setup.cameras.current')}
            <span className={styles.rowSub}>
              {mode ?? t('office.render_setup.cameras.current_none')}
            </span>
          </span>
          {isPicked(angle, 'current3d') ? <Icon name="check_circle" size={16} /> : null}
        </button>
      </section>
      <span className={styles.allowanceSpacer} />
      <AllowanceFoot setup={setup} data={data} />
    </div>
  );
}
