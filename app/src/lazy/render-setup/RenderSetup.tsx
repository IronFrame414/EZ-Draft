'use client';
// EZD-1106 (S08 Layout "Canvas: step bar (1 Angle, 2 Style, 3 Generate); preview area ...; labels ('Before · site
// photo', ..., 'For illustration; drawings govern')"; S08 Controls "Model view (orbit) | Makes the preview area an
// orbitable model view (same controls as 07). Orbit, then press Use this angle.", "Save angle | Preview area, in Model
// view | Saves the current orbit angle as a named view. | Edit model."; S08 States "No angle chosen: ... left panel
// prompt 'Pick the camera first'"; AC-EZD-1106-2 "a HEIC upload shows as Before in Chrome"): the Render screen's
// canvas for Step 1. In Model view the 3D scene is drawn by the editor's one renderer under this part (the render
// feature shows it, editor/features/render.tsx) and the 3D tab's pointer surface (Navigation3d) orbits it. With a site
// photo the preview shows its JPEG display copy as Before. The After side and the split are EZD-1107's.
import { useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { previewLink } from '../../editor/inspector/preview-3d';
import type { ValueStore } from '../../editor/shared/value-store';
import type { ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import { useT } from '../../lib/messages';
import type { SavedViews } from '../scene-3d/saved-views';
import type { Scene3d } from '../scene-3d/scene';
import { chooseAngle, shortDay, type Angle, type RenderSetupState } from './angle';
import type { Scene3dParts } from './scene-3d-link';
import type { SetupData } from './setup-data';
import { StepBar, useSetup } from './StepBar';
import styles from './RenderSetup.module.css';

/** The chosen angle's name (Step 1 and the status bar). */
export function useAngleName(angle: Angle | null): string | null {
  const t = useT();
  if (angle === null) return null;
  if (angle.kind !== 'camera') return angle.name;
  return t(
    angle.source === 'model'
      ? 'office.render_setup.angle.name.model'
      : 'office.render_setup.angle.name.current3d',
  );
}

// Asks the 3D module for its scene (made on the first press of 3D otherwise), once its link is there.
function useWantScene(want: boolean): void {
  const link = useSyncExternalStore(previewLink.subscribe, previewLink.get, previewLink.get);
  useEffect(() => {
    if (want) link?.want();
  }, [want, link]);
}

function SaveAngle({
  views,
  data,
  setup,
}: {
  views: SavedViews;
  data: SetupData;
  setup: ValueStore<RenderSetupState>;
}): ReactElement {
  const t = useT();
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (name === null) {
    return (
      <button
        type="button"
        className={styles.small}
        data-testid="render-save-angle"
        onClick={() => {
          setFailed(false);
          setName(
            t('office.scene3d_layers.views.name_default', { n: data.get().views.list.length + 1 }),
          );
        }}
      >
        {t('office.render_setup.save_angle')}
      </button>
    );
  }
  return (
    <form
      className={styles.orbitBar}
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        void views.save(name).then(async (ok) => {
          setBusy(false);
          if (!ok) {
            setFailed(true);
            return;
          }
          const id = views.state().selected;
          await data.loadViews();
          const saved = data.get().views.list.find((v) => v.id === id);
          setName(null);
          if (saved) {
            setup.set(
              chooseAngle(setup.get(), { kind: 'view', cameraViewId: saved.id, name: saved.name }),
            );
          }
        });
      }}
    >
      <input
        className={styles.nameInput}
        aria-label={t('office.scene3d_layers.views.name_label')}
        value={name}
        maxLength={80}
        onChange={(e) => setName(e.currentTarget.value)}
        data-testid="render-save-angle-name"
      />
      <button type="submit" className={styles.primary} disabled={busy}>
        {t('office.render_setup.save_angle')}
      </button>
      <button type="button" className={styles.small} onClick={() => setName(null)}>
        {t('common.cancel')}
      </button>
      {failed ? (
        <span className={styles.error} role="alert">
          {t('office.scene3d_layers.views.save_failed')}
        </span>
      ) : null}
    </form>
  );
}

function Preview({ angle, views }: { angle: Angle | null; views: SetupData }): ReactElement {
  const t = useT();
  const d = useSyncExternalStore(views.subscribe, views.get, views.get);
  if (angle === null) {
    return (
      <div className={styles.preview} data-testid="render-preview">
        <p className={styles.prompt}>{t('office.render_setup.angle.hint')}</p>
      </div>
    );
  }
  if (angle.kind === 'photo') {
    return (
      <div className={styles.preview} data-testid="render-preview">
        {angle.displayUrl ? (
          <img
            src={angle.displayUrl}
            alt={angle.name}
            data-testid="render-before"
            onError={() => void views.refreshPhoto(angle.sitePhotoId)}
          />
        ) : (
          <p className={styles.prompt}>{t('office.render_setup.preview.processing')}</p>
        )}
        <span className={styles.previewLabel} data-testid="render-before-label">
          {t('office.render_setup.preview.before_photo', {
            date: shortDay(angle.createdAt),
          })}
        </span>
        <span className={styles.disclaimer}>{t('office.render_setup.preview.disclaimer')}</span>
      </div>
    );
  }
  const thumb =
    angle.kind === 'view'
      ? (d.views.list.find((v) => v.id === angle.cameraViewId)?.thumbUrl ?? null)
      : null;
  return (
    <div className={styles.preview} data-testid="render-preview">
      {thumb ? <img src={thumb} alt="" /> : null}
      <span className={styles.disclaimer}>{t('office.render_setup.preview.disclaimer')}</span>
    </div>
  );
}

export function RenderCanvas({
  setup,
  data,
  scene,
  parts,
  views,
  canSaveAngle,
  bindings,
}: {
  setup: ValueStore<RenderSetupState>;
  data: SetupData;
  scene: Scene3d | null;
  parts: Scene3dParts | undefined;
  views: SavedViews | null;
  canSaveAngle: boolean;
  bindings: ShortcutBindings | undefined;
}): ReactElement {
  const t = useT();
  const state = useSetup(setup);
  const name = useAngleName(state.angle);
  useWantScene(state.orbit);
  const orbit = state.orbit;
  const live = scene !== null && parts !== undefined ? { scene, parts } : null;
  return (
    <div
      className={styles.canvas}
      data-orbit={orbit ? true : undefined}
      data-testid="render-canvas"
    >
      <StepBar setup={setup} angleName={name} />
      {orbit ? (
        <>
          <div className={styles.preview} data-testid="render-preview" data-mode="orbit">
            {live !== null ? (
              <div className={styles.orbitSurface}>
                <live.parts.Navigation3d scene={live.scene} {...(bindings ? { bindings } : {})} />
              </div>
            ) : (
              <p className={styles.prompt}>{t('office.scene3d.updating')}</p>
            )}
          </div>
          <div className={styles.orbitBar}>
            <button
              type="button"
              className={styles.primary}
              disabled={live === null}
              data-testid="render-use-angle"
              onClick={() => {
                if (live === null) return;
                setup.set(
                  chooseAngle(setup.get(), {
                    kind: 'camera',
                    source: 'model',
                    camera: live.parts.viewCameraOf(live.scene.navigation.state()),
                  }),
                );
              }}
            >
              {t('office.render_setup.use_angle')}
            </button>
            {canSaveAngle && views !== null ? (
              <SaveAngle views={views} data={data} setup={setup} />
            ) : null}
          </div>
        </>
      ) : (
        <Preview angle={state.angle} views={data} />
      )}
    </div>
  );
}

export function AngleStatus({
  setup,
}: {
  setup: ValueStore<RenderSetupState>;
}): ReactElement | null {
  const t = useT();
  const state = useSetup(setup);
  const name = useAngleName(state.angle);
  if (name === null) return null;
  return (
    <span className={styles.statusItem} data-testid="render-status-angle">
      <span className={styles.statusKey}>{t('office.render_setup.status.angle')}</span>
      {name}
    </span>
  );
}
