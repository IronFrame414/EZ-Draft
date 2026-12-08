'use client';
// EZD-1405 (S17 Controls "Zoom + / −" canvas bottom right): the zoom buttons of the plan (FieldPlan.tsx) and of an
// opened detail or elevation (PlanViews.tsx). The caller gives the two class names from its own styles, so the
// opened view's styles load with that view and not with the page.
import type { ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { useT } from '../../lib/messages';
import touch from '../../styles/touch.module.css';

export const ZOOM_STEP = 1.25;
export const MAX_SCALE = 16;

export function ZoomButtons({
  onIn,
  onOut,
  styles,
}: {
  onIn: () => void;
  onOut: () => void;
  styles: { readonly zoom?: string; readonly zoomButton?: string };
}): ReactElement {
  const t = useT();
  return (
    <div className={styles.zoom}>
      <button
        type="button"
        className={`${styles.zoomButton} ${touch.target}`}
        aria-label={t('field.plan.zoom_in')}
        data-testid="plan-zoom-in"
        onClick={onIn}
      >
        <Icon name="add" size={20} />
      </button>
      <button
        type="button"
        className={`${styles.zoomButton} ${touch.target}`}
        aria-label={t('field.plan.zoom_out')}
        data-testid="plan-zoom-out"
        onClick={onOut}
      >
        <Icon name="remove" size={20} />
      </button>
    </div>
  );
}
