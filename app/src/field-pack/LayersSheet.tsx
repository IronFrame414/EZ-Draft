'use client';
// EZD-1405 (S17 Layers button "Canvas top right": "Sheet with toggles: Existing, Demo, New, Electrical, Dimensions,
// Photo pins"; board S17Field layers icon; vault/build/assumptions/EZD-1405.md Settled "Layers sheet"): the bottom
// sheet the Layers button (PlanPanel.tsx) opens, one switch per layer. A switch hides or shows that layer's objects
// at once; nothing is saved. Loaded on the button's first tap (LazyPart.tsx).
// EZD-2123 (a11y audit 2026-12-11 A2; AC-EZD-2123-1, -2): built on InlineDialog, not modal (the plan behind stays in
// use while layers are switched): focus moves to Close, Escape or a tap outside closes it, and focus goes back to the
// Layers button. A press on the Layers button itself is left to the button, which closes the sheet.
import type { ReactElement } from 'react';
import { InlineDialog } from '../a11y/InlineDialog';
import { Icon } from '../components/icon/Icon';
import { useT } from '../lib/messages';
import touch from '../styles/touch.module.css';
import { FIELD_LAYERS, type FieldLayer } from './plan-layers';
import styles from './LayersSheet.module.css';

const SHEET_ID = 'field-layers-sheet';

export function LayersSheet({
  layers,
  onToggle,
  onClose,
}: {
  layers: ReadonlySet<FieldLayer>;
  onToggle: (layer: FieldLayer) => void;
  onClose: () => void;
}): ReactElement {
  const t = useT();
  return (
    <InlineDialog
      onClose={onClose}
      modal={false}
      outsideCloses
      id={SHEET_ID}
      className={styles.sheet}
      aria-label={t('field.plan.layers')}
      aria-labelledby={undefined}
      data-testid="layers-sheet"
      onInteractOutside={(e) => {
        // The press, and the focus it gives the button, are both the button's own.
        const at = e.target;
        if (at instanceof Element && at.closest(`[aria-controls="${SHEET_ID}"]`) !== null) e.preventDefault();
      }}
    >
      <header className={styles.sheetHeader}>
        <h2 className={styles.sheetTitle}>{t('field.plan.layers')}</h2>
        <button
          type="button"
          className={`${styles.sheetClose} ${touch.target}`}
          aria-label={t('field.plan.close')}
          data-testid="layers-close"
          onClick={onClose}
        >
          <Icon name="close" size={20} />
        </button>
      </header>
      <ul className={styles.toggles}>
        {FIELD_LAYERS.map((layer) => (
          <li key={layer}>
            <button
              type="button"
              role="switch"
              aria-checked={layers.has(layer)}
              className={`${styles.toggle} ${touch.target}`}
              data-layer={layer}
              onClick={() => onToggle(layer)}
            >
              <span>{t(`field.plan.layer.${layer}`)}</span>
              <span className={styles.switch} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </InlineDialog>
  );
}
