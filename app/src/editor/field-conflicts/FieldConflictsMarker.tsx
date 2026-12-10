'use client';

// EZD-1414 (Settled "The list": "Show on plan" zooms to the pin xy): the shown conflict's pin over the plan, an amber
// ring centred on the pin. Its place is written straight onto the element at mount, on a new pin and on camera
// changes, never through React state (11 rule 4). It takes no pointer.
import { useEffect, useRef, type ReactElement } from 'react';
import type { PlanCanvasHandle } from '../plan/controller';
import { shownOf, useConflictsUi, type ConflictsUi } from './conflicts-ui';
import styles from './FieldConflicts.module.css';

type Handle = Pick<PlanCanvasHandle, 'modelToScreen' | 'onCameraChange'>;

/** The ring's transform for a pin at model point `xy`. */
export function markerTransform(handle: Pick<Handle, 'modelToScreen'>, xy: { x: number; y: number }): string {
  const p = handle.modelToScreen(xy);
  const r = (v: number) => String(Math.round(v * 100) / 100);
  return `translate(${r(p.x)}px, ${r(p.y)}px) translate(-50%, -50%)`;
}

export function FieldConflictsMarker({ ui, handle }: { ui: ConflictsUi; handle: Handle }): ReactElement | null {
  const s = useConflictsUi(ui);
  const shown = shownOf(s);
  const ring = useRef<HTMLSpanElement>(null);
  const x = shown?.xy.x;
  const y = shown?.xy.y;
  useEffect(() => {
    const el = ring.current;
    if (el === null || x === undefined || y === undefined) return;
    const write = () => {
      el.style.transform = markerTransform(handle, { x, y });
    };
    write();
    return handle.onCameraChange(write);
  }, [handle, x, y]);
  if (shown === null) return null;
  return (
    <div className={styles.markerLayer} data-testid="field-conflict-marker-layer">
      <span ref={ring} className={styles.marker} data-testid="field-conflict-marker" data-id={shown.id} />
    </div>
  );
}
