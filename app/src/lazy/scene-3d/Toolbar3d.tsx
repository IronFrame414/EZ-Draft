'use client';
// EZD-1004 (S07 Layout "Canvas: top toolbar (Orbit, Walk, Look up, Section, Save view) and display mode toggle
// (Shaded, Lines, X-ray)"; Controls "Section", "Shaded / Lines / X-ray"; board S07ThreeD; Q-0771 "section Flip";
// vault/build/assumptions/EZD-1004.md): the 3D canvas toolbar at the top left and the display mode toggle at the top
// right, as the board draws them. This ticket's toolbar holds Section, and Flip beside it while there is a section;
// the other toolbar buttons come with their own tickets (EZD-1003, EZD-1006). Section places the plane and a second
// press clears it. The plane's arrow handle is drawn over the viewport at the plane's point and follows the camera;
// a drag moves the plane along the arrow, and so do the arrow keys, an inch a press. One display mode is pressed.
// EZD-1006: `children` (Save view) sit at the toolbar's end after a divider, as the board draws it.
import {
  useCallback,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useT } from '../../lib/messages';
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

export function Toolbar3d({
  scene,
  children,
}: {
  scene: Scene3d;
  children?: ReactNode;
}): ReactElement {
  const t = useT();
  const section = scene.section;
  const display = scene.display;
  const on = useSyncExternalStore(section.subscribe, section.on, () => false);
  const flipped = useSyncExternalStore(section.subscribe, section.flipped, () => false);
  const mode = useSyncExternalStore(display.subscribe, display.mode, () => 'shaded' as const);
  return (
    <>
      <div
        className={styles.toolbar}
        role="toolbar"
        aria-label={t('office.scene3d.toolbar')}
        data-testid="scene-3d-toolbar"
      >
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
      </div>
      {on ? <SectionHandle scene={scene} /> : null}
    </>
  );
}
