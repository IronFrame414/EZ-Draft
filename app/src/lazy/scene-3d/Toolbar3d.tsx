'use client';
// EZD-1004 (S07 Layout "Canvas: top toolbar (Orbit, Walk, Look up, Section, Save view) and display mode toggle
// (Shaded, Lines, X-ray)"; Controls "Section", "Shaded / Lines / X-ray"; board S07ThreeD; Q-0771 "section Flip";
// vault/build/assumptions/EZD-1004.md): the 3D canvas toolbar at the top left and the display mode toggle at the top
// right, as the board draws them. This ticket's toolbar holds Section, and Flip beside it while there is a section;
// the other toolbar buttons come with their own tickets (EZD-1003, EZD-1006). Section places the plane and a second
// press clears it. The plane's arrow handle is drawn over the viewport at the plane's point and follows the camera;
// a drag moves the plane along the arrow, and so do the arrow keys, an inch a press. One display mode is pressed.
// EZD-1006: `children` (Save view) sit at the toolbar's end after a divider, as the board draws it.
// EZD-1003 (S07 Controls "Walk", "Look up"; board S07ThreeD): the toolbar starts with Orbit, Walk and Look up, as the
// board draws them. Orbit and Walk show which camera is on; Look up is a preset (the walk camera aimed straight up)
// and is never pressed.
// EZD-1019 (vault/spikes/EZD-1018.md Decision "Viewing"; vault/build/assumptions/EZD-1019.md Settled "Parts that do
// not wait on the spike"): with `ar` (the project and its model), the toolbar ends with View in AR after a divider,
// shown only where the browser opens AR Quick Look (iPad and iPhone Safari; lazy/ar-view).
// EZD-1118 (S08 Entry points "iPad Fast render button"; vault/build/assumptions/EZD-1118.md Settled "iPad Fast render
// button": "On the 3D toolbar, iPad only (same rule as EZD-1105), with Run fast renders; icon auto_awesome ... Opens
// setup with the current camera and Fast selected; the user still presses Generate. Works without a keyboard"): with
// `render` (the project), the toolbar ends with Fast render on an iPad for a member who may run Fast renders.
// EZD-3072 (2.5D build spec "3D view": "Selections and colors show only when the user turns on finishes";
// vault/build/assumptions/EZD-3072.md): the display group ends with Finishes after a divider, a toggle that is not
// pressed when the session's scene is made.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Icon } from '../../components/icon/Icon';
import { useT } from '../../lib/messages';
import type { ArModel, ViewInArProps } from '../ar-view';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { useCameraMode } from './Navigation3d';
import { askFastRender, isIpad, renderTiersFor, type RenderTiers } from './render-request';
import { DISPLAY_MODES, type Scene3d } from './scene';
import styles from './Toolbar3d.module.css';

// An arrow key moves the section plane this far, in inches.
const KEY_STEP_IN = 1;

function SectionHandle({ scene }: { scene: Scene3d }): ReactElement | null {
  const t = useT();
  const section = scene.section;
  const subscribe = useCallback(
    (listener: () => void) => {
      const offCamera = scene.navigation.subscribe(listener);
      const offSection = scene.section.subscribe(listener);
      return () => {
        offCamera();
        offSection();
      };
    },
    [scene],
  );
  // The handle's place as text, so the same place is the same snapshot.
  const at = useSyncExternalStore(
    subscribe,
    () => {
      const h = section.handle();
      return h === null ? '' : `${h.x.toFixed(4)} ${h.y.toFixed(4)} ${h.angle.toFixed(1)}`;
    },
    () => '',
  );
  const last = useRef<{ id: number; x: number; y: number } | null>(null);
  if (at === '') return null;
  const [x, y, angle] = at.split(' ').map(Number) as [number, number, number];

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    last.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const from = last.current;
    if (from === null || from.id !== e.pointerId) return;
    last.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    section.drag(e.clientX - from.x, e.clientY - from.y);
  };
  const up = (e: PointerEvent<HTMLButtonElement>) => {
    if (last.current?.id === e.pointerId) last.current = null;
  };
  const keys = (e: KeyboardEvent) => {
    const step =
      e.key === 'ArrowUp' || e.key === 'ArrowRight'
        ? KEY_STEP_IN
        : e.key === 'ArrowDown' || e.key === 'ArrowLeft'
          ? -KEY_STEP_IN
          : 0;
    if (step === 0) return;
    e.preventDefault();
    section.move(step);
  };
  const label = t('office.scene3d.section_handle');
  return (
    <button
      type="button"
      className={styles.handle}
      style={{ left: `${(x + 1) * 50}%`, top: `${(1 - y) * 50}%` }}
      aria-label={label}
      title={label}
      data-testid="scene-3d-section-handle"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={keys}
    >
      <svg
        viewBox="0 0 16 16"
        width={16}
        height={16}
        aria-hidden="true"
        style={{ transform: `rotate(${angle}deg)` }}
      >
        <path d="M2 8h11M9 4l4 4-4 4" />
      </svg>
    </button>
  );
}

// EZD-1019: View in AR's module, loaded only where the browser opens AR Quick Look (the same feature test as
// ar-link.ts arSupported), so no other browser loads it.
const arViewModule = lazyModule(() => import('../ar-view'));
const noSubscribe = () => () => {};
const arLinksOpen = () => {
  try {
    return document.createElement('a').relList?.supports?.('ar') === true;
  } catch {
    return false;
  }
};
const notOnServer = () => false;

/** EZD-1019: View in AR (lazy/ar-view) once its module is in; nothing where AR Quick Look is not there. */
export function LazyViewInAr(props: ViewInArProps): ReactElement | null {
  const shown = useSyncExternalStore(noSubscribe, props.supported ?? arLinksOpen, notOnServer);
  const [mod, setMod] = useState(() => arViewModule.peek());
  useEffect(() => {
    if (!shown || mod !== undefined) return;
    let live = true;
    arViewModule.load().then(
      (m) => {
        if (live) setMod(m);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [shown, mod]);
  if (!shown || mod === undefined) return null;
  return <mod.ViewInAr {...props} />;
}

const AR_LABELS = {
  view: 'office.scene3d_layers.ar.view',
  preparing: 'office.scene3d_layers.ar.preparing',
  failed: 'office.scene3d_layers.ar.failed',
} as const;

const onIpad = () => isIpad(navigator);

/** EZD-1118: Fast render, on an iPad with Run fast renders: the Render setup with the 3D camera and Fast selected. */
export function FastRenderButton({
  scene,
  projectId,
  ipad,
  tiers,
}: {
  scene: Scene3d;
  projectId: string;
  /** The device test; the tests' stand-in for the browser's. */
  ipad?: () => boolean;
  tiers?: RenderTiers;
}): ReactElement | null {
  const t = useT();
  const shown = useSyncExternalStore(noSubscribe, ipad ?? onIpad, ipad ?? notOnServer);
  const source = tiers ?? renderTiersFor(projectId);
  const runs = useSyncExternalStore(source.subscribe, source.get, source.get);
  useEffect(() => {
    if (shown) void source.load();
  }, [shown, source]);
  const [asking, setAsking] = useState(false);
  if (!shown || runs === null || !runs.includes('fast')) return null;
  return (
    <>
      <span className={styles.divider} aria-hidden="true" />
      <button
        type="button"
        className={styles.tool}
        disabled={asking}
        data-testid="scene-3d-fast-render"
        onClick={() => {
          setAsking(true);
          void askFastRender({ projectId, scene }).finally(() => setAsking(false));
        }}
      >
        <Icon name="auto_awesome" size={16} />
        {t('office.scene3d_layers.fast_render')}
      </button>
    </>
  );
}

export function Toolbar3d({
  scene,
  children,
  ar,
  render,
}: {
  scene: Scene3d;
  children?: ReactNode;
  ar?: { readonly projectId: string; readonly model: ArModel } | null;
  /** EZD-1118: the project, for the iPad Fast render button. */
  render?: { readonly projectId: string } | null;
}): ReactElement {
  const t = useT();
  const section = scene.section;
  const display = scene.display;
  const on = useSyncExternalStore(section.subscribe, section.on, () => false);
  const flipped = useSyncExternalStore(section.subscribe, section.flipped, () => false);
  const mode = useSyncExternalStore(display.subscribe, display.mode, () => 'shaded' as const);
  const finishes = useSyncExternalStore(display.subscribe, display.finishes, () => false);
  const camera = useCameraMode(scene);
  const nav = scene.navigation;
  return (
    <>
      {/* EZD-3072: the toolbar and the display group share one row; on a canvas too narrow for both (iPad with a
          side panel open) the display group wraps under the toolbar, at the left, clear of the view cube. */}
      <div className={styles.bar}>
        <div
          className={styles.toolbar}
          role="toolbar"
          aria-label={t('office.scene3d.toolbar')}
          data-testid="scene-3d-toolbar"
        >
          <button
            type="button"
            className={styles.tool}
            aria-pressed={camera === 'orbit'}
            data-testid="scene-3d-orbit"
            onClick={() => nav.orbitMode()}
          >
            <svg
              className={styles.toolIcon}
              viewBox="0 0 16 16"
              width={16}
              height={16}
              aria-hidden="true"
            >
              <path d="M13.5 8A5.5 5.5 0 1 1 11.6 3.8M13.5 2.5v3h-3" />
            </svg>
            {t('office.scene3d_layers.cam.orbit')}
          </button>
          <button
            type="button"
            className={styles.tool}
            aria-pressed={camera === 'walk'}
            data-testid="scene-3d-walk"
            onClick={() => nav.walk()}
          >
            <svg
              className={styles.toolIcon}
              viewBox="0 0 16 16"
              width={16}
              height={16}
              aria-hidden="true"
            >
              <path d="M8.5 2.5a1 1 0 1 0 0 .1M7.5 5l-2 3 2 1v4.5M7.5 5l2 2.5 2 .5M7.5 9.5 5 14" />
            </svg>
            {t('office.scene3d_layers.cam.walk')}
          </button>
          <button
            type="button"
            className={styles.tool}
            data-testid="scene-3d-look-up"
            onClick={() => nav.lookUp()}
          >
            <svg
              className={styles.toolIcon}
              viewBox="0 0 16 16"
              width={16}
              height={16}
              aria-hidden="true"
            >
              <path d="M8 14V2.5M4 6.5l4-4 4 4" />
            </svg>
            {t('office.scene3d_layers.cam.look_up')}
          </button>
          <span className={styles.divider} aria-hidden="true" />
          <button
            type="button"
            className={styles.tool}
            aria-pressed={on}
            data-testid="scene-3d-section"
            onClick={() => section.toggle()}
          >
            <svg
              className={styles.toolIcon}
              viewBox="0 0 16 16"
              width={16}
              height={16}
              aria-hidden="true"
            >
              <path d="M2.5 3.5h4v9h-4zM9.5 3.5h4v9h-4" />
              <path d="M8 1.5v13" />
            </svg>
            {t('office.scene3d.section')}
          </button>
          {on ? (
            <button
              type="button"
              className={styles.tool}
              aria-pressed={flipped}
              data-testid="scene-3d-section-flip"
              onClick={() => section.flip()}
            >
              <svg
                className={styles.toolIcon}
                viewBox="0 0 16 16"
                width={16}
                height={16}
                aria-hidden="true"
              >
                <path d="M8 1.5v13M6 4.5 2.5 8 6 11.5M10 4.5 13.5 8 10 11.5" />
              </svg>
              {t('office.scene3d.flip')}
            </button>
          ) : null}
          {children ? (
            <>
              <span className={styles.divider} aria-hidden="true" />
              {children}
            </>
          ) : null}
          {ar ? (
            <LazyViewInAr
              projectId={ar.projectId}
              model={ar.model}
              labels={AR_LABELS}
              className={styles.tool}
              before={<span className={styles.divider} aria-hidden="true" />}
              iconClassName={styles.toolIcon}
              showLabel
            />
          ) : null}
          {render ? <FastRenderButton scene={scene} projectId={render.projectId} /> : null}
        </div>
        <div
          className={styles.modes}
          role="group"
          aria-label={t('office.scene3d.display_mode')}
          data-testid="scene-3d-display"
        >
          {DISPLAY_MODES.map((m) => (
            <button
              key={m}
              type="button"
              className={styles.tool}
              aria-pressed={mode === m}
              data-testid={`scene-3d-display-${m}`}
              onClick={() => display.set(m)}
            >
              {t(`office.scene3d.display.${m}`)}
            </button>
          ))}
          <span className={styles.divider} aria-hidden="true" />
          <button
            type="button"
            className={styles.tool}
            aria-pressed={finishes}
            data-testid="scene-3d-finishes"
            onClick={() => display.setFinishes(!finishes)}
          >
            {t('office.scene3d.finishes')}
          </button>
        </div>
      </div>
      {on ? <SectionHandle scene={scene} /> : null}
    </>
  );
}
