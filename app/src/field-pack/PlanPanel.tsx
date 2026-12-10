'use client';
// EZD-1405 (S17 Tab: Plan; Layout "Main canvas (per tab): plan ...; layers button top right; zoom control bottom
// right"; Layers button; AC-EZD-1405-1, -2; vault/build/assumptions/EZD-1405.md Settled rows): the Plan tab, the tab
// the field pack opens on. The drawing (plan/FieldPlan.tsx) only draws the items the server built, so it stays within
// the field page's first download rules (no editor, 3D or geometry code: 11 Budgets, EZD-020); the Layers button is
// here, over the canvas's top right, and its sheet (LayersSheet.tsx) loads on the first tap. A pack stored on this
// phone before EZD-1405 has no drawing and says so.
// EZD-1410 (S17 Photo pin "Tap opens photo + note"): the photo pins are drawn on the plan (Photo pins switch); a tap
// opens the pin's sheet (PhotoPinSheet.tsx, loaded on the first tap).
import { useState, type ReactElement } from 'react';
import { Icon } from '../components/icon/Icon';
import { useT } from '../lib/messages';
import touch from '../styles/touch.module.css';
import { LazyPart, layersSheetModule, photoPinSheetModule } from './LazyPart';
import { ALL_ROOMS } from './pack-view';
import { FieldPlan } from './plan/FieldPlan';
import type { FieldLayer } from './plan-layers';
import type { PlanPin } from './photo-pins';
import type { FieldPackModel } from './types';
import styles from './PlanPanel.module.css';

export function PlanPanel({
  model,
  room,
  layers,
  onToggle,
  pins = [],
  projectId = '',
  onRetryPin = null,
}: {
  model: FieldPackModel | undefined;
  room: string;
  layers: ReadonlySet<FieldLayer>;
  onToggle: (layer: FieldLayer) => void;
  // EZD-1410: the photo pins, the project their photos are read from, and Retry for one still on this phone.
  pins?: readonly PlanPin[];
  projectId?: string;
  onRetryPin?: ((pin: PlanPin) => void) | null;
}): ReactElement {
  const t = useT();
  const [openPin, setOpenPin] = useState<PlanPin | null>(null);
  if (model?.plan === undefined) {
    return (
      <div className={styles.panel} data-testid="plan-panel" data-state="no-drawing">
        <p className={styles.note}>{t('field.plan.no_drawing')}</p>
      </div>
    );
  }
  return (
    <div className={styles.panel} data-testid="plan-panel" data-state="ready">
      <FieldPlan
        plan={model.plan}
        room={room === ALL_ROOMS ? null : room}
        layers={layers}
        pins={pins}
        onPin={setOpenPin}
      />
      <div className={styles.layersAt}>
        <LayersButton layers={layers} onToggle={onToggle} />
      </div>
      {openPin !== null ? (
        <LazyPart module={photoPinSheetModule} failed="field.plan.load_failed">
          {(m) => (
            <m.PhotoPinSheet
              pin={openPin}
              projectId={projectId}
              onClose={() => setOpenPin(null)}
              onRetry={onRetryPin}
            />
          )}
        </LazyPart>
      ) : null}
    </div>
  );
}

export function LayersButton({
  layers,
  onToggle,
  defaultOpen = false,
}: {
  layers: ReadonlySet<FieldLayer>;
  onToggle: (layer: FieldLayer) => void;
  defaultOpen?: boolean;
}): ReactElement {
  const t = useT();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <>
      <button
        type="button"
        className={`${styles.layersButton} ${touch.target}`}
        aria-label={t('field.plan.layers')}
        aria-expanded={open}
        aria-controls="field-layers-sheet"
        data-testid="layers-button"
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="layers" size={20} />
      </button>
      {open ? (
        <LazyPart module={layersSheetModule} failed="field.plan.load_failed">
          {(m) => <m.LayersSheet layers={layers} onToggle={onToggle} onClose={() => setOpen(false)} />}
        </LazyPart>
      ) : null}
    </>
  );
}
