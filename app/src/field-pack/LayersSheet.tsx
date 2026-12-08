'use client';
// EZD-1405 (S17 Layers button "Canvas top right": "Sheet with toggles: Existing, Demo, New, Electrical, Dimensions,
// Photo pins"; board S17Field layers icon; vault/build/assumptions/EZD-1405.md Settled "Layers sheet"): the bottom
// sheet the Layers button (PlanPanel.tsx) opens, one switch per layer. A switch hides or shows that layer's objects
// at once; nothing is saved. Loaded on the button's first tap (LazyPart.tsx).
import type { ReactElement } from 'react';
import { Icon } from '../components/icon/Icon';
import { useT } from '../lib/messages';
import touch from '../styles/touch.module.css';
import { FIELD_LAYERS, type FieldLayer } from './plan-layers';
import styles from './LayersSheet.module.css';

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
    <div
      id="field-layers-sheet"
      className={styles.sheet}
      role="dialog"
      aria-label={t('field.plan.layers')}
      data-testid="layers-sheet"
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
    </div>
  );
}
