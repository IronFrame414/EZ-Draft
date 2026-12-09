'use client';
// EZD-1106 (S08 Layout "Left panel: 'Angle · Pick the camera first'; Saved views grid (thumbnails); 'Or use': Model view
// (orbit), Current 3D camera (Use), Site photo drop zone, previously uploaded photos"; S08 Controls "Saved view tile"
// "Picks that camera_view as the angle. Check mark on chosen tile.", "Model view (orbit)", "Current 3D camera · Use"
// "Uses the camera from the 3D tab as the angle (shows mode, angle, room). | No save prompt", "Uploaded photo row";
// S08 States "No saved views and no photos: left panel shows 'Save a view in 3D or add a site photo'"; board S08Render;
// vault/build/assumptions/EZD-1106.md Settled "Current 3D camera Use", "Which photos are listed"): the Render screen's
// left panel. EZD-1117: the footer's Allowance left (RenderSetup.tsx AllowanceFoot).
import { useSyncExternalStore, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import type { ValueStore } from '../../editor/shared/value-store';
import { useT } from '../../lib/messages';
import type { ModeLine } from '../scene-3d/saved-views';
import type { Scene3d } from '../scene-3d/scene';
import type { Scene3dParts } from './scene-3d-link';
import { chooseAngle, shortDay, type RenderSetupState } from './angle';
import { AllowanceFoot, stillOf } from './RenderSetup';
import type { SetupData } from './setup-data';
import { SitePhotoDrop } from './SitePhotoDrop';
import { useSetup } from './StepBar';
import styles from './RenderSetup.module.css';

const noSubscribe = () => () => {};

export function useModeText(line: ModeLine | null): string | null {
  const t = useT();
  if (line === null) return null;
  if (line.key === 'orbit')
    return t('office.scene3d_layers.views.mode_orbit', { angle: line.angle });
  if (line.key === 'walk') return t('office.scene3d_layers.views.mode_walk', { eye: line.eye });
  return t('office.scene3d_layers.views.mode_ortho');
}

// The 3D tab's camera now, as its mode line (a string, so the snapshot is stable between camera moves).
function useCurrentCamera(scene: Scene3d | null, parts: Scene3dParts | undefined): ModeLine | null {
  const read = (): string | null =>
    scene === null || parts === undefined
      ? null
      : JSON.stringify(parts.modeLineOf(parts.viewCameraOf(scene.navigation.state())));
  const text = useSyncExternalStore(scene ? scene.navigation.subscribe : noSubscribe, read, read);
  return text === null ? null : (JSON.parse(text) as ModeLine);
}

export function AnglePanel({
  setup,
  data,
  scene,
  parts,
}: {
  setup: ValueStore<RenderSetupState>;
  data: SetupData;
  scene: Scene3d | null;
  /** The 3D module's camera helpers; there while the scene is. */
  parts: Scene3dParts | undefined;
}): ReactElement {
  const t = useT();
  const state = useSetup(setup);
  const d = useSyncExternalStore(data.subscribe, data.get, data.get);
  const angle = state.angle;
  const camera = useModeText(useCurrentCamera(scene, parts));
  const live = scene !== null && parts !== undefined ? { scene, parts } : null;
  const views = d.views;
  const photos = d.photos;
  const nothing =
    views.status === 'ready' &&
    views.list.length === 0 &&
    photos.status === 'ready' &&
    photos.list.length === 0;
  return (
    <div className={styles.panel} data-testid="render-angle-panel">
      <div className={styles.head}>
        <h2 className={styles.title}>{t('office.render_setup.angle.title')}</h2>
        <p className={styles.hint} data-testid="render-angle-hint">
          {t('office.render_setup.angle.hint')}
        </p>
      </div>
      {nothing ? (
        <p className={styles.empty} data-testid="render-angle-empty">
          {t('office.render_setup.angle.empty')}
        </p>
      ) : null}
      <section className={styles.section} aria-labelledby="render-views-title">
        <h3 id="render-views-title" className={styles.label}>
          {t('office.scene3d_layers.views.title')}
        </h3>
        {views.status === 'failed' ? (
          <p className={styles.error} role="alert">
            {t('office.scene3d_layers.views.load_failed')}{' '}
            <button type="button" className={styles.link} onClick={() => void data.loadViews()}>
              {t('common.retry')}
            </button>
          </p>
        ) : views.list.length > 0 ? (
          <ul className={styles.tiles} data-testid="render-views">
            {views.list.map((v) => {
              const chosen = angle?.kind === 'view' && angle.cameraViewId === v.id;
              return (
                <li key={v.id}>
                  <button
                    type="button"
                    className={styles.tile}
                    aria-pressed={chosen}
                    data-testid="render-view-tile"
                    onClick={() =>
                      setup.set(
                        chooseAngle(setup.get(), {
                          kind: 'view',
                          cameraViewId: v.id,
                          name: v.name,
                        }),
                      )
                    }
                  >
                    {v.thumbUrl ? (
                      <img src={v.thumbUrl} alt="" />
                    ) : (
                      <span className={styles.tileBlank} />
                    )}
                    <span className={styles.tileName}>
                      {chosen ? <Icon name="check_circle" size={14} /> : null}
                      {v.name}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>
      <section className={styles.section} aria-labelledby="render-or-use-title">
        <h3 id="render-or-use-title" className={styles.label}>
          {t('office.render_setup.angle.or_use')}
        </h3>
        <button
          type="button"
          className={styles.row}
          aria-pressed={state.orbit}
          data-testid="render-model-view"
          onClick={() => setup.set({ ...setup.get(), orbit: !setup.get().orbit })}
        >
          <Icon name="rotate_right" size={20} />
          <span className={styles.rowText}>
            {t('office.render_setup.model_view')}
            <span className={styles.rowSub}>{t('office.render_setup.model_view_mode')}</span>
          </span>
        </button>
        <div className={styles.row} data-testid="render-current-camera">
          <Icon name="photo_camera" size={20} />
          <span className={styles.rowText}>
            {t('office.render_setup.current_camera')}
            <span className={styles.rowSub}>
              {camera ?? t('office.render_setup.current_camera_none')}
            </span>
          </span>
          <button
            type="button"
            className={styles.small}
            disabled={live === null}
            data-testid="render-current-camera-use"
            onClick={() => {
              if (live === null) return;
              // EZD-1109: the shaded model as drawn from this camera now, the guide image Generate uploads. An angle
              // chosen while the still is drawn wins.
              const camera = live.parts.viewCameraOf(live.scene.navigation.state());
              const was = setup.get().angle;
              void stillOf(live.scene).then((still) => {
                if (setup.get().angle !== was) return;
                setup.set(
                  chooseAngle(setup.get(), { kind: 'camera', source: 'current3d', camera, still }),
                );
              });
            }}
          >
            {t('office.render_setup.use')}
          </button>
        </div>
        {photos.canUpload ? <SitePhotoDrop data={data} /> : null}
        {photos.status === 'failed' ? (
          <p className={styles.error} role="alert">
            {t('office.render_setup.photos_failed')}{' '}
            <button type="button" className={styles.link} onClick={() => void data.loadPhotos()}>
              {t('common.retry')}
            </button>
          </p>
        ) : null}
        {photos.list.map((p) => {
          const chosen = angle?.kind === 'photo' && angle.sitePhotoId === p.id;
          const day = shortDay(p.createdAt);
          return (
            <button
              key={p.id}
              type="button"
              className={styles.row}
              aria-pressed={chosen}
              data-testid="render-photo-row"
              onClick={() =>
                setup.set(
                  chooseAngle(setup.get(), {
                    kind: 'photo',
                    sitePhotoId: p.id,
                    name: p.name,
                    displayUrl: p.displayUrl,
                    createdAt: p.createdAt,
                  }),
                )
              }
            >
              {p.displayUrl ? (
                <img className={styles.rowThumb} src={p.displayUrl} alt="" />
              ) : (
                <span className={styles.rowThumb} />
              )}
              <span className={styles.rowText}>
                {p.name}
                <span className={styles.rowSub}>
                  {p.usedAsBefore ? t('office.render_setup.photo.used', { date: day }) : day}
                </span>
              </span>
            </button>
          );
        })}
      </section>
      <span className={styles.allowanceSpacer} />
      <AllowanceFoot setup={setup} data={data} />
    </div>
  );
}
