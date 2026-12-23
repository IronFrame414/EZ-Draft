'use client';
// EZD-1002 (S07 Layout "view cube with Home and Fit (corner); control hint strip"; Controls "Left-drag", "Right-drag
// or Shift-drag", "Scroll", "One-finger drag", "Two-finger drag", "Pinch", "Double-click object", "View cube face or
// corner", "Home", "Fit to screen", "Control hint strip"; board S07ThreeD; vault/build/assumptions/EZD-1002.md):
// the 3D viewport's pointer surface and its corner controls. The surface fills the canvas region under the other
// overlays: a mouse left-drag orbits, a right-drag or Shift-drag pans (as does a middle-drag), the wheel zooms toward
// the cursor; on touch one finger orbits, two pan and a pinch zooms; a double-click or double-tap on the model sets
// the orbit target there. The view cube is the board's: TOP, FRONT and RIGHT faces and the corner where they meet;
// a press snaps to that view and a second press goes back to the free orbit. Home and Fit sit under it. The hint
// strip shows the mouse gestures, or the touch ones on a coarse pointer.
// EZD-1003 (S07 Controls "Walk", "Look up", "Keyboard: U", "Control hint strip"; board S07ThreeD; AC-EZD-1003-1, -2;
// vault/build/assumptions/EZD-1003.md): in Walk a drag turns the head (navigation.orbit does it); the walk keys of the
// key map and the arrow keys move while held, ahead of the rail's keys (W is Wall outside Walk); U (the key map's Look
// up) is the Look up preset anywhere in 3D. On a coarse pointer (iPad, Surface) Walk shows the joystick at the bottom
// left: a push moves as far as the keys would, scaled by how far the knob is pushed. The hint strip ends with Look up
// and its key, as the board draws it, and in Walk tells how to look and move.
// EZD-1012 (S07 Controls "Measure"; 04 Tool rail Measure; vault/build/assumptions/EZD-1012.md): while the Measure tool
// is on, a press and lift that moved less than TAP_SLOP_PX (a click or a tap) places a measure point, snapped to the
// mesh under it (scene.pickSnap); a drag still orbits or pans, and a double-click or double-tap does not set the
// orbit target. A mouse moving with no button held moves the snapped point under the cursor (the measure overlay).
// EZD-3071: a tool may take a left press or a one-finger press for its own drag (onGrab, the place on a face tool's
// device drag); a press it does not take orbits, pans and picks as before.
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from 'react';
import { Icon } from '../../components/icon/Icon';
import { useCoarsePointer } from '../../lib/device/useDeviceLayout';
import {
  DEFAULT_BINDINGS,
  commandForKey,
  keyLabel,
  type ShortcutBindings,
} from '../../lib/defaults/shortcut-keys';
import { isTypingTarget } from '../../editor/typed-entry/typed-entry';
import { useT } from '../../lib/messages';
import type { CameraMode, CubeView, ViewFace } from './navigation';
import type { Scene3d } from './scene';
import { createWalkDriver, walkDirectionOf, type WalkDriver } from './walk';
import styles from './Navigation3d.module.css';

// A tap that moves less than this, and a second tap this close in time and place, make a double-tap.
const TAP_SLOP_PX = 10;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 24;

type Pointer = { x: number; y: number; startX: number; startY: number; at: number };
type Drag = 'orbit' | 'pan' | null;

// EZD-1007 (S07 Controls "Click object", "Right-click object"; vault/build/assumptions/EZD-1007.md Settled "Right-click
// menu and lock", "Picking"): a click or tap that does not move (a drag still orbits) picks, and a right-click or a
// long press opens the object menu (EZD-233's long press). `ndc` is the viewport point, `client` the page point.
export type SurfaceHandlers = {
  onPick?: (ndc: { x: number; y: number }, client: { x: number; y: number }, at: number) => void;
  onMenu?: (ndc: { x: number; y: number }, client: { x: number; y: number }) => void;
  // EZD-3071 (vault/build/assumptions/EZD-3071.md): a tool that may take a press for its own drag (the place on a face
  // tool's device drag). `start` is asked on a left press or a one-finger press; true takes the drag, so the pointer's
  // moves go to `move` and its lift to `end` (done false when the drag was cancelled), with no orbit, pan or pick.
  onGrab?: {
    start(ndc: { x: number; y: number }, client: { x: number; y: number }): boolean;
    move(ndc: { x: number; y: number }, client: { x: number; y: number }): void;
    end(done: boolean): void;
  };
};
// EZD-233's long press.
export const LONG_PRESS_MS = 500;

function useSurface(scene: Scene3d, handlers: SurfaceHandlers = {}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });
  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const nav = scene.navigation;
    const pointers = new Map<number, Pointer>();
    let mouseDrag: Drag = null;
    let lastTap: { x: number; y: number; at: number } | null = null;
    let pinch: { mid: { x: number; y: number }; dist: number } | null = null;

    const local = (e: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
    };
    const ndc = (p: { x: number; y: number; w: number; h: number }) => ({
      x: p.w > 0 ? (p.x / p.w) * 2 - 1 : 0,
      y: p.h > 0 ? 1 - (p.y / p.h) * 2 : 0,
    });
    const snapAt = (e: { clientX: number; clientY: number }) => scene.pickSnap(ndc(local(e)));
    // EZD-1012: a click or tap places a measure point (nothing happens off the model).
    const measureAt = (e: { clientX: number; clientY: number }) => {
      const at = snapAt(e);
      if (at !== null) scene.measure.press(at);
    };
    const setTargetAt = (e: { clientX: number; clientY: number }) => {
      const hit = scene.pick(ndc(local(e)));
      if (hit !== null) nav.setTarget(hit);
    };
    const client = (e: { clientX: number; clientY: number }) => ({ x: e.clientX, y: e.clientY });
    // EZD-1007: whether the last right-button press moved (a pan), so its context menu is not opened.
    let rightMoved = false;
    let longPress: ReturnType<typeof setTimeout> | null = null;
    const stopLongPress = () => {
      if (longPress !== null) clearTimeout(longPress);
      longPress = null;
    };
    const touches = () => [...pointers.values()];
    const twoFinger = () => {
      const [a, b] = touches() as [Pointer, Pointer];
      return {
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        dist: Math.hypot(a.x - b.x, a.y - b.y),
      };
    };

    // EZD-3071: the pointer whose drag a tool took (onGrab), until its lift.
    let grabbed: number | null = null;
    const onDown = (e: PointerEvent) => {
      const grab = handlersRef.current.onGrab;
      if (
        grab !== undefined &&
        grabbed === null &&
        pointers.size === 0 &&
        (e.pointerType === 'mouse' ? e.button === 0 && !e.shiftKey : true) &&
        grab.start(ndc(local(e)), client(e))
      ) {
        e.preventDefault();
        el.setPointerCapture?.(e.pointerId);
        grabbed = e.pointerId;
        return;
      }
      if (e.pointerType === 'mouse') {
        if (e.button === 0) mouseDrag = e.shiftKey ? 'pan' : 'orbit';
        else if (e.button === 1 || e.button === 2) mouseDrag = 'pan';
        else return;
      }
      e.preventDefault();
      el.setPointerCapture?.(e.pointerId);
      pointers.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
        at: e.timeStamp,
      });
      if (e.pointerType !== 'mouse' && pointers.size === 2) pinch = twoFinger();
      if (e.pointerType === 'mouse' && e.button === 2) rightMoved = false;
      // EZD-1007: one finger held still opens the object menu.
      stopLongPress();
      if (
        e.pointerType !== 'mouse' &&
        pointers.size === 1 &&
        handlersRef.current.onMenu &&
        !scene.measure.on()
      ) {
        const at = { clientX: e.clientX, clientY: e.clientY };
        longPress = setTimeout(() => {
          longPress = null;
          pointers.clear();
          lastTap = null;
          handlersRef.current.onMenu?.(ndc(local(at)), client(at));
        }, LONG_PRESS_MS);
      }
    };
    const onMove = (e: PointerEvent) => {
      if (grabbed === e.pointerId) {
        handlersRef.current.onGrab?.move(ndc(local(e)), client(e));
        return;
      }
      const p = pointers.get(e.pointerId);
      if (p === undefined) {
        if (e.pointerType === 'mouse' && scene.measure.on()) scene.measure.move(snapAt(e));
        return;
      }
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      const far = Math.hypot(e.clientX - p.startX, e.clientY - p.startY) >= TAP_SLOP_PX;
      if (far) {
        stopLongPress();
        if (e.pointerType === 'mouse' && mouseDrag === 'pan') rightMoved = true;
      }
      if (e.pointerType === 'mouse') {
        if (mouseDrag === 'orbit') nav.orbit(dx, dy);
        else if (mouseDrag === 'pan') nav.pan(dx, dy);
        return;
      }
      if (pointers.size === 1) nav.orbit(dx, dy);
      else if (pointers.size === 2 && pinch !== null) {
        const now = twoFinger();
        nav.pan(now.mid.x - pinch.mid.x, now.mid.y - pinch.mid.y);
        if (now.dist > 0 && pinch.dist > 0) {
          const r = el.getBoundingClientRect();
          nav.zoom(
            pinch.dist / now.dist,
            ndc({ x: now.mid.x - r.left, y: now.mid.y - r.top, w: r.width, h: r.height }),
          );
        }
        pinch = now;
      }
    };
    const onUp = (e: PointerEvent) => {
      if (grabbed === e.pointerId) {
        grabbed = null;
        handlersRef.current.onGrab?.end(e.type === 'pointerup');
        return;
      }
      const p = pointers.get(e.pointerId);
      if (p === undefined) return;
      pointers.delete(e.pointerId);
      stopLongPress();
      const still = Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < TAP_SLOP_PX;
      if (e.pointerType === 'mouse') {
        const orbiting = mouseDrag === 'orbit';
        mouseDrag = null;
        if (e.type === 'pointerup' && orbiting && still) {
          if (scene.measure.on()) measureAt(e);
          // EZD-1007: with Select, a left click that did not move picks.
          else if (!e.shiftKey) handlersRef.current.onPick?.(ndc(local(e)), client(e), e.timeStamp);
        }
        return;
      }
      pinch = pointers.size === 2 ? twoFinger() : null;
      if (e.type !== 'pointerup' || !still || pointers.size > 0) {
        lastTap = null;
        return;
      }
      if (scene.measure.on()) {
        lastTap = null;
        measureAt(e);
        return;
      }
      // EZD-1007: with Select, a tap picks.
      handlersRef.current.onPick?.(ndc(local(e)), client(e), e.timeStamp);
      const tap = { x: e.clientX, y: e.clientY, at: e.timeStamp };
      if (
        lastTap !== null &&
        tap.at - lastTap.at <= DOUBLE_TAP_MS &&
        Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) <= DOUBLE_TAP_PX
      ) {
        lastTap = null;
        setTargetAt(e);
      } else lastTap = tap;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // A line or page delta (some mice) counts as 40 or 800 pixels.
      const scale = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1;
      nav.wheel(e.deltaY * scale, ndc(local(e)));
    };
    const onContext = (e: MouseEvent) => {
      e.preventDefault();
      // EZD-1007: with Select, a right-click (not the end of a right-drag pan) opens the object menu.
      if (rightMoved || scene.measure.on()) return;
      handlersRef.current.onMenu?.(ndc(local(e)), client(e));
    };
    const onDouble = (e: MouseEvent) => {
      // EZD-3071: nor while a tool that takes presses (the place on a face tool) is on.
      if (!scene.measure.on() && handlersRef.current.onGrab === undefined) setTargetAt(e);
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('contextmenu', onContext);
    el.addEventListener('dblclick', onDouble);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('contextmenu', onContext);
      el.removeEventListener('dblclick', onDouble);
      stopLongPress();
    };
  }, [scene]);
  return ref;
}

// The board's cube, drawn isometric from the front-right-top corner: the three faces and the corner they share.
const FACES: {
  view: CubeView;
  points: string;
  label: 'top' | 'front' | 'right';
  x: number;
  y: number;
}[] = [
  { view: 'top', points: '40,6 66,21 40,36 14,21', label: 'top', x: 40, y: 24 },
  { view: 'front', points: '14,21 40,36 40,66 14,51', label: 'front', x: 27, y: 46 },
  { view: 'right', points: '40,36 66,21 66,51 40,66', label: 'right', x: 53, y: 46 },
];
const CORNER: CubeView = 'front-right-top';

function ViewCube({ scene, fit = true }: { scene: Scene3d; fit?: boolean }): ReactElement {
  const t = useT();
  const nav = scene.navigation;
  const snapped = useSyncExternalStore(
    nav.subscribe,
    () => nav.state().snapped,
    () => null,
  );
  // EZD-1004 (S07 Controls "Section": "click a view cube face to align it"): while there is a section, a face turns
  // the plane and leaves the camera; the corner still moves the camera.
  const press = (view: CubeView) => {
    if (scene.section.on() && view !== CORNER) scene.section.align(view as ViewFace);
    else nav.cube(view);
  };
  const keys = (view: CubeView) => (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    press(view);
  };
  const home = t('office.scene3d.home');
  const fitLabel = t('office.scene3d.fit');
  return (
    <div className={styles.cubeCard} data-testid="scene-3d-cube">
      <svg className={styles.cube} viewBox="0 0 80 72" width={80} height={72}>
        {FACES.map((f) => (
          <g
            key={f.view}
            role="button"
            tabIndex={0}
            aria-label={t(`office.scene3d.cube.${f.label}_view`)}
            aria-pressed={snapped === f.view}
            data-testid={`scene-3d-cube-${f.view}`}
            className={styles.face}
            onClick={() => press(f.view)}
            onKeyDown={keys(f.view)}
          >
            <polygon points={f.points} />
            <text x={f.x} y={f.y} textAnchor="middle" dominantBaseline="middle">
              {t(`office.scene3d.cube.${f.label}`)}
            </text>
          </g>
        ))}
        <g
          role="button"
          tabIndex={0}
          aria-label={t('office.scene3d.cube.corner_view')}
          aria-pressed={snapped === CORNER}
          data-testid="scene-3d-cube-corner"
          className={styles.corner}
          onClick={() => press(CORNER)}
          onKeyDown={keys(CORNER)}
        >
          <circle cx={40} cy={36} r={7} className={styles.cornerHit} />
          <circle cx={40} cy={36} r={2.5} />
        </g>
      </svg>
      <div className={styles.cubeButtons}>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={home}
          title={home}
          data-testid="scene-3d-home"
          onClick={() => nav.home()}
        >
          <svg
            className={styles.homeIcon}
            viewBox="0 0 16 16"
            width={16}
            height={16}
            aria-hidden="true"
          >
            <path d="M2.5 7.5 8 3l5.5 4.5M4 6.5V13h3v-3h2v3h3V6.5" />
          </svg>
        </button>
        {fit ? (
          <button
            type="button"
            className={styles.iconButton}
            aria-label={fitLabel}
            title={fitLabel}
            data-testid="scene-3d-fit"
            onClick={() => nav.fit()}
          >
            <Icon name="fit_screen" size={16} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

// EZD-1003: orbit or walk, as the camera is now.
export function useCameraMode(scene: Scene3d): CameraMode {
  const nav = scene.navigation;
  return useSyncExternalStore(
    nav.subscribe,
    () => nav.state().mode,
    () => 'orbit' as const,
  );
}

// EZD-1003: the walk keys and U, on the window ahead of the rail's keys (capture), while the 3D canvas shows. A walk
// key is taken (default prevented, not passed on) only in Walk; U runs Look up in Orbit or Walk.
function useWalkKeys(scene: Scene3d, driver: WalkDriver, bindings: ShortcutBindings) {
  const keys = useRef(bindings);
  useEffect(() => {
    keys.current = bindings;
  }, [bindings]);
  useEffect(() => {
    const nav = scene.navigation;
    const onDown = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      if (nav.state().mode === 'walk') {
        const dir = walkDirectionOf(keys.current, e);
        if (dir !== null) {
          e.preventDefault();
          e.stopPropagation();
          driver.press(e.code || e.key, dir);
          return;
        }
      }
      if (!e.repeat && commandForKey(keys.current, e) === 'look-up') {
        e.preventDefault();
        e.stopPropagation();
        nav.lookUp();
      }
    };
    const onUp = (e: globalThis.KeyboardEvent) => driver.release(e.code || e.key);
    const stop = () => driver.stop();
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') driver.stop();
    };
    // Leaving Walk lets go of everything held.
    const offMode = nav.subscribe(() => {
      if (nav.state().mode !== 'walk' && driver.moving()) driver.stop();
    });
    window.addEventListener('keydown', onDown, { capture: true });
    window.addEventListener('keyup', onUp, { capture: true });
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onDown, { capture: true });
      window.removeEventListener('keyup', onUp, { capture: true });
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', onVisibility);
      offMode();
      driver.stop();
    };
  }, [scene, driver]);
}

// The joystick's radius and its knob's, in px.
const STICK_RADIUS_PX = 56;

// EZD-1003 (S07 Controls "Walk": "iPad: on-screen joystick bottom left moves"; Q-0294, Q-0633): a round pad; the knob
// follows the finger inside the ring, and the push (up is forward) moves the walk camera until the finger lifts.
function Joystick({ driver }: { driver: WalkDriver }): ReactElement {
  const t = useT();
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const active = useRef<{ id: number; cx: number; cy: number } | null>(null);
  const push = (e: ReactPointerEvent<HTMLDivElement>) => {
    const a = active.current;
    if (a === null || a.id !== e.pointerId) return;
    let x = e.clientX - a.cx;
    let y = e.clientY - a.cy;
    const r = Math.hypot(x, y);
    if (r > STICK_RADIUS_PX) {
      x = (x / r) * STICK_RADIUS_PX;
      y = (y / r) * STICK_RADIUS_PX;
    }
    setKnob({ x, y });
    driver.stick(x / STICK_RADIUS_PX, -y / STICK_RADIUS_PX);
  };
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (active.current !== null) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect();
    active.current = { id: e.pointerId, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    push(e);
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (active.current?.id !== e.pointerId) return;
    active.current = null;
    setKnob({ x: 0, y: 0 });
    driver.stick(0, 0);
  };
  return (
    <div
      className={styles.joystick}
      role="img"
      aria-label={t('office.scene3d_layers.cam.joystick')}
      data-testid="scene-3d-joystick"
      onPointerDown={down}
      onPointerMove={push}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <span
        className={styles.knob}
        style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
        aria-hidden="true"
      />
    </div>
  );
}

function HintStrip({ mode, lookUpKey }: { mode: CameraMode; lookUpKey: string }): ReactElement {
  const t = useT();
  const coarse = useCoarsePointer();
  const text =
    mode === 'walk'
      ? coarse
        ? 'office.scene3d_layers.cam.hint_walk_touch'
        : 'office.scene3d_layers.cam.hint_walk'
      : coarse
        ? 'office.scene3d.hint_touch'
        : 'office.scene3d.hint';
  return (
    <p className={styles.hint} data-testid="scene-3d-hint">
      <Icon name="open_with" size={16} />
      <span>
        {t(text)}
        {lookUpKey !== '' ? ` · ${t('office.scene3d_layers.cam.look_up')}` : null}
      </span>
      {lookUpKey !== '' ? (
        <>
          {' '}
          <kbd className={styles.key}>{keyLabel(lookUpKey)}</kbd>
        </>
      ) : null}
    </p>
  );
}

// EZD-1013 (S07 Layout "Phone: full-screen viewport with view cube ..."; board S17c): the phone viewer shows the view
// cube with Home only (`fit` false) and draws its own touch hints (`hints` false).
export function Navigation3d({
  scene,
  bindings = DEFAULT_BINDINGS,
  onPick,
  onMenu,
  onGrab,
  fit = true,
  hints = true,
}: {
  scene: Scene3d;
  bindings?: ShortcutBindings;
  fit?: boolean;
  hints?: boolean;
} & SurfaceHandlers): ReactElement {
  const surface = useSurface(scene, { onPick, onMenu, onGrab });
  const driver = useMemo(() => createWalkDriver({ navigation: scene.navigation }), [scene]);
  useWalkKeys(scene, driver, bindings);
  const mode = useCameraMode(scene);
  const coarse = useCoarsePointer();
  return (
    <>
      <div ref={surface} className={styles.surface} data-testid="scene-3d-surface" />
      <ViewCube scene={scene} fit={fit} />
      {mode === 'walk' && coarse ? <Joystick driver={driver} /> : null}
      {hints ? <HintStrip mode={mode} lookUpKey={bindings['look-up'] ?? ''} /> : null}
    </>
  );
}
