'use client';
// EZD-1007 (S07 Controls "Right-click object (not in mockup) | Viewport | Menu: Edit in plan, Apply finish, Hide."; Q-0771
// "the 3D right-click menu" in the style of the nearest board, EZD-233's edit menu; Q-0214 "controls are hidden, not
// greyed"; vault/build/assumptions/EZD-1007.md Settled "Right-click menu and lock", "What Apply finish works on"): the
// object menu at the right-click or long press. Edit in plan opens Plan with the object selected and shown; Apply
// finish (Edit model plus the edit lock, and only on a surface that takes a finish) opens the inspector's Finish
// picker; Hide hides the object for the session. A press outside, Escape, Tab or a resize closes it; the arrow keys
// move between the items.
import { useEffect, useRef, useSyncExternalStore, type KeyboardEvent, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import { finishTarget, type Pick3d } from './pick-3d';
import type { Scene3d } from './scene';
import styles from './Scene3dOverlay.module.css';

export function Object3dMenu({
  pick,
  scene,
  canApply,
  onEditInPlan,
}: {
  pick: Pick3d;
  scene: Pick<Scene3d, 'hidden'>;
  canApply: boolean;
  onEditInPlan?: (id: string) => void;
}): ReactElement | null {
  const t = useT();
  const state = useSyncExternalStore(pick.subscribe, pick.get, pick.get);
  const ref = useRef<HTMLDivElement>(null);
  const open = state.menu !== null && state.picked !== null;

  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || ref.current?.contains(e.target) !== true) pick.closeMenu();
    };
    const onResize = () => pick.closeMenu();
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, pick]);

  if (!open) return null;
  const picked = state.picked!;
  const at = state.menu!;
  const finishable = canApply && finishTarget(picked) !== null;
  // Kept on the screen (no window while rendered on the server).
  const viewport =
    typeof window === 'undefined'
      ? { width: Infinity, height: Infinity }
      : { width: window.innerWidth, height: window.innerHeight };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    const move = (n: number) => {
      e.preventDefault();
      items[(n + items.length) % items.length]?.focus();
    };
    if (e.key === 'ArrowDown') move(i + 1);
    else if (e.key === 'ArrowUp') move(i < 0 ? items.length - 1 : i - 1);
    else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      pick.closeMenu();
    }
  };
  const item = (id: string, label: Parameters<typeof t>[0], run: () => void) => (
    <button
      key={id}
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={styles.menuItem}
      data-testid={`scene-3d-menu-${id}`}
      onClick={run}
    >
      {t(label)}
    </button>
  );
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={t('office.scene3d_layers.menu.label')}
      className={styles.menu}
      data-testid="scene-3d-menu"
      style={{
        left: Math.max(8, Math.min(at.x, viewport.width - 220)),
        top: Math.max(8, Math.min(at.y, viewport.height - 160)),
      }}
      onKeyDown={onKeyDown}
    >
      {onEditInPlan
        ? item('edit-in-plan', 'office.scene3d_layers.menu.edit_in_plan', () => {
            pick.closeMenu();
            onEditInPlan(picked.id);
          })
        : null}
      {finishable
        ? item('apply-finish', 'office.scene3d_layers.menu.apply_finish', () =>
            pick.setFinishOpen(true),
          )
        : null}
      {item('hide', 'office.scene3d_layers.menu.hide', () => {
        scene.hidden.hide(picked.id);
        pick.clear();
      })}
    </div>
  );
}
