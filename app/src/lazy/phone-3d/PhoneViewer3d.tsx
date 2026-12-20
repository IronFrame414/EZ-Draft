'use client';
// EZD-1013 (S07 Layout "Phone: full-screen viewport with view cube, Measure button and saved views in a bottom sheet;
// no inspector"; S07 Decisions 8; board S17c; AC-EZD-1013-1; vault/build/assumptions/EZD-1013.md Settled rows): the
// phone 3D viewer, read only. It is opened from the phone editor route's View in 3D button (Q-0056 notice) and fills
// the screen: a header with the way back and the project name, the viewport with the view cube and Home (no Fit), the
// Orbit and Measure buttons (EZD-1012's Measure), the touch hints "Orbit", "2 fingers pan", "Pinch" (S17c), and the
// saved views in a bottom sheet (EZD-1006 rows: thumbnail, name, mode; a tap moves the camera and closes the sheet; no
// rename or delete). No object card, room chips or tab bar (those are the field pack's 3D tab, EZD-1404).
// The scene is the 3D view's own (lazy/scene-3d, reached only by import(): another lazy module), built from the open
// session's routed store. The phone has no plan canvas, so the viewer draws the scene with its own renderer, set up as
// the editor's shared one is (editor/plan/render-root.ts): sRGB output, ACES tone mapping, local clipping, the
// canvas colour; one frame on request (scene.setInvalidate). What it takes from three the scene module already loads.
// EZD-1019 (vault/spikes/EZD-1018.md Decision "Viewing"; vault/build/assumptions/EZD-1019.md Settled "Parts that do
// not wait on the spike"): the tool column ends with View in AR (lazy/ar-view), shown only where the browser opens AR
// Quick Look (iPhone and iPad Safari); it opens the routed store's model.
// EZD-1405 (S17 Tab: 3D "Full 3D view with orbit; measure between two points"; board S17c3DPhone; vault/build/
// assumptions/EZD-1405.md Settled "3D tab contents"): `field` shows the viewer inside the field pack's 3D tab: no
// header or saved views (the pack's own header, room chips and tab bar stand around it); a room chip aims the camera
// at that room; a tap on an object (Orbit on) opens the S17c object card (name, where, width, depth, height, finish,
// no price) with a Plan button; a finished measurement shows in the sheet with a delete and New.
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from 'react';
import { ACESFilmicToneMapping, Color, SRGBColorSpace, Scene, Vector3, WebGLRenderer } from 'three';
import { formatLength } from '@ezdraft/geometry';
import { Icon } from '../../components/icon/Icon';
import { InlineError } from '../../components/states/InlineError';
import { tokenRgb } from '../../editor/plan/color';
import { lazyModule, type LazyModule } from '../../lib/lazy/lazy-module';
import { useT } from '../../lib/messages';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import touch from '../../styles/touch.module.css';
import type { SavedViews, Scene3d } from '../scene-3d';
import type { ObjectCardInfo } from './object-card';
import styles from './PhoneViewer3d.module.css';

export type Scene3dModule = typeof import('../scene-3d');

// The 3D scene module with the 3D screen's own messages (the saved view rows' mode lines), as the editor loads it.
const scene3dModule: LazyModule<Scene3dModule> = lazyModule(() =>
  withScreenMessages(
    import('../../lib/messages/screens/scene-3d-layers.messages'),
    import('../scene-3d'),
  ),
);

export type PhoneViewer3dProps = {
  // The open session's controllers (the routed store, the phase and the floors), as the 3D feature hands them over.
  readonly controllers: Parameters<Scene3dModule['createScene3d']>[0];
  readonly projectId: string;
  readonly meshUrl?: string | null;
  readonly title: string;
  readonly onClose: () => void;
  // Tests give the module; the app loads it.
  readonly module?: LazyModule<Scene3dModule>;
  // Tests give a renderer stand-in (jsdom has no WebGL); the app makes a WebGLRenderer on the canvas.
  readonly createRenderer?: (canvas: HTMLCanvasElement) => PhoneRenderer;
  // EZD-1405: inside the field pack's 3D tab.
  readonly field?: FieldMode;
};

/** EZD-1405: the field pack's 3D tab. */
export type FieldMode = {
  // The chosen room chip (null for All) and where each room's middle is, plan inches.
  readonly room: string | null;
  readonly roomCenter: (roomId: string) => { x: number; y: number } | null;
  // The object card of a tapped object; null when it has none.
  readonly card: (id: string) => ObjectCardInfo | null;
  // The card's Plan button: the Plan tab.
  readonly onPlan: () => void;
};

/** What the viewer needs of a renderer. */
export type PhoneRenderer = {
  setPixelRatio(ratio: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  render(scene: Scene, camera: Scene3d['camera']): void;
  dispose(): void;
};

function webglRenderer(canvas: HTMLCanvasElement): PhoneRenderer {
  const gl = new WebGLRenderer({ canvas, antialias: true, alpha: false });
  gl.outputColorSpace = SRGBColorSpace;
  gl.toneMapping = ACESFilmicToneMapping;
  // EZD-1004: the section plane clips through its materials' own clipping planes.
  gl.localClippingEnabled = true;
  const { r, g, b } = tokenRgb('--ez-canvas');
  gl.setClearColor(new Color().setRGB(r, g, b, SRGBColorSpace), 1);
  return gl;
}

// A phone draws at most 2 device pixels per CSS pixel (the plan's own cap, render-root.ts planPixelRatio).
const MAX_PIXEL_RATIO = 2;

export function PhoneViewer3d({
  controllers,
  projectId,
  meshUrl = null,
  title,
  onClose,
  module = scene3dModule,
  createRenderer = webglRenderer,
  field,
}: PhoneViewer3dProps): ReactElement {
  const t = useT();
  const [mod, setMod] = useState(() => module.peek());
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (mod !== undefined) return;
    let live = true;
    module.load().then(
      (m) => {
        if (live) setMod(m);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [module, mod, attempt]);
  return (
    <div
      className={field === undefined ? styles.viewer : `${styles.viewer} ${styles.field}`}
      data-testid="phone-3d"
      data-mode={field === undefined ? 'editor' : 'field'}
      role="region"
      aria-label={t('field.phone3d.title')}
    >
      {field === undefined ? (
      <header className={styles.header}>
        <button
          type="button"
          className={`${styles.back} ${touch.target}`}
          aria-label={t('field.phone3d.back')}
          data-testid="phone-3d-back"
          onClick={onClose}
        >
          <Icon name="arrow_back" size={22} />
        </button>
        <h1 className={styles.title}>{title}</h1>
      </header>
      ) : null}
      {failed ? (
        <div className={styles.state}>
          <InlineError
            message="field.phone3d.load_failed"
            onRetry={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          />
        </div>
      ) : mod === undefined ? (
        <div className={styles.viewport} aria-busy="true" data-testid="phone-3d-loading" />
      ) : (
        <Viewer
          key={attempt}
          mod={mod}
          controllers={controllers}
          projectId={projectId}
          meshUrl={meshUrl}
          createRenderer={createRenderer}
          onFail={() => setFailed(true)}
          field={field}
        />
      )}
    </div>
  );
}

function Viewer({
  mod,
  controllers,
  projectId,
  meshUrl,
  createRenderer,
  onFail,
  field,
}: {
  mod: Scene3dModule;
  controllers: PhoneViewer3dProps['controllers'];
  projectId: string;
  meshUrl: string | null;
  createRenderer: (canvas: HTMLCanvasElement) => PhoneRenderer;
  onFail: () => void;
  field: FieldMode | undefined;
}): ReactElement {
  const [own, setOwn] = useState<{ scene: Scene3d; views: SavedViews | null } | null>(null);
  const inField = field !== undefined;
  // The scene and its saved views live while the viewer is open; they are shown from the next task (the effect makes
  // them, as the 3D feature's attach does, and tells React by callback).
  useEffect(() => {
    let live = true;
    const scene = mod.createScene3d(controllers, meshUrl, null);
    // EZD-3072: the phone viewer has no Finishes toggle, so it keeps the selections and colours it always showed
    // (vault/build/assumptions/EZD-3072.md).
    scene.display.setFinishes(true);
    // EZD-1405: the field pack shows no saved views.
    const views = inField ? null : mod.createViews3d(scene, projectId);
    if (views !== null) void views.load();
    queueMicrotask(() => {
      if (live) setOwn({ scene, views });
    });
    return () => {
      live = false;
      setOwn(null);
      views?.dispose();
      scene.dispose();
    };
  }, [mod, controllers, projectId, meshUrl, inField]);
  // EZD-1405: a room chip aims the camera at the room's middle, a counter top's height up (All: the whole model).
  const room = field?.room ?? null;
  const roomCenter = field?.roomCenter;
  useEffect(() => {
    const sc = own?.scene;
    if (sc === undefined || roomCenter === undefined) return;
    if (room === null) {
      sc.navigation.home();
      return;
    }
    const c = roomCenter(room);
    if (c !== null) sc.navigation.setTarget(new Vector3(c.x, c.y, ROOM_TARGET_HEIGHT_IN));
  }, [own, room, roomCenter]);
  const [picked, setPicked] = useState<string | null>(null);
  const host = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const scene = own?.scene ?? null;
  const failRef = useRef(onFail);
  useEffect(() => {
    failRef.current = onFail;
  });
  // The renderer: one frame on the scene's request, sized to the viewport.
  useEffect(() => {
    const el = host.current;
    const cv = canvas.current;
    if (scene === null || el === null || cv === null) return;
    let gl: PhoneRenderer;
    try {
      gl = createRenderer(cv);
    } catch {
      failRef.current();
      return;
    }
    const root = new Scene();
    root.add(scene.object);
    let frame: number | null = null;
    let stopped = false;
    const draw = () => {
      frame = null;
      if (!stopped) gl.render(root, scene.camera);
    };
    const invalidate = () => {
      if (stopped || frame !== null) return;
      frame = requestAnimationFrame(draw);
    };
    const resize = () => {
      const r = el.getBoundingClientRect();
      const width = Math.max(1, Math.round(r.width));
      const height = Math.max(1, Math.round(r.height));
      gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
      gl.setSize(width, height, false);
      scene.setSize({ width, height });
      invalidate();
    };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    observer?.observe(el);
    resize();
    scene.setInvalidate(invalidate);
    invalidate();
    return () => {
      stopped = true;
      observer?.disconnect();
      scene.setInvalidate(null);
      if (frame !== null) cancelAnimationFrame(frame);
      root.remove(scene.object);
      gl.dispose();
    };
  }, [scene, createRenderer]);
  return (
    <>
      <div ref={host} className={styles.viewport} data-testid="phone-3d-viewport">
        <canvas ref={canvas} className={styles.canvas} data-testid="phone-3d-canvas" />
        {own !== null ? (
          <Overlay
            mod={mod}
            scene={own.scene}
            projectId={projectId}
            model={controllers.routed}
            onPick={
              field === undefined
                ? undefined
                : (ndc) => {
                    if (own.scene.measure.on()) return;
                    const hit = own.scene.pickObjects(ndc)[0];
                    setPicked(hit === undefined ? null : hit.id);
                  }
            }
          />
        ) : null}
      </div>
      {own !== null && own.views !== null ? <ViewsSheet mod={mod} views={own.views} /> : null}
      {own !== null && field !== undefined ? (
        <FieldSheet scene={own.scene} field={field} picked={picked} onClosePicked={() => setPicked(null)} />
      ) : null}
    </>
  );
}

function useMeasureOn(scene: Scene3d): boolean {
  return useSyncExternalStore(
    scene.measure.subscribe,
    () => scene.measure.on(),
    () => false,
  );
}

// Over the viewport: the pointer surface and the view cube with Home (Navigation3d), the Measure overlay, the Orbit and
// Measure buttons (top left, S17c) and the touch hints (bottom, S17c).
const AR_LABELS = {
  view: 'field.phone3d.view_ar',
  preparing: 'field.phone3d.ar_preparing',
  failed: 'field.phone3d.ar_failed',
} as const;

function Overlay({
  mod,
  scene,
  projectId,
  model,
  onPick,
}: {
  mod: Scene3dModule;
  scene: Scene3d;
  projectId: string;
  model: PhoneViewer3dProps['controllers']['routed'];
  onPick?: (ndc: { x: number; y: number }) => void;
}): ReactElement {
  const t = useT();
  const measureOn = useMeasureOn(scene);
  const { Navigation3d, Measure3d, LazyViewInAr } = mod;
  return (
    <>
      <Measure3d scene={scene} />
      <Navigation3d scene={scene} fit={false} hints={false} {...(onPick === undefined ? {} : { onPick })} />
      <div className={styles.tools}>
        <button
          type="button"
          className={`${styles.tool} ${touch.target}`}
          aria-label={t('field.phone3d.orbit')}
          title={t('field.phone3d.orbit')}
          aria-pressed={!measureOn}
          data-testid="phone-3d-orbit"
          onClick={() => scene.measure.set(false)}
        >
          <Icon name="front_hand" size={20} />
        </button>
        <button
          type="button"
          className={`${styles.tool} ${touch.target}`}
          aria-label={t('field.phone3d.measure')}
          title={t('field.phone3d.measure')}
          aria-pressed={measureOn}
          data-testid="phone-3d-measure"
          onClick={() => scene.measure.set(!measureOn)}
        >
          <Icon name="straighten" size={20} />
        </button>
        <LazyViewInAr
          projectId={projectId}
          model={model}
          labels={AR_LABELS}
          className={`${styles.tool} ${styles.arTool} ${touch.target}`}
          iconSize={20}
        />
      </div>
      <ul className={styles.hints} aria-label={t('field.phone3d.hints')} data-testid="phone-3d-hints">
        <li className={styles.hint}>
          <Icon name="front_hand" size={16} />
          {t('field.phone3d.hint_orbit')}
        </li>
        <li className={styles.hint}>
          <Icon name="open_with" size={16} />
          {t('field.phone3d.hint_pan')}
        </li>
        <li className={styles.hint}>
          <Icon name="open_in_full" size={16} />
          {t('field.phone3d.hint_pinch')}
        </li>
      </ul>
    </>
  );
}

// The bottom sheet: a handle with "Saved views" that opens it; open, the 3D view's saved views list, read only. A tap on
// a row moves the camera (SavedViews.go) and closes the sheet.
export function ViewsSheet({
  mod,
  views,
  defaultOpen = false,
}: {
  mod: Pick<Scene3dModule, 'SavedViewsList'>;
  views: SavedViews;
  defaultOpen?: boolean;
}): ReactElement {
  const t = useT();
  const [open, setOpen] = useState(defaultOpen);
  const { SavedViewsList } = mod;
  return (
    <div className={styles.sheet} data-open={open ? 'true' : 'false'} data-testid="phone-3d-sheet">
      <button
        type="button"
        className={`${styles.handle} ${touch.target}`}
        aria-expanded={open}
        aria-controls="phone-3d-sheet-body"
        data-testid="phone-3d-sheet-handle"
        onClick={() => setOpen((o) => !o)}
      >
        <span className={styles.grip} aria-hidden="true" />
        <span className={styles.handleText}>{t('field.phone3d.saved_views')}</span>
        <Icon name={open ? 'expand_more' : 'expand_less'} size={20} />
      </button>
      {open ? (
        <div id="phone-3d-sheet-body" className={styles.body}>
          <SavedViewsList views={views} canEdit={false} onGo={() => setOpen(false)} />
        </div>
      ) : null}
    </div>
  );
}

// EZD-1405: the camera aims this high above the floor at a chosen room (a counter top's height, S04 34 1/2").
const ROOM_TARGET_HEIGHT_IN = 36;

function useMeasureState(scene: Scene3d) {
  return useSyncExternalStore(
    scene.measure.subscribe,
    () => scene.measure.state(),
    () => scene.measure.state(),
  );
}

// EZD-1405 (board S17c3DPhone): the field pack's 3D sheet: the tapped object's card (tag, name, where; Width, Depth,
// Height, Finish; Plan; close) and the finished measurement (M1, its length, delete, New).
function FieldSheet({
  scene,
  field,
  picked,
  onClosePicked,
}: {
  scene: Scene3d;
  field: FieldMode;
  picked: string | null;
  onClosePicked: () => void;
}): ReactElement | null {
  const t = useT();
  const m = useMeasureState(scene);
  const card = picked === null ? null : field.card(picked);
  const done = m.from !== null && m.to !== null && m.fixed;
  if (card === null && !done) return null;
  return (
    <div className={styles.fieldSheet} data-testid="pack-3d-sheet">
      <span className={styles.grip} aria-hidden="true" />
      {card !== null ? <ObjectCard card={card} onPlan={field.onPlan} onClose={onClosePicked} /> : null}
      {done && m.from !== null && m.to !== null ? (
        <div className={styles.measureRow} data-testid="pack-3d-measure">
          <span className={styles.measureTag}>M1</span>
          <span className={styles.measureValue}>
            {formatLength(
              Math.hypot(m.to[0] - m.from[0], m.to[1] - m.from[1], m.to[2] - m.from[2]),
              16,
            )}
          </span>
          <button
            type="button"
            className={`${styles.iconButton} ${touch.target}`}
            aria-label={t('field.phone3d.measure_delete')}
            data-testid="pack-3d-measure-delete"
            onClick={() => {
              scene.measure.escape();
            }}
          >
            <Icon name="delete" size={20} />
          </button>
          <button
            type="button"
            className={`${styles.newButton} ${touch.target}`}
            data-testid="pack-3d-measure-new"
            onClick={() => {
              scene.measure.escape();
              scene.measure.set(true);
            }}
          >
            <Icon name="straighten" size={18} />
            {t('field.phone3d.measure_new')}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function ObjectCard({
  card,
  onPlan,
  onClose,
}: {
  card: ObjectCardInfo;
  onPlan: () => void;
  onClose: () => void;
}): ReactElement {
  const t = useT();
  const cells: [string, string | null][] = [
    [t('field.phone3d.width'), card.width],
    [t('field.phone3d.depth'), card.depth],
    [t('field.phone3d.height'), card.height],
    [t('field.phone3d.finish'), card.finish],
  ];
  return (
    <section className={styles.card} data-testid="pack-3d-card" aria-label={card.name}>
      <header className={styles.cardHeader}>
        {card.tag !== null ? <span className={styles.cardTag}>{card.tag}</span> : null}
        <div className={styles.cardTitles}>
          <h2 className={styles.cardName}>{card.name}</h2>
          {card.where !== null ? <p className={styles.cardWhere}>{card.where}</p> : null}
        </div>
        <button
          type="button"
          className={`${styles.planButton} ${touch.target}`}
          data-testid="pack-3d-card-plan"
          onClick={onPlan}
        >
          <Icon name="grid_on" size={18} />
          {t('field.phone3d.plan')}
        </button>
        <button
          type="button"
          className={`${styles.iconButton} ${touch.target}`}
          aria-label={t('field.phone3d.close')}
          data-testid="pack-3d-card-close"
          onClick={onClose}
        >
          <Icon name="close" size={20} />
        </button>
      </header>
      <dl className={styles.cardCells}>
        {cells
          .filter((c): c is [string, string] => c[1] !== null)
          .map(([label, value]) => (
            <div key={label} className={styles.cardCell}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
    </section>
  );
}
