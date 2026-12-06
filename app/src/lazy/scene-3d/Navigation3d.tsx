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
import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { Icon } from '../../components/icon/Icon';
import { useCoarsePointer } from '../../lib/device/useDeviceLayout';
import { useT } from '../../lib/messages';
import type { CubeView, ViewFace } from './navigation';
import type { Scene3d } from './scene';
import styles from './Navigation3d.module.css';

// A tap that moves less than this, and a second tap this close in time and place, make a double-tap.
const TAP_SLOP_PX = 10;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 24;

type Pointer = { x: number; y: number; startX: number; startY: number; at: number };
type Drag = 'orbit' | 'pan' | null;

function useSurface(scene: Scene3d) {
  const ref = useRef<HTMLDivElement | null>(null);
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
    const setTargetAt = (e: { clientX: number; clientY: number }) => {
      const hit = scene.pick(ndc(local(e)));
      if (hit !== null) nav.setTarget(hit);
    };
    const touches = () => [...pointers.values()];
    const twoFinger = () => {
      const [a, b] = touches() as [Pointer, Pointer];
      return {
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        dist: Math.hypot(a.x - b.x, a.y - b.y),
      };
    };

    const onDown = (e: PointerEvent) => {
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
    };
    const onMove = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (p === undefined) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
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
      const p = pointers.get(e.pointerId);
      if (p === undefined) return;
      pointers.delete(e.pointerId);
      if (e.pointerType === 'mouse') {
        mouseDrag = null;
        return;
      }
      pinch = pointers.size === 2 ? twoFinger() : null;
      const still = Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < TAP_SLOP_PX;
      if (e.type !== 'pointerup' || !still || pointers.size > 0) {
        lastTap = null;
        return;
      }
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
    const onContext = (e: Event) => e.preventDefault();
    const onDouble = (e: MouseEvent) => setTargetAt(e);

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

function ViewCube({ scene }: { scene: Scene3d }): ReactElement {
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
  const fit = t('office.scene3d.fit');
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
        <button
          type="button"
          className={styles.iconButton}
          aria-label={fit}
          title={fit}
          data-testid="scene-3d-fit"
          onClick={() => nav.fit()}
        >
          <Icon name="fit_screen" size={16} />
        </button>
      </div>
    </div>
  );
}

function HintStrip(): ReactElement {
  const t = useT();
  const coarse = useCoarsePointer();
  return (
    <p className={styles.hint} data-testid="scene-3d-hint">
      <Icon name="open_with" size={16} />
      <span>{t(coarse ? 'office.scene3d.hint_touch' : 'office.scene3d.hint')}</span>
    </p>
  );
}

export function Navigation3d({ scene }: { scene: Scene3d }): ReactElement {
  const surface = useSurface(scene);
  return (
    <>
      <div ref={surface} className={styles.surface} data-testid="scene-3d-surface" />
      <ViewCube scene={scene} />
      <HintStrip />
    </>
  );
}
