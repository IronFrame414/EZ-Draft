'use client';
// EZD-1106 (S08 Layout "Canvas: step bar (1 Angle, 2 Style, 3 Generate); preview area ...; labels ('Before · site
// photo', ..., 'For illustration; drawings govern')"; S08 Controls "Model view (orbit) | Makes the preview area an
// orbitable model view (same controls as 07). Orbit, then press Use this angle.", "Save angle | Preview area, in Model
// view | Saves the current orbit angle as a named view. | Edit model."; S08 States "No angle chosen: ... left panel
// prompt 'Pick the camera first'"; AC-EZD-1106-2 "a HEIC upload shows as Before in Chrome"): the Render screen's
// canvas for Step 1. In Model view the 3D scene is drawn by the editor's one renderer under this part (the render
// feature shows it, editor/features/render.tsx) and the 3D tab's pointer surface (Navigation3d) orbits it. With a site
// photo the preview shows its JPEG display copy as Before. The After side and the split are EZD-1107's.
// EZD-1117 (S08 Render spend "Left panel footer, status bar | Dollars spent against the company allowance. | Read only.";
// board S08 "Allowance left $42.50 · auto-refills" and status bar "$42.50 allowance"): the allowance, shown only when
// the route sent it (See company costs and an allowance set). The footer reads it again each time a render of the page's
// list finishes, so the figure follows the charge made at completion.
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import { previewLink } from '../../editor/inspector/preview-3d';
import type { ValueStore } from '../../editor/shared/value-store';
import type { ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import { useT } from '../../lib/messages';
import type { SavedViews } from '../scene-3d/saved-views';
import type { Scene3d } from '../scene-3d/scene';
import type { AlignRoom } from './align-room';
import { alignmentFor } from './alignment';
import { chooseAngle, type Angle, type RenderSetupState } from './angle';
import { directOf } from './direct';
import { isRunning, rendersListFor } from './renders-list';
import { formatUsd } from './tiers';
import { scenePicker, type PickModel } from './model-pick';
import type { Scene3dParts } from './scene-3d-link';
import type { SetupData } from './setup-data';
import { SplitPreview } from './SplitPreview';
import { StepBar, useSetup } from './StepBar';
import styles from './RenderSetup.module.css';

/** The chosen angle's name (Step 1 and the status bar). */
export function useAngleName(angle: Angle | null): string | null {
  const t = useT();
  if (angle === null) return null;
  if (angle.kind !== 'camera') return angle.name;
  // EZD-3147: a preset has its own name (its room and corner).
  if (angle.source === 'preset') return angle.name ?? null;
  return t(
    angle.source === 'model'
      ? 'office.render_setup.angle.name.model'
      : 'office.render_setup.angle.name.current3d',
  );
}

// Asks the 3D module for its scene (made on the first press of 3D otherwise), once its link is there.
export function useWantScene(want: boolean): void {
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

function Preview({
  angle,
  setup,
  data,
  room,
  pickModel,
}: {
  angle: Angle | null;
  setup: ValueStore<RenderSetupState>;
  data: SetupData;
  room: AlignRoom | null;
  pickModel: PickModel | null;
}): ReactElement {
  const t = useT();
  if (angle === null) {
    return (
      <div className={styles.preview} data-testid="render-preview">
        <p className={styles.prompt}>{t('office.render_setup.angle.hint')}</p>
      </div>
    );
  }
  return <SplitPreview angle={angle} setup={setup} data={data} room={room} pickModel={pickModel} />;
}

// EZD-1107: the shaded model as drawn now (Model view, just before Use this angle hands the renderer back), as a
// page-local image for the After side; null when no frame comes. EZD-1109: also the Current 3D camera's, as the guide
// image Generate uploads.
export async function stillOf(scene: Scene3d): Promise<string | null> {
  try {
    const frame = await scene.afterFrame((gl) => {
      const src = gl.domElement;
      const c = document.createElement('canvas');
      c.width = src.width;
      c.height = src.height;
      const g = c.getContext('2d');
      if (g === null) throw new Error('render_setup.still_2d');
      g.drawImage(src, 0, 0);
      return g.getImageData(0, 0, c.width, c.height);
    });
    const c = document.createElement('canvas');
    c.width = frame.width;
    c.height = frame.height;
    c.getContext('2d')?.putImageData(frame, 0, 0);
    const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', 0.85));
    return blob === null ? null : URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export function RenderCanvas({
  setup,
  data,
  scene,
  parts,
  views,
  canSaveAngle,
  bindings,
  room = null,
  renders = null,
}: {
  setup: ValueStore<RenderSetupState>;
  data: SetupData;
  scene: Scene3d | null;
  parts: Scene3dParts | undefined;
  views: SavedViews | null;
  canSaveAngle: boolean;
  bindings: ShortcutBindings | undefined;
  /** EZD-1107: the room Align to model's handles stand for (align-room.ts). */
  room?: AlignRoom | null;
  /** EZD-1110: the Renders list under the preview. */
  renders?: ReactNode;
}): ReactElement {
  const t = useT();
  const state = useSetup(setup);
  const name = useAngleName(state.angle);
  // EZD-1108: Tap surface on a model angle picks from the 3D scene, so it asks for the scene too.
  const tapOnModel =
    directOf(state).tool === 'tap' && state.angle !== null && state.angle.kind !== 'photo';
  // EZD-1115 (Settled "visible_object_ids at request"): the Generate press's object-id pass runs on the scene, so a
  // saved view or an aligned photo asks for it too (a Model view angle was chosen from it already).
  const idPass =
    state.angle?.kind === 'view' || (alignmentFor(state)?.camera ?? null) !== null;
  useWantScene(state.orbit || tapOnModel || idPass);
  const pickModel = useMemo(() => (scene === null ? null : scenePicker(scene)), [scene]);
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
                const camera = live.parts.viewCameraOf(live.scene.navigation.state());
                void stillOf(live.scene).then((still) => {
                  setup.set(
                    chooseAngle(setup.get(), { kind: 'camera', source: 'model', camera, still }),
                  );
                });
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
        <Preview angle={state.angle} setup={setup} data={data} room={room} pickModel={pickModel} />
      )}
      {renders}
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

/** The allowance left, null while hidden. */
function useAllowanceLeft(data: SetupData): number | null {
  const d = useSyncExternalStore(data.subscribe, data.get, data.get);
  return d.allowance?.leftUsd ?? null;
}

const noList = () => () => {};

/** The left panel footer (board S08 "Allowance left · $42.50 · auto-refills"). */
export function AllowanceFoot({
  setup,
  data,
}: {
  setup: ValueStore<RenderSetupState>;
  data: SetupData;
}): ReactElement | null {
  const t = useT();
  const left = useAllowanceLeft(data);
  const list = data.projectId === undefined ? null : rendersListFor(data.projectId, setup);
  const running = useSyncExternalStore(
    list?.subscribe ?? noList,
    () => list?.get().rows.filter(isRunning).length ?? 0,
    () => 0,
  );
  const before = useRef(running);
  useEffect(() => {
    // A render finished (charged at completion): read the allowance again.
    if (running < before.current) void data.loadAllowance?.();
    before.current = running;
  }, [running, data]);
  if (left === null) return null;
  return (
    <div className={styles.allowanceFoot} data-testid="render-allowance-left">
      <span>{t('office.render_setup.allowance_left')}</span>
      <span className={styles.allowanceValue}>
        {t('office.render_setup.allowance_value', { amount: formatUsd(left) })}
      </span>
    </div>
  );
}

/** The status bar's allowance (board S08 "$42.50 allowance", at the bar's end). */
export function AllowanceStatus({ data }: { data: SetupData }): ReactElement | null {
  const t = useT();
  const left = useAllowanceLeft(data);
  if (left === null) return null;
  return (
    <span className={`${styles.statusItem} ${styles.statusEnd}`} data-testid="render-status-allowance">
      {t('office.render_setup.status.allowance', { amount: formatUsd(left) })}
    </span>
  );
}
